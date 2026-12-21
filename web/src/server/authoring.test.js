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

const TEAM = 'dojo-musubi';
const AUD = 'aud-di-prova';
const env = () => ({ AUTHORING: fakeBucket(), ACCESS_TEAM: TEAM, ACCESS_AUD: AUD });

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
    expect(body.error).toMatch(/non configurate/);
    expect(e.AUTHORING.store.size).toBe(0);
  });

  it('un token di un\'altra applicazione, scaduto o manomesso non passa', async () => {
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ aud: 'un-altra-app' }) })).status).toBe(403);
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ exp: Math.floor(Date.now() / 1000) - 10 }) })).status).toBe(401);
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: await token({ iss: 'https://un-altro-team.cloudflareaccess.com' }) })).status).toBe(401);
    const manomesso = (await token()).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect((await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { a: 1 } }, jwt: manomesso })).status).toBe(401);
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

  // ---------------------------------------------------------------- compilare
  it('"Compila" compila la voce con le sue correzioni e scrive le pose su R2', async () => {
    const e = env();
    const jwt = await token();
    await call(['move', 'tenkan', 'edits'], { method: 'PUT', body: { patch: { start: { tori: { hip: 0.78 } } } }, jwt, e });
    const { status, body } = await call(['move', 'tenkan', 'build'], { method: 'POST', jwt, e });
    expect(status).toBe(200);
    expect(body.log).toMatch(/OK tenkan -> poses\/move\/tenkan\.json/);
    expect(body.log).toMatch(/1 keyframe corretti/);
    const poses = JSON.parse(e.AUTHORING.store.get('poses/move/tenkan.json'));
    expect(poses.keyframes).toHaveLength(4);
    expect(poses.keyframes[0].tori.joints.pelvis[1]).toBeLessThan(0.82);

    // E da li' il viewer se le fa mandare.
    const lette = await call(['move', 'tenkan', 'poses'], { e });
    expect(lette.status).toBe(200);
    expect(lette.body.poses.keyframes).toHaveLength(4);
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
