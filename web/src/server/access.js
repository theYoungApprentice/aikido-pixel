// Verifica del token di Cloudflare Access, per gli endpoint che SCRIVONO.
//
// Access e' il cancello: protegge per percorso, e davanti a `edit*` e `api/authoring/*` chiede chi sei prima
// di farti passare. Ma un endpoint che scrive non si fida del cancello, per tre motivi: una regola di
// percorso si puo' sbagliare o togliere per errore; la stessa Function risponde anche in locale, dove Access
// non c'e'; e l'intestazione `Cf-Access-Jwt-Assertion` e' un'intestazione come un'altra, che chiunque puo'
// scrivere se riesce a parlare con l'origine. Quindi il token si verifica davvero: firma, scadenza,
// destinatario.
//
// Serve configurare due variabili sul progetto Pages:
//   ACCESS_TEAM  il nome del team Zero Trust, cioe' <team>.cloudflareaccess.com
//   ACCESS_AUD   l'"Application Audience (AUD) Tag" dell'applicazione Access
// Senza quelle due, scrivere e' RIFIUTATO. Un endpoint che scrive e che funziona anche quando non e'
// configurato e' peggio di un endpoint che non c'e': sembra protetto e non lo e'.

const CERTS_TTL = 3600_000; // ms: le chiavi di Access cambiano di rado, ma non sono eterne
let certsCache = { team: null, at: 0, keys: null };

const b64urlToBytes = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

async function accessKeys(team) {
  const now = Date.now();
  if (certsCache.keys && certsCache.team === team && now - certsCache.at < CERTS_TTL) return certsCache.keys;
  const res = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`chiavi di Access non raggiungibili (${res.status})`);
  const { keys } = await res.json();
  certsCache = { team, at: now, keys };
  return keys;
}

/**
 * Chi sta scrivendo, secondo Access.
 * @returns {Promise<{ok: true, email: string} | {ok: false, status: number, reason: string}>}
 */
export async function verifyAccess(request, env) {
  const team = env.ACCESS_TEAM;
  const aud = env.ACCESS_AUD;
  if (!team || !aud) {
    return { ok: false, status: 503, reason: 'ACCESS_TEAM e ACCESS_AUD non configurate: le scritture sono rifiutate finche\' non si sa chi autorizza' };
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return { ok: false, status: 401, reason: 'nessun token di Access: passa dalla porta /edit' };

  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return { ok: false, status: 401, reason: 'token malformato' };
  let header;
  let payload;
  try {
    header = b64urlToJson(h);
    payload = b64urlToJson(p);
  } catch {
    return { ok: false, status: 401, reason: 'token illeggibile' };
  }
  if (header.alg !== 'RS256') return { ok: false, status: 401, reason: `algoritmo non ammesso: ${header.alg}` };

  let keys;
  try {
    keys = await accessKeys(team);
  } catch (e) {
    return { ok: false, status: 503, reason: String(e.message ?? e) };
  }
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return { ok: false, status: 401, reason: 'il token e\' firmato con una chiave che Access non riconosce' };

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`));
  if (!valid) return { ok: false, status: 401, reason: 'firma non valida' };

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) return { ok: false, status: 401, reason: 'token scaduto: ricarica la pagina' };
  if (payload.nbf && payload.nbf > now + 60) return { ok: false, status: 401, reason: 'token non ancora valido' };
  if (payload.iss !== `https://${team}.cloudflareaccess.com`) {
    return { ok: false, status: 401, reason: `token emesso da un altro team (${payload.iss})` };
  }
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return { ok: false, status: 403, reason: 'token di un\'altra applicazione' };

  return { ok: true, email: payload.email ?? payload.common_name ?? 'sconosciuto' };
}
