// Verifica il SITO COSTRUITO, non il server di sviluppo: `dist` più le Function, servite da
// `wrangler pages dev`, cioè la stessa coppia che gira su Cloudflare Pages.
//
// Perché esiste, detto senza giri: `check-editor.mjs` prova l'editor sul server di sviluppo, dove le spec
// arrivano dai file del progetto e le rotte le serve un plugin di Vite. Sul sito pubblicato le stesse rotte
// le serve una Function e le spec vengono da un JSON impacchettato. Quella metà non era mai stata provata,
// e ci si è nascosto dentro un difetto che ha tenuto fermo l'editor due giorni: `list` rispondeva
// `keyframes: 27` dove il pannello si aspettava l'elenco dei keyframe, l'eccezione uccideva ogni ridisegno,
// e `Salva` moriva sulla sua prima riga senza mandare niente e senza dire niente. Un minuto di questo
// controllo lo avrebbe trovato.
//
// Non tocca i file del progetto: wrangler tiene il suo R2 in web/.wrangler/state.
//
// Uso: node scripts/check-pubblicato.mjs   (richiede un `npm run build` recente)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = join(here, '..');
const dist = join(webDir, 'dist');
const ANIM = 'combo/tachi.katate-dori-ai-hanmi.ikkyo';

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'NO  '} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

if (!existsSync(join(dist, 'index.html'))) {
  console.error('Manca web/dist: lancia prima `npm run build`.');
  process.exit(1);
}

/** Una porta libera, chiesta al sistema: due controlli in parallelo non si pestano i piedi. */
const portaLibera = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

const port = await portaLibera();
const base = `http://127.0.0.1:${port}`;
// `--binding EDIT_TOKEN`: qui davanti non c'e' nessun Access, e senza una via per autorizzare chi scrive la
// Function rifiuta tutto (ed e' giusto cosi'). La parola d'ordine e' l'altra via che il codice prevede.
const server = spawn('npx', ['wrangler@3.114.17', 'pages', 'dev', 'dist', '--port', String(port),
  '--binding', 'EDIT_TOKEN=prova'], { cwd: webDir, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { log += d; });

let browser;
const chiudi = () => {
  browser?.close().catch(() => {});
  if (!server.killed) server.kill('SIGTERM');
};
process.on('exit', chiudi);

try {
  // Si aspetta che risponda davvero, invece di fidarsi di un'attesa a caso.
  let su = false;
  for (let i = 0; i < 60 && !su; i++) {
    try {
      su = (await fetch(`${base}/api/stato`)).ok;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!su) {
    console.error(`Il server non risponde su ${base}. Log di wrangler:\n${log}`);
    process.exit(1);
  }

  const stato = await (await fetch(`${base}/api/stato`)).json();
  check(stato.scrive === 'parola d\'ordine' && stato.r2 === true,
    '/api/stato dice chi puo\' scrivere e che il bucket c\'e\'', `scrive: ${stato.scrive}, r2: ${stato.r2}`);

  const cartella = join(homedir(), '.cache', 'ms-playwright');
  const exe = join(cartella, readdirSync(cartella).find((d) => d.startsWith('chromium-')), 'chrome-linux64', 'chrome');
  browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  // Gli errori di pagina sono il cuore di questo controllo: il difetto che cerchiamo non si vede da fuori,
  // si vede qui. I 404 delle pose non ancora compilate su R2 sono attesi e non contano.
  const errori = [];
  page.on('pageerror', (e) => errori.push(String(e.message)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errori.push(m.text()); });

  await page.goto(`${base}/edit?anim=${encodeURIComponent(ANIM)}&t=2.08`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__app?.editor?.spec, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(2000);

  const aperto = await page.evaluate(() => {
    const ed = window.__app?.editor;
    return {
      path: location.pathname,
      edit: new URLSearchParams(location.search).get('edit'),
      keyframes: ed?.spec?.keyframes?.length ?? null,
      entry: ed?.entry ? `${ed.entry.kind}/${ed.entry.id}` : null,
      bottoni: [...document.querySelectorAll('#editor button')].map((b) => b.textContent),
      t: ed?.spec?.keyframes[ed.kf]?.t ?? null,
    };
  });
  check(aperto.path === '/' && aperto.edit === '1',
    'la porta passa dal cancello e rimbalza nel viewer in editing', `${aperto.path}?edit=${aperto.edit}`);
  check(aperto.entry === ANIM && aperto.keyframes > 0,
    'l\'editor apre la voce con la spec che arriva dalla Function', `${aperto.entry}, ${aperto.keyframes} keyframe`);
  check(Math.abs((aperto.t ?? 0) - 2.08) < 0.001, 'e si ferma sull\'istante che si stava guardando', `t=${aperto.t}`);
  check(aperto.bottoni.includes('Salva') && aperto.bottoni.includes('Compila'),
    'il pannello ha i comandi', `${aperto.bottoni.length} bottoni`);

  // La libreria "importa da" e' quella che legge `list`: se le due implementazioni divergono, il pannello
  // esplode proprio qui. Si guarda la FORMA, non solo che la richiesta risponda.
  const libreria = await page.evaluate(() => {
    const l = window.__app.editor.library ?? [];
    return { quante: l.length, keyframes: Array.isArray(l[0]?.keyframes) ? 'elenco' : typeof l[0]?.keyframes };
  });
  check(libreria.quante > 0 && libreria.keyframes === 'elenco',
    'list risponde la stessa forma del server di sviluppo (keyframes e\' un elenco)',
    `${libreria.quante} voci, keyframes: ${libreria.keyframes}`);

  const salvato = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.setEditToken('prova');
    ed.writeActor('feet.l', [0.2, -0.609, 0, 97]); // una correzione qualunque, da salvare
    await new Promise((r) => setTimeout(r, 1500));
    await ed.save();
    return { messaggio: ed.message, salvato: ed.saved };
  });
  check(salvato.salvato && /Salvato in/.test(salvato.messaggio),
    '"Salva" scrive le correzioni su R2', salvato.messaggio);

  const compilato = await page.evaluate(async () => {
    const ed = window.__app.editor;
    for (let i = 0; i < 120 && ed.pending; i++) await new Promise((r) => setTimeout(r, 500));
    await ed.build();
    return { messaggio: ed.message, log: ed.buildLog };
  });
  check(/Pose scritte/.test(compilato.messaggio ?? ''),
    '"Compila" manda le pose compilate dal browser e la Function le scrive', compilato.messaggio);
  check(new RegExp(`OK ${ANIM.split('/')[1].replace(/\./g, '\\.')} ->`).test(compilato.log ?? ''),
    'e il log dice dove sono finite', (compilato.log ?? '').split('\n').at(-2));

  const esportabile = await (await fetch(`${base}/api/export`)).json();
  check((esportabile.oggetti ?? []).some((o) => o.chiave.endsWith('.edits.json'))
    && esportabile.oggetti.some((o) => o.chiave.startsWith('poses/')),
    'quello che si e\' scritto si puo\' riportare in git', `${esportabile.oggetti?.length} oggetti su R2`);

  // La pagina dice quale commit sta servendo. Senza, «la modifica non si vede» e «il deploy non e' finito»
  // sono indistinguibili da fuori, e la differenza la sa solo chi ha accesso al log di Cloudflare.
  const versione = await page.evaluate(() => {
    const a = document.querySelector('.versione');
    return { testo: a?.textContent ?? null, href: a?.getAttribute('href') ?? null };
  });
  // Nota sul secondo controllo: la sola `endsWith` passava anche con l'elemento ASSENTE, perche' href e
  // testo diventano due stringhe vuote e `''.endsWith('')` e' vero. Trovato con la prova inversa, non
  // ragionando: un controllo che non puo' fallire non si sa se guarda qualcosa. Ora l'indirizzo deve
  // esserci ed essere fatto come un indirizzo di commit.
  check(/^ⓘ [0-9a-f]{7,40}$/.test(versione.testo ?? ''),
    'la pagina dice quale commit sta servendo', versione.testo);
  check(/\/commit\/[0-9a-f]{7,40}$/.test(versione.href ?? '')
    && versione.href.endsWith((versione.testo ?? 'assente').replace('ⓘ ', '')),
    'e il commit e\' un link a quello giusto', versione.href);

  check(errori.length === 0, 'nessun errore nella pagina', errori.slice(0, 3).join(' | '));
} finally {
  chiudi();
}

console.log(failures ? `\n${failures} controlli falliti` : '\ntutti i controlli passati');
process.exit(failures ? 1 : 0);
