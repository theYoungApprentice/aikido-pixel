// Plugin di Vite per l'editor manuale delle pose (web/src/editor/): il browser da solo non puo'
// scrivere in `data/`, quindi lo fa il server di sviluppo. Attivo SOLO con `vite` (sviluppo), mai nel
// build di produzione: `apply: 'serve'`.
//
//   GET  /api/authoring/<tipo>/<id>          -> { spec, edits, hasPoses }  spec generata + correzioni
//   GET  /api/authoring/<tipo>/<id>/poses    -> { poses }   le pose compilate, quelle che il viewer mostra
//   POST /api/authoring/<tipo>/<id>          <- corpo JSON, crea una spec che non esiste (mai sovrascrive)
//   PUT  /api/authoring/<tipo>/<id>/poses    <- le pose compilate dal browser: si validano e si scrivono
//   PUT  /api/authoring/<tipo>/<id>/edits    <- corpo JSON, scrive <id>.edits.json (o lo cancella se vuoto)
//
// `<id>` e' ripulito (niente `/`, `..`, estensioni) prima di finire in un percorso: il server di
// sviluppo ascolta solo in locale, ma un percorso costruito con dati della richiesta e' comunque il
// posto sbagliato per fidarsi.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyEdits } from '../src/rig/edits.js';
import { validateAnimation } from '../src/rig/build.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = join(here, '..');
const dataDir = join(webDir, '..', 'data');
const KINDS = ['combo', 'move', 'attack'];
const SAFE_ID = /^[a-z0-9][a-z0-9.-]*$/i;

const send = (res, code, body) => {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) reject(new Error('corpo troppo grande'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/** Percorsi dei file di una voce, o null se tipo/id non sono accettabili. */
function paths(kind, id) {
  if (!KINDS.includes(kind) || !SAFE_ID.test(id) || id.includes('..')) return null;
  const dir = join(dataDir, 'authoring', kind);
  return {
    kind,
    id,
    spec: join(dir, `${id}.spec.json`),
    edits: join(dir, `${id}.edits.json`),
    poses: join(dataDir, 'poses', kind, `${id}.json`),
    dir,
  };
}

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

export function authoringServer() {
  return {
    name: 'aikido-authoring-server',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        if (!url.pathname.startsWith('/api/authoring')) return next();
        try {
          // La porta dell'editor: un indirizzo che sta DENTRO l'area protetta e che rimbalza nel viewer in
          // editing. Serve a farsi riconoscere prima di arrivare al pannello: `edit.html` e' un file
          // statico, e un file statico Cloudflare Access non lo guarda se non glielo si dice percorso per
          // percorso, mentre questo indirizzo e' protetto per forza, perche' sta insieme a quelli che
          // scrivono. Qui in sviluppo non c'e' nessun cancello e il rimbalzo e' solo un giro in piu'.
          if (req.method === 'GET' && url.pathname === '/api/authoring/entra') {
            const q = new URLSearchParams(url.search);
            q.delete('edit');
            q.set('edit', '1');
            res.statusCode = 302;
            res.setHeader('location', `${url.pathname.replace(/api\/authoring\/entra$/, '')}?${q}`);
            res.setHeader('cache-control', 'no-store');
            return res.end();
          }
          if (req.method === 'GET' && url.pathname === '/api/authoring/nota') {
            // Un appunto dal pannello (vedi la Function): qui in sviluppo non c'e' niente da diagnosticare
            // a distanza, ma la rotta deve esistere lo stesso, se no l'editor si prende un 404 dove sul
            // sito pubblicato ottiene una risposta.
            return send(res, 200, { ok: true });
          }
          // Elenco di tutto quello che si puo' aprire o da cui si puo' pescare una posa: serve
          // all'editor per il menu "importa da", che e' il modo in cui un movimento base (tai sabaki,
          // un attore solo) finisce dentro una tecnica a due.
          if (req.method === 'GET' && url.pathname === '/api/authoring/list') {
            const out = [];
            for (const kind of KINDS) {
              const dir = join(dataDir, 'authoring', kind);
              if (!existsSync(dir)) continue;
              for (const f of readdirSync(dir).filter((x) => x.endsWith('.spec.json'))) {
                const id = f.replace('.spec.json', '');
                const p = paths(kind, id);
                const spec = p && readJson(p.spec);
                if (!spec) continue;
                const edits = readJson(p.edits);
                const merged = applyEdits(spec, edits).spec;
                out.push({
                  kind,
                  id,
                  title: merged.title ?? id,
                  actors: merged.actors,
                  keyframes: merged.keyframes.map((kf, i) => ({ i, t: kf.t, label: kf.label })),
                });
              }
            }
            return send(res, 200, { specs: out });
          }
          const m = /^\/api\/authoring\/([^/]+)\/([^/]+)(\/edits|\/poses|\/build)?$/.exec(url.pathname);
          const p = m && paths(m[1], decodeURIComponent(m[2]));
          if (!p) return send(res, 400, { error: 'tipo o id non validi' });

          // Creazione di una spec che non c'e' ancora: e' cosi' che si comincia un movimento o una
          // tecnica dall'editor, invece di poter solo correggere quello che un generatore ha gia' fatto.
          // Non sovrascrive mai: se il file esiste si risponde 409 e chi ha chiesto lo apre e basta.
          if (req.method === 'POST' && !m[3]) {
            if (existsSync(p.spec)) return send(res, 409, { error: `la spec esiste gia': ${p.kind}/${p.id}` });
            const spec = JSON.parse(await readBody(req));
            if (spec.id !== p.id || spec.kind !== p.kind) {
              return send(res, 400, { error: `la spec dice ${spec.kind}/${spec.id}, l'indirizzo dice ${p.kind}/${p.id}` });
            }
            if (!existsSync(p.dir)) mkdirSync(p.dir, { recursive: true });
            writeFileSync(p.spec, `${JSON.stringify(spec, null, 2)}\n`);
            return send(res, 201, { created: true, file: p.spec });
          }
          if (!existsSync(p.spec)) return send(res, 404, { error: `spec assente: ${p.kind}/${p.id}` });

          if (req.method === 'GET' && !m[3]) {
            return send(res, 200, {
              kind: p.kind, id: p.id,
              spec: readJson(p.spec),
              edits: readJson(p.edits),
              hasPoses: existsSync(p.poses),
            });
          }
          // Le pose compilate, cioe' quello che il viewer mostra. Stanno a parte perche' sono grosse (129 kB
          // per l'ikkyo) e all'editor non servono: lui ricompila da se'. Le chiede il VIEWER, che le sue le
          // ha prese dal bundle e dopo una compilazione sarebbero vecchie (vedi refreshAnimation in main.js).
          if (req.method === 'GET' && m[3] === '/poses') {
            if (!existsSync(p.poses)) return send(res, 404, { error: `pose non compilate: ${p.kind}/${p.id}` });
            return send(res, 200, { kind: p.kind, id: p.id, poses: readJson(p.poses) });
          }
          // Le pose compilate dal browser. La stessa rotta della Function, con la stessa validazione: in
          // sviluppo il motore ci sarebbe anche qui, ma due strade diverse per la stessa azione sono
          // esattamente il difetto che ha tenuto fermo l'editor due giorni.
          if (req.method === 'PUT' && m[3] === '/poses') {
            const anim = JSON.parse(await readBody(req));
            if (anim?.id !== p.id) {
              return send(res, 400, { error: `le pose dicono ${anim?.id}, l'indirizzo dice ${p.id}` });
            }
            const errors = validateAnimation(anim);
            if (errors.length) {
              return send(res, 400, { error: `pose non valide: ${errors.slice(0, 3).join('; ')}` });
            }
            const dir = dirname(p.poses);
            if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
            writeFileSync(p.poses, `${JSON.stringify(anim, null, 2)}\n`);
            return send(res, 200, { written: true, file: p.poses, log: `OK ${anim.id} -> ${p.poses}` });
          }
          if (req.method === 'POST' && m[3] === '/build') {
            // Compilare qui funzionerebbe (nessun limite di tempo), ma sul sito pubblicato no: 44 secondi
            // di calcolo per l'ikkyo, piu' di quanti una Function ne abbia. Una sola strada per tutti e
            // due, quindi, e il motore completo resta dov'e' utile: `npm run build:poses`, che compila
            // tutto e stampa ogni avviso.
            return send(res, 410, { error: 'qui non si compila: le pose gia\' compilate si mandano con PUT .../poses' });
          }
          if (req.method === 'PUT' && m[3] === '/edits') {
            const edits = JSON.parse(await readBody(req));
            const empty = !Object.keys(edits.patch ?? {}).length
              && !(edits.insert ?? []).length && !(edits.remove ?? []).length;
            if (empty) {
              if (existsSync(p.edits)) rmSync(p.edits);
              return send(res, 200, { saved: false, removed: true, file: p.edits });
            }
            if (!existsSync(p.dir)) mkdirSync(p.dir, { recursive: true });
            writeFileSync(p.edits, `${JSON.stringify(edits, null, 2)}\n`);
            return send(res, 200, { saved: true, file: p.edits });
          }
          return send(res, 405, { error: 'metodo non ammesso' });
        } catch (e) {
          return send(res, 500, { error: String(e?.message ?? e) });
        }
      });
    },
  };
}
