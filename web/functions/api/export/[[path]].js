// Portare fuori da R2 quello che si è corretto sul sito, per rimetterlo in git.
//
//   GET /api/export            -> { oggetti: [{ chiave, byte, modificato }] }
//   GET /api/export/<chiave>   -> il contenuto, così com'è nel bucket
//
// Perché esiste. Le correzioni fatte dall'editor pubblicato (le `*.edits.json`, le spec cominciate lì, le
// pose ricompilate) vivono su R2, che è l'archivio giusto mentre si lavora: cambia spesso e non deve
// diventare venti commit per una mano di taglio. Ma la versione che conta resta quella in git, e senza una
// strada per tornare indietro il lavoro fatto dal sito sarebbe prigioniero del bucket. Questa è quella
// strada, e la può percorrere uno script (scripts/export-r2.mjs) senza credenziali di Cloudflare.
//
// Perché in lettura è aperta, cioè fuori da `api/authoring/*` che Access protegge: qui esce esattamente
// quello che finisce in un repository pubblico — pose e correzioni di un'animazione già pubblica. Metterla
// dietro il cancello costringerebbe a passare da un browser autenticato per riportare in git dati che fra
// un commit saranno pubblici comunque. Di scritture qui non ce n'è nessuna.
//
// Due limiti voluti:
//   - si servono SOLO i prefissi `authoring/` e `poses/`. Se un domani nel bucket finisce qualcos'altro, da
//     qui non esce: una lista di quello che si può leggere invecchia meglio di una di quello che non si può.
//   - la traccia di diagnostica (`diag/`) non è compresa: non è lavoro, è un attrezzo.
const PREFISSI = ['authoring/', 'poses/'];
const json = (body, status = 200) => new Response(`${JSON.stringify(body, null, 2)}\n`,
  { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const ammessa = (chiave) => PREFISSI.some((p) => chiave.startsWith(p)) && !chiave.includes('..');

export async function onRequest({ request, env, params }) {
  if (request.method !== 'GET') return json({ error: 'qui si legge soltanto' }, 405);
  const bucket = env.AUTHORING;
  if (!bucket) return json({ error: 'manca il binding R2 `AUTHORING` su questo progetto' }, 503);

  const parts = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);

  // L'elenco: che cosa c'è da portare via, e quanto pesa.
  if (!parts.length) {
    const oggetti = [];
    for (const prefix of PREFISSI) {
      const { objects } = await bucket.list({ prefix });
      for (const o of objects) {
        oggetti.push({ chiave: o.key, byte: o.size ?? null, modificato: o.uploaded ?? null });
      }
    }
    oggetti.sort((a, b) => a.chiave.localeCompare(b.chiave));
    return json({ oggetti });
  }

  const chiave = parts.map((p) => decodeURIComponent(p)).join('/');
  if (!ammessa(chiave)) return json({ error: `fuori da quello che si puo' leggere: ${chiave}` }, 400);
  const obj = await bucket.get(chiave);
  if (!obj) return json({ error: `non c'e': ${chiave}` }, 404);
  // Si restituisce il testo com'è, senza rileggerlo come JSON e riscriverlo: quello che va in git deve
  // essere byte per byte quello che sta nel bucket, altrimenti ogni esportazione sembra una modifica.
  return new Response(await obj.text(), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
