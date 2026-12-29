import * as THREE from 'three';
import { Stage } from './stage.js';
import { RiggedActor, ContactLines } from './rig/rigged.js';
import { PixelPass, RESOLUTIONS } from './pixel/pixelpass.js';
import { GI_ATTORI, GI_COLORI } from './pixel/palette.js';
import { restPoseAt } from './rig/skeleton.js';
import { Player, SPEEDS } from './anim/player.js';
import {
  animations, attackList, attacksWithTechniques, combos, extras, grades, moves, practices, setAnimation,
} from './catalog.js';

const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('bare');
/** Il server di authoring: plugin di Vite in sviluppo, Pages Function nella versione con l'editor. */
const API = `${import.meta.env.BASE_URL}api/authoring`;
// Quale versione di questo programma sta girando (vedi `versione()` in vite.config.js). Viaggia nelle
// chiamate all'API e finisce nella traccia del server: e' il modo di sapere, guardando da fuori, se il
// browser sta eseguendo il codice pubblicato o una copia vecchia rimasta in cache.
const V = typeof __VERSIONE__ === 'string' ? __VERSIONE__ : 'ignota';
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const option = (value, text, extra = {}) => el('option', { value, textContent: text, ...extra });

// ------------------------------------------------- preferenze di layout, ricordate dal browser
// Che cosa sta aperto e che cosa no. Sta in localStorage e non nell'URL: e' una preferenza di chi
// guarda, non una cosa da passare a qualcun altro con un link (l'URL continua a portare tecnica,
// istante e vista, che invece si condividono).
const UI_SCHEDA = 'aikido.ui.scheda';
const UI_DESCRIZIONE = 'aikido.ui.descrizione';
const ricorda = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* finestra privata */ } };
const ricordato = (k, def) => {
  try { const v = localStorage.getItem(k); return v === null ? def : v === '1'; } catch { return def; }
};

// ---------------------------------------------------------------- scena
const stage = new Stage($('view'));
// I modelli stanno in public/: il percorso deve passare per il base di Vite, se no un'app servita in una
// sottocartella (GitHub Pages: /aikido-pixel/app/) li cerca nella radice del dominio e prende 404.
// In sviluppo BASE_URL e' "/", quindi non cambia niente.
const MODELLI = `${import.meta.env.BASE_URL}models/`;
const [tori, uke] = await Promise.all([
  RiggedActor.load(`${MODELLI}tori.glb`, { gi: GI_COLORI[GI_ATTORI.tori], name: 'tori' }),
  RiggedActor.load(`${MODELLI}uke.glb`, { gi: GI_COLORI[GI_ATTORI.uke], name: 'uke' }),
]);
const contacts = new ContactLines({ tori, uke });
stage.add(tori.group);
stage.add(uke.group);
stage.add(contacts.group);

const pixel = new PixelPass(stage, { figurePx: Number(params.get('fig')) || 80 });

/**
 * C'e' un server di authoring a cui salvare? L'editor non scrive da se': manda le correzioni a
 * `api/authoring/...`, che e' un plugin del server di sviluppo (scripts/authoring-server.mjs). Nella
 * versione pubblicata (soli file statici: GitHub Pages) quell'indirizzo non esiste, quindi l'editor non
 * ha dove salvare e non va nemmeno aperto: prima mostrava un pannello vuoto e muto.
 */
async function authoringDisponibile() {
  try {
    // `redirect: 'manual'`: dietro Cloudflare Access una richiesta senza sessione non riceve un errore,
    // riceve un salto verso il login, che sta su un altro dominio. Seguirlo non serve (una fetch non puo'
    // far comparire una schermata di login) e quello che torna non si distingue da "qui l'API non c'e'".
    // Sono due situazioni opposte — "non ti conosco" e "non c'e' niente da conoscere" — e vanno dette
    // diverse: la prima si risolve entrando dalla porta, la seconda no.
    const res = await fetch(`${API}/list?v=${V}`, { headers: { accept: 'application/json' }, redirect: 'manual' });
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return 'login';
    if (!res.ok) return false;
    const data = await res.json();
    return Array.isArray(data.specs);
  } catch {
    return false; // 404 servito come pagina HTML, oppure nessuna rete
  }
}
/** `true` si salva, `'login'` si salverebbe ma Access non ci conosce, `false` qui non si salva. */
const authoringStato = await authoringDisponibile();
const authoring = authoringStato === true;

/**
 * Le pose che il viewer mostra vengono dal bundle (vedi `animations` in catalog.js), quindi una correzione
 * compilata dopo il build non si vedrebbe. Dove il server di authoring c'e', si richiede quella voce e la si
 * sostituisce: dopo "Compila" la correzione si vede senza ricaricare la pagina, e sulla versione pubblicata
 * con l'editor autorizzato il viewer non resta indietro rispetto a quello che e' stato corretto.
 *
 * Il sito pubblico, che l'API non ce l'ha, continua a mostrare le pose del bundle: resta autosufficiente.
 */
async function refreshAnimation(key) {
  if (!authoring || !key || !animations.has(key)) return false;
  try {
    const res = await fetch(`${API}/${key}/poses`, { headers: { accept: 'application/json' } });
    if (!res.ok) return false;
    const { poses } = await res.json();
    if (!poses?.keyframes?.length) return false;
    if (JSON.stringify(poses) === JSON.stringify(animations.get(key))) return false;
    setAnimation(key, poses);
    return true;
  } catch {
    return false;
  }
}

/**
 * Rimette nel player la voce appena riscaricata, tenendo l'istante che si sta guardando. In editing no: li'
 * il player mostra la compilazione dell'editor, che e' gia' la versione corretta, e sovrascriverla farebbe
 * saltare il lavoro in corso.
 */
async function syncAnimation(entry) {
  const changed = await refreshAnimation(entry?.key);
  if (!changed || current !== entry || editor?.spec) return;
  const t = player.time;
  player.setAnimation(animations.get(entry.key));
  player.seek(Math.min(t, player.duration));
  buildChips();
  render();
}

/** Animazione vuota: i due attori a riposo, di fronte. Usata quando la voce non e' ancora disponibile. */
const idleAnimation = {
  schemaVersion: 1, id: 'idle', kind: 'move', status: 'draft', title: '', actors: ['tori', 'uke'],
  keyframes: [{
    t: 0, label: 'Riposo',
    tori: { joints: restPoseAt(0, -0.45, 0, 'tori'), hands: { l: 'open', r: 'open' } },
    uke: { joints: restPoseAt(0, 0.45, 180, 'uke'), hands: { l: 'open', r: 'open' } },
    contacts: [],
  }],
};
const player = new Player(idleAnimation);
let current = null; // voce di catalogo selezionata
/** Avviso che resta anche cambiando tecnica (es. "qui non si può salvare"), vedi la riga `notice`. */
let startupNotice = '';

function render() {
  const s = player.sample();
  // Un'animazione puo' avere un attore solo (i movimenti base, tai sabaki: si fanno da soli). Chi non
  // c'e' viene nascosto invece di essere messo in posa con dati che non esistono.
  for (const [name, actor] of [['tori', tori], ['uke', uke]]) {
    const presente = player.anim.actors.includes(name);
    actor.group.visible = presente;
    if (presente) actor.applyPose(s[name], s);
  }
  contacts.set(s.contacts);
  updateTransportUi(s);
  followHands();
}
stage.onFrame((dt) => player.update(dt));
player.onChange(render);

// ---------------------------------------------------------------- zoom sulle mani
let followOn = false;
const ZOOM_HANDS = Number(params.get('z')) || 4;

/** Punto da inquadrare: media dei palmi che stanno afferrando; altrimenti la mano destra di tori. */
function handsFocus() {
  const pts = [];
  for (const actor of [tori, uke]) {
    for (const side of ['l', 'r']) {
      const h = actor.handData[side];
      if (h && h.grip) pts.push(actor.handPosition(side));
    }
  }
  if (!pts.length) pts.push(tori.handPosition('r'));
  const c = pts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  return c;
}

function followHands() {
  if (followOn) stage.followTarget(handsFocus());
}

function setFollow(on) {
  followOn = on;
  if (on) {
    stage.camera.zoom = ZOOM_HANDS;
    stage.camera.updateProjectionMatrix();
    followHands();
  } else {
    stage.setView('iso');
  }
  zoomBtn.classList.toggle('on', on);
}

// ---------------------------------------------------------------- selettori
const selectors = $('selectors');
const typeSel = el('select', { title: 'Tipo' },
  option('combo', 'Tecniche'), option('move', 'Movimenti base'), option('attack', 'Attacchi'),
  // Armi, pratica libera e difesa da coltello: voci del programma che non sono una tecnica fra due
  // persone. Stanno in elenco perche' il programma e' quello, non quello che sappiamo animare.
  option('practice', 'Armi e pratica libera'));
const gradeSel = el('select', { title: 'Grado' }, option('', 'Tutti i gradi'),
  ...grades.map((g) => option(g.id, g.label)));
const attackSel = el('select', { title: 'Attacco' });
const itemSel = el('select', { title: 'Tecnica / voce' });
selectors.append(typeSel, gradeSel, attackSel, itemSel);

const markAvail = (e) => (e.available ? e.name : `${e.name} (non disponibile)`);

function fillItems() {
  const grade = gradeSel.value;
  const type = typeSel.value;
  attackSel.hidden = type !== 'combo';
  itemSel.replaceChildren();
  let items;
  if (type === 'combo') {
    // Attacco vuoto = tutti: scegliendo un grado si vuole l'elenco delle sue tecniche, non quelle di un
    // attacco alla volta. Prima bisognava passare gli attacchi a uno a uno per sapere cosa c'era dentro.
    items = attackSel.value
      ? combos.filter((c) => `${c.position}.${c.attackId}` === attackSel.value)
      : combos;
  } else if (type === 'move') {
    items = moves;
  } else if (type === 'practice') {
    items = practices;
  } else {
    items = attackList;
  }
  items = items.filter((e) => !grade || e.grades.includes(grade));
  // Le varianti e le tracce di lavorazione (<id>.solved, <id>.cleanup) non stanno in tassonomia: senza
  // aggiungerle qui non sarebbero selezionabili, e chi le corregge non vedrebbe mai la propria correzione.
  if (!grade) items = [...items, ...extras.filter((e) => e.kind === type)];
  for (const e of items) itemSel.append(option(e.key, markAvail(e)));
  if (!items.length) itemSel.append(option('', '— nessuna voce —'));
  select(items[0] ?? null);
}

function fillAttacks() {
  const grade = gradeSel.value;
  attackSel.replaceChildren();
  const list = attacksWithTechniques().filter(
    (a) => !grade || combos.some((c) => `${c.position}.${c.attackId}` === a.key && c.grades.includes(grade)),
  );
  attackSel.append(option('', `— tutti gli attacchi (${list.length}) —`));
  for (const a of list) attackSel.append(option(a.key, a.name));
}

typeSel.addEventListener('change', () => { fillAttacks(); fillItems(); });
gradeSel.addEventListener('change', () => { fillAttacks(); fillItems(); });
attackSel.addEventListener('change', fillItems);
itemSel.addEventListener('change', () => {
  const all = [...combos, ...moves, ...attackList, ...practices, ...extras];
  select(all.find((e) => e.key === itemSel.value) ?? null);
});

// ---------------------------------------------------------------- trasporto
const transport = $('transport');
const btnPrev = el('button', { textContent: '« Prec', title: 'Keyframe precedente (←)' });
const btnPlay = el('button', { textContent: 'Play', title: 'Play / pausa (spazio)' });
const btnNext = el('button', { textContent: 'Succ »', title: 'Keyframe successivo (→)' });
const timeline = el('input', { type: 'range', id: 'timeline', min: 0, max: 1000, value: 0 });
const timeLabel = el('span', { id: 'time' });
const speedSel = el('select', { title: 'Velocità' },
  ...SPEEDS.map((s) => option(String(s), `${s}×`, { selected: s === 1 })));
const loopLabel = el('label', {}, el('input', { type: 'checkbox', id: 'loop' }), ' Loop');
transport.append(btnPrev, btnPlay, btnNext, timeline, timeLabel, speedSel, loopLabel);

const chips = el('div', { id: 'chips' });
// Fase in corso e da dove viene quello che mostra: `needs_reference` e `authored_demo` sono i due casi in
// cui chi guarda deve sapere che non sta guardando una fonte (vedi EVIDENCE_LEVELS in rig/phases.js).
const phaseLabel = el('div', { id: 'phase' });
// Fase e passaggi stanno con la scheda della tecnica, nella colonna a lato: sono la stessa cosa — che
// cosa si sta guardando — e in fondo alla pagina si prendevano cinque righe di altezza, quella che serve
// alla scena ora che il pannello dell'editor e' una fascia in basso.
$('passaggi').append(phaseLabel, chips);

btnPlay.addEventListener('click', () => player.toggle());
btnPrev.addEventListener('click', () => player.step(-1));
btnNext.addEventListener('click', () => player.step(1));
timeline.addEventListener('input', () => {
  player.pause();
  player.seek((Number(timeline.value) / 1000) * player.duration);
});
speedSel.addEventListener('change', () => player.setSpeed(Number(speedSel.value)));
loopLabel.querySelector('input').addEventListener('change', (e) => player.setLoop(e.target.checked));
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.code === 'Space') { e.preventDefault(); player.toggle(); }
  // In editing le frecce scorrono TUTTI i keyframe, uno per uno (anche i passaggi intermedi): e' quello
  // che si sta correggendo. Nel viewer saltano da un keyframe principale all'altro.
  if (e.code === 'ArrowRight') (editor?.spec ? editor.selectKeyframe(editor.kf + 1) : player.step(1));
  if (e.code === 'ArrowLeft') (editor?.spec ? editor.selectKeyframe(editor.kf - 1) : player.step(-1));
});

function updateTransportUi(s) {
  const dur = player.duration;
  btnPlay.textContent = player.playing ? 'Pausa' : 'Play';
  if (document.activeElement !== timeline) timeline.value = dur > 0 ? (player.time / dur) * 1000 : 0;
  timeLabel.textContent = `${player.time.toFixed(1)} / ${dur.toFixed(1)} s`;
  const multi = player.anim.keyframes.length > 1;
  for (const b of [btnPrev, btnPlay, btnNext, timeline, speedSel]) b.disabled = !multi;
  [...chips.children].forEach((c) => c.classList.toggle('on', Number(c.dataset.index) === s.keyframe));
  updatePhaseLabel();
}

/** Che cosa si sta guardando e quanto e' attestato: `evidence.level` della fase in corso. */
const EVIDENCE_TEXT = {
  source_explicit: ['fonte diretta', 'ok'],
  source_derived: ['ricavata da una fonte', 'ok'],
  video_observed: ['misurata sul video del dojo', 'ok'],
  authored_demo: ['inventata: nessuna fonte', 'warn'],
  needs_reference: ['non ricostruita: manca la fonte', 'warn'],
};
function updatePhaseLabel() {
  const ph = (player.anim.phases ?? []).find((p) => player.time >= p.time[0] - 1e-6 && player.time <= p.time[1] + 1e-6);
  if (!ph) { phaseLabel.replaceChildren(); return; }
  const [text, kind] = EVIDENCE_TEXT[ph.evidence?.level] ?? ['provenienza non dichiarata', 'warn'];
  phaseLabel.replaceChildren(
    el('b', { textContent: ph.id }),
    el('span', { textContent: ` ${ph.intent}` }),
    el('span', { className: `badge ${kind}`, textContent: text, title: ph.evidence?.note ?? '' }),
  );
}

function buildChips() {
  chips.replaceChildren();
  const majors = player.anim.keyframes.map((kf, index) => ({ kf, index })).filter(({ kf }) => !kf.minor);
  if (majors.length < 2) return;
  majors.forEach(({ kf, index }, n) => {
    const b = el('button', {
      textContent: `${n + 1}. ${kf.label}`,
      onclick: () => { player.pause(); player.seek(kf.t); },
    });
    b.dataset.index = String(index);
    chips.append(b);
  });
}

// ---------------------------------------------------------------- selezione e scheda
let editor = null; // editor manuale delle pose (?edit=1), caricato solo su richiesta

/**
 * Perche' la voce scelta non ha un'animazione.
 *
 * Prima qui c'era una riga sola: «Animazione non ancora disponibile (verra' prodotta nel Task 8)». Con il
 * programma d'esame intero in catalogo la vedono 89 voci su 95 (misurato in check:editor), e citava un task
 * che non esiste in nessun documento del progetto. Un avviso che dice «non c'e'» senza dire perche' ne' cosa
 * si puo' fare occupa una riga e non serve a niente; e i tre casi hanno ragioni diverse, che vanno dette.
 */
const perNienteAnimazione = (entry) => {
  // Un attacco e' un pezzo delle tecniche che lo usano, non un movimento che sta in piedi da solo: in
  // catalogo c'e' per poter filtrare le tecniche, e `tools/validate.py` lo conta a parte per questo.
  if (entry.kind === 'attack') return 'Un attacco non si anima da solo: è una parte delle tecniche che lo usano. Scegli una tecnica per vederlo in movimento.';
  // Armi, pratica libera, tanto-dori: non rappresentabili come animazione per scelta, e la scheda qui
  // accanto lo dice già insieme al testo del programma. Ripeterlo nell'avviso sarebbe rumore.
  if (entry.kind === 'practice') return '';
  return 'Voce trascritta dal programma d’esame del dojo: il movimento non è ancora stato costruito, '
    + 'quindi non c’è niente da far vedere. Dall’editor delle pose se ne può creare la spec.';
};

function select(entry) {
  current = entry;
  const anim = entry ? animations.get(entry.key) : null;
  player.setAnimation(anim ?? idleAnimation);
  player.setLoop(document.querySelector('#loop').checked);
  buildChips();
  stage.setDefaultView(anim?.camera ?? null);
  if (!followOn) stage.setView('iso');
  $('notice').textContent = entry && !anim
    ? perNienteAnimazione(entry) || startupNotice : startupNotice;
  renderInfo(entry, anim);
  render();
  // `practice` non e' un tipo di spec (schema.js: combo | move | attack): l'editor non ha niente da
  // aprirci e non deve offrire di crearla, o il salvataggio finirebbe rifiutato dal server a cose fatte.
  editor?.open(entry?.kind === 'practice' ? null : entry);
  if (entry) void syncAnimation(entry);
}

function renderInfo(entry, anim) {
  const info = $('scheda');
  info.replaceChildren();
  if (!entry) return;
  const g = entry.glossary;
  const title = el('h2', { textContent: anim?.title ?? entry.name, title: 'Clic: apre e chiude la descrizione' });
  title.addEventListener('click', () => pieghiDescrizione(!$('info').classList.contains('descrizione-chiusa')));
  if (g?.kanji) title.append(el('span', { className: 'kanji', textContent: g.kanji }));
  if (anim) title.append(el('span', { className: `badge ${anim.status}`, textContent: anim.status === 'reviewed' ? 'rivista' : 'bozza' }));
  info.append(title, el('p', { textContent: `Grado: ${entry.gradeLabel}` }));
  if (g) {
    const related = g.match === 'related' ? ` (voce collegata: ${g.termine})` : '';
    info.append(el('p', { textContent: `${g.significato}${related}` }));
  }
  if (anim?.note) info.append(el('p', { textContent: anim.note }));
  // Voce con le armi o di pratica libera: si mostra il contenuto COME STA nel programma d'esame, dicendo
  // che e' testo non interpretato. Mettere una voce in elenco e poi non dire niente di cosa contiene la
  // renderebbe un titolo vuoto; dirla interpretata sarebbe peggio, perche' non lo e'.
  if (entry.kind === 'practice') {
    info.append(el('p', {
      textContent: `${entry.categoryLabel ?? 'voce del programma'}: non ancora rappresentabile come `
        + 'animazione. Il testo qui sotto e\' quello del programma, riportato e non interpretato.' }));
    if (entry.content?.length) {
      info.append(el('ul', {}, ...entry.content.map((x) => el('li', { textContent: x }))));
    }
  }
}

// ---------------------------------------------------------------- opzioni di vista
// Niente riga tutta loro: i comandi di vista stanno con i selettori (la vista e' una scelta su quello che
// si sta guardando) e gli interruttori con il trasporto. Una riga in meno e' altezza in piu' per la scena.
const pixelCheck = el('input', { type: 'checkbox', checked: params.get('pixel') !== '0' });
const resSel = el('select', { title: 'Risoluzione figura' },
  ...RESOLUTIONS.map((px) => option(String(px), `${px} px`, { selected: px === pixel.figurePx })));
pixelCheck.addEventListener('change', () => (pixelCheck.checked ? pixel.enable() : pixel.disable()));
resSel.addEventListener('change', () => pixel.setFigurePx(Number(resSel.value)));

const viewButtons = [['iso', 'Vista 3/4'], ['front', 'Frontale'], ['side', 'Laterale'], ['top', 'Dall’alto']]
  .map(([name, text]) => el('button', { textContent: text, onclick: () => { followOn = false; zoomBtn.classList.remove('on'); stage.setView(name); } }));

const zoomBtn = el('button', { textContent: 'Zoom mani', title: 'Segue le mani che afferrano, ingrandite', onclick: () => setFollow(!followOn) });
// L'editor delle pose vive dietro ?edit=1 (carica il suo codice solo se serve): questo bottone ce la
// porta senza doversi ricordare il parametro, tenendo la tecnica e l'istante che si stanno guardando.
const editBtn = el('button', {
  textContent: 'Editor pose',
  title: 'Correggi le pose di questa tecnica a mano (serve l\'autorizzazione)',
  onclick: () => {
    const q = new URLSearchParams(location.search);
    q.delete('edit');
    if (current) q.set('anim', current.key);
    q.set('t', player.time.toFixed(2));
    // Si passa dalla porta (edit.html), non si aggiunge `edit=1` qui: su Cloudflare e' quella a farsi
    // autenticare da Access. In sviluppo e' la stessa cosa, un redirect in piu'.
    location.href = `${import.meta.env.BASE_URL}edit.html?${q}`;
  },
});
const contactsCheck = el('input', { type: 'checkbox', checked: false });
contacts.setVisible(false);
contactsCheck.addEventListener('change', () => contacts.setVisible(contactsCheck.checked));

// Scheda della tecnica: si chiude per dare la larghezza alla scena, e resta chiusa al ricaricamento.
// La descrizione si ripiega da sola, cliccando il titolo, cosi' si possono tenere i passaggi senza il
// testo lungo: sono due cose con due usi diversi nella stessa colonna.
const schedaBtn = el('button', {
  textContent: 'Scheda',
  title: 'Mostra o nasconde la colonna con descrizione e passaggi (clic sul titolo: solo la descrizione)',
});
function mostraScheda(aperta) {
  $('app').classList.toggle('senza-scheda', !aperta);
  schedaBtn.classList.toggle('on', aperta);
  ricorda(UI_SCHEDA, aperta);
}
function pieghiDescrizione(chiusa) {
  $('info').classList.toggle('descrizione-chiusa', chiusa);
  ricorda(UI_DESCRIZIONE, chiusa);
}
schedaBtn.addEventListener('click', () => mostraScheda($('app').classList.contains('senza-scheda')));

// Chi porta quale gi: un menu per attore, e la scelta resta nel browser. I colori sono quelli della
// palette (GI_COLORI): si sceglie fra quelli, non una tinta nuova. Un colore fuori palette verrebbe
// riportato al piu' vicino dal pass pixelart, quindi si guarderebbe comunque altro.
const UI_GI = 'aikido.ui.gi';
const giSel = {};
function applicaGi(scelta, { ricordalo = true } = {}) {
  for (const [chi, attore] of [['tori', tori], ['uke', uke]]) {
    const nome = GI_COLORI[scelta[chi]] ? scelta[chi] : GI_ATTORI[chi];
    attore.setGi({ gi: GI_COLORI[nome] });
    giSel[chi].value = nome;
  }
  if (ricordalo) {
    try { localStorage.setItem(UI_GI, JSON.stringify(scelta)); } catch { /* finestra privata */ }
  }
  render();
}
for (const chi of ['tori', 'uke']) {
  giSel[chi] = el('select', { title: `Gi di ${chi}` },
    ...Object.keys(GI_COLORI).map((nome) => option(nome, `gi ${chi}: ${nome}`)));
  giSel[chi].addEventListener('click', (e) => e.stopPropagation());
  giSel[chi].addEventListener('change', () => applicaGi({ tori: giSel.tori.value, uke: giSel.uke.value }));
}
/** La scelta salvata, o quella di partenza se non c'e' o non si capisce. */
function giSalvato() {
  try {
    const v = JSON.parse(localStorage.getItem(UI_GI) ?? 'null');
    if (v && GI_COLORI[v.tori] && GI_COLORI[v.uke]) return v;
  } catch { /* scelta illeggibile: si riparte da quella di partenza */ }
  return { ...GI_ATTORI };
}
// Vista e inquadratura con i selettori; interruttori e porta dell'editor con il trasporto.
selectors.append(el('span', { className: 'sep' }), ...viewButtons, zoomBtn);
transport.append(el('span', { className: 'sep' }), el('label', {}, pixelCheck, ' Pixelart'), resSel,
  el('label', {}, contactsCheck, ' Linee di contatto'), schedaBtn, giSel.tori, giSel.uke);
// Il bottone c'e' sempre, perche' la porta dell'editor (edit.html) esiste sempre: e' Access a decidere chi
// la passa. Dove non c'e' dove salvare, l'editor non si apre e lo dice (vedi il controllo qui sotto):
// prima, sulla versione pubblicata, portava a un pannello vuoto e muto.
if (params.get('edit') !== '1') transport.append(editBtn);

// Quale commit sta guardando chi ha la pagina davanti.
//
// `V` esisteva gia' (vedi `versione()` in vite.config.js) ma viveva solo nelle chiamate all'API e nella
// traccia del server: dal sito non si poteva sapere se si stava vedendo il deploy nuovo o quello di prima.
// E' la PRIMA domanda quando una modifica pubblicata «non si vede», ed e' gia' costata un giro a vuoto:
// un deploy non finito o fallito non e' una pagina rotta, e' una pagina vecchia, e da fuori le due cose
// sono identiche. Qui la risposta e' scritta, e cliccandola si vede che cosa contiene quel commit.
if (V !== 'ignota') {
  transport.append(el('a', {
    className: 'versione',
    textContent: `ⓘ ${V}`,
    href: `https://github.com/theYoungApprentice/aikido-pixel/commit/${V}`,
    target: '_blank',
    rel: 'noreferrer',
    title: `Versione pubblicata: commit ${V}. Se una modifica non si vede, confrontalo con l'ultimo commit`
      + ' del repository: quando non coincidono, la pagina e\' vecchia e il posto da guardare e\' il log del deploy.',
  }));
}

// ---------------------------------------------------------------- avvio
fillAttacks();
// Editor manuale delle pose: `?edit=1`. Scrive le correzioni in data/authoring/<tipo>/<id>.edits.json
// passando dal server di sviluppo (scripts/authoring-server.mjs), quindi funziona solo con `npx vite`.
if (params.get('edit') === '1' && authoring) {
  const { PoseEditor } = await import('./editor/editor.js');
  // `onBuilt`: dopo "Compila" le pose sul disco sono cambiate, e quelle del bundle no. Il viewer se le
  // rifa' mandare, cosi' uscendo dall'editor non si vede la versione vecchia.
  editor = new PoseEditor({
    stage, player, pixel, pixelCheck, actors: { tori, uke }, onBuilt: (key) => refreshAnimation(key),
    // Il pannello e' una fascia della griglia della pagina, non una finestra sopra la scena.
    host: $('app'),
  });
}
const wanted = params.get('anim'); // es. ?anim=combo/tachi.katate-dori-ai-hanmi.ikkyo&t=2.4
const all = [...combos, ...moves, ...attackList, ...practices, ...extras];
const initial = all.find((e) => e.key === wanted) ?? all.find((e) => e.available) ?? null;
if (initial) {
  typeSel.value = initial.kind;
  fillAttacks();
  if (initial.kind === 'combo') attackSel.value = `${initial.position}.${initial.attackId}`;
  fillItems();
  itemSel.value = initial.key;
  select(initial);
} else {
  fillItems();
}
if (params.get('t')) player.seek(Number(params.get('t')));
if (params.get('view')) stage.setView(params.get('view'));
if (params.get('zoom') === 'hands') setFollow(true);
if (pixelCheck.checked) pixel.enable();
// Com'era lasciata l'ultima volta: scheda aperta e descrizione distesa, se non si e' mai toccato niente.
mostraScheda(ricordato(UI_SCHEDA, true));
pieghiDescrizione(ricordato(UI_DESCRIZIONE, false));
applicaGi(giSalvato(), { ricordalo: false });
// Chi arriva con ?edit=1 dove l'editor non puo' funzionare deve sapere perche', invece di trovarsi un
// pannello che non risponde. L'avviso sta in `startupNotice` e non direttamente nella riga, perche'
// altrimenti sparirebbe al primo cambio di tecnica.
if (params.get('edit') === '1' && !authoring) {
  startupNotice = authoringStato === 'login'
    // Qui si salverebbe, ma il cancello non ci conosce: di solito e' la sessione scaduta, oppure si e'
    // arrivati scrivendo `?edit=1` a mano invece di passare dalla porta. Dire "non c'e' dove salvare"
    // manderebbe a cercare un guasto che non c'e'.
    ? `Per correggere le pose qui serve l'autorizzazione, e Cloudflare Access non ti riconosce: la `
      + `sessione e' scaduta, oppure non sei passato dalla porta. Apri ${import.meta.env.BASE_URL}edit: `
      + 'ti fa riconoscere e ti riporta qui gia\' in editing. Il visualizzatore funziona, in sola lettura.'
    : 'L\'editor delle pose non e\' disponibile qui: non c\'e\' dove salvare le correzioni. '
      + 'Serve il server di authoring - `npx vite` nel progetto, oppure l\'autorizzazione sulla versione '
      + 'pubblicata. Il visualizzatore funziona, in sola lettura.';
  $('notice').textContent = startupNotice;
}
stage.start();

// Hook per i test automatici (scripts/check-pixel.mjs): rende un frame e legge i pixel
// nello stesso task, prima che il browser scarichi il drawing buffer.
window.__app = {
  readFrame() {
    stage.controls.update();
    stage.renderFn();
    const gl = stage.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const data = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
    // base64 a blocchi: molto piu' veloce di un array JSON per frame grandi.
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { w, h, b64: btoa(bin) };
  },
  pixel, player, stage, tori, uke,
  // Il catalogo serve ai controlli headless per vedere che cosa il viewer ha davvero in mano dopo una
  // compilazione (le pose del bundle vengono sostituite da quelle del server: vedi refreshAnimation).
  catalog: { animations },
  get current() { return current; },
  get editor() { return editor; },
};
