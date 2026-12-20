// Verifica dell'editor manuale delle pose (?edit=1) in Chromium headless: carica la spec, corregge un
// campo, prende una maniglia con il puntatore, trascina, aggiunge e toglie un keyframe, salva.
// Il file delle correzioni della tecnica usata viene ripristinato com'era alla fine, qualunque cosa succeda.
// Uso: node scripts/check-editor.mjs [--shot out.png]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ANIM = 'combo/tachi.katate-dori-ai-hanmi.ikkyo';
const ID = 'tachi.katate-dori-ai-hanmi.ikkyo';
const here = dirname(fileURLToPath(import.meta.url));
const editsFile = join(here, '..', '..', 'data', 'authoring', 'combo', `${ID}.edits.json`);
const posesDir = join(here, '..', '..', 'data', 'poses', 'combo');
const shotArg = process.argv.indexOf('--shot');
const shot = shotArg > 0 ? process.argv[shotArg + 1] : null;

const base = join(homedir(), '.cache', 'ms-playwright');
const exe = join(base, readdirSync(base).find((d) => d.startsWith('chromium-')), 'chrome-linux64', 'chrome');

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'NO  '} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const backup = existsSync(editsFile) ? readFileSync(editsFile, 'utf8') : null;
// Lo script riscrive davvero i file del progetto (e' il suo scopo: verificare che il giro arrivi fino a
// data/poses). Lo stato di partenza si salva PRIMA e si rimette in piedi alla fine, anche se qualcosa
// esplode a meta': un controllo che lascia il progetto sporco e' peggio di un controllo che non c'e'.
const posesBefore = Object.fromEntries(
  readdirSync(posesDir).map((f) => [f, readFileSync(join(posesDir, f), 'utf8')]),
);
const server = await createServer({ logLevel: 'error', server: { port: 0 } });
await server.listen();
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
try {
  if (backup !== null) rmSync(editsFile); // si parte dalla spec generata, senza correzioni
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => { console.log('[pageerror]', e.stack ?? e.message); failures++; });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
  await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent(ANIM)}`);

  const ready = () => page.waitForFunction(
    () => window.__app?.editor?.spec && !window.__app.editor.pending
      && window.__app.editor.compiled?.keyframes.every(Boolean),
    null, { timeout: 120000 },
  );
  await ready();

  // 1. la spec arriva dal server e viene compilata tutta
  const info = await page.evaluate(() => ({
    keyframes: window.__app.editor.spec.keyframes.length,
    errors: window.__app.editor.errors,
    panel: !!document.querySelector('#editor'),
    pixel: window.__app.pixel.enabled,
  }));
  check(info.keyframes === 27, 'la spec di authoring arriva nel browser', `${info.keyframes} keyframe`);
  check(info.errors.length === 0, 'l\'animazione ricompilata nel browser e\' valida', info.errors.join('; '));
  check(info.panel, 'il pannello dell\'editor e\' montato');
  check(info.pixel === false, 'la pixelart resta spenta in editing (le maniglie si devono poter cliccare)');

  // 1b. il pannello restringe la scena invece di coprirla: il canvas sta dentro #view e i comandi
  // del viewer (trasporto, opzioni) restano cliccabili. Senza stage.resize() il canvas resta largo
  // quanto prima e copre tutto quello che ha sotto.
  const layout = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const view = r('#view');
    const canvas = r('#view canvas');
    const ed = r('#editor');
    return {
      canvasInView: Math.round(canvas.width) <= Math.round(view.width) + 1
        && Math.round(canvas.height) <= Math.round(view.height) + 1,
      viewClear: Math.round(view.right) <= Math.round(ed.left) + 1,
      transportVisible: document.elementFromPoint(r('#transport').x + 20, r('#transport').y + 20)?.closest('#transport') !== null,
    };
  });
  check(layout.canvasInView, 'il canvas sta dentro la sua colonna (la scena si restringe)');
  check(layout.viewClear, 'il pannello non copre la scena');
  check(layout.transportVisible, 'i comandi del viewer restano raggiungibili sotto la scena');

  // 2. correzione di un campo numerico: la spec cambia e il corpo si muove davvero
  const moved = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(0);
    const before = window.__app.tori.jointPosition('pelvis').y;
    ed.write('tori.hip', 0.78);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { before, after: window.__app.tori.jointPosition('pelvis').y, hip: ed.spec.keyframes[0].tori.hip };
  });
  check(moved.hip === 0.78, 'la spec fusa prende la correzione', `hip=${moved.hip}`);
  check(near(moved.after, 0.78, 0.02), 'il bacino nella scena si sposta dove dice la correzione',
    `da ${moved.before.toFixed(3)} a ${moved.after.toFixed(3)} m`);

  // 3. la correzione e' una patch del solo ramo toccato
  const patch = await page.evaluate(() => JSON.parse(JSON.stringify(window.__app.editor.edits)));
  check(JSON.stringify(patch.patch.start) === '{"tori":{"hip":0.78}}', 'la patch porta solo il ramo corretto',
    JSON.stringify(patch.patch.start));

  // 4. maniglie: si prendono con un clic nella scena (raycast) e si trascinano
  const handles = await page.evaluate(() => [...window.__app.editor.handles.items.keys()]);
  check(handles.includes('pelvis') && handles.includes('feet.r') && handles.includes('hands.r')
    && handles.includes('hand.r.palm'), 'ci sono le maniglie di bacino, piedi, polso e palmo', handles.join(', '));

  const pick = await page.evaluate(() => {
    // Punto sullo schermo della pallina del bacino, come lo vede la camera.
    const { stage, editor } = window.__app;
    const mesh = editor.handles.items.get('pelvis').mesh;
    const v = mesh.position.clone().project(stage.camera);
    const r = stage.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  });
  await page.mouse.move(pick.x, pick.y);
  await page.mouse.down();
  await page.mouse.up();
  const picked = await page.evaluate(() => window.__app.editor.handles.selected);
  check(picked === 'pelvis', 'un clic sulla pallina la seleziona (raycast sul canvas)', String(picked));

  // 4a. il trascinamento VERO: premere sulla freccia del gizmo, muovere il mouse, lasciare. E' il gesto
  // per cui l'editor esiste, quindi non basta chiamare la funzione che il gizmo richiama: qui si muove
  // il puntatore sul serio. Si cerca prima a quale altezza sullo schermo sta la freccia verticale
  // (TransformControls scrive in `control.axis` l'asse su cui si trova il puntatore).
  let axisY = null;
  for (let dy = 8; dy <= 90 && axisY === null; dy += 6) {
    await page.mouse.move(pick.x, pick.y - dy);
    if (await page.evaluate(() => window.__app.editor.handles.control.axis) === 'Y') axisY = pick.y - dy;
  }
  check(axisY !== null, 'selezionata la maniglia, il gizmo risponde al puntatore sulla freccia verticale',
    axisY === null ? 'nessun asse trovato sotto il puntatore' : `freccia a ${(pick.y - axisY).toFixed(0)} px sopra la pallina`);
  if (axisY !== null) {
    const before = await page.evaluate(() => ({
      hip: window.__app.editor.spec.keyframes[0].tori.hip,
      cam: window.__app.stage.camera.position.toArray(),
      saved: window.__app.editor.saved,
    }));
    await page.mouse.down();
    await page.mouse.move(pick.x, axisY - 45, { steps: 10 });
    const during = await page.evaluate(() => ({
      campo: document.querySelector('[data-editor-key="tori.hip"]')?.value,
      spec: window.__app.editor.spec.keyframes[0].tori.hip,
      orbit: window.__app.stage.controls.enabled,
    }));
    await page.mouse.up();
    await page.waitForFunction(() => !window.__app.editor.pending, null, { timeout: 120000 });
    const after = await page.evaluate(() => ({
      hip: window.__app.editor.spec.keyframes[0].tori.hip,
      pelvi: window.__app.tori.jointPosition('pelvis').y,
      cam: window.__app.stage.camera.position.toArray(),
      saved: window.__app.editor.saved,
    }));
    check(after.hip > before.hip + 0.02, 'trascinando la freccia col mouse il bacino sale nella spec',
      `da ${before.hip} a ${after.hip} m`);
    check(near(after.pelvi, after.hip, 0.02), 'il corpo nella scena finisce dove dice la spec dopo il trascinamento',
      `bacino a ${after.pelvi.toFixed(3)} m`);
    check(Number(during.campo) > before.hip + 0.02 && during.spec === before.hip,
      'mentre si trascina si aggiornano i numeri, e si ricompila solo quando si lascia',
      `casella ${during.campo} con la spec ancora a ${during.spec}`);
    check(during.orbit === false && after.cam.every((v, i) => near(v, before.cam[i], 1e-6)),
      'durante il trascinamento la camera non orbita', `camera ${after.cam.map((v) => v.toFixed(2)).join(', ')}`);
    check(!after.saved, 'dopo il trascinamento il pannello segnala che c\'e\' da salvare');
    // Il trascinamento ha spostato il bacino a un'altra altezza: i controlli che seguono parlano della
    // correzione scritta al punto 2, quindi si rimette quella.
    await page.evaluate(async () => {
      const ed = window.__app.editor;
      ed.write('tori.hip', 0.78);
      while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    });
  }

  const dragged = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const mesh = ed.handles.items.get('hands.r').mesh;
    const target = [mesh.position.x, mesh.position.y + 0.12, mesh.position.z];
    mesh.position.set(...target); // quello che fa il gizmo mentre si trascina
    ed.commitHandle('hands.r', target);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { target, spec: ed.spec.keyframes[0].tori.hands.r, wrist: window.__app.tori.jointPosition('rWrist').y };
  });
  check(near(dragged.spec[1], dragged.target[1], 0.001), 'trascinare il polso riscrive il bersaglio nella spec',
    `y=${dragged.spec[1]}`);
  check(near(dragged.wrist, dragged.target[1], 0.05), 'il polso nella scena segue il bersaglio trascinato',
    `polso a ${dragged.wrist.toFixed(3)} m`);

  // 4c. dove la mano di tori appoggia sul polso di uke si puo' correggere il LATO dell'arto su cui
  // appoggia (da sopra, di fianco): e' la maniglia che decide come la mano arriva sull'arto.
  const onSide = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(16);
    const id = 'hand.r.on.2';
    const it = ed.handles.items.get(id);
    if (!it) return { missing: [...ed.handles.items.keys()] };
    const before = ed.spec.keyframes[16].tori.hand.r.on[2].slice();
    const target = [it.mesh.position.x + 0.1, it.mesh.position.y, it.mesh.position.z];
    it.mesh.position.set(...target);
    ed.commitHandle(id, target);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { before, after: ed.spec.keyframes[16].tori.hand.r.on[2], on: ed.spec.keyframes[16].tori.hand.r.on };
  });
  check(!onSide.missing, 'dove la mano appoggia c\'e\' la maniglia del lato dell\'arto', (onSide.missing ?? []).join(', '));
  check(!onSide.missing && JSON.stringify(onSide.before) !== JSON.stringify(onSide.after)
    && onSide.on.length === 5, 'si corregge il lato su cui appoggia il palmo, senza perdere il resto dell\'appoggio',
    JSON.stringify(onSide.on));

  // 4b. le frecce scorrono i keyframe uno per uno, e scrivere in una casella non perde il fuoco
  await page.evaluate(() => window.__app.editor.selectKeyframe(5));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const nav = await page.evaluate(() => ({ kf: window.__app.editor.kf, pinned: window.__app.player.pinned }));
  check(nav.kf === 7 && nav.pinned, 'le frecce scorrono i keyframe uno per uno, fermandosi sul keyframe',
    `keyframe ${nav.kf}`);

  const keepFocus = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const input = document.querySelector('[data-editor-key="tori.yaw"]');
    input.focus();
    input.value = '12';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { key: document.activeElement?.dataset?.editorKey, yaw: ed.spec.keyframes[ed.kf].tori.yaw };
  });
  check(keepFocus.yaw === 12, 'una correzione scritta a mano nella casella entra nella spec', `yaw=${keepFocus.yaw}`);
  check(keepFocus.key === 'tori.yaw', 'dopo il ricalcolo il fuoco resta nella casella in cui si scriveva',
    String(keepFocus.key));

  // 4d. il palmo: l'editor dice di quanto quello ottenuto si discosta da quello chiesto. Senza questo
  // numero si trascina la maniglia del palmo, la mano non si gira, e non si capisce perche' (misurato:
  // fino a 84 gradi di scarto, perche' il palmo della spec e' una preferenza pesata con i limiti del
  // braccio, non un obbligo).
  const palm = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(9);
    ed.write('tori.hand.r.palm', [0, 0, -1]);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const hard = ed.diagnostics().filter((d) => d.text.startsWith('palmo tori.r'));
    ed.write('tori.hand.r.palm', [0, 1, 0]);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const easy = ed.diagnostics().filter((d) => d.text.startsWith('palmo tori.r'));
    return { hard: hard[0] ?? null, easy: easy[0] ?? null };
  });
  check(palm.hard?.level === 'warn', 'un palmo che il braccio non puo\' dare viene dichiarato',
    palm.hard?.text ?? 'nessuna riga sul palmo');
  check(palm.easy?.level === 'ok', 'un palmo che il braccio da\' viene confermato', palm.easy?.text ?? '');

  // 5. creazione e rimozione di uno step
  const added = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const n = ed.spec.keyframes.length;
    ed.selectKeyframe(9);
    ed.addKeyframe();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return {
      n, after: ed.spec.keyframes.length, key: ed.curKey, index: ed.kf,
      times: ed.spec.keyframes.map((k) => k.t),
      errors: ed.errors,
      compiled: ed.compiled.keyframes.every(Boolean),
    };
  });
  check(added.after === added.n + 1, 'si aggiunge uno step', `${added.n} -> ${added.after} keyframe`);
  check(added.key === 'nuovo-1' && added.index === 10, 'lo step nuovo e\' quello selezionato',
    `${added.key} in posizione ${added.index}`);
  check(added.times.every((t, i) => i === 0 || t > added.times[i - 1]), 'i tempi restano crescenti');
  check(added.compiled && added.errors.length === 0, 'con lo step nuovo l\'animazione resta valida',
    added.errors.join('; '));

  // 6. salvataggio su disco
  const saved = await page.evaluate(async () => {
    await window.__app.editor.save();
    return { saved: window.__app.editor.saved, msg: window.__app.editor.message };
  });
  check(saved.saved, 'il salvataggio risponde ok', saved.msg);
  check(existsSync(editsFile), 'il file delle correzioni esiste su disco');
  const onDisk = JSON.parse(readFileSync(editsFile, 'utf8'));
  check(onDisk.patch?.start?.tori?.hip === 0.78 && onDisk.insert?.length === 1,
    'il file contiene la correzione e lo step aggiunto',
    `patch: ${Object.keys(onDisk.patch).join(',')}; insert: ${onDisk.insert.map((k) => k.id).join(',')}`);

  // 7. ricarica: le correzioni salvate tornano su
  await page.reload();
  await ready();
  const reloaded = await page.evaluate(() => ({
    n: window.__app.editor.spec.keyframes.length,
    hip: window.__app.editor.spec.keyframes[0].tori.hip,
  }));
  check(reloaded.n === 28 && reloaded.hip === 0.78, 'ricaricando la pagina le correzioni sono ancora li\'',
    `${reloaded.n} keyframe, hip=${reloaded.hip}`);

  // 7b. il giro completo: "Compila" riscrive data/poses, cioe' quello che il viewer normale legge.
  // Senza questo passaggio la correzione resterebbe nell'editor e il viewer continuerebbe a mostrare
  // la versione vecchia: e' il punto in cui il lavoro diventa visibile.
  const built = await page.evaluate(async () => {
    await window.__app.editor.build();
    return { log: window.__app.editor.buildLog, msg: window.__app.editor.message };
  });
  const posesNow = JSON.parse(readFileSync(join(posesDir, `${ID}.json`), 'utf8'));
  check(/OK tachi\.katate-dori-ai-hanmi\.ikkyo/.test(built.log ?? ''), 'build:poses riscrive le pose',
    (built.msg ?? '').slice(0, 60));
  check(posesNow.keyframes.length === 28 && near(posesNow.keyframes[0].tori.joints.pelvis[1], 0.78, 0.02),
    'il file che legge il viewer contiene la correzione e lo step aggiunto',
    `${posesNow.keyframes.length} keyframe, bacino a ${posesNow.keyframes[0].tori.joints.pelvis[1]} m`);

  // 8. rimozione dello step aggiunto e annullamento
  const removed = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(10);
    const key = ed.curKey;
    ed.deleteKeyframe();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const after = ed.spec.keyframes.length;
    ed.undoLast();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { key, after, back: ed.spec.keyframes.length };
  });
  check(removed.key === 'nuovo-1' && removed.after === 27, 'si toglie uno step', `${removed.after} keyframe`);
  check(removed.back === 28, 'Annulla rimette lo step tolto', `${removed.back} keyframe`);

  // 9. azzeramento delle correzioni e salvataggio: il file sparisce
  const cleared = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.edits = { schemaVersion: 1, spec: ed.spec.id, patch: {}, insert: [], remove: [] };
    ed.recompile();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    await ed.save();
    return { n: ed.spec.keyframes.length, hip: ed.spec.keyframes[0].tori.hip, msg: ed.message };
  });
  check(cleared.n === 27 && cleared.hip !== 0.78, 'senza correzioni si torna alla spec generata',
    `${cleared.n} keyframe, hip=${cleared.hip}`);
  check(!existsSync(editsFile), 'il file delle correzioni viene tolto quando non c\'e\' piu\' niente dentro',
    cleared.msg);

  // 10. cambiare tecnica dal menu del viewer non butta via le correzioni non salvate: le salva.
  const switched = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(0);
    ed.write('tori.hip', 0.81);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const dirty = !ed.saved;
    const sel = document.querySelector('#selectors select[title="Tecnica / voce"]');
    const other = [...sel.options].find((o) => o.value.endsWith('.resistenza'));
    sel.value = other.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const until = Date.now() + 120000;
    while (Date.now() < until && (ed.entry?.key !== other.value || ed.pending)) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return { dirty, now: ed.entry?.key, keyframes: ed.spec?.keyframes.length };
  });
  check(switched.now?.endsWith('.resistenza'), 'dal menu si passa a un\'altra tecnica senza uscire dall\'editor',
    `${switched.now}, ${switched.keyframes} keyframe`);
  check(switched.dirty && existsSync(editsFile), 'le correzioni non salvate vengono salvate prima di cambiare tecnica');

  // 11. come ci si arriva: dal viewer normale, con il bottone, senza ricordarsi il parametro nell'URL.
  await page.goto(`${server.resolvedUrls.local[0]}?anim=${encodeURIComponent(ANIM)}&t=2.08`);
  await page.waitForFunction(() => !!window.__app?.player, null, { timeout: 60000 });
  const hasButton = await page.evaluate(() => !!document.querySelector('#options button:last-of-type'));
  await page.click('#options button:has-text("Editor pose")');
  await ready();
  const arrived = await page.evaluate(() => ({
    edit: new URLSearchParams(location.search).get('edit'),
    anim: new URLSearchParams(location.search).get('anim'),
    kf: window.__app.editor.kf,
    t: window.__app.editor.spec.keyframes[window.__app.editor.kf].t,
  }));
  check(hasButton && arrived.edit === '1', 'dal viewer si entra in editing con un bottone', JSON.stringify(arrived.anim));
  check(near(arrived.t, 2.08, 0.001), 'si entra sul keyframe che si stava guardando, non sul primo',
    `keyframe ${arrived.kf}, t=${arrived.t}`);

  if (shot) {
    await page.evaluate(() => { window.__app.editor.selectKeyframe(12); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot });
    console.log('screenshot:', shot);
  }
} finally {
  if (backup !== null) writeFileSync(editsFile, backup);
  else if (existsSync(editsFile)) rmSync(editsFile);
  for (const [f, text] of Object.entries(posesBefore)) writeFileSync(join(posesDir, f), text);
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} controlli falliti` : '\ntutti i controlli passati');
process.exit(failures ? 1 : 0);
