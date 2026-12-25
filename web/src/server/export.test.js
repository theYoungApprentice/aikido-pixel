// La via di uscita da R2 (functions/api/export): quello che si è corretto sul sito deve poter tornare in
// git senza credenziali di Cloudflare. Qui si verifica che esca tutto quello che è lavoro, che non esca
// nient'altro, e che esca uguale a com'è nel bucket — se l'esportazione riscrivesse il JSON a modo suo,
// ogni giro sembrerebbe una modifica e il diff non direbbe più niente.
import { describe, expect, it } from 'vitest';
import { onRequest } from '../../functions/api/export/[[path]].js';

function fakeBucket(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const text = store.get(key);
      return { async text() { return text; }, async json() { return JSON.parse(text); } };
    },
    async list({ prefix = '' } = {}) {
      return {
        objects: [...store.keys()].filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, size: store.get(key).length, uploaded: '2026-12-25T00:00:00.000Z' })),
      };
    },
  };
}

const EDITS = '{\n  "schemaVersion": 1,\n  "spec": "tenkan",\n  "patch": {}\n}\n';
const bucket = () => fakeBucket({
  'authoring/move/tenkan.edits.json': EDITS,
  'authoring/move/mae-shikko.spec.json': '{ "id": "mae-shikko" }\n',
  'poses/move/tenkan.json': '{ "id": "tenkan", "keyframes": [] }\n',
  'diag/ultimi.json': '[{ "rotta": "nota" }]\n',
});

const call = async (path = [], { method = 'GET', env } = {}) => {
  const res = await onRequest({
    request: new Request(`https://esempio/api/export/${path.join('/')}`, { method }),
    env: env ?? { AUTHORING: bucket() },
    params: { path },
  });
  return { status: res.status, testo: await res.text() };
};

describe('Portare fuori da R2 quello che si e\' corretto', () => {
  it('elenca le correzioni, le spec create e le pose, e non la traccia', async () => {
    const { status, testo } = await call();
    expect(status).toBe(200);
    const chiavi = JSON.parse(testo).oggetti.map((o) => o.chiave);
    expect(chiavi).toEqual([
      'authoring/move/mae-shikko.spec.json',
      'authoring/move/tenkan.edits.json',
      'poses/move/tenkan.json',
    ]);
    expect(chiavi.some((k) => k.startsWith('diag/'))).toBe(false);
  });

  it('restituisce il contenuto byte per byte, non una sua riscrittura', async () => {
    const { status, testo } = await call(['authoring', 'move', 'tenkan.edits.json']);
    expect(status).toBe(200);
    expect(testo).toBe(EDITS);
  });

  it('non serve niente fuori da authoring/ e poses/', async () => {
    expect((await call(['diag', 'ultimi.json'])).status).toBe(400);
    expect((await call(['..', 'altrove.json'])).status).toBe(400);
  });

  it('quello che non c\'e\' e\' un 404, non una risposta vuota', async () => {
    expect((await call(['poses', 'move', 'kaiten.json'])).status).toBe(404);
  });

  it('da qui non si scrive, in nessun caso', async () => {
    for (const method of ['PUT', 'POST', 'DELETE']) {
      expect((await call(['poses', 'move', 'tenkan.json'], { method })).status).toBe(405);
    }
  });

  it('senza il bucket lo dice, invece di rispondere che non c\'e\' niente', async () => {
    const { status, testo } = await call([], { env: {} });
    expect(status).toBe(503);
    expect(JSON.parse(testo).error).toMatch(/binding R2/);
  });
});
