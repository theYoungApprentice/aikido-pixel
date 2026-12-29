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
// Elenco dei file presenti PRIMA in ogni cartella toccata: quelli creati durante la prova vanno via.
const dirs = [posesDir, join(here, '..', '..', 'data', 'poses', 'move'),
  join(here, '..', '..', 'data', 'authoring', 'combo'), join(here, '..', '..', 'data', 'authoring', 'move')];
const filesBefore = Object.fromEntries(dirs.map((d) => [d, existsSync(d) ? readdirSync(d) : []]));
let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  if (backup !== null) writeFileSync(editsFile, backup);
  else if (existsSync(editsFile)) rmSync(editsFile);
  for (const [f, text] of Object.entries(posesBefore)) writeFileSync(join(posesDir, f), text);
  // Le spec create durante la prova (la voce senza spec) non devono restare: si tolgono i file che
  // all'inizio non c'erano, in authoring e nelle pose compilate.
  for (const [dir, prima] of Object.entries(filesBefore)) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!prima.includes(f)) rmSync(join(dir, f));
    }
  }
}
// Anche se il processo muore per strada: leggendo l'output con `| head` la pipe si chiude, node prende
// EPIPE sulla prima stampa successiva e muore senza passare dal `finally`. E' successo, e ha lasciato
// in giro un file di correzioni e una tecnica ricompilata.
process.on('exit', restore);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGPIPE']) process.on(sig, () => { restore(); process.exit(1); });
process.on('uncaughtException', (e) => { console.error(e); restore(); process.exit(1); });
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

  // 1b. il pannello e' una FASCIA SOTTO la scena e la scheda della tecnica sta a LATO: la scena si
  // restringe invece di finire coperta, e i comandi del viewer restano cliccabili. Senza stage.resize()
  // il canvas resta grande quanto prima e copre quello che ha sotto.
  const layout = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const view = r('#view');
    const canvas = r('#view canvas');
    const ed = r('#editor');
    const info = r('#info');
    return {
      canvasInView: Math.round(canvas.width) <= Math.round(view.width) + 1
        && Math.round(canvas.height) <= Math.round(view.height) + 1,
      sottoLaScena: Math.round(view.bottom) <= Math.round(ed.top) + 1,
      fasciaLarga: Math.round(ed.width) >= Math.round(view.width),
      schedaALato: Math.round(info.left) >= Math.round(view.right) - 1
        && Math.round(info.top) < Math.round(view.bottom),
      schedaPiena: info.width > 60 && info.height > 40 && !!document.querySelector('#info h2'),
      // I passaggi stanno sotto la descrizione, nella stessa colonna: devono restare DENTRO la finestra,
      // altrimenti per cliccarli bisognerebbe prima scorrere via la descrizione.
      passaggiVisibili: (() => {
        const b = document.querySelector('#passaggi #chips button');
        if (!b) return false;
        const q = b.getBoundingClientRect();
        return q.top >= 0 && q.bottom <= window.innerHeight
          && document.elementFromPoint(q.x + 10, q.y + 8)?.closest('#chips') !== null;
      })(),
      primoChip: Math.round(document.querySelector('#passaggi #chips button')?.getBoundingClientRect().top ?? -1),
      transportVisible: document.elementFromPoint(r('#transport').x + 20, r('#transport').y + 20)?.closest('#transport') !== null,
    };
  });
  check(layout.canvasInView, 'il canvas sta dentro la sua colonna (la scena si restringe)');
  check(layout.sottoLaScena, 'il pannello e\' una fascia sotto la scena, non sopra');
  check(layout.fasciaLarga, 'la fascia prende tutta la larghezza, cosi\' i cursori stanno a colonne');
  check(layout.schedaALato, 'la scheda della tecnica sta a lato della scena');
  check(layout.schedaPiena, 'e in editing resta scritta, invece di sparire');
  check(layout.passaggiVisibili, 'i passaggi della tecnica restano cliccabili nella colonna',
    `primo passaggio a ${layout.primoChip} px dal bordo alto della finestra`);
  check(layout.transportVisible, 'i comandi del viewer restano raggiungibili sotto la scena');
  // 1b-bis. Una riga in meno: vista e inquadratura stanno con i selettori, gli interruttori con il
  // trasporto, e la riga delle opzioni non esiste piu'.
  const righe = await page.evaluate(() => ({
    opzioni: !!document.querySelector('#options'),
    vistaNeiSelettori: [...document.querySelectorAll('#selectors button')].map((b) => b.textContent),
    interruttoriNelTrasporto: [...document.querySelectorAll('#transport button')].map((b) => b.textContent),
  }));
  check(!righe.opzioni && righe.vistaNeiSelettori.includes('Vista 3/4') && righe.vistaNeiSelettori.includes('Zoom mani'),
    'i tasti di vista stanno sulla riga delle tecniche, e la riga delle opzioni non c\'e\' piu\'',
    righe.vistaNeiSelettori.join(' '));
  check(righe.interruttoriNelTrasporto.includes('Scheda'),
    'gli interruttori sono passati sulla riga del trasporto', righe.interruttoriNelTrasporto.join(' '));

  // 1b-bis. Il programma d'esame INTERO, dal 6o kyu al 4o dan: si sceglie il livello e si vede l'elenco
  // delle sue tecniche, senza passare gli attacchi a uno a uno. I conteggi non sono scritti a mano qui:
  // si confrontano con la tassonomia caricata nella pagina, cosi' il controllo non invecchia quando il
  // dojo cambia il programma — invecchiato, direbbe che e' tutto a posto guardando i numeri sbagliati.
  const programma = await page.evaluate(async () => {
    const cat = await import('/src/catalog.js');
    const sel = (id) => document.querySelector(`#selectors select[title="${id}"]`);
    const voci = (s) => [...s.options].map((o) => o.textContent);
    const scegli = (s, v) => { s.value = v; s.dispatchEvent(new Event('change')); };
    const out = { gradi: voci(sel('Grado')), perGrado: [], tassonomia: {} };
    out.tassonomia = {
      gradi: cat.grades.map((g) => g.id),
      combo: cat.combos.length,
      pratiche: cat.practices.length,
    };
    scegli(sel('Tipo'), 'combo');
    for (const g of cat.grades) {
      scegli(sel('Grado'), g.id);
      scegli(sel('Attacco'), ''); // "tutti gli attacchi"
      out.perGrado.push({
        grado: g.id,
        // Solo le voci vere: quando un grado non ha tecniche il menu porta un segnaposto senza valore.
        elencate: [...sel('Tecnica / voce').options].filter((o) => o.value).length,
        primaVoceAttacchi: sel('Attacco').options[0]?.textContent ?? '(nessuna opzione)',
      });
    }
    scegli(sel('Grado'), '');
    scegli(sel('Tipo'), 'practice');
    out.pratiche = {
      elencate: sel('Tecnica / voce').options.length,
      attese: cat.practices.length,
      esempio: sel('Tecnica / voce').options[0]?.textContent ?? '',
      attaccoNascosto: sel('Attacco').hidden,
    };
    // Una voce con le armi: si seleziona, mostra il contenuto, e l'editor NON si apre su di lei.
    const itemSel = sel('Tecnica / voce');
    const armi = [...itemSel.options].find((o) => o.value.includes('buki-waza'));
    if (armi) {
      itemSel.value = armi.value;
      itemSel.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 300));
      out.armi = {
        voce: armi.textContent,
        righeContenuto: document.querySelectorAll('#scheda ul li').length,
        diceCheNonSiAnima: /non ancora rappresentabile/.test(document.querySelector('#scheda').textContent),
        editorAperto: !!window.__app.editor?.spec || !!window.__app.editor?.missing,
      };
      out.armi.avviso = document.getElementById('notice').textContent;
    }
    // L'avviso di «niente animazione»: quante voci lo vedono, e che cosa dice. Era una riga sola che
    // rimandava a un «Task 8» inesistente, su quasi tutto il catalogo.
    out.avvisi = { senzaAnimazione: 0, totale: 0 };
    for (const e of [...cat.combos, ...cat.moves, ...cat.attackList, ...cat.practices]) {
      out.avvisi.totale += 1;
      if (!e.available) out.avvisi.senzaAnimazione += 1;
    }
    const mostra = (kind, filtro) => {
      scegli(sel('Tipo'), kind);
      scegli(sel('Grado'), '');
      if (kind === 'combo') scegli(sel('Attacco'), '');
      const o = [...sel('Tecnica / voce').options].find((x) => x.value && filtro(x.value));
      if (!o) return null;
      scegli(sel('Tecnica / voce'), o.value);
      return { voce: o.value, avviso: document.getElementById('notice').textContent };
    };
    out.avvisi.tecnica = mostra('combo', (v) => !cat.animations.has(v));
    out.avvisi.attacco = mostra('attack', () => true);
    return out;
  });
  check(programma.gradi.length === programma.tassonomia.gradi.length + 1 && programma.gradi[0].includes('Tutti'),
    'il selettore ha tutti i gradi del programma piu\' la voce «tutti»',
    `${programma.gradi.length} voci: ${programma.gradi.join(', ')}`);
  // Invariante, non un numero scritto a mano: ogni combinazione del programma sta in un grado e in uno
  // solo (verificato: la somma fa il totale), quindi sommando quelle elencate grado per grado si deve
  // ritrovare tutto il programma. Un grado mancante dal menu, o un filtro che perde voci, lo rompe.
  const somma = programma.perGrado.reduce((n, r) => n + r.elencate, 0);
  check(somma === programma.tassonomia.combo && somma > 0,
    'scegliendo un livello si vede l\'elenco di TUTTE le sue tecniche, non quelle di un attacco alla volta',
    `${somma} su ${programma.tassonomia.combo} — ${programma.perGrado.map((r) => `${r.grado}:${r.elencate}`).join(' ')}`);
  check(programma.perGrado.every((r) => r.primaVoceAttacchi.includes('tutti gli attacchi')),
    'e l\'elenco degli attacchi comincia con «tutti»',
    programma.perGrado.map((r) => `${r.grado} "${r.primaVoceAttacchi}"`).join(' | '));
  check(programma.pratiche.elencate === programma.pratiche.attese && programma.pratiche.attese > 0,
    'armi, pratica libera e tanto-dori sono voci in elenco',
    `${programma.pratiche.elencate} voci, es. "${programma.pratiche.esempio}"`);
  check(programma.armi?.righeContenuto > 0 && programma.armi?.diceCheNonSiAnima,
    'una voce con le armi mostra il contenuto del programma e dice che non si anima ancora',
    `${programma.armi?.voce}: ${programma.armi?.righeContenuto} righe`);
  check(programma.armi?.editorAperto === false,
    'e l\'editor non si apre su di lei (non e\' un tipo di spec, lo direbbe il server a cose fatte)');
  // L'avviso di «niente animazione»: con il programma intero lo vedono quasi tutte le voci, quindi quello
  // che dice conta. Rimandava a un «Task 8» che non esiste in nessun documento del progetto.
  const avvisi = [programma.avvisi?.tecnica?.avviso, programma.avvisi?.attacco?.avviso, programma.armi?.avviso];
  check(avvisi.every((a) => a !== undefined && !/Task/i.test(a)),
    'l\'avviso di «niente animazione» non rimanda a un «Task» inventato',
    `${programma.avvisi?.senzaAnimazione} voci su ${programma.avvisi?.totale} lo vedono`);
  check(/programma d.esame/.test(programma.avvisi?.tecnica?.avviso ?? '') && /editor/.test(programma.avvisi?.tecnica?.avviso ?? ''),
    'su una tecnica non ancora costruita dice da dove viene la voce e che si puo\' crearla',
    `${programma.avvisi?.tecnica?.voce}: "${programma.avvisi?.tecnica?.avviso}"`);
  check(/non si anima da solo/.test(programma.avvisi?.attacco?.avviso ?? ''),
    'e su un attacco dice che e\' una parte delle tecniche, non un movimento a se\'',
    `${programma.avvisi?.attacco?.voce}: "${programma.avvisi?.attacco?.avviso}"`);
  check((programma.armi?.avviso ?? 'x') === '',
    'su una voce con le armi l\'avviso tace: lo dice gia\' la scheda, col testo del programma',
    `"${programma.armi?.avviso}"`);

  // Si rimette la tecnica di prova: i controlli che seguono lavorano sull'editor aperto sull'ikkyo, e
  // questo blocco lo ha portato su una voce con le armi, che un editor non ce l'ha.
  await page.evaluate((anim) => {
    const sel = (t) => document.querySelector(`#selectors select[title="${t}"]`);
    const scegli = (s, v) => { s.value = v; s.dispatchEvent(new Event('change')); };
    scegli(sel('Tipo'), 'combo');
    scegli(sel('Grado'), '');
    scegli(sel('Attacco'), 'tachi.katate-dori-ai-hanmi');
    const item = sel('Tecnica / voce');
    item.value = `combo/${anim.split('/')[1]}`;
    item.dispatchEvent(new Event('change'));
  }, ANIM);
  await ready();

  // 1b-ter. I comandi dell'editor sono una fascia orizzontale sopra i campi, non una colonna accanto.
  // Salva, Compila, Annulla e Verifica stanno sulla riga del titolo, cosi' quello che resta ci sta in
  // una riga sola: e' tutto spazio che va alla scena.
  const comandi = await page.evaluate(() => {
    const c = document.querySelector('#editor .ed-comandi');
    const head = document.querySelector('#editor .ed-head');
    const corpo = document.querySelector('#editor .ed-corpo');
    const r = c.getBoundingClientRect();
    const testi = [...c.querySelectorAll('button')].map((b) => b.textContent);
    const gruppo = c.querySelector('.ed-gruppo')?.getBoundingClientRect().height ?? 0;
    return {
      larga: Math.round(r.width) >= Math.round(corpo.getBoundingClientRect().width) - 1,
      sopra: Math.round(r.bottom) <= Math.round(corpo.getBoundingClientRect().top) + 1,
      alta: Math.round(r.height),
      gruppo: Math.round(gruppo),
      testi,
      testata: [...head.querySelectorAll('button')].map((b) => b.textContent),
      attori: testi.includes('tori') && testi.includes('uke'),
      // Il primo titolo del corpo non deve avere la riga di separazione: sopra c'e' gia' quella della fascia.
      titoloSenzaRiga: getComputedStyle(corpo.querySelector('.ed-title')).borderTopWidth === '0px',
    };
  });
  check(comandi.larga && comandi.sopra, 'i comandi sono una fascia orizzontale sopra i campi',
    `alta ${comandi.alta} px`);
  check(comandi.testata.includes('Salva') && comandi.testata.includes('Compila')
    && comandi.testata.includes('Annulla') && comandi.testata.includes('Verifica regole'),
    'Salva, Compila, Annulla e Verifica stanno sulla riga del titolo', comandi.testata.join(' '));
  check(comandi.alta <= comandi.gruppo + 14, 'e quello che resta sta su una riga sola, senza maniglia scelta',
    `fascia ${comandi.alta} px, un gruppo ${comandi.gruppo} px`);
  check(comandi.attori, 'fino alla scelta dell\'attore', comandi.testi.join(' '));
  check(comandi.titoloSenzaRiga, 'il primo titolo dei campi non ha una seconda riga di separazione');

  // 1c. l'altezza della fascia si cambia trascinandone il bordo, e resta quella scelta.
  const grip = await page.evaluate(() => {
    const r = document.querySelector('#editor .ed-grip').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const primaAlt = await page.evaluate(() => ({
    ed: document.querySelector('#editor').getBoundingClientRect().height,
    view: document.querySelector('#view').getBoundingClientRect().height,
  }));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x, grip.y - 90, { steps: 8 });
  await page.mouse.up();
  const dopoAlt = await page.evaluate(() => ({
    ed: document.querySelector('#editor').getBoundingClientRect().height,
    view: document.querySelector('#view').getBoundingClientRect().height,
    canvas: document.querySelector('#view canvas').getBoundingClientRect().height,
    salvata: Number(localStorage.getItem('aikido.editorAltezza')),
  }));
  check(dopoAlt.ed >= primaAlt.ed + 60, 'trascinando il bordo la fascia dell\'editor si alza',
    `da ${Math.round(primaAlt.ed)} a ${Math.round(dopoAlt.ed)} px`);
  check(dopoAlt.view <= primaAlt.view - 60, 'e la scena si restringe di altrettanto',
    `da ${Math.round(primaAlt.view)} a ${Math.round(dopoAlt.view)} px`);
  check(Math.round(dopoAlt.canvas) <= Math.round(dopoAlt.view) + 1,
    'il canvas segue la misura nuova senza coprire i comandi', `canvas ${Math.round(dopoAlt.canvas)} px`);
  check(dopoAlt.salvata === Math.round(dopoAlt.ed), 'l\'altezza scelta resta scritta nel browser',
    `${dopoAlt.salvata} px`);

  // 1d. tutto quello che occupa spazio si puo' ripiegare, e resta ripiegato: la fascia dell'editor sulla
  // sola testata, la colonna della scheda per intero, la sola descrizione tenendo i passaggi. Senza, per
  // guardare la scena intera bisognerebbe uscire dall'editor, cioe' ricaricare e ricompilare 27 pose.
  const ripiega = await page.evaluate(async () => {
    const h = () => document.querySelector('#view').getBoundingClientRect().height;
    const w = () => document.querySelector('#view').getBoundingClientRect().width;
    const ed = document.querySelector('#editor');
    const prima = { alta: h(), larga: w() };
    window.__app.editor.piega(true);
    await new Promise((r) => setTimeout(r, 60));
    const piegato = {
      scena: h(),
      fascia: ed.getBoundingClientRect().height,
      testata: !!ed.querySelector('.ed-head strong'),
      corpo: ed.querySelector('.ed-corpo').getBoundingClientRect().height,
      salvato: localStorage.getItem('aikido.editorChiuso'),
    };
    window.__app.editor.piega(false);
    await new Promise((r) => setTimeout(r, 60));
    const riaperto = h();
    // La colonna della scheda, dal bottone del viewer.
    const bottone = [...document.querySelectorAll('#transport button')].find((b) => b.textContent === 'Scheda');
    bottone.click();
    await new Promise((r) => setTimeout(r, 60));
    const senzaScheda = { larga: w(), scheda: document.querySelector('#info').getBoundingClientRect().width };
    bottone.click();
    await new Promise((r) => setTimeout(r, 60));
    // La sola descrizione: il titolo la ripiega e i passaggi restano.
    document.querySelector('#info h2').click();
    const soloPassaggi = {
      titolo: !!document.querySelector('#info h2'),
      testo: document.querySelector('#scheda p')?.getBoundingClientRect().height ?? 0,
      passaggi: document.querySelector('#passaggi #chips button')?.getBoundingClientRect().height ?? 0,
    };
    document.querySelector('#info h2').click();
    return { prima, piegato, riaperto, senzaScheda, soloPassaggi, larga: w() };
  });
  check(ripiega.piegato.scena >= ripiega.prima.alta + 100 && ripiega.piegato.corpo === 0,
    'ripiegando la fascia l\'altezza torna alla scena, e resta la testata',
    `scena da ${Math.round(ripiega.prima.alta)} a ${Math.round(ripiega.piegato.scena)} px, fascia ${Math.round(ripiega.piegato.fascia)} px`);
  check(ripiega.piegato.testata && ripiega.piegato.salvato === '1',
    'la testata resta leggibile e lo stato ripiegato e\' ricordato');
  check(Math.round(ripiega.riaperto) === Math.round(ripiega.prima.alta),
    'riaprendola la scena torna com\'era', `${Math.round(ripiega.riaperto)} px`);
  check(ripiega.senzaScheda.scheda === 0 && ripiega.senzaScheda.larga > ripiega.prima.larga + 100,
    'chiudendo la scheda la larghezza va alla scena',
    `scena da ${Math.round(ripiega.prima.larga)} a ${Math.round(ripiega.senzaScheda.larga)} px`);
  check(Math.round(ripiega.larga) === Math.round(ripiega.prima.larga), 'e riaprendola torna com\'era',
    `${Math.round(ripiega.larga)} px`);
  check(ripiega.soloPassaggi.titolo && ripiega.soloPassaggi.testo === 0 && ripiega.soloPassaggi.passaggi > 0,
    'il titolo ripiega la sola descrizione: i passaggi restano',
    `testo ${ripiega.soloPassaggi.testo} px, primo passaggio ${Math.round(ripiega.soloPassaggi.passaggi)} px`);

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

  // 3b. azzerare un campo CANCELLA la correzione invece di riscrivere lo stesso numero: un campo che
  // eredita da una posa base deve tornare a ereditare, non restare staccato con il valore di oggi.
  const ripulito = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const f = { path: 'hip', label: 'altezza bacino', step: 0.01, meas: 'hipY' };
    ed.resetComponent(f, 0);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return {
      patch: JSON.parse(JSON.stringify(ed.edits.patch)),
      hip: ed.spec.keyframes[0].tori.hip,
    };
  });
  check(ripulito.patch.start === undefined, 'azzerando l\'unico campo corretto la patch del keyframe sparisce',
    JSON.stringify(ripulito.patch));
  check(ripulito.hip === 0.86, 'e il valore torna a quello della spec generata', `hip=${ripulito.hip}`);

  // 3c. pose base richiamate per nome (src/rig/stance.js). Due cose vanno provate qui e non nei test
  // unitari: che il menu ci sia, e soprattutto che mettere e togliere il riferimento su una tecnica gia'
  // fatta NON cambi di un millimetro quello che si vede. Un riferimento che sposta il corpo mentre lo si
  // dichiara sarebbe inutilizzabile sulle tecniche esistenti, che e' il caso che conta.
  const posaUI = await page.evaluate(() => {
    const sel = document.querySelector('#editor select[data-editor-key="posa"]');
    return {
      c: !!sel,
      voci: sel ? [...sel.options].map((o) => o.value) : [],
      sceltaOra: sel?.value ?? null,
      bottone: !!document.querySelector('#editor .ed-posa button'),
    };
  });
  check(posaUI.c && posaUI.voci.includes('guardia-migi') && posaUI.voci.includes('guardia-hidari'),
    'il pannello ha il menu della posa base con le due guardie', posaUI.voci.join(', '));
  check(posaUI.sceltaOra === 'guardia-migi' && posaUI.bottone,
    'il keyframe 0 dell\'ikkyo eredita dalla guardia canonica: il generatore la richiama per nome',
    `scelta "${posaUI.sceltaOra}"`);

  // Giro completo su un keyframe GENERATO: togliere il riferimento, rimetterlo, riagganciare i campi.
  // Nessuno dei tre passi deve muovere il corpo di un millimetro. E' l'invariante che rende il
  // meccanismo usabile su una tecnica gia' fatta: dichiarare da dove viene una posa non e' cambiarla.
  const posaGiro = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const attesa = async () => { while (ed.pending) await new Promise((r) => setTimeout(r, 50)); };
    const giunti = () => JSON.stringify(['rAnkle', 'rWrist', 'lWrist', 'rElbow']
      .map((g) => window.__app.tori.jointPosition(g).toArray().map((n) => n.toFixed(4))));
    const campi = () => Object.keys(ed.rawKeyframe.tori).sort().join(',');
    const prima = { giunti: giunti(), campi: campi(), posa: ed.posaBase, eredita: ed.ereditato('hip') };
    ed.setPosaBase(null);
    await attesa();
    const senza = { giunti: giunti(), campi: campi(), posa: ed.posaBase };
    ed.setPosaBase('guardia-migi');
    await attesa();
    const rimesso = { giunti: giunti(), posa: ed.posaBase };
    ed.agganciaCampi();
    await attesa();
    const riagganciato = { giunti: giunti(), campi: campi(), eredita: ed.ereditato('hip') };
    return { prima, senza, rimesso, riagganciato };
  });
  check(posaGiro.prima.campi === 'posa,root,yaw' && posaGiro.prima.eredita === 'guardia-migi',
    'nella spec generata quel keyframe porta solo il riferimento piu\' root e yaw',
    `campi: ${posaGiro.prima.campi}`);
  check(posaGiro.senza.posa === null && posaGiro.senza.giunti === posaGiro.prima.giunti,
    'togliendo il riferimento la posa non si muove: i campi che ne venivano vengono scritti nel keyframe',
    `${posaGiro.prima.campi} -> ${posaGiro.senza.campi}`);
  check(posaGiro.rimesso.posa === 'guardia-migi' && posaGiro.rimesso.giunti === posaGiro.prima.giunti,
    'rimettendolo la posa non si muove ancora (i campi scritti vincono, e valgono quanto la posa base)');
  check(posaGiro.riagganciato.campi === 'posa,root,yaw'
    && posaGiro.riagganciato.eredita === 'guardia-migi'
    && posaGiro.riagganciato.giunti === posaGiro.prima.giunti,
    'e «aggancia i campi uguali» chiude il giro: si torna a ereditare, sempre senza muovere il corpo',
    `campi: ${posaGiro.riagganciato.campi}`);

  // 3d. qui invece il riferimento SERVE: un keyframe aggiunto a mano sta per intero nelle correzioni,
  // quindi i suoi campi si possono togliere e farli venire dalla guardia. Si prova il giro completo:
  // posa base -> il corpo e' in guardia -> un cursore stacca UN campo solo -> il doppio clic lo riaggancia.
  const eredita = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const attesa = async () => { while (ed.pending) await new Promise((r) => setTimeout(r, 50)); };
    ed.selectKeyframe(0);
    await attesa();
    ed.addKeyframe();
    await attesa();
    const campi = () => Object.keys(ed.rawKeyframe.tori).sort().join(',');
    const scritti = campi();
    // Mettere la guardia per riferimento: i campi che la copia dell'ikkyo si portava dietro se ne vanno,
    // perche' questo keyframe sta nelle correzioni e li' si possono cancellare.
    ed.replaceActorPose('tori', { posa: 'guardia-migi', root: ed.keyframe.tori.root, yaw: ed.keyframe.tori.yaw });
    await attesa();
    const inGuardia = {
      campi: campi(),
      hip: ed.keyframe.tori.hip,
      pelvi: window.__app.tori.jointPosition('pelvis').y,
      eredita: ed.ereditato('hip'),
    };
    // Un campo scritto con lo stesso valore della posa base: «aggancia i campi uguali» deve toglierlo.
    ed.writeActor('hip', 0.86);
    await attesa();
    const ripetuto = campi();
    ed.agganciaCampi();
    await attesa();
    const agganciato = campi();
    // Ora si stacca un campo solo.
    ed.writeActor('hip', 0.7);
    await attesa();
    const staccato = {
      hip: ed.rawKeyframe.tori.hip,
      feetAncoraEreditato: ed.ereditato('feet.r'),
      pelvi: window.__app.tori.jointPosition('pelvis').y,
    };
    ed.resetComponent({ path: 'hip', label: 'altezza bacino', step: 0.01, meas: 'hipY' }, 0);
    await attesa();
    return {
      scritti,
      inGuardia,
      ripetuto,
      agganciato,
      staccato,
      riagganciato: { scritto: ed.rawKeyframe.tori.hip, eredita: ed.ereditato('hip'), vale: ed.keyframe.tori.hip },
    };
  });
  check(eredita.inGuardia.campi === 'posa,root,yaw',
    'sostituendo con un riferimento, il keyframe tiene solo quello piu\' root e yaw: il resto viene dalla guardia',
    `da "${eredita.scritti}" a "${eredita.inGuardia.campi}"`);
  check(eredita.inGuardia.hip === 0.86 && eredita.inGuardia.eredita === 'guardia-migi'
    && near(eredita.inGuardia.pelvi, 0.86, 0.02),
    'e il corpo nella scena e\' davvero in guardia, non quello di prima con un riferimento appiccicato',
    `hip=${eredita.inGuardia.hip}, bacino a ${eredita.inGuardia.pelvi.toFixed(3)} m`);
  check(eredita.ripetuto.includes('hip') && eredita.agganciato === 'posa,root,yaw',
    '«aggancia i campi uguali» toglie i campi che ripetono la posa base',
    `da "${eredita.ripetuto}" a "${eredita.agganciato}"`);
  check(eredita.staccato.hip === 0.7 && eredita.staccato.feetAncoraEreditato === 'guardia-migi'
    && near(eredita.staccato.pelvi, 0.7, 0.02),
    'muovendo un cursore si stacca SOLO quel campo: gli altri continuano a seguire la guardia',
    `hip scritto=${eredita.staccato.hip}, feet.r eredita da ${eredita.staccato.feetAncoraEreditato}`);
  check(eredita.riagganciato.scritto === undefined && eredita.riagganciato.eredita === 'guardia-migi'
    && eredita.riagganciato.vale === 0.86,
    'e il doppio clic lo riaggancia: il campo sparisce dalle correzioni e torna a venire dalla posa base',
    `scritto=${eredita.riagganciato.scritto}, vale ${eredita.riagganciato.vale}`);

  await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.deleteKeyframe();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.selectKeyframe(0);
    ed.write('tori.hip', 0.78); // i controlli che seguono partono da qui
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
  });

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

  // 3b. il tasto della maniglia sta nella riga del campo che governa, non in un elenco a parte: quella
  // del bacino scrive `root` e `hip`, e sta accanto al primo dei due.
  const manigliaInRiga = await page.evaluate(() => {
    const riga = document.querySelector('[data-path="tori.root"]');
    const b = riga?.querySelector('.ed-maniglia');
    if (!b) return { c: false };
    window.__app.editor.selectHandle(null);
    b.click();
    return {
      c: true,
      scelta: window.__app.editor.selectedHandle,
      titolo: b.title.split('\n')[0],
      // Nessun elenco generale: restano solo le maniglie senza campo in questo keyframe.
      elenco: document.querySelectorAll('#editor .ed-handles button').length,
    };
  });
  check(manigliaInRiga.c && manigliaInRiga.scelta === 'pelvis',
    'il tasto della maniglia e\' nella riga del suo campo e la seleziona',
    `${manigliaInRiga.titolo} -> ${manigliaInRiga.scelta}`);

  // 3c-bis. Il gi si sceglie dal viewer, e la ricolorazione deve dare lo stesso risultato del
  // caricamento: e' la strada in cui i riferimenti geometrici erano gia' stati letti a corpo in posa.
  // Il controllo della scollatura qui sotto gira DOPO questo scambio, quindi lo mette alla prova.
  const sceltaGi = await page.evaluate(() => {
    const sel = document.querySelector('#transport select[title="Gi di tori"]');
    if (!sel) return { c: false };
    const prima = window.__app.tori.colori.gi;
    const chiave = () => {
      const col = window.__app.tori.mesh.geometry.attributes.color;
      const q = new Map();
      for (let i = 0; i < col.count; i++) {
        const k = `${col.getX(i)},${col.getY(i)},${col.getZ(i)}`;
        q.set(k, (q.get(k) ?? 0) + 1);
      }
      return [...q.entries()].sort((a, b) => b[1] - a[1])[1][0]; // 0 = pelle, 1 = gi
    };
    const giPrima = chiave();
    sel.value = 'bianco';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const dopo = window.__app.tori.colori.gi;
    const giDopo = chiave();
    sel.value = 'blu';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { c: true, prima, dopo, tornato: window.__app.tori.colori.gi, cambiato: giPrima !== giDopo };
  });
  check(sceltaGi.c && sceltaGi.prima !== sceltaGi.dopo && sceltaGi.cambiato
    && sceltaGi.tornato === sceltaGi.prima,
    'il gi si sceglie dal menu del viewer, e i vertici cambiano davvero colore',
    `${sceltaGi.prima} -> ${sceltaGi.dopo} -> ${sceltaGi.tornato}`);

  // 3c. Il gi e' vernice: la scollatura e' la V color pelle che i lembi del giaccone lasciano aperta sul
  // PETTO, e il davanti del corpo si ricava dal rig (caviglia -> punta del piede). Se i corpi venissero
  // riesportati girati, la V finirebbe sulla schiena senza che niente lo dica: qui si contano i vertici
  // di pelle che stanno sulle ossa del torace — pelle li' puo' esserci solo per la scollatura — e si
  // guarda da che parte stanno.
  const scollatura = await page.evaluate(() => {
    const out = {};
    for (const nome of ['tori', 'uke']) {
      const A = window.__app[nome];
      const geo = A.mesh.geometry;
      const col = geo.attributes.color;
      const pos = geo.attributes.position;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const names = A.mesh.skeleton.bones.map((b) => b.name);
      const osso = (i) => {
        let best = 0;
        let bw = -1;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w > bw) { bw = w; best = si.getComponent(i, k); }
        }
        return names[best];
      };
      const chiave = (i) => `${col.getX(i)},${col.getY(i)},${col.getZ(i)}`;
      // Il colore della pelle si prende da un vertice che e' pelle per forza: la testa.
      let pelle = null;
      for (let i = 0; i < col.count && pelle === null; i++) if (osso(i) === 'head') pelle = chiave(i);
      // Riferimenti della posa di RIPOSO, gli stessi di _colorize: i vertici sono in coordinate locali e
      // le ossa, a questo punto, si sono gia' mosse in posa.
      const avanti = A.rest.lToe.clone().sub(A.rest.lAnkle).setY(0).normalize();
      const petto = A.rest.spine.clone();
      const p = petto.clone();
      let n = 0;
      let davanti = 0;
      for (let i = 0; i < col.count; i++) {
        if (chiave(i) !== pelle || !/^(spine_0[23]|clavicle_)/.test(osso(i))) continue;
        p.fromBufferAttribute(pos, i);
        n++;
        if (p.clone().sub(petto).dot(avanti) > 0) davanti++;
      }
      out[nome] = { n, davanti };
    }
    return out;
  });
  for (const [nome, r] of Object.entries(scollatura)) {
    // La soglia e' bassa apposta: qui si verifica CHE la V ci sia e da che parte stia, non quanto sia
    // lunga — quella e' una scelta estetica che si cambia (ed e' gia' cambiata due volte).
    check(r.n > 20 && r.davanti === r.n,
      `la scollatura del gi di ${nome} e' dipinta sul petto, non sulla schiena`,
      `${r.n} vertici di pelle sul torace, ${r.davanti} davanti`);
  }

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
    // Dopo la ricompilazione il pannello e' stato ricostruito: `input` e' un nodo morto, e leggere da
    // quello darebbe il valore di prima della correzione. Si ricerca quello vivo.
    const vivo = document.querySelector('[data-editor-key="tori.yaw"]');
    return {
      key: document.activeElement?.dataset?.editorKey,
      yaw: ed.spec.keyframes[ed.kf].tori.yaw,
      tipo: vivo?.type,
      min: Number(vivo?.min),
      max: Number(vivo?.max),
      step: Number(vivo?.step),
      mostrato: vivo?.parentElement?.querySelector('.ed-num')?.textContent,
    };
  });
  check(keepFocus.yaw === 12, 'una correzione scritta a mano nel cursore entra nella spec', `yaw=${keepFocus.yaw}`);
  check(keepFocus.key === 'tori.yaw', 'dopo il ricalcolo il fuoco resta nel cursore su cui si stava',
    String(keepFocus.key));
  // I campi sono cursori, non caselle da digitare: la corsa deve contenere il valore, altrimenti il
  // cursore lo taglierebbe in silenzio, che e' il modo peggiore di perdere una correzione.
  check(keepFocus.tipo === 'range' && keepFocus.min <= 12 && keepFocus.max >= 12,
    'i campi numerici sono cursori, con una corsa che contiene il valore scritto',
    `${keepFocus.tipo} da ${keepFocus.min} a ${keepFocus.max}, passo ${keepFocus.step}`);
  check(keepFocus.mostrato === '12', 'accanto al cursore c\'e\' il valore vero della spec',
    String(keepFocus.mostrato));

  // 4b-bis. Doppio clic sul cursore = torna a com'era nella spec generata. Si fa col mouse VERO e con
  // 220 ms fra i due clic, cioe' alla velocita' di una mano: il primo clic scrive, la scrittura ridisegna
  // il pannello e il cursore diventa un altro nodo, quindi un editor che si fidasse dell'evento
  // `dblclick` qui fallirebbe — e passerebbe lo stesso se i due clic fossero attaccati, come li manda
  // `page.dblclick`. Si verifica anche che un solo «Annulla» riporti al valore di partenza e non a quello
  // toccato per sbaglio dal primo clic.
  const prima = await page.evaluate(() => {
    const ed = window.__app.editor;
    return { generato: ed.generatedKeyframe()?.tori?.yaw ?? 0, corrente: ed.spec.keyframes[ed.kf].tori.yaw };
  });
  const dove = await page.evaluate(() => {
    const r = document.querySelector('[data-editor-key="tori.yaw"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(dove.x, dove.y);
  await new Promise((r) => setTimeout(r, 220));
  await page.mouse.click(dove.x, dove.y);
  await page.waitForFunction(() => !window.__app.editor.pending, null, { timeout: 120000 });
  const azzerato = await page.evaluate(() => ({
    yaw: window.__app.editor.spec.keyframes[window.__app.editor.kf].tori.yaw,
    mostrato: document.querySelector('[data-editor-key="tori.yaw"]')
      ?.parentElement?.querySelector('.ed-num')?.textContent,
  }));
  check(azzerato.yaw === prima.generato,
    'doppio clic sul cursore: il parametro torna a com\'era nella spec generata',
    `da ${prima.corrente} a ${azzerato.yaw} (generato ${prima.generato})`);
  check(azzerato.mostrato === String(prima.generato), 'e il numero accanto segue l\'azzeramento',
    String(azzerato.mostrato));
  const dopoAnnulla = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.undoLast();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return ed.spec.keyframes[ed.kf].tori.yaw;
  });
  check(dopoAnnulla === prima.corrente,
    'un solo «Annulla» dopo il doppio clic rimette il valore di prima, non quello toccato dal primo clic',
    `yaw=${dopoAnnulla}, atteso ${prima.corrente}`);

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

  // 4e. portare avanti una correzione: sistemo il piede al keyframe 0 e lo voglio uguale all'1, per poi
  // modificarlo da li'. Quello che NON deve viaggiare e' il tempo e l'etichetta del keyframe successivo.
  const copy = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(0);
    const foot = [0.2, -0.3, 0, 20];
    ed.write('tori.feet.l', foot);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const next = ed.spec.keyframes[1];
    const prima = { piede: [...next.tori.feet.l], t: next.t, label: next.label };
    const mostrati = ed.editedPaths();
    ed.copyToNext();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const dopo = ed.spec.keyframes[1];
    const caviglia = window.__app.tori.jointPosition('lAnkle');
    ed.undoLast();
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return {
      mostrati, prima, chiesto: foot,
      dopo: { piede: [...dopo.tori.feet.l], t: dopo.t, label: dopo.label },
      kf: ed.kf,
      caviglia: [caviglia.x, caviglia.z],
      dopoAnnulla: [...ed.spec.keyframes[1].tori.feet.l],
      kf0: [...ed.spec.keyframes[0].tori.feet.l],
    };
  });
  check(copy.mostrati.includes('tori.feet.l'), 'il bottone dichiara che cosa porta avanti',
    copy.mostrati.join(', '));
  check(JSON.stringify(copy.dopo.piede) === JSON.stringify(copy.chiesto)
    && JSON.stringify(copy.prima.piede) !== JSON.stringify(copy.chiesto),
    'la correzione finisce uguale nel keyframe successivo',
    `da ${JSON.stringify(copy.prima.piede)} a ${JSON.stringify(copy.dopo.piede)}`);
  check(copy.dopo.t === copy.prima.t && copy.dopo.label === copy.prima.label,
    'tempo ed etichetta del keyframe successivo NON vengono sovrascritti', `t=${copy.dopo.t}`);
  check(copy.kf === 1, 'ci si sposta sul keyframe appena corretto, per continuare da li\'', `keyframe ${copy.kf}`);
  check(near(copy.caviglia[0], 0.2, 0.03) && near(copy.caviglia[1], -0.3, 0.03),
    'nella scena la caviglia e\' dove dice il piede copiato',
    `(${copy.caviglia.map((v) => v.toFixed(3)).join(', ')})`);
  check(JSON.stringify(copy.dopoAnnulla) === JSON.stringify(copy.prima.piede)
    && JSON.stringify(copy.kf0) === JSON.stringify(copy.chiesto),
    'Annulla disfa la copia in un colpo solo, lasciando la correzione originale',
    `kf1 ${JSON.stringify(copy.dopoAnnulla)}, kf0 ${JSON.stringify(copy.kf0)}`);
  await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(0);
    ed.undoLast(); // via anche la correzione del piede: i controlli dopo parlano di altro
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
  });

  // 4f. la copia della SOLA maniglia selezionata: con piu' correzioni nel keyframe, deve viaggiare
  // soltanto la gamba scelta e non il resto.
  const copyOne = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.selectKeyframe(0);
    ed.write('tori.feet.r', [0.1, -0.25, 0, -10]);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.write('tori.hip', 0.83);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.handles.select('feet.r');
    ed.selectHandle('feet.r');
    const paths = ed.handlePaths('feet.r');
    const hipPrima = ed.spec.keyframes[1].tori.hip;
    ed.copyToNext(paths);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const next = ed.spec.keyframes[1];
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { paths, piede: [...next.tori.feet.r], hipPrima, hipDopo: next.tori.hip, pulito: ed.editedPaths() };
  });
  check(copyOne.paths.join(',') === 'tori.feet.r', 'la maniglia sa quali campi governa', copyOne.paths.join(', '));
  check(JSON.stringify(copyOne.piede) === JSON.stringify([0.1, -0.25, 0, -10]),
    'la copia della sola maniglia porta avanti quel campo', JSON.stringify(copyOne.piede));
  check(copyOne.hipDopo === copyOne.hipPrima,
    'e NON si porta dietro le altre correzioni del keyframe', `altezza bacino del successivo ancora ${copyOne.hipDopo}`);

  // 4g. le maniglie ci sono SEMPRE, anche dove la spec non ha ancora quel campo: prima comparivano solo
  // dove il campo era gia' scritto, quindi cambiavano da un keyframe all'altro e bisognava crearle a
  // mano. Qui si controlla un keyframe dove il braccio pende rilassato e uno dove la mano appoggia.
  const sempre = await page.evaluate(async () => {
    const ed = window.__app.editor;
    const atteso = ['pelvis', 'feet.r', 'feet.l', 'hands.r', 'hands.l', 'elbow.r', 'elbow.l'];
    const out = {};
    for (const [kf, attore] of [[18, 'uke'], [16, 'tori'], [0, 'tori']]) {
      ed.actor = attore;
      ed.selectKeyframe(kf);
      const ids = [...ed.handles.items.keys()];
      out[`${attore}@${kf}`] = { mancanti: atteso.filter((a) => !ids.includes(a)), ids };
    }
    // Trascinare una maniglia che la spec non aveva: deve crearsi, non sparire. Al keyframe 18 tori non
    // ha nessun bersaglio per i polsi (le braccia pendono: la chiave `hands` non c'e' proprio).
    ed.actor = 'tori';
    ed.selectKeyframe(18);
    const primaInSpec = ed.spec.keyframes[18].tori.hands?.l ?? null;
    const m = ed.handles.items.get('hands.l').mesh;
    const target = [m.position.x, m.position.y + 0.05, m.position.z];
    ed.commitHandle('hands.l', target);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const dopo = ed.spec.keyframes[18].tori.hands.l;
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.actor = 'tori';
    return { ...out, primaInSpec, dopo, target };
  });
  for (const [dove, v] of Object.entries(sempre)) {
    if (!dove.includes('@')) continue;
    check(v.mancanti.length === 0, `le maniglie di base ci sono tutte (${dove})`,
      v.mancanti.length ? `mancano: ${v.mancanti.join(', ')}` : `${v.ids.length} maniglie`);
  }
  check(sempre.primaInSpec === null && near(sempre.dopo[1], sempre.target[1], 0.001),
    'trascinare una maniglia che la spec non aveva crea il campo dov\'era il corpo',
    `prima ${JSON.stringify(sempre.primaInSpec)}, ora ${JSON.stringify(sempre.dopo)}`);

  // 4h. i tasti: gomito giu', rotazione del palmo attorno all'avambraccio, copia della posa sull'altro.
  const tasti = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.actor = 'tori';
    ed.selectKeyframe(9);
    ed.elbowDown('r');
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const gomito = [...ed.spec.keyframes[9].tori.elbow.r];
    const j = ed.compiledKf.tori.joints;
    const sottoSpalla = j.rShoulder[1] - j.rElbow[1];

    const palmaPrima = [...(ed.spec.keyframes[9].tori.hand.r.palm)];
    // L'asse si legge PRIMA: scrivere il palmo rimette in posa il braccio (il palmo entra nel costo del
    // solutore), quindi dopo l'avambraccio non punta piu' esattamente dove puntava.
    const w0 = ed.compiledKf.tori.joints.rWrist, e0 = ed.compiledKf.tori.joints.rElbow;
    const ax = [w0[0] - e0[0], w0[1] - e0[1], w0[2] - e0[2]];
    const al = Math.hypot(...ax);
    const comp = (v) => (v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2]) / al;
    ed.rotatePalm('r', 30);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const palmaDopo = [...ed.spec.keyframes[9].tori.hand.r.palm];
    const ang = Math.acos(Math.max(-1, Math.min(1, palmaPrima[0] * palmaDopo[0] + palmaPrima[1] * palmaDopo[1] + palmaPrima[2] * palmaDopo[2]))) * 180 / Math.PI;
    return { gomito, sottoSpalla, palmaPrima, palmaDopo, ang, lungoAsse: [comp(palmaPrima), comp(palmaDopo)] };
  });
  check(JSON.stringify(tasti.gomito) === '[0,-1,0]' && tasti.sottoSpalla > 0.1,
    'il tasto "gomito giù" lo scrive e il gomito finisce sotto la spalla',
    `${(tasti.sottoSpalla * 100).toFixed(0)} cm sotto la spalla`);
  check(near(tasti.ang, 30, 1.5), 'il tasto ruota il palmo dei gradi che dice', `ruotato di ${tasti.ang.toFixed(1)}°`);
  check(near(tasti.lungoAsse[0], tasti.lungoAsse[1], 0.02),
    'la rotazione e\' attorno all\'avambraccio (prono-supinazione), non una direzione a caso',
    `componente lungo l'asse ${tasti.lungoAsse.map((v) => v.toFixed(3)).join(' -> ')}`);

  const guardia = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.actor = 'tori';
    ed.selectKeyframe(0);
    const t = ed.spec.keyframes[0].tori;
    const u0 = ed.spec.keyframes[0].uke;
    // Le attese si RICAVANO dalla geometria, non si scrivono a mano: centro fra i due bacini, mezzo giro
    // (ai-hanmi) e riflessione nel piano che li separa (gyaku-hanmi).
    const c = [(t.root[0] + u0.root[0]) / 2, (t.root[1] + u0.root[1]) / 2];
    const n0 = [u0.root[0] - t.root[0], u0.root[1] - t.root[1]];
    const nl = Math.hypot(...n0);
    const n = [n0[0] / nl, n0[1] / nl];
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const giro = (p) => [r3(2 * c[0] - p[0]), r3(2 * c[1] - p[1])];
    const rifl = (p) => {
      const d = [p[0] - c[0], p[1] - c[1]];
      const k = 2 * (d[0] * n[0] + d[1] * n[1]);
      return [r3(c[0] + d[0] - k * n[0]), r3(c[1] + d[1] - k * n[1])];
    };
    const attesoAi = giro([t.feet.r[0], t.feet.r[1]]);
    const attesoGyaku = rifl([t.feet.r[0], t.feet.r[1]]);

    ed.copyPoseToOther(true);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const u = ed.spec.keyframes[0].uke;
    const ai = { piedeR: [u.feet.r[0], u.feet.r[1]], yaw: u.yaw, hip: u.hip, errori: ed.errors.length };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.copyPoseToOther(false);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const u2 = ed.spec.keyframes[0].uke;
    const gyaku = { piedeL: [u2.feet.l[0], u2.feet.l[1]], errori: ed.errors.length };
    // I due si devono guardare: il verso del bacino di uke, opposto a quello di tori.
    const jt = ed.compiledKf.tori.joints, ju = ed.compiledKf.uke.joints;
    const dir = (j) => { const d = [j.lHip[2] - j.rHip[2], -(j.lHip[0] - j.rHip[0])]; const l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l]; };
    const dt = dir(jt), du = dir(ju);
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { toriYaw: t.yaw, attesoAi, attesoGyaku, ai, gyaku, allineamento: dt[0] * du[0] + dt[1] * du[1] };
  });
  const gradi = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  check(JSON.stringify(guardia.ai.piedeR) === JSON.stringify(guardia.attesoAi)
    && near(gradi(guardia.ai.yaw, guardia.toriYaw), 180, 1) && guardia.ai.errori === 0,
    'ai-hanmi: il piede destro di tori diventa il destro di uke, ruotato di mezzo giro attorno al punto di mezzo',
    `${JSON.stringify(guardia.ai.piedeR)} = atteso ${JSON.stringify(guardia.attesoAi)}, yaw ${guardia.ai.yaw} contro ${guardia.toriYaw}`);
  check(JSON.stringify(guardia.gyaku.piedeL) === JSON.stringify(guardia.attesoGyaku) && guardia.gyaku.errori === 0,
    'gyaku-hanmi: il piede destro di tori diventa il SINISTRO di uke, riflesso nel piano fra i due',
    `${JSON.stringify(guardia.gyaku.piedeL)} = atteso ${JSON.stringify(guardia.attesoGyaku)}`);
  check(guardia.allineamento < -0.9, 'dopo la copia i due si guardano in faccia',
    `prodotto fra i versi dei bacini ${guardia.allineamento.toFixed(2)} (-1 = opposti)`);

  // 4i. le ancore nuove: testa, spalle, ginocchia. Ognuna comanda qualcosa di preciso, e qui si
  // controlla che il giunto si muova davvero verso dove la si tira.
  const nuove = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.actor = 'tori';
    ed.selectKeyframe(9);
    const ids = [...ed.handles.items.keys()];
    const ang = (a, b) => {
      const d = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
      return { d };
    };
    void ang;
    const tira = async (id, delta) => {
      const m = ed.handles.items.get(id).mesh;
      const t = [m.position.x + delta[0], m.position.y + delta[1], m.position.z + delta[2]];
      m.position.set(...t);
      ed.commitHandle(id, t);
      while (ed.pending) await new Promise((r) => setTimeout(r, 50));
      return t;
    };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    // Testa: tirata in avanti deve avvicinarsi al punto dove la si tira, restando attaccata al collo.
    const testaPrima = [...ed.compiledKf.tori.joints.head];
    const collo = [...ed.compiledKf.tori.joints.neck];
    const lungPrima = dist(testaPrima, collo);
    const bersaglioTesta = await tira('head', [0, -0.1, 0.25]);
    const testaDopo = [...ed.compiledKf.tori.joints.head];
    const head = { campo: ed.spec.keyframes[9].tori.head, lungPrima, lungDopo: dist(testaDopo, ed.compiledKf.tori.joints.neck),
      vicinoPrima: dist(testaPrima, bersaglioTesta), vicinoDopo: dist(testaDopo, bersaglioTesta) };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));

    // Spalla: tirata di lato deve far ruotare le spalle (scrive `twist`).
    const twistPrima = ed.spec.keyframes[9].tori.twist ?? 0;
    const spallaPrima = [...ed.compiledKf.tori.joints.rShoulder];
    await tira('shoulder.r', [0.12, 0, 0.12]);
    const spalla = { twistPrima, twistDopo: ed.spec.keyframes[9].tori.twist,
      spostamento: dist(spallaPrima, ed.compiledKf.tori.joints.rShoulder),
      avviso: ed.diagnostics().find((d) => d.text.includes('spalle ruotate'))?.text ?? null };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));

    // Ginocchio: tirato di lato gira la gamba, il ginocchio si sposta ma anca e caviglia restano.
    const ginPrima = [...ed.compiledKf.tori.joints.rKnee];
    const ancaPrima = [...ed.compiledKf.tori.joints.rHip];
    const cavPrima = [...ed.compiledKf.tori.joints.rAnkle];
    const bersaglioGin = await tira('knee.r', [0.18, 0, 0]);
    const j = ed.compiledKf.tori.joints;
    const knee = { campo: ed.spec.keyframes[9].tori.knee.r, spostamento: dist(ginPrima, j.rKnee),
      vicinoPrima: dist(ginPrima, bersaglioGin), vicinoDopo: dist(j.rKnee, bersaglioGin),
      ancaFerma: dist(ancaPrima, j.rHip), cavigliaFerma: dist(cavPrima, j.rAnkle) };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return { ids, head, spalla, knee };
  });
  check(['head', 'shoulder.r', 'shoulder.l', 'knee.r', 'knee.l'].every((i) => nuove.ids.includes(i)),
    'ci sono le ancore di testa, spalle e ginocchia', nuove.ids.join(', '));
  check(nuove.head.vicinoDopo < nuove.head.vicinoPrima && near(nuove.head.lungDopo, nuove.head.lungPrima, 0.001),
    'la testa si gira verso dove la si tira e resta attaccata al collo',
    `distanza dal punto tirato ${nuove.head.vicinoPrima.toFixed(3)} -> ${nuove.head.vicinoDopo.toFixed(3)} m, collo-testa ${nuove.head.lungDopo.toFixed(3)} m`);
  check(nuove.spalla.twistDopo !== nuove.spalla.twistPrima && nuove.spalla.spostamento > 0.02,
    'tirare la spalla ruota le spalle (scrive la torsione del busto)',
    `torsione ${nuove.spalla.twistPrima}° -> ${nuove.spalla.twistDopo}°, spalla spostata di ${(nuove.spalla.spostamento * 100).toFixed(1)} cm`);
  check(nuove.spalla.avviso, 'una torsione del busto esagerata viene segnalata invece che bloccata di nascosto',
    nuove.spalla.avviso ?? 'nessun avviso');
  check(nuove.knee.vicinoDopo < nuove.knee.vicinoPrima && nuove.knee.spostamento > 0.02
    && nuove.knee.ancaFerma < 0.005 && nuove.knee.cavigliaFerma < 0.005,
    'tirare il ginocchio gira la gamba, lasciando anca e caviglia dov\'erano',
    `ginocchio spostato di ${(nuove.knee.spostamento * 100).toFixed(1)} cm, anca ferma a ${(nuove.knee.ancaFerma * 1000).toFixed(1)} mm`);

  // 4j. i tasti per girare il piede: ruotano la punta attorno alla caviglia, che resta dov'e'.
  const piede = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.actor = 'tori';
    ed.selectKeyframe(0);
    const prima = { yaw: ed.spec.keyframes[0].tori.feet.r[3], caviglia: [...ed.compiledKf.tori.joints.rAnkle],
      punta: [...ed.compiledKf.tori.joints.rToe] };
    ed.rotateFoot('r', 45);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const j = ed.compiledKf.tori.joints;
    const dirDi = (p, a) => Math.atan2(p[0] - a[0], p[2] - a[2]) * 180 / Math.PI;
    const out = { yawPrima: prima.yaw, yawDopo: ed.spec.keyframes[0].tori.feet.r[3],
      giroPunta: dirDi(j.rToe, j.rAnkle) - dirDi(prima.punta, prima.caviglia),
      cavigliaFerma: Math.hypot(...j.rAnkle.map((v, i) => v - prima.caviglia[i])) };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    return out;
  });
  check(piede.yawDopo === piede.yawPrima + 45, 'il tasto scrive la rotazione del piede',
    `${piede.yawPrima}° -> ${piede.yawDopo}°`);
  check(near(piede.giroPunta, 45, 2) && piede.cavigliaFerma < 0.002,
    'la punta gira dei gradi che dice e la caviglia non si sposta',
    `punta girata di ${piede.giroPunta.toFixed(1)}°, caviglia ferma a ${(piede.cavigliaFerma * 1000).toFixed(2)} mm`);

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
  check(/OK tachi\.katate-dori-ai-hanmi\.ikkyo ->/.test(built.log ?? ''), '"Compila" riscrive le pose della voce corretta',
    (built.msg ?? '').slice(0, 60));
  check(posesNow.keyframes.length === 28 && near(posesNow.keyframes[0].tori.joints.pelvis[1], 0.78, 0.02),
    'il file che legge il viewer contiene la correzione e lo step aggiunto',
    `${posesNow.keyframes.length} keyframe, bacino a ${posesNow.keyframes[0].tori.joints.pelvis[1]} m`);

  // 7c. e il viewer, SENZA ricaricare la pagina, ha le pose nuove. Le pose del viewer stanno nel bundle
  // (import.meta.glob, inchiodate al build), quindi senza questo giro mostrerebbe la versione vecchia
  // finche' qualcuno non ricarica: e' lo stesso difetto per cui "correggo e non vedo niente cambiare".
  const inViewer = await page.evaluate(() => {
    const anim = window.__app.catalog.animations.get(window.__app.current?.key);
    return { keyframes: anim?.keyframes?.length ?? 0, hip: anim?.keyframes?.[0]?.tori?.joints?.pelvis?.[1] ?? null };
  });
  check(inViewer.keyframes === 28 && near(inViewer.hip, 0.78, 0.02),
    'dopo "Compila" il viewer ha le pose nuove senza ricaricare la pagina',
    `${inViewer.keyframes} keyframe, bacino a ${inViewer.hip} m`);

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
  const hasButton = await page.evaluate(() => !!document.querySelector('#transport button:last-of-type'));
  await page.click('#transport button:has-text("Editor pose")');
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

  // 12. soggetto singolo: i tai sabaki hanno un attore solo. Il viewer deve mostrarne uno e nascondere
  // l'altro, e l'editor deve poterli correggere come le tecniche a due.
  await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent('move/tenkan')}`);
  await ready();
  const solo = await page.evaluate(() => ({
    attori: window.__app.editor.spec.actors,
    keyframes: window.__app.editor.spec.keyframes.length,
    toriVisibile: window.__app.tori.group.visible,
    ukeVisibile: window.__app.uke.group.visible,
    errori: window.__app.editor.errors,
    maniglie: [...window.__app.editor.handles.items.keys()].length,
    yawFine: window.__app.editor.spec.keyframes.at(-1).tori.yaw,
  }));
  check(solo.attori.length === 1 && solo.attori[0] === 'tori' && solo.keyframes === 4,
    'un movimento base si apre con un attore solo', `${solo.attori.join(',')}, ${solo.keyframes} keyframe`);
  check(solo.toriVisibile && !solo.ukeVisibile, 'nella scena c\'e\' solo chi l\'animazione contiene',
    `tori ${solo.toriVisibile}, uke ${solo.ukeVisibile}`);
  check(solo.errori.length === 0 && solo.maniglie === 14,
    'il tenkan e\' valido e si corregge con tutte le maniglie', `${solo.maniglie} maniglie, ${solo.errori.length} errori`);
  check(solo.yawFine === 180, 'il tenkan gira di mezzo giro', `bacino a ${solo.yawFine}° alla fine`);

  // 13. il giro completo: il tai sabaki finisce dentro la tecnica a due, sull'attore scelto.
  await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent(ANIM)}`);
  await ready();
  const importato = await page.evaluate(async () => {
    const ed = window.__app.editor;
    ed.actor = 'uke';
    ed.selectKeyframe(0);
    const inElenco = ed.library.map((s) => `${s.kind}/${s.id}`);
    ed.libSel = 'move/tenkan';
    ed.libKf = 3; // la fine del tenkan
    const prima = { root: [...ed.spec.keyframes[0].uke.root], yaw: ed.spec.keyframes[0].uke.yaw,
      piedi: JSON.stringify(ed.spec.keyframes[0].uke.feet) };
    await ed.importPose(true);
    while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    const dopo = { root: [...ed.spec.keyframes[0].uke.root], yaw: ed.spec.keyframes[0].uke.yaw,
      piedi: JSON.stringify(ed.spec.keyframes[0].uke.feet), errori: ed.errors.length,
      attori: ed.spec.actors.length };
    ed.undoLast(); while (ed.pending) await new Promise((r) => setTimeout(r, 50));
    ed.actor = 'tori';
    return { inElenco, prima, dopo };
  });
  check(['tenkan', 'kaiten', 'tenshin', 'irimi-tenkan', 'ushiro-tenkan']
    .every((m) => importato.inElenco.includes(`move/${m}`)),
    'i cinque tai sabaki sono nell\'elenco da cui si importa', `${importato.inElenco.length} voci`);
  const stessaDirezione = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 1;
  check(JSON.stringify(importato.dopo.root) === JSON.stringify(importato.prima.root)
    && stessaDirezione(importato.dopo.yaw, importato.prima.yaw),
    'la posa importata resta dove l\'attore si trovava (stesso punto, stesso verso)',
    `bacino ${JSON.stringify(importato.dopo.root)} a ${importato.dopo.yaw}° (era ${importato.prima.yaw}°, stessa direzione)`);
  check(importato.dopo.piedi !== importato.prima.piedi && importato.dopo.errori === 0
    && importato.dopo.attori === 2,
    'ma i piedi sono quelli del movimento importato, e la tecnica a due resta valida',
    `${importato.dopo.errori} errori`);

  // 14. una voce del programma SENZA spec: si crea dall'editor, a una o due persone, e si lavora.
  // E' la risposta a "senno' cosa serve l'editor": prima correggeva solo quello che un generatore
  // aveva gia' prodotto, e le voci ancora da fare non erano apribili.
  for (const [anim, persone, attesi] of [['move/mae-shikko', ['tori'], 1], ['combo/tachi.katate-dori-ai-hanmi.iriminage', ['tori', 'uke'], 2]]) {
    await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent(anim)}`);
    // Si aspetta che il PANNELLO sia disegnato, non solo che lo stato sia aggiornato: fra i due c'e' il
    // caricamento dell'elenco "importa da", e aspettare lo stato faceva misurare un pannello vuoto.
    await page.waitForFunction(
      () => window.__app?.editor
        && (window.__app.editor.spec || [...document.querySelectorAll('#editor button')].some((b) => b.textContent === 'una persona')),
      null, { timeout: 60000 },
    );
    const vuota = await page.evaluate(() => ({
      manca: !!window.__app.editor.missing,
      id: window.__app.editor.missing?.id ?? null,
      bottoni: [...document.querySelectorAll('#editor button')].map((b) => b.textContent),
    }));
    check(vuota.manca && vuota.bottoni.includes('una persona') && vuota.bottoni.includes('due persone'),
      `una voce senza spec offre di crearla (${anim})`, `${vuota.id}: ${vuota.bottoni.join(', ')}`);

    const creata = await page.evaluate(async (p) => {
      const ed = window.__app.editor;
      await ed.createSpec(p);
      while (!ed.spec || ed.pending) await new Promise((r) => setTimeout(r, 50));
      // Ci si lavora subito: un keyframe nuovo e una correzione con la maniglia del bacino.
      ed.addKeyframe();
      while (ed.pending) await new Promise((r) => setTimeout(r, 50));
      const m = ed.handles.items.get('pelvis').mesh;
      const t = [m.position.x + 0.2, m.position.y, m.position.z];
      ed.commitHandle('pelvis', t);
      while (ed.pending) await new Promise((r) => setTimeout(r, 50));
      await ed.save();
      return {
        attori: ed.spec.actors, keyframes: ed.spec.keyframes.length, errori: ed.errors,
        radice: [...ed.spec.keyframes[ed.kf][ed.actor].root],
        visibili: [window.__app.tori.group.visible, window.__app.uke.group.visible],
        salvato: ed.saved,
      };
    }, persone);
    check(creata.attori.length === attesi && creata.errori.length === 0,
      `la spec creata e' valida (${anim})`, `${creata.attori.join(',')}, ${creata.errori.length} errori`);
    check(creata.keyframes === 2 && near(creata.radice[0], 0.2, 0.01) && creata.salvato,
      `sulla spec appena creata si aggiungono step e si correggono pose (${anim})`,
      `${creata.keyframes} keyframe, bacino spostato a ${creata.radice[0]}`);
    check(creata.visibili[1] === (attesi === 2), `in scena ci sono le persone dichiarate (${anim})`,
      `tori ${creata.visibili[0]}, uke ${creata.visibili[1]}`);

    // E la compilazione la porta fino a data/poses, cioe' la rende visibile nel viewer. Si compila la voce
    // che si sta correggendo, una per volta: e' quello che fa il bottone.
    const compilata = await page.evaluate(async () => {
      await window.__app.editor.build();
      return window.__app.editor.buildLog;
    });
    check(new RegExp(`OK ${anim.split('/')[1].replace(/\./g, '\\.')} ->`).test(compilata ?? ''),
      `la voce creata arriva in data/poses (${anim})`, (compilata ?? '').split('\n').at(-1));
  }

  // 15. le due porte. `edit.html` e' la porta che su Cloudflare si fa autenticare da Access e poi passa la
  // mano al viewer con `edit=1`; il viewer senza un server a cui salvare resta in SOLA LETTURA e lo dice.
  await page.goto(`${server.resolvedUrls.local[0]}edit.html?anim=${encodeURIComponent(ANIM)}&t=2.08`);
  await ready();
  const porta = await page.evaluate(() => ({
    path: location.pathname,
    edit: new URLSearchParams(location.search).get('edit'),
    anim: new URLSearchParams(location.search).get('anim'),
    editor: !!window.__app.editor,
    t: window.__app.editor?.spec?.keyframes[window.__app.editor.kf]?.t,
  }));
  check(porta.editor && porta.edit === '1' && porta.path === '/' && near(porta.t, 2.08, 0.001),
    'la porta edit.html passa la mano al viewer in editing, tenendo tecnica e istante',
    `${porta.path}?anim=${porta.anim}&edit=${porta.edit}, t=${porta.t}`);

  // Senza API: e' la versione pubblica, dove le Function non ci sono o Access non ti ha fatto passare.
  await page.route('**/api/authoring/**', (route) => route.abort());
  await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent(ANIM)}`);
  await page.waitForFunction(() => !!window.__app?.player, null, { timeout: 60000 });
  const sola = await page.evaluate(() => ({
    editor: !!window.__app.editor,
    avviso: document.getElementById('notice').textContent,
    keyframes: window.__app.player.anim.keyframes.length,
  }));
  check(!sola.editor && /sola lettura/.test(sola.avviso), 'senza un server a cui salvare l\'editor non si apre e lo dice',
    sola.avviso.slice(0, 70));
  check(sola.keyframes > 1, 'e il viewer continua a funzionare in sola lettura, con le pose del bundle',
    `${sola.keyframes} keyframe`);
  await page.unroute('**/api/authoring/**');
  // Si rientra in editing: lo scatto finale (--shot) vuole il pannello aperto.
  await page.goto(`${server.resolvedUrls.local[0]}?edit=1&anim=${encodeURIComponent(ANIM)}`);
  await ready();

  if (shot) {
    await page.evaluate(() => { window.__app.editor.selectKeyframe(12); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot });
    console.log('screenshot:', shot);
  }
} finally {
  restore();
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} controlli falliti` : '\ntutti i controlli passati');
process.exit(failures ? 1 : 0);
