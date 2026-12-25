// La Function di authoring (functions/api/authoring/[[path]].js) provata senza Cloudflare: un bucket R2
// finto (una Map) e token di Access FIRMATI DAVVERO, con una coppia di chiavi creata qui e le chiavi
// pubbliche servite da un fetch sostituito. Il token e' il confine che protegge le scritture: provarlo con
// un finto vorrebbe dire non provarlo.
//
// Serve `specs.generated.json`, che e' un prodotto del build: `npm test` lo rigenera prima di partire
// (`node scripts/bundle-specs.mjs`). Lanciando `npx vitest` a mano su un albero appena clonato, questo file
// non c'e' e l'import fallisce.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../functions/api/authoring/[[path]].js';
// Le spec del deploy e il motore di compilazione: qui servono per produrre pose VERE da mandare
// alla rotta che le scrive, com'e' nel browser di chi corregge.
import specs from '../../functions/api/authoring/specs.generated.json' with { type: 'json' };
import { buildSpec } from '../rig/build.js';

const TEAM = 'dojo-musubi';
const AUD = 'aud-di-prova';
const env = () => ({ AUTHORING: fakeBucket(), ACCESS_TEAM: TEAM, ACCESS_AUD: AUD });

/**
 * Le chiavi di DATI nel bucket: tutto tranne la traccia di diagnostica. Un rifiuto non deve lasciare
 * correzioni né pose, ma la traccia la scrive apposta (vedi `traccia` nella Function), e confondere le due
 * cose farebbe passare per scrittura abusiva proprio la riga che spiega il rifiuto.
 */
const datiScritti = (bucket) => [...bucket.store.keys()].filter((k) => !k.startsWith('diag/'));

/** Il minimo di R2 che la Function usa: get, put, delete, head, list. */
function fakeBucket(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const text = store.get(key);
      return { async json() { return JSON.parse(text); }, async text() { return text; } };
    },
    async put(key, value) { store.set(key, String(value)); },
    async delete(key) { store.delete(key); },
    async head(key) { return store.has(key) ? { key } : null; },
    async list({ prefix = '' } = {}) {
      return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

let keys;
let publicJwk;
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (obj) => b64url(new TextEncoder().encode(JSON.stringify(obj)));

/** Un token come quelli che Access mette in `Cf-Access-Jwt-Assertion`. */
async function token({ aud = AUD, iss = `https://${TEAM}.cloudflareaccess.com`, exp, email = 'istruttore@dojo' } = {}) {
  const header = { alg: 'RS256', kid: 'prova', typ: 'JWT' };
  const payload = { aud, iss, email, exp: exp ?? Math.floor(Date.now() / 1000) + 600 };
  const data = `${enc(header)}.${enc(payload)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(data));
  return `${data}.${b64url(sig)}`;
}

beforeAll(async () => {
  keys = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  publicJwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'prova', alg: 'RS256' };
  // Le chiavi pubbliche di Access: la Function le scarica da <team>.cloudflareaccess.com.
  vi.stubGlobal('fetch', async (url) => {
    if (String(url).includes('cloudflareaccess.com/cdn-cgi/access/certs')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`fetch non previsto: ${url}`);
  });
});
afterEach(() => { vi.clearAllMocks(); });

const call = async (path, { method = 'GET', body, jwt, e = env() } = {}) => {
  const headers = new Headers();
  if (jwt) headers.set('cf-access-jwt-assertion', jwt);
  if (body) headers.set('content-type', 'application/json');
  const request = new Request(`https://esempio/api/authoring/${path.join('/')}`,
    { method, headers, body: body ? JSON.stringify(body) : undefined });
  const res = await onRequest({ request, env: e, params: { path } });
  return { status: res.status, body: await res.json(), bucket: e.AUTHORING };
};

/** Come `call`, ma con la parola d'ordine al posto del token di Access. */
const callWithToken = async (path, { method = 'GET', body, e = env() } = {}, editToken) => {
  const headers = new Headers({ 'x-edit-token': editToken });
  if (body) headers.set('content-type', 'application/json');
  const request = new Request(`https://esempio/api/authoring/${path.join('/')}`,
    { method, headers, body: body ? JSON.stringify(body) : undefined });
  const res = await onRequest({ request, env: e, params: { path } });
  return { status: res.status, body: await res.json(), bucket: e.AUTHORING };
};

describe('Function di authoring: leggere e' + ' scrivere su R2', () => {
  it('l\'elenco dice che cosa si puo\' aprire, con le spec che viaggiano col deploy', async () => {
    const { status, body } = await call(['list']);
    expect(status).toBe(200);
    expect(body.specs.length).toBeGreaterThanOrEqual(7);
    const tenkan = body.specs.find((s) => s.id === 'tenkan');
    expect(tenkan).toMatchObject({ kind: 'move', actors: ['tori'], hasPoses: false });
  });

  it('una voce si apre con la sua spec, anche se su R2 non c\'e\' niente', async () => {
    const { status, body } = await call(['move', 'tenkan']);
    expect(status).toBe(200);
    expect(body.spec.id).toBe('tenkan');
    expect(body.edits).toBe(null);
    expect(body.hasPoses).toBe(false);
  });

  it('rifiuta tipi e id inventati', async () => {
    expect((await call(['tecniche', 'tenkan'])).status).toBe(400);
    expect((await call(['move', '../../segreto'])).status).toBe(400);
  });

  // ---------------------------------------------------------------- il confine: chi puo' scrivere
  it('senza token non si scrive', async () => {
    const { status, body } = await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: {} } });
    expect(status).toBe(401);
    expect(body.error).toMatch(/nessun token/);
  });

  it('senza ACCESS_TEAM e ACCESS_AUD non si scrive: si rifiuta, non si lascia passare', async () => {
    const e = { AUTHORING: fakeBucket() };
    const { status, body } = await call(['move', 'tenkan', 'edits'],
      { method: 'PUT', body: { patch: { start: { tori: { hip: 0.7 } } } }, jwt: await token(), e });
    expect(status).toBe(503);
    expect(body.error).toMatch(/manca sia Access/);
    expect(datiScritti(e.AUTHORING)).toEqual([]);
    // Il rifiuto non lascia dati, ma lascia la traccia: e' lei a dire perche', quando a provare e' uno e a
    // guardare il codice e' un altro.
    const traccia = JSON.parse(e.AUTHORING.store.get('diag/ultimi.json'));
    expect(traccia[0]).toMatchObject({ rotta: 'move/tenkan/edits', metodo: 'PUT', esito: 'rifiutato 503' });
  });

  // ---------------------------------------------------------------- la serratura, per chi Access non ce l'ha
  it('con EDIT_TOKEN si scrive con la parola d\'ordine, e solo con quella giusta', async () => {
    const e = { AUTHORING: fakeBucket(), EDIT_TOKEN: 'parola-giusta' };
    const corpo = { method: 'PUT', body: { patch: { start: { tori: { hip: 0.78 } } } }, e };
    const senza = await call(['move', 'tenkan', 'edits'], corpo);
    expect(senza.status).toBe(401);
    expect(senza.body.error).toMatch(/serve la parola d'ordine/);

    const sbagliata = await callWithToken(['move', 'tenkan', 'edits'], corpo, 'parola-sbagliata');
    expect(sbagliata.status).toBe(403);
    expect(datiScritti(e.AUTHORING)).toEqual([]);

    const giusta = await callWithToken(['move', 'tenkan', 'edits'], corpo, 'parola-giusta');
    expect(giusta.status).toBe(200);
    expect(e.AUTHORING.store.has('authoring/move/tenkan.edits.json')).toBe(true);
  });

  it('con Access configurato la parola d\'ordine non conta piu\': vale solo il token', async () => {
    const e = { AUTHORING: fakeBucket(), ACCESS_TEAM: TEAM, ACCESS_AUD: AUD, EDIT_TOKEN: 'parola-giusta' };
    const corpo = { method: 'PUT', body: { patch: { start: { tori: { hip: 0.78 } } } }, e };
    expect((await callWithToken(['move', 'tenkan', 'edits'], corpo, 'parola-giusta')).status).toBe(401);
    expect((await call(['move', 'tenkan', 'edits'], { ...corpo, jwt: await token() })).status).toBe(200);
  });

  it('un token di un\'altra applicazione, scaduto o manomesso non passa', async () => {
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ aud: 'un-altra-app' }) })).status).toBe(403);
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ exp: Math.floor(Date.now() / 1000) - 10 }) })).status).toBe(401);
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ iss: 'https://un-altro-team.cloudflareaccess.com' }) })).status).toBe(401);
    const manomesso = (await token({ email: 'uno@dojo' })).split('.');
    const altro = (await token({ email: 'due@dojo' })).split('.');
    // Firma di un payload con quella di un altro: cambiare l'ULTIMO carattere della firma non basta, in
    // base64url codifica due bit e spesso decodifica negli stessi byte (il test passava a giorni alterni).
    const falso = `${altro[0]}.${altro[1]}.${manomesso[2]}`;
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: falso })).status).toBe(401);
  });

  it('con un token valido le correzioni si salvano, e svuotandole si cancellano', async () => {
    const e = env();
    const jwt = await token();
    const salva = await call(['move', 'tenkan', 'edits'],
      { method: 'PUT', body: { patch: { start: { tori: { hip: 0.78 } } } }, jwt, e });
    expect(salva.status).toBe(200);
    expect(salva.body).toMatchObject({ saved: true });
    expect(JSON.parse(e.AUTHORING.store.get('authoring/move/tenkan.edits.json')).patch.start.tori.hip).toBe(0.78);

    const svuota = await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: {} }, jwt, e });
    expect(svuota.body).toMatchObject({ removed: true });
    expect(e.AUTHORING.store.has('authoring/move/tenkan.edits.json')).toBe(false);
  });

  // ---------------------------------------------------------------- le pose compilate
  it('le pose compilate dal browser vengono validate e scritte su R2', async () => {
    const e = env();
    const jwt = await token();
    // Le pose arrivano gia' fatte: qui dentro la Function non compila piu' niente. Il motore e' lo stesso
    // che gira nel browser (src/rig/build.js), e qui lo si usa per produrre un'animazione vera invece di
    // un oggetto inventato: una validazione provata su dati finti non dice niente.
    const out = buildSpec(specs['move/tenkan']);
    expect(out.anim).toBeTruthy();

    const { status, body } = await call(['move', 'tenkan', 'poses'], { method: 'PUT', body: out.anim, jwt, e });
    expect(status).toBe(200);
    expect(body.log).toMatch(/OK tenkan -> poses\/move\/tenkan\.json/);
    const poses = JSON.parse(e.AUTHORING.store.get('poses/move/tenkan.json'));
    expect(poses.keyframes).toHaveLength(4);

    // Un'animazione malformata non entra: una volta scritta, il viewer non partirebbe piu' e il guasto si
    // vedrebbe lontano da qui.
    const rotte = await call(['move', 'tenkan', 'poses'],
      { method: 'PUT', body: { ...out.anim, keyframes: [{ t: 0 }] }, jwt, e });
    expect(rotte.status).toBe(400);
    expect(rotte.body.error).toMatch(/pose non valide/);

    // E nemmeno le pose di un'altra voce all'indirizzo sbagliato.
    const altrove = await call(['move', 'kaiten', 'poses'], { method: 'PUT', body: out.anim, jwt, e });
    expect(altrove.status).toBe(400);
    expect(altrove.body.error).toMatch(/le pose dicono tenkan/);

    // E da li' il viewer se le fa mandare.
    const lette = await call(['move', 'tenkan', 'poses'], { e });
    expect(lette.status).toBe(200);
    expect(lette.body.poses.keyframes).toHaveLength(4);
  });

  it('compilare sul server non si puo\' piu\', e lo dice invece di starci 44 secondi', async () => {
    const e = env();
    const { status, body } = await call(['move', 'tenkan', 'build'], { method: 'POST', jwt: await token(), e });
    expect(status).toBe(410);
    expect(body.error).toMatch(/PUT \.\.\.\/poses/);
  });

  it('senza pose su R2 il viewer non trova niente, e tiene quelle del bundle', async () => {
    const { status } = await call(['move', 'tenkan', 'poses']);
    expect(status).toBe(404);
  });

  it('una spec creata dall\'editor sta su R2 e non sovrascrive quelle del deploy', async () => {
    const e = env();
    const jwt = await token();
    const nuova = { schemaVersion: 1, id: 'mae-shikko', kind: 'move', status: 'draft', actors: ['tori'], keyframes: [] };
    const { status } = await call(['move', 'mae-shikko'], { method: 'POST', body: nuova, jwt, e });
    expect(status).toBe(201);
    expect(e.AUTHORING.store.has('authoring/move/mae-shikko.spec.json')).toBe(true);
    // Due volte no: la seconda e' un 409, non una sovrascrittura.
    expect((await call(['move', 'mae-shikko'], { method: 'POST', body: nuova, jwt, e })).status).toBe(409);
    // E una che il deploy ha gia' non si crea.
    expect((await call(['move', 'tenkan'], { method: 'POST', body: { ...nuova, id: 'tenkan' }, jwt, e })).status).toBe(409);
  });

  it('senza il bucket lo dice, invece di rompersi', async () => {
    const res = await onRequest({ request: new Request('https://esempio/api/authoring/list'), env: {}, params: { path: ['list'] } });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/binding R2/);
  });
});
