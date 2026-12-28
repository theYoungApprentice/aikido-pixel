// Editor manuale delle pose, dal browser: `?edit=1` nel viewer.
//
// Che cosa modifica: la SPEC di authoring (data/authoring/<tipo>/<id>.spec.json), non i giunti compilati.
// Le correzioni finiscono in <id>.edits.json (src/rig/edits.js), che build:poses applica sopra la spec
// generata: cosi' rigenerare la spec con scripts/authoring/*.mjs non cancella il lavoro fatto a mano.
//
// Come lavora: a ogni modifica ricompila la spec in memoria, con lo stesso codice di build:poses
// (`compileKeyframes`, un keyframe alla volta a partire da quello corretto), e la da' al player, fermo
// ESATTAMENTE sul keyframe scelto (player.seekKeyframe). Quello che si vede e' quindi quello che vedra'
// il viewer dopo `npm run build:poses`, non un'approssimazione dell'editor.
//
// Limiti dichiarati: l'editor non risolve niente da se', chiede al builder. Un bersaglio che il braccio
// non raggiunge resta scritto nella spec e viene segnalato, non spostato; lo stesso per il palmo, che il
// solutore del braccio tratta come una preferenza (il pannello dice di quanti gradi quello ottenuto si
// discosta da quello chiesto). Le regole delle fasi si verificano a richiesta ("Verifica regole"),
// perche' campionano l'animazione intera. Fasi, regole e invarianti non si modificano da qui: sono
// dichiarazioni sulla tecnica, non posizioni, e stanno nei generatori.

import * as THREE from 'three';
import { compileKeyframes } from '../rig/builder.js';
import { applyEdits, deepMerge, emptyEdits, kfKey } from '../rig/edits.js';
import { validateAnimation } from '../rig/schema.js';
import { checkInvariants } from '../rig/phases.js';
import { HAND_STATES } from '../rig/handposes.js';
import { bodyFor } from '../rig/skeleton.js';
import { blankSpec, expandActorSpec, expandKeyframe, expandSpec, POSE_BASE, POSE_BASE_NOMI } from '../rig/stance.js';
import { Handles } from './handles.js';
import { ACTOR_FIELDS, CREATABLE, handlesFor, measOf, neutralComp, uiRanges } from './fields.js';
import { HALF_TURN, mirrorActorSpec, reflection, rotation } from './mirror.js';
import { getPath, parsePath, patchFor, round, setPath } from './specpath.js';

const REACH_WARN = 0.03; // m: oltre questo il polso non arriva al bersaglio (come build:poses)
// Indirizzo del server di authoring, relativo al base dell'app: servita da una sottocartella (es.
// /aikido-pixel/app/) un percorso assoluto cercherebbe nella radice del dominio.
const API = `${import.meta.env.BASE_URL}api/authoring`;
// Versione di questo bundle (vedi `versione()` in vite.config.js): viaggia in ogni chiamata che scrive e in
// ogni appunto, cosi' dalla traccia si vede quale codice sta eseguendo il browser.
const V = typeof __VERSIONE__ === 'string' ? __VERSIONE__ : 'ignota';
/** Dove il browser tiene la parola d'ordine dell'editor, quando il sito non ha Cloudflare Access davanti. */
const TOKEN_KEY = 'aikido.editToken';
/** Altezza della fascia del pannello, scelta trascinandone il bordo: resta quella al ricaricamento. */
const ALTEZZA_KEY = 'aikido.editorAltezza';
const ALTEZZA_DEFAULT = 280;
const ALTEZZA_MIN = 92;
/** Fascia ripiegata: resta la sola testata, per guardare la scena senza chiudere l'editor. */
const CHIUSO_KEY = 'aikido.editorChiuso';
const PALM_WARN = 15; // gradi: oltre questo il palmo ottenuto non e' quello chiesto
// Soglie NOSTRE, non misurate: nelle fonti del progetto (refs/) non c'e' un'ampiezza validata per la
// torsione fra spalle e bacino (c'e' solo la colonna cervicale, cioe' il collo) ne' per quanto la testa
// possa staccarsi dall'asse del busto. Servono a far notare una posa che nessuno assume, non a vietarla:
// l'editor avvisa e lascia fare, come fa build:poses con le gambe.
const TWIST_WARN = 45; // gradi di rotazione delle spalle rispetto al bacino
const HEAD_WARN = 60; // gradi fra la direzione della testa e l'asse del busto

// I due campi che una posa base non puo' dare, perche' sono quelli che riceve: dove sta il bacino e da
// che parte guarda. Restano sempre scritti nel keyframe (vedi POSE_BASE in src/rig/stance.js).
const ANCORA = ['root', 'yaw'];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const option = (value, text, extra = {}) => el('option', { value, textContent: text, ...extra });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/**
 * Quante cifre mostrare per un campo con quel passo. I metri si scrivono con i millimetri perche' le
 * maniglie li scrivono al millimetro (`round(n, 3)`): mostrarne due arrotonderebbe a schermo un valore
 * che nella spec e' piu' preciso, e si crederebbe di leggere il numero vero.
 */
const cifre = (step) => (step >= 1 ? 0 : (step >= 0.05 ? 2 : 3));
const mostra = (v, step) => (v === null || v === undefined ? '—' : Number(v).toFixed(cifre(step)));

export class PoseEditor {
  constructor({ stage, player, pixel, pixelCheck, actors, onBuilt, host }) {
    this.stage = stage;
    this.player = player;
    this.pixel = pixel;
    this.pixelCheck = pixelCheck;
    this.actors = actors ?? {};
    // Chiamata dopo "Compila": il viewer si rifa' mandare le pose, che nel bundle sono quelle vecchie.
    this.onBuilt = onBuilt ?? (() => {});
    // Parola d'ordine per scrivere, dove il sito non ha Access davanti (vedi `write`). Vuota = non serve,
    // o non la si e' ancora data: lo dira' il primo salvataggio.
    this.editToken = (() => {
      try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; }
    })();
    this.authNeeded = false;
    this.entry = null;
    this.baseSpec = null;
    this.edits = null;
    this.spec = null;
    this.anim = null;
    this.keys = [];
    this.compiled = null; // { keyframes, states } per keyframe: la cache della compilazione
    this.ranges = null; // corsa dei cursori del pannello, ricavata dal corpo e dalla tecnica aperta
    this.job = 0; // numero del lavoro di compilazione in corso (per annullare quelli superati)
    this.openJob = 0; // numero dell'apertura in corso (due selezioni ravvicinate si accavallano)
    this.pending = 0;
    this.kf = 0;
    this.curKey = null;
    this.actor = 'tori';
    this.undo = [];
    this.saved = true;

    // Le maniglie si prendono con il puntatore sul canvas: con il pass pixelart il canvas e' un
    // ingrandimento intero di un render target piu' piccolo, quindi il punto cliccato non corrisponde
    // piu' al raggio. In editing la pixelart resta spenta (e il viewer lo dice).
    if (pixel.enabled) pixel.disable();
    if (pixelCheck) { pixelCheck.checked = false; pixelCheck.disabled = true; }

    this.handles = new Handles(stage, {
      onSelect: (id) => this.selectHandle(id),
      onMove: (id, pos) => this.previewHandle(id, pos),
      onCommit: (id, pos) => this.commitHandle(id, pos),
    });
    this.selectedHandle = null;
    // Scheletro fisso del pannello: il bordo da trascinare e la testata non si rifanno a ogni ridisegno,
    // cosi' il trascinamento in corso non perde l'elemento sotto il dito. Solo il corpo si ricostruisce.
    this.grip = el('div', {
      className: 'ed-grip',
      title: 'Trascina per cambiare l\'altezza del pannello (doppio clic: torna alla misura di partenza)',
    });
    this.grip.addEventListener('pointerdown', (e) => this.avviaRidimensiona(e));
    this.head = el('div', { className: 'ed-head' });
    // I comandi stanno in una fascia orizzontale sotto la testata, non in colonna con i campi: sono le
    // azioni, e vanno tenute tutte sott'occhio mentre i campi scorrono.
    this.comandi = el('div', { className: 'ed-comandi' });
    this.body = el('div', { className: 'ed-corpo' });
    this.panel = el('div', { id: 'editor' }, this.grip, this.head, this.comandi, this.body);
    // Il pannello sta DENTRO la griglia della pagina, non sopra: cosi' la scena si restringe da se' e
    // non c'e' una seconda misura da tenere in pari con la sua (prima erano due 400 px in due punti).
    (host ?? document.body).append(this.panel);
    document.body.classList.add('editing');
    this.setAltezza(Number((() => {
      try { return localStorage.getItem(ALTEZZA_KEY); } catch { return null; }
    })()) || ALTEZZA_DEFAULT);
    this.piega((() => {
      try { return localStorage.getItem(CHIUSO_KEY) === '1'; } catch { return false; }
    })(), { disegna: false });
    this.player.onChange(() => this.syncHandles());
    window.addEventListener('beforeunload', (e) => {
      if (!this.saved) e.preventDefault(); // correzioni non salvate: il browser chiede conferma
    });
  }

  // ------------------------------------------------------------------ caricamento
  async open(entry) {
    // Cambiare tecnica senza salvare butterebbe via le correzioni fatte: si salvano da se'. Non cambia
    // niente di quello che si vede (le correzioni arrivano al viewer solo con "Compila"), e l'alternativa
    // e' perdere mezz'ora di lavoro per aver toccato un menu.
    if (this.entry && !this.saved && this.edits) await this.save();
    // Due aperture possono accavallarsi: all'avvio il viewer sceglie prima il primo elemento della lista
    // e subito dopo la voce chiesta nell'URL. Senza questo numero d'ordine vince quella che risponde per
    // ultima, e il pannello finisce per mostrare la spec di una voce e il nome di un'altra.
    const job = ++this.openJob;
    this.entry = entry;
    this.baseSpec = null;
    this.edits = null;
    this.spec = null;
    this.rawSpec = null;
    this.posaError = null;
    this.anim = null;
    this.compiled = null;
    this.ranges = null;
    this.keys = [];
    this.kf = 0;
    this.curKey = null;
    this.undo = [];
    this.saved = true;
    this.buildLog = null;
    this.handles.set([]);
    if (!entry) return this.draw('Nessuna voce selezionata.');
    this.draw('Carico la spec…');
    let data;
    try {
      const res = await fetch(`${API}/${entry.kind}/${encodeURIComponent(entry.id)}`);
      if (job !== this.openJob) return undefined; // un'apertura piu' recente ha gia' preso il posto
      data = await res.json();
      if (res.status === 404) {
        // Non c'e' ancora: si puo' cominciarla da qui. Senza, l'editor saprebbe solo correggere quello
        // che un generatore ha gia' prodotto, e le voci del programma ancora da fare resterebbero fuori.
        this.missing = entry;
        await this.loadLibrary();
        if (job !== this.openJob) return undefined;
        return this.draw(`«${entry.name ?? entry.id}» non ha ancora una spec: si puo' crearla qui sotto.`);
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    } catch (e) {
      if (job !== this.openJob) return undefined;
      return this.draw(`Niente spec per questa voce: ${e.message}. L'editor lavora sulle spec di
        data/authoring (le tracce .solved e .cleanup non ne hanno).`);
    }
    this.missing = null;
    this.baseSpec = data.spec;
    this.edits = data.edits ?? emptyEdits(data.spec.id);
    this.curKey = null;
    this.actor = data.spec.actors.includes(this.actor) ? this.actor : data.spec.actors[0];
    await this.loadLibrary();
    if (job !== this.openJob) return undefined;
    // Si apre sul keyframe che si stava guardando nel viewer (il bottone "Editor pose" passa `t`),
    // non sempre sul primo: chi arriva qui ha gia' visto il punto che non gli torna.
    const wantT = Number(new URLSearchParams(location.search).get('t'));
    if (Number.isFinite(wantT) && wantT > 0) {
      const pre = applyEdits(this.baseSpec, this.edits);
      let best = 0;
      pre.spec.keyframes.forEach((kf, i) => {
        if (Math.abs(kf.t - wantT) < Math.abs(pre.spec.keyframes[best].t - wantT)) best = i;
      });
      this.curKey = pre.keys[best];
    }
    this.recompile();
    this.draw(`Spec caricata: ${this.spec.keyframes.length} keyframe.`);
    // Nella traccia: il pannello e' arrivato in fondo all'apertura, quindi i bottoni ci sono. Senza questa
    // riga, un pannello aperto a meta' e un pannello completo i cui bottoni non rispondono si somigliano
    // troppo, e si perde tempo a cercare il guasto nel posto sbagliato.
    this.nota(`editor aperto: ${this.entry.kind}/${this.entry.id}, ${this.spec.keyframes.length} keyframe`);
  }

  /** Spec fusa (generata + correzioni) e sua compilazione; aggiorna player, maniglie e pannello. */
  recompile({ from = 0 } = {}) {
    const prevKeys = this.keys ?? [];
    const applied = applyEdits(this.baseSpec, this.edits);
    // Due viste della stessa spec: `rawSpec` com'e' scritta, con i riferimenti alle pose base ancora per
    // nome, e `spec` con quei riferimenti risolti. Il pannello, le maniglie e il compilatore usano la
    // seconda, perche' lavorano sui numeri; chi deve sapere da dove viene un valore (il titolo del campo,
    // l'azzeramento, la copia di un keyframe) usa la prima.
    this.rawSpec = applied.spec;
    try {
      this.spec = expandSpec(applied.spec);
      this.posaError = null;
    } catch (e) {
      // Un nome di posa sbagliato arriva solo da "Applica JSON": si dice e si va avanti con la spec
      // com'e', invece di lasciare l'editor senza pannello.
      this.spec = applied.spec;
      this.posaError = e?.message ?? String(e);
    }
    this.keys = applied.keys;
    this.orphans = applied.orphans;
    // La corsa dei cursori si calcola una volta per tecnica aperta, non a ogni ridisegno: ricavarla
    // ogni volta dalla spec corretta farebbe cambiare la scala sotto il cursore mentre lo si usa.
    if (!this.ranges) this.ranges = uiRanges(this.spec);
    // Il keyframe su cui si sta lavorando si ritrova per CHIAVE: cambiargli il tempo lo fa cambiare di
    // posto nell'elenco (i keyframe sono ordinati per tempo), e l'indice da solo punterebbe a un altro.
    const byKey = this.keys.indexOf(this.curKey);
    this.kf = byKey >= 0 ? byKey : Math.min(this.kf, this.spec.keyframes.length - 1);
    this.curKey = this.keys[this.kf];
    this.violations = null; // le regole vanno ricontrollate dopo ogni modifica
    this.realign(prevKeys);
    this.compileFrom(Math.min(from, this.kf));
  }

  /**
   * Riallinea le pose gia' compilate sulle chiavi nuove, dopo un'aggiunta, una rimozione o un cambio di
   * tempo: quelle che non si sono spostate restano, le altre tornano da compilare. Lo stato di
   * continuita' si tiene solo dove l'indice non e' cambiato, perche' e' la catena dei keyframe
   * precedenti a produrlo.
   */
  realign(prevKeys) {
    if (!this.compiled) {
      this.compiled = {
        keyframes: new Array(this.spec.keyframes.length).fill(null),
        states: new Array(this.spec.keyframes.length).fill(null),
      };
      return;
    }
    const old = new Map(prevKeys.map((k, i) => [k, i]));
    const keyframes = [];
    const states = [];
    this.keys.forEach((k, i) => {
      const j = old.get(k);
      keyframes.push(j === undefined ? null : this.compiled.keyframes[j]);
      states.push(j === i ? this.compiled.states[j] : null);
    });
    this.compiled = { keyframes, states };
  }

  /**
   * Ricompila i keyframe da `from` in avanti, UNO ALLA VOLTA, restituendo il controllo al browser fra
   * uno e l'altro: una posa costa circa 0,12 s (IK, prese, limiti) e la tecnica intera cinque secondi,
   * che bloccherebbero il pannello a ogni trascinamento. Il keyframe che si sta correggendo e' il primo
   * della fila, quindi si vede subito; il resto arriva dietro. Una modifica nuova annulla il lavoro in
   * corso (`job`).
   */
  async compileFrom(from) {
    const job = ++this.job;
    const n = this.spec.keyframes.length;
    let start = Math.max(0, Math.min(from, n - 1));
    // Si torna indietro finche' il keyframe precedente non ha posa e stato: senza di quelli non si puo'
    // ripartire da li' (succede dopo un'aggiunta o una rimozione, che spostano tutto quel che segue).
    while (start > 0 && !(this.compiled.keyframes[start - 1] && this.compiled.states[start - 1])) start--;
    this.compileError = null;
    for (let i = start; i < n; i++) {
      if (job !== this.job) return; // una correzione piu' recente ha reso inutile questo lavoro
      this.pending = n - i;
      try {
        const state = i > 0 ? this.compiled.states[i - 1] : null;
        const out = compileKeyframes(this.spec, { from: i, count: 1, state });
        this.compiled.keyframes[i] = out.keyframes[0];
        this.compiled.states[i] = out.states[0];
      } catch (e) {
        this.compileError = `keyframe ${i}: ${String(e?.message ?? e)}`;
        this.pending = 0;
        this.draw();
        return;
      }
      // Appena il keyframe corretto e' pronto si aggiorna la scena; poi ogni quattro pose, per non
      // ridisegnare il pannello trenta volte di fila.
      if (i === this.kf || i === n - 1 || (i - start) % 4 === 0) this.publish();
      await new Promise((r) => setTimeout(r, 0));
    }
    if (job !== this.job) return;
    this.pending = 0;
    this.publish();
  }

  /** Da' al player l'animazione compilata finora e ridisegna pannello e maniglie. */
  publish() {
    const keyframes = this.compiled.keyframes.filter(Boolean);
    if (keyframes.length === this.spec.keyframes.length) {
      this.anim = { ...this.spec, schemaVersion: this.spec.schemaVersion ?? 1, keyframes };
      this.errors = validateAnimation(this.anim);
      this.player.setAnimation(this.anim);
      this.player.seekKeyframe(this.spec.keyframes[this.kf].t);
    } else if (this.compiled.keyframes[this.kf]) {
      // Compilazione ancora incompleta: si mostra comunque il keyframe su cui si lavora, da solo.
      const one = this.compiled.keyframes[this.kf];
      this.anim = { ...this.spec, schemaVersion: 1, phases: [], keyframes: [{ ...one, t: 0 }] };
      this.errors = [];
      this.player.setAnimation(this.anim);
      this.player.seekKeyframe(0);
    }
    this.syncHandles();
    this.draw();
  }

  get keyframe() { return this.spec?.keyframes[this.kf] ?? null; }
  /** Il keyframe corrente come e' SCRITTO: i riferimenti alle pose base non sono ancora risolti. */
  get rawKeyframe() { return this.rawSpec?.keyframes[this.kf] ?? null; }
  /** Nome della posa base da cui l'attore corrente eredita in questo keyframe, o null. */
  get posaBase() { return this.rawKeyframe?.[this.actor]?.posa ?? null; }
  get key() { return this.keys?.[this.kf] ?? null; }
  /** Posa compilata del keyframe corrente (null finche' non e' pronta). */
  get compiledKf() { return this.compiled?.keyframes[this.kf] ?? null; }
  /** Indice del keyframe nell'elenco degli aggiunti a mano, o -1 se viene dal generatore. */
  get insertIndex() {
    const k = this.key;
    return (this.edits?.insert ?? []).findIndex((kf) => kfKey(kf) === k);
  }

  // ------------------------------------------------------------------ scrittura
  pushUndo() {
    this.undo.push(JSON.stringify(this.edits));
    if (this.undo.length > 60) this.undo.shift();
    this.saved = false;
  }

  /**
   * Registra un gruppo di scritture (percorsi dalla radice del keyframe) nelle correzioni.
   * Un keyframe aggiunto a mano si corregge in loco; uno del generatore prende una patch con il solo
   * ramo toccato, cosi' tutto il resto continua a venire dal generatore.
   */
  applyWrites(writes) {
    const i = this.insertIndex;
    for (const { path, value } of writes) {
      if (i >= 0) this.edits.insert[i] = setPath(this.edits.insert[i], path, value);
      else this.edits.patch[this.key] = deepMerge(this.edits.patch[this.key] ?? {}, patchFor(this.keyframe, path, value));
    }
  }

  /** Scrive un campo della spec (percorso dalla radice del keyframe) e ricompila. */
  write(path, value) {
    this.pushUndo();
    // Serve all'azzeramento col doppio clic: il primo dei due clic puo' aver gia' mosso il cursore.
    this.lastWrite = { path, at: Date.now() };
    this.applyWrites([{ path, value }]);
    this.recompile({ from: this.kf });
  }

  /** Scrive un campo dell'attore corrente. */
  writeActor(path, value) { this.write(`${this.actor}.${path}`, value); }

  /**
   * TOGLIE un campo dalle correzioni, invece di metterlo a `null`. Sono due cose diverse e vanno tenute
   * distinte: `null` vuol dire «questo campo non c'e'», e lo toglie anche alla posa base da cui il
   * keyframe eredita; cancellarlo vuol dire «non lo correggo piu'», e lo fa tornare a venire da dove
   * veniva prima, cioe' dalla spec generata o dalla posa base.
   *
   * Il percorso si ferma all'array (`tori.feet.r`, mai `tori.feet.r.2`): dentro un array la patch porta
   * sempre il punto intero (vedi `patchFor`), quindi una componente sola non e' una foglia da cancellare.
   *
   * Non spinge l'annullamento e non ricompila: lo fa chi chiama, una volta sola anche per piu' campi.
   */
  dropFromEdits(path) {
    const keys = parsePath(path);
    const drop = (node, i) => {
      if (node === null || node === undefined || typeof node !== 'object') return node;
      const k = keys[i];
      if (!(k in node)) return node;
      const out = { ...node };
      if (i + 1 < keys.length) {
        const child = drop(node[k], i + 1);
        if (child === node[k]) return node;
        if (child === undefined) delete out[k]; else out[k] = child;
      } else {
        delete out[k];
      }
      // Un ramo rimasto vuoto sparisce: una patch `{"tori":{}}` direbbe che il keyframe e' corretto
      // quando non lo e' piu'.
      return Object.keys(out).length ? out : undefined;
    };
    const i = this.insertIndex;
    if (i >= 0) this.edits.insert[i] = drop(this.edits.insert[i], 0) ?? {};
    else {
      const next = drop(this.edits.patch[this.key] ?? {}, 0);
      if (next === undefined) delete this.edits.patch[this.key];
      else this.edits.patch[this.key] = next;
    }
  }

  /** Toglie un campo dalle correzioni e ricompila. */
  clearPath(path) {
    this.pushUndo();
    this.lastWrite = { path, at: Date.now() };
    this.dropFromEdits(path);
    this.recompile({ from: this.kf });
  }

  /** Toglie un campo dell'attore corrente dalle correzioni. */
  clearActorPath(path) { this.clearPath(`${this.actor}.${path}`); }

  /**
   * I campi che in questo keyframe risultano corretti a mano, come percorsi dalla radice del keyframe
   * (es. `tori.feet.l`). Sono le foglie delle correzioni: un array conta come foglia, perche' un piede
   * o un punto si porta avanti intero, non componente per componente.
   * Tempo, identificativo, etichetta e `minor` restano fuori: appartengono al keyframe, non alla posa, e
   * copiarli sul successivo gli cambierebbe l'istante in cui si trova (due keyframe allo stesso tempo).
   */
  editedPaths() {
    const source = this.insertIndex >= 0 ? this.edits.insert[this.insertIndex] : this.edits.patch[this.key];
    if (!source) return [];
    const out = [];
    const walk = (node, prefix) => {
      for (const [k, v] of Object.entries(node)) {
        if (!prefix && ['t', 'id', 'label', 'minor', 'note'].includes(k)) continue;
        const path = prefix ? `${prefix}.${k}` : k;
        if (v !== null && typeof v === 'object' && !Array.isArray(v)) walk(v, path);
        else out.push(path);
      }
    };
    walk(source, '');
    return out;
  }

  /**
   * I campi della spec che una maniglia governa (es. la maniglia del bacino ne governa due, `root` e
   * `hip`). Si ricavano chiedendo alla maniglia che cosa scriverebbe per la posizione in cui gia' si
   * trova: la stessa funzione del trascinamento, quindi non c'e' un secondo elenco da tenere in pari.
   */
  handlePaths(id) {
    const d = this.handles.descOf(id);
    if (!d) return [];
    return d.write(d.pos).map(({ path }) => `${this.actor}.${path}`);
  }

  /**
   * Porta delle correzioni di questo keyframe su quello dopo e ci si sposta: una gamba sistemata al
   * keyframe 0 la si ritrova uguale all'1, da cui continuare. Premendolo piu' volte la correzione
   * cammina in avanti di keyframe in keyframe (un piede piantato resta fermo per tutta l'uscita).
   * Copia i VALORI, non lo spostamento: il campo nel keyframe dopo diventa identico a questo.
   * Senza argomenti porta avanti tutte le correzioni del keyframe; con `paths`, solo quei campi.
   */
  copyToNext(paths = null) {
    const list = paths ?? this.editedPaths();
    if (!list.length || this.kf + 1 >= this.spec.keyframes.length) return;
    // I valori si leggono PRIMA di cambiare keyframe: dopo, `this.keyframe` e' gia' quello dopo.
    const writes = list.map((path) => ({ path, value: structuredClone(getPath(this.keyframe, path)) }))
      .filter((w) => w.value !== undefined);
    this.pushUndo();
    const from = this.kf;
    this.kf += 1;
    this.curKey = this.keys[this.kf];
    this.applyWrites(writes);
    this.recompile({ from });
    this.draw(`Copiati sul keyframe ${this.kf}: ${writes.map((w) => w.path).join(', ')}`);
  }

  /**
   * Gira il piede sul posto di `deg` gradi: e' il quarto numero di `feet` (l'orientamento nel mondo), e
   * nel builder decide dove punta la punta. La caviglia non si sposta, come un pivot sull'avampiede.
   */
  rotateFoot(side, deg) {
    const spec = this.spec.keyframes[this.kf][this.actor];
    const f = getPath(spec, `feet.${side}`);
    if (!f) return this.draw(`${this.actor} non ha un piede ${side} da girare in questo keyframe (e' in ginocchio?).`);
    const y = ((Math.round((f[3] ?? spec.yaw ?? 0) + deg) % 360) + 540) % 360 - 180;
    return this.writeActor(`feet.${side}`, [f[0], f[1], f[2] ?? 0, y]);
  }

  /**
   * Il gomito verso il basso: la regola numero uno di tori, quella che nessuna correzione deve rompere.
   * Scrive la direzione preferita del gomito, che il solutore del braccio rispetta se la posa lo permette
   * (se non lo permette lo dice la regola `elbowBelow` delle fasi, con "Verifica regole").
   */
  elbowDown(side) {
    this.writeActor(`elbow.${side}`, [0, -1, 0]);
  }

  /**
   * Ruota il palmo attorno all'asse dell'avambraccio (gomito -> polso), di `deg` gradi: e' la
   * prono-supinazione, il movimento con cui la mano "si gira" senza spostare il braccio. Parte dal palmo
   * scritto nella spec; se non c'e', da quello che la mano ha adesso sul rig, cosi' il primo clic non
   * fa saltare la mano altrove.
   */
  rotatePalm(side, deg) {
    const j = this.compiledKf?.[this.actor]?.joints;
    if (!j) return;
    const spec = this.spec.keyframes[this.kf][this.actor];
    const cur = getPath(spec, `hand.${side}.palm`) ?? this.achievedPalm(this.actor, side)?.toArray();
    if (!cur) return;
    const w = j[`${side}Wrist`];
    const e = j[`${side}Elbow`];
    const axis = new THREE.Vector3(w[0] - e[0], w[1] - e[1], w[2] - e[2]).normalize();
    const v = new THREE.Vector3(...cur).normalize().applyAxisAngle(axis, (deg * Math.PI) / 180);
    this.writeActor(`hand.${side}.palm`, [round(v.x), round(v.y), round(v.z)]);
  }

  /**
   * Sostituisce la posa di un attore nel keyframe corrente. Sostituisce, non fonde: i campi che aveva e
   * che la posa nuova non ha se ne vanno. Senza, resterebbero in piedi pezzi della posa vecchia - un piede
   * inginocchiato, una mano appoggiata - e il risultato non sarebbe ne' la posa nuova ne' quella di prima.
   *
   * Se ne vanno in due modi diversi, e la differenza conta quando la posa nuova fa riferimento a una posa
   * base. Un campo che sta nelle CORREZIONI si cancella, cosi' il posto lo prende la posa base; uno scritto
   * dal GENERATORE si puo' solo mettere a `null`, e li' la posa base non lo copre piu' (le correzioni non
   * sanno togliere quello che il generatore scrive). Prima si guardava la posa nuova come e' scritta, non
   * espansa, quindi sostituire con un riferimento lasciava in piedi la posa vecchia e il riferimento non
   * faceva niente: una posa «sostituita» che resta quella di prima.
   */
  replaceActorPose(actor, copy) {
    let espansa = copy;
    try {
      espansa = expandActorSpec(copy, { actor, dove: `${this.key} ${actor}` });
    } catch (e) {
      return this.draw(`Posa non applicata: ${e?.message ?? e}`);
    }
    const scritti = this.rawSpec?.keyframes[this.kf]?.[actor] ?? this.spec.keyframes[this.kf][actor] ?? {};
    const inserito = this.insertIndex >= 0;
    const writes = Object.entries(copy).map(([k, v]) => ({ path: `${actor}.${k}`, value: v }));
    const vanno = Object.keys(scritti).filter((k) => !(k in copy) && !(k in espansa));
    const cancella = Object.keys(scritti).filter((k) => !(k in copy) && (k in espansa));
    for (const k of vanno) writes.push({ path: `${actor}.${k}`, value: null });
    this.pushUndo();
    this.applyWrites(writes);
    // I campi che la posa base rimpiazza si CANCELLANO (vedi sopra): azzerarli li toglierebbe anche a lei.
    const persi = [];
    for (const k of cancella) {
      if (inserito || getPath(this.baseSpec?.keyframes.find((x) => kfKey(x) === this.key)?.[actor] ?? {}, k) === undefined) {
        this.dropFromEdits(`${actor}.${k}`);
      } else persi.push(k);
    }
    this.recompile({ from: this.kf });
    if (persi.length) {
      return this.draw(`Posa messa su ${actor}, ma ${persi.length} campi restano quelli di prima perche' li`
        + ` scrive il generatore e le correzioni non sanno toglierli: ${persi.join(', ')}.`);
    }
    return undefined;
  }

  /**
   * Copia la posa dell'attore corrente sull'altro, davanti a lui: `ai` = ai-hanmi (mezzo giro, stesso
   * piede avanti), altrimenti gyaku-hanmi (riflessione, piede opposto). Vedi mirror.js per la geometria.
   */
  copyPoseToOther(ai = true) {
    const other = this.spec.actors.find((a) => a !== this.actor);
    if (!other) return;
    const src = this.spec.keyframes[this.kf][this.actor];
    const dst = this.spec.keyframes[this.kf][other] ?? {};
    const a = src.root ?? [0, 0];
    const b = dst.root ?? [0, 1];
    const center = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const n = [b[0] - a[0], b[1] - a[1]];
    if (!ai && Math.hypot(n[0], n[1]) < 1e-6) {
      return this.draw('I due attori sono nello stesso punto: non c\'e\' un piano fra loro su cui riflettere.');
    }
    const copy = mirrorActorSpec(src, {
      M: ai ? HALF_TURN : reflection(n),
      center,
      swap: !ai,
      actors: { [this.actor]: other, [other]: this.actor },
    });
    this.replaceActorPose(other, copy);
    return this.draw(`Posa di ${this.actor} copiata su ${other} (${ai ? 'ai-hanmi, stesso piede avanti' : 'gyaku-hanmi, piede opposto'}).`);
  }

  /** Elenco delle spec da cui si puo' pescare una posa (menu "importa da"). */
  async loadLibrary() {
    try {
      const res = await fetch(`${API}/list`);
      const data = await res.json();
      this.library = (data.specs ?? []).filter((s) => !(s.kind === this.entry?.kind && s.id === this.entry?.id));
      this.libSel = this.library[0] ? `${this.library[0].kind}/${this.library[0].id}` : null;
      this.libKf = 0;
    } catch {
      this.library = [];
    }
  }

  get librarySpec() {
    return (this.library ?? []).find((s) => `${s.kind}/${s.id}` === this.libSel) ?? null;
  }

  /**
   * Prende una posa da un altro file e la mette sull'attore corrente: e' il modo in cui un movimento
   * base (tai sabaki, un attore solo) entra in una tecnica a due.
   * `dovEra = true` la porta dove l'attore si trova adesso (stessa posizione e stesso verso del bacino,
   * il resto della posa ruotato e traslato di conseguenza); `false` la mette dove stava nel suo file.
   */
  async importPose(dovEra = true) {
    const s = this.librarySpec;
    if (!s) return;
    this.draw('Carico la posa…');
    const res = await fetch(`${API}/${s.kind}/${encodeURIComponent(s.id)}`);
    const data = await res.json();
    if (!res.ok) return this.draw(`Non riesco a leggere ${s.kind}/${s.id}: ${data.error}`);
    const merged = applyEdits(data.spec, data.edits).spec;
    const kf = merged.keyframes[Math.min(this.libKf, merged.keyframes.length - 1)];
    const from = s.actors.includes(this.actor) ? this.actor : s.actors[0];
    let copy = structuredClone(kf[from]);
    if (dovEra) {
      const here = this.spec.keyframes[this.kf][this.actor] ?? {};
      const srcRoot = copy.root ?? [0, 0];
      const dstRoot = here.root ?? srcRoot;
      copy = mirrorActorSpec(copy, {
        M: rotation((here.yaw ?? 0) - (copy.yaw ?? 0)),
        center: srcRoot,
        move: [dstRoot[0] - srcRoot[0], dstRoot[1] - srcRoot[1]],
        actors: from === this.actor ? {} : { [from]: this.actor },
      });
    } else if (from !== this.actor) {
      copy = mirrorActorSpec(copy, { M: rotation(0), center: copy.root ?? [0, 0], actors: { [from]: this.actor } });
    }
    this.replaceActorPose(this.actor, copy);
    return this.draw(`Importata su ${this.actor}: ${s.title} / keyframe ${this.libKf} (${kf.label?.slice(0, 40) ?? ''})`
      + (dovEra ? ', portata dove si trovava' : ', com\'era nel suo file'));
  }

  /**
   * Crea la spec di una voce che non ce l'ha: un keyframe con gli attori in guardia (src/rig/stance.js),
   * valido e gia' compilabile. Da li' si aggiungono keyframe e si correggono le pose come per le altre.
   * `actors` = ['tori'] per un movimento che si fa da soli, ['tori', 'uke'] per una tecnica.
   */
  async createSpec(actors) {
    const e = this.missing;
    if (!e) return;
    const spec = blankSpec({ id: e.id, kind: e.kind, actors, title: e.name ?? e.id });
    this.draw('Creo la spec…');
    const { ok, data } = await this.apiWrite(`${e.kind}/${encodeURIComponent(e.id)}`, { method: 'POST', body: spec });
    if (!ok) return this.draw(`Non creata: ${data.error}`);
    this.missing = null;
    await this.open(e);
    return this.draw(`Creata ${data.file}. Un keyframe in guardia: aggiungi gli step e correggi le pose.`);
  }

  undoLast() {
    if (!this.undo.length) return;
    this.edits = JSON.parse(this.undo.pop());
    this.saved = false;
    this.recompile();
  }

  resetKeyframe() {
    const i = this.insertIndex;
    this.pushUndo();
    if (i >= 0) this.edits.insert.splice(i, 1);
    else delete this.edits.patch[this.key];
    this.recompile({ from: this.kf });
  }

  /**
   * Il keyframe come lo ha scritto il GENERATORE, senza le correzioni a mano: il riferimento
   * dell'azzeramento. Si cerca per chiave, non per indice, perche' le correzioni possono aver aggiunto
   * o tolto keyframe e spostato tutto quello che segue.
   */
  generatedKeyframe() {
    if (!this.baseSpec || this.key === null) return null;
    const kf = this.baseSpec.keyframes.find((k) => kfKey(k) === this.key) ?? null;
    // Espanso come la spec fusa: il riferimento dell'azzeramento dev'essere un numero da confrontare, e
    // per un campo che eredita quel numero e' quello della posa base.
    try {
      return expandKeyframe(kf, this.baseSpec.actors, this.key);
    } catch {
      return kf;
    }
  }

  /**
   * Il valore a cui un campo torna quando si annulla la correzione: quello della spec generata se questo
   * keyframe ce l'ha, altrimenti quello della posa base.
   *
   * La seconda strada serve ai keyframe AGGIUNTI A MANO, che nella spec generata non esistono: senza,
   * l'azzeramento cadeva sul valore di riposo del builder e scriveva un numero che nessuno aveva chiesto
   * (misurato dal controllo: bacino a 0,896 m invece degli 0,86 della guardia).
   */
  valoreRiferimento(path) {
    const gen = getPath(this.generatedKeyframe()?.[this.actor] ?? {}, path);
    if (gen !== undefined && gen !== null) return gen;
    const posa = this.posaBase;
    if (!posa) return undefined;
    const a = this.keyframe?.[this.actor] ?? {};
    return getPath(POSE_BASE[posa].campi({ root: a.root ?? [0, 0], yaw: a.yaw ?? 0, actor: this.actor }), path);
  }

  /**
   * La posa base da cui un campo VERREBBE se non lo correggesse nessuno, o null. Guarda solo la spec
   * generata, non le correzioni: serve a sapere dove torna un campo quando si cancella la sua correzione.
   */
  daPosaBase(path) {
    const posa = this.posaBase;
    if (!posa) return null;
    const gen = this.baseSpec?.keyframes.find((k) => kfKey(k) === this.key) ?? null;
    return getPath(gen?.[this.actor] ?? {}, path) === undefined ? posa : null;
  }

  /**
   * La posa base da cui un campo sta ereditando ADESSO, o null. Vero quando il valore che si vede non e'
   * scritto da nessuna parte — ne' dal generatore ne' dalle correzioni — e arriva dalla posa a cui il
   * keyframe fa riferimento. Serve a scriverlo nel titolo del cursore: un numero che si muove da solo
   * quando qualcun altro corregge la guardia e' una sorpresa, a meno che non sia dichiarato dove si vede.
   */
  ereditato(path) {
    if (getPath(this.rawKeyframe?.[this.actor] ?? {}, path) !== undefined) return null;
    return this.daPosaBase(path);
  }

  /**
   * Azzera UNA componente di un campo: doppio clic sul suo cursore.
   *
   * Azzerare qui non vuol dire «metti zero»: in questo editor il neutro di un parametro e' il valore che
   * il campo aveva PRIMA delle correzioni a mano, perche' la spec la scrive un generatore e l'editor ci
   * mette sopra solo le differenze. Quindi:
   *   - se la spec generata ha quel numero, si torna a quello (annulla la correzione, non il generatore);
   *   - se non ce l'ha ma il neutro e' un valore dichiarato nel builder (l'alzata del piede e' 0, il verso
   *     del piede segue il bacino), si torna a quello;
   *   - se non ce l'ha e il neutro «non e' un numero» — braccio rilassato, gomito, palmo, testa: li decide
   *     il solutore — allora si toglie il campo intero, che e' l'unico modo di restituirgli la scelta, e
   *     il pannello lo dice invece di far sparire due numeri senza spiegazione.
   */
  resetComponent(f, i) {
    const aSpec = this.keyframe?.[this.actor] ?? {};
    const cur = getPath(aSpec, f.path);
    if (cur === undefined || cur === null) return;
    const nome = f.comps?.[i] ? `${f.label} (${f.comps[i]})` : f.label;
    // Il primo clic del doppio clic puo' aver gia' spostato il cursore e scritto: la sua voce di
    // annullamento si fonde con questa, altrimenti per tornare indietro servirebbero due «Annulla» di
    // cui uno riporta a un valore che non si e' mai voluto.
    const full = `${this.actor}.${f.path}`;
    const fondi = this.lastWrite?.path === full && Date.now() - this.lastWrite.at < 800;

    const gen = this.valoreRiferimento(f.path);
    const genComp = Array.isArray(cur) ? (Array.isArray(gen) ? gen[i] : undefined) : gen;
    let target = genComp === undefined || genComp === null ? undefined : genComp;
    if (target === undefined) {
      target = neutralComp(f, i, { body: bodyFor(this.actor), actorSpec: aSpec });
    }
    if (target === undefined) {
      this.writeActor(f.path, null);
      if (fondi) this.undo.pop();
      return this.draw(`«${f.label}» non ha un valore di riposo per una componente sola: tolto il campo`
        + ' intero, cosi\' torna a deciderlo il solutore. (Annulla lo rimette.)');
    }
    const next = Array.isArray(cur) ? cur.map((x, k) => (k === i ? target : x)) : target;
    // Se cosi' il campo torna identico a com'era prima delle correzioni, la correzione si CANCELLA invece
    // di riscrivere lo stesso numero. Due ragioni: un campo che eredita da una posa base deve tornare a
    // ereditare davvero (riscritto, resterebbe staccato per sempre con il valore di oggi), e una patch che
    // non cambia niente fa credere a «Copia avanti» che ci sia qualcosa da portare.
    const eredita = this.daPosaBase(f.path);
    if (gen !== undefined && gen !== null && JSON.stringify(next) === JSON.stringify(gen)) {
      this.clearActorPath(f.path);
      if (fondi) this.undo.pop();
      return this.draw(`${nome}: ${eredita ? `torna a seguire «${eredita}»` : 'tornato alla spec generata'}, `
        + `${mostra(target, f.step)}.`);
    }
    this.writeActor(f.path, next);
    if (fondi) this.undo.pop();
    const donde = genComp === undefined || genComp === null ? 'al valore di riposo'
      : (eredita ? `al valore di «${eredita}»` : 'a com\'era nella spec generata');
    return this.draw(`${nome}: tornato ${donde}, ${mostra(target, f.step)}.`);
  }

  /**
   * Mette (o toglie) il riferimento alla posa base per l'attore corrente in questo keyframe.
   *
   * Metterlo non cambia da solo quello che si vede: i campi scritti nel keyframe vincono sulla posa base,
   * e un keyframe generato li scrive tutti. Serve dove il keyframe NON li scrive — una spec creata
   * dall'editor, o un keyframe aggiunto a mano — e dove i campi si tolgono con «aggancia i campi uguali».
   */
  setPosaBase(nome) {
    if (!nome) {
      // Toglierlo non deve far sparire la posa: prima si scrivono i campi che si stavano ereditando,
      // altrimenti l'attore tornerebbe alla posa che il builder mette quando non c'e' niente.
      const tieni = ACTOR_FIELDS.map((f) => [f.path, getPath(this.keyframe?.[this.actor] ?? {}, f.path)])
        .filter(([path, v]) => v !== undefined && v !== null && this.ereditato(path));
      this.pushUndo();
      this.applyWrites([
        ...tieni.map(([path, value]) => ({ path: `${this.actor}.${path}`, value: structuredClone(value) })),
        { path: `${this.actor}.posa`, value: null },
      ]);
      this.recompile({ from: this.kf });
      return this.draw(`${this.actor} non eredita piu' da una posa base: i ${tieni.length} campi che ne`
        + ' venivano sono stati scritti qui, cosi\' la posa non cambia.');
    }
    this.writeActor('posa', nome);
    const quanti = ACTOR_FIELDS.filter((f) => this.ereditato(f.path)).length;
    return this.draw(`${this.actor} eredita da «${POSE_BASE[nome].label}»${quanti ? `: ${quanti} campi`
      + ' vengono da li\'' : '. Tutti i campi sono scritti in questo keyframe, quindi per ora non cambia'
      + ' niente: con «aggancia i campi uguali» quelli che combaciano tornano a venire dalla posa base'}.`);
  }

  /**
   * Toglie dal keyframe i campi che ripetono la posa base: da li' in poi vengono da lei, e una correzione
   * alla guardia arriva anche qui. Vale solo sui keyframe che stanno per intero nelle correzioni (quelli
   * aggiunti a mano o di una spec creata dall'editor): un campo scritto dal GENERATORE non si puo'
   * togliere da qui, perche' le correzioni sanno solo aggiungere e sovrascrivere, e si dice invece di
   * lasciar credere che sia stato tolto.
   */
  agganciaCampi() {
    const posa = this.posaBase;
    if (!posa) return this.draw('Questo keyframe non fa riferimento a nessuna posa base.');
    const base = POSE_BASE[posa].campi({
      root: this.keyframe?.[this.actor]?.root ?? [0, 0],
      yaw: this.keyframe?.[this.actor]?.yaw ?? 0,
      actor: this.actor,
    });
    const raw = this.rawKeyframe?.[this.actor] ?? {};
    const inserito = this.insertIndex >= 0;
    const gen = this.baseSpec?.keyframes.find((k) => kfKey(k) === this.key) ?? null;
    const tolti = [];
    const bloccati = [];
    for (const f of ACTOR_FIELDS) {
      // `root` e `yaw` non si tolgono mai: la posa base li RICEVE dal keyframe e si limita a restituirli,
      // quindi risultano sempre uguali. Toglierli manderebbe l'attore all'origine del tatami guardando a
      // nord — ed e' successo, il controllo lo ha preso al primo giro.
      if (ANCORA.includes(f.path)) continue;
      const mio = getPath(raw, f.path);
      const suo = getPath(base, f.path);
      if (mio === undefined || suo === undefined) continue;
      if (JSON.stringify(mio) !== JSON.stringify(suo)) continue;
      if (!inserito && getPath(gen?.[this.actor] ?? {}, f.path) !== undefined) { bloccati.push(f.label); continue; }
      tolti.push(f.path);
    }
    if (!tolti.length) {
      return this.draw(`Niente da agganciare: nessun campo ripete «${posa}»`
        + (bloccati.length ? `, e ${bloccati.length} lo ripetono ma li scrive il generatore (vanno tolti li').` : '.'));
    }
    this.pushUndo();
    for (const path of tolti) this.dropFromEdits(`${this.actor}.${path}`);
    this.recompile({ from: this.kf });
    return this.draw(`${tolti.length} campi tornati a venire da «${posa}»: ${tolti.join(', ')}.`
      + (bloccati.length ? ` Altri ${bloccati.length} lo ripetono ma li scrive il generatore.` : ''));
  }

  /** Nuovo keyframe: copia di quello corrente, a meta' strada verso il successivo. */
  addKeyframe() {
    const kfs = this.spec.keyframes;
    const cur = kfs[this.kf];
    const next = kfs[this.kf + 1];
    const t = next ? round((cur.t + next.t) / 2, 2) : round(cur.t + 0.2, 2);
    if (next && Math.abs(next.t - cur.t) < 0.02) {
      return this.draw('I due keyframe sono troppo vicini: cambia prima il tempo.');
    }
    let n = (this.edits.insert?.length ?? 0) + 1;
    while (this.keys.includes(`nuovo-${n}`)) n++;
    // Si copia il keyframe come e' SCRITTO, non espanso: se quello di partenza eredita da una posa base,
    // la copia continua a ereditare invece di portarsi via i numeri di oggi. Era il modo piu' facile di
    // perdere il riferimento senza accorgersene, visto che duplicare un keyframe e' la prima cosa che si fa.
    const copy = structuredClone(this.rawSpec?.keyframes[this.kf] ?? cur);
    copy.t = t;
    copy.id = `nuovo-${n}`;
    copy.label = `${cur.label} (nuovo ${n})`;
    this.pushUndo();
    this.edits.insert = [...(this.edits.insert ?? []), copy];
    this.curKey = copy.id;
    return this.recompile();
  }

  deleteKeyframe() {
    if (this.spec.keyframes.length < 2) return;
    const i = this.insertIndex;
    this.pushUndo();
    if (i >= 0) this.edits.insert.splice(i, 1);
    else this.edits.remove = [...new Set([...(this.edits.remove ?? []), this.key])];
    this.curKey = this.keys[Math.max(0, this.kf - 1)];
    this.kf = Math.max(0, this.kf - 1);
    this.recompile();
  }

  selectKeyframe(i) {
    if (!this.spec) return;
    this.kf = Math.min(Math.max(i, 0), this.spec.keyframes.length - 1);
    this.curKey = this.keys[this.kf];
    this.player.seekKeyframe(this.spec.keyframes[this.kf].t);
    this.syncHandles();
    this.draw();
  }

  // ------------------------------------------------------------------ maniglie
  syncHandles() {
    if (!this.spec || !this.compiledKf) return;
    const on = this.player.pinned && !this.player.playing;
    this.handles.setVisible(on);
    if (!on) return;
    const aSpec = this.spec.keyframes[this.kf][this.actor];
    if (!aSpec) return;
    this.handles.set(handlesFor(aSpec, this.compiledKf, this.actor, {
      palmSeed: (side) => this.achievedPalm(this.actor, side)?.toArray() ?? null,
    }));
  }

  selectHandle(id) {
    this.selectedHandle = id;
    this.draw();
  }

  /** Porta la camera sulla maniglia selezionata, senza cambiare angolo ne' ingrandimento. */
  frameHandle() {
    const it = this.handles.items.get(this.selectedHandle);
    if (it) this.stage.followTarget(it.mesh.position.clone());
  }

  previewHandle(id, pos) {
    const d = this.handles.descOf(id);
    if (!d) return;
    // Durante il trascinamento si aggiornano solo i numeri del pannello: ricompilare a ogni pixel
    // (27 keyframe, IK e prese) renderebbe il trascinamento a scatti.
    for (const { path, value } of d.write(pos)) {
      const row = this.panel.querySelector(`[data-path="${CSS.escape(`${this.actor}.${path}`)}"]`);
      if (!row) continue;
      const inputs = [...row.querySelectorAll('input')];
      const vals = Array.isArray(value) ? value : [value];
      inputs.forEach((input, i) => {
        if (vals[i] === undefined) return;
        input.value = String(vals[i]);
        // Il numero scritto accanto viene dal valore VERO, non da `input.value`: un cursore a fondo
        // corsa mostrerebbe il proprio estremo, e si leggerebbe una posizione che il corpo non ha.
        const num = input.parentElement?.querySelector('.ed-num');
        if (num) num.textContent = Number(vals[i]).toFixed(Number(input.dataset.cifre ?? 3));
      });
    }
  }

  commitHandle(id, pos) {
    const d = this.handles.descOf(id);
    if (!d) return;
    this.pushUndo();
    this.applyWrites(d.write(pos).map(({ path, value }) => ({ path: `${this.actor}.${path}`, value })));
    this.recompile({ from: this.kf });
  }

  // ------------------------------------------------------------------ salvataggio
  /**
   * Una richiesta che SCRIVE. Il server la rifiuta se non sa chi sei (src/server/access.js): dietro Access
   * ci pensa il cookie, senza Access serve la parola d'ordine, che viaggia in un'intestazione e sta nel
   * browser di chi la usa. La si chiede quando serve, non prima: in sviluppo non serve affatto.
   */
  async apiWrite(path, { method = 'PUT', body } = {}) {
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    if (this.editToken) headers['x-edit-token'] = this.editToken;
    let res;
    try {
      // `redirect: 'manual'`: se Cloudflare Access dirotta la richiesta sulla pagina di login, il salto va
      // su un altro dominio e seguirlo non porta da nessuna parte (si riceve l'HTML del login, o niente
      // per via del CORS). Prima lo si seguiva: `res.json()` falliva, `data` restava vuoto e il pannello
      // diceva "fallito: undefined", che e' il modo peggiore di dire "la sessione e' scaduta".
      res = await fetch(`${API}/${path}?v=${V}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
      });
    } catch (e) {
      this.authNeeded = false;
      return { ok: false, status: 0, data: { error: `il server non ha risposto (${String(e?.message ?? e)})` } };
    }
    // Dirottato sul login: `manual` lo restituisce come risposta opaca (status 0), ma in locale o dietro un
    // proxy puo' arrivare il 3xx vero.
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      this.authNeeded = false; // non e' la parola d'ordine che manca: e' il cancello che non ti conosce
      return {
        ok: false,
        status: res.status || 302,
        data: { error: 'Cloudflare Access ha mandato la richiesta al login: qui la sessione non c\'e\' o e\' scaduta. Apri di nuovo /edit, fatti riconoscere e torna su questa pagina.' },
      };
    }
    const data = await res.json().catch(() => ({
      // Una risposta che non e' JSON a un indirizzo che risponde solo JSON: di solito e' la pagina di login
      // o un 404 servito come HTML, cioe' la Function non c'e' su questo deploy.
      error: `il server ha risposto HTTP ${res.status} ma non in JSON: l'indirizzo ${API}/${path} non e' arrivato alla Function (login davanti, oppure Function non pubblicata)`,
    }));
    // 401/403: o la parola d'ordine non c'e', o e' sbagliata. Il pannello la chiede e si riprova a mano:
    // riprovare da soli con lo stesso segreto sbagliato non serve a niente.
    this.authNeeded = res.status === 401 || res.status === 403;
    return { ok: res.ok, status: res.status, data };
  }

  /**
   * Che cosa manca al server perche' una scrittura sia accettata, chiesto a lui (`/api/stato`, pubblico).
   * Si usa SOLO dopo un rifiuto, per attaccare al messaggio la cosa da configurare invece del solo codice
   * di errore: "non salva" non dice niente, "manca il binding R2 AUTHORING" dice dove andare.
   * Se l'indirizzo non c'e' (server di sviluppo, deploy vecchio) non aggiunge niente e tace.
   */
  async serverMancante() {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/stato`,
        { headers: { accept: 'application/json' }, redirect: 'manual' });
      if (res.type === 'opaqueredirect' || !res.ok) return '';
      const stato = await res.json();
      return stato.manca?.length ? ` Sul server manca: ${stato.manca.join('; ')}.` : '';
    } catch {
      return '';
    }
  }

  /**
   * Un appunto al server, che finisce nella traccia leggibile da `/api/stato`: che cosa si e' premuto e,
   * se non riesce, perche'. E' una GET, quindi arriva anche dove una scrittura verrebbe fermata dal
   * cancello — ed e' proprio nei casi in cui la scrittura non arriva che serve sapere che il tentativo
   * c'e' stato: dal server, un salvataggio respinto prima di entrare e un bottone mai premuto sono la
   * stessa cosa, cioe' niente. Non attende e non fallisce: se non c'e' nessuno ad ascoltare, pazienza.
   */
  nota(m) {
    try {
      fetch(`${API}/nota?v=${V}&m=${encodeURIComponent(m.slice(0, 280))}`,
        { headers: { accept: 'application/json' }, redirect: 'manual' }).catch(() => {});
    } catch { /* niente rete: l'appunto e' un di piu', non deve mai essere un ostacolo */ }
  }

  /** La parola d'ordine, dal pannello: resta nel browser finche' non la si cambia. */
  setEditToken(value) {
    this.editToken = value.trim();
    try {
      if (this.editToken) localStorage.setItem(TOKEN_KEY, this.editToken);
      else localStorage.removeItem(TOKEN_KEY);
    } catch { /* storage negato (finestra privata): la parola d'ordine vale per questa sessione */ }
    this.authNeeded = false;
    this.draw(this.editToken ? 'Parola d\'ordine presa: riprova a salvare.' : 'Parola d\'ordine dimenticata.');
  }

  async save() {
    this.draw('Salvo…');
    this.nota('Salva premuto');
    const { ok, status, data } = await this.apiWrite(`${this.entry.kind}/${encodeURIComponent(this.entry.id)}/edits`, {
      method: 'PUT', body: this.edits,
    });
    this.saved = ok;
    if (ok) {
      this.draw(data.removed ? 'Nessuna correzione: file rimosso.' : `Salvato in ${data.file}`);
      return;
    }
    this.draw(`Salvataggio fallito: ${data.error}`);
    this.nota(`Salva fallito (HTTP ${status}): ${data.error}`);
    const manca = await this.serverMancante();
    if (manca) this.draw(`Salvataggio fallito: ${data.error}${manca}`);
  }

  async build() {
    // Senza una voce aperta non c'e' niente da compilare. Lo si dice: un bottone che non fa niente e non
    // spiega perche' e' indistinguibile da un bottone rotto.
    if (!this.entry) {
      this.nota('Compila premuto senza una voce aperta');
      this.draw('Non c\'e\' una voce aperta da compilare.');
      return;
    }
    // Le pose sono gia' compilate: sono quelle che stai guardando. L'editor ricompila keyframe per
    // keyframe mentre si corregge (vedi compileFrom), quindi quando la fila e' finita `this.anim` E' il
    // risultato. Mandare la spec al server perche' rifaccia lo stesso calcolo costerebbe 44 secondi di CPU
    // per l'ikkyo — piu' di quanti una Function di Cloudflare ne abbia — e darebbe lo stesso identico
    // risultato: stesso motore, stessi dati.
    if (this.pending) {
      this.draw(`Sto ancora compilando le pose: ne mancano ${this.pending}. Riprova quando ha finito.`);
      return;
    }
    if (!this.anim) {
      this.draw('Non c\'e\' un\'animazione compilata da mandare: guarda gli errori qui sotto.');
      return;
    }
    this.draw('Mando le pose…');
    this.nota('Compila premuto');
    // Le regole delle fasi si guardano prima di mandare, perche' il server non compila piu' e quindi non
    // puo' dirlo lui. Si manda lo stesso, anche con le violazioni: altrimenti la correzione appena fatta
    // non arriverebbe mai al viewer e si vedrebbe la versione vecchia senza capire perche'. Le violazioni
    // restano scritte nel log qui sotto.
    this.violations = checkInvariants(this.anim);
    const { ok, status, data } = await this.apiWrite(`${this.entry.kind}/${encodeURIComponent(this.entry.id)}/poses`, {
      method: 'PUT', body: this.anim,
    });
    if (!ok) {
      this.draw(`Non compilato: ${data.error}`);
      this.nota(`Compila fallito (HTTP ${status}): ${data.error}`);
      const manca = await this.serverMancante();
      if (manca) this.draw(`Non compilato: ${data.error}${manca}`);
      return;
    }
    // Il log dice che cosa e' stato scritto e che cosa non torna nelle regole. Gli avvisi geometrici
    // (polso fuori portata, prese, gambe incrociate, tatami, compenetrazioni) non ci sono: li calcola
    // `buildSpec`, cioe' un'altra passata completa sul motore, e si prendono con `npm run build:poses`,
    // che compila tutto e li stampa. Meglio dire che mancano che farli credere assenti.
    this.buildLog = [
      ...(this.orphans ?? []).map((k) => `  AVVISO correzione orfana '${k}': il keyframe non c'e' piu' nella spec`),
      ...this.violations.map((v) => `  VIOLAZIONE ${v.phase ?? 'globale'}/${v.rule}: ${v.message}`),
      data.log ?? `OK ${this.anim.id}`,
      '  (gli avvisi di geometria si vedono con `npm run build:poses`)',
    ].join('\n');
    await this.onBuilt(this.entry?.key);
    this.draw(this.violations.length
      ? `Pose scritte, ma con ${this.violations.length} violazioni (vedi il log)`
      : 'Pose scritte: nessuna regola violata');
  }

  verifyRules() {
    if (!this.anim || this.pending) return;
    this.draw('Verifico le regole delle fasi…');
    // Lasciamo ridisegnare il pannello prima di bloccare il thread con il controllo.
    setTimeout(() => {
      try {
        this.violations = checkInvariants(this.anim);
      } catch (e) {
        this.violations = [{ rule: 'errore', message: String(e?.message ?? e) }];
      }
      this.draw(`Regole: ${this.violations.length} violazioni`);
    }, 20);
  }

  // ------------------------------------------------------------------ diagnostica del keyframe
  /**
   * Il palmo che si VEDE, misurato sulle ossa del rig come lo misura audit-handframe.js: la normale del
   * palmo di riposo portata nella rotazione attuale della mano. Va confrontata con quella chiesta, perche'
   * non coincidono quasi mai: il palmo della spec e' una PREFERENZA che il solutore del braccio pesa
   * insieme ai limiti di polso, gomito e spalla, e dove non ci sta la mano resta dov'e'. Senza questo
   * numero si trascina la maniglia del palmo, la mano non si gira, e non si capisce perche'.
   */
  achievedPalm(actor, side) {
    const A = this.actors[actor];
    const bone = A?.bones?.[`hand_${side}`];
    if (!bone || !A.hand?.[side]) return null;
    const rot = bone.getWorldQuaternion(new THREE.Quaternion())
      .multiply(bone.userData.restWorld.clone().invert());
    return A.hand[side].restPalm.clone().applyQuaternion(rot);
  }

  /** Quanto il palmo ottenuto si discosta da quello chiesto, per le mani che lo chiedono. */
  palmGaps() {
    const out = [];
    if (!this.compiledKf || this.player.playing) return out;
    for (const actor of this.spec.actors) {
      for (const side of ['r', 'l']) {
        const want = getPath(this.spec.keyframes[this.kf][actor], `hand.${side}.palm`);
        if (!Array.isArray(want)) continue;
        const got = this.achievedPalm(actor, side);
        if (!got) continue;
        const w = new THREE.Vector3(...want).normalize();
        const deg = Math.acos(Math.min(1, Math.max(-1, got.dot(w)))) * 180 / Math.PI;
        out.push({
          level: deg > PALM_WARN ? 'warn' : 'ok',
          text: `palmo ${actor}.${side}: ottenuto a ${deg.toFixed(0)}° da quello chiesto`
            + (deg > PALM_WARN ? ' (il braccio non ci arriva: il palmo e\' una preferenza, non un obbligo)' : ''),
        });
      }
    }
    return out;
  }

  /** Pose che le maniglie di spalle e testa possono produrre e che nessun busto assume. */
  bodyWarnings() {
    const out = [];
    const kf = this.compiledKf;
    if (!kf) return out;
    for (const actor of this.spec.actors) {
      const s = this.spec.keyframes[this.kf][actor] ?? {};
      const tw = s.twist ?? 0;
      if (Math.abs(tw) > TWIST_WARN) {
        out.push({ level: 'warn', text: `${actor}: spalle ruotate di ${tw}° rispetto al bacino (oltre ${TWIST_WARN}°, soglia nostra: nelle fonti non c'e' un'ampiezza misurata per il busto)` });
      }
      if (Array.isArray(s.head)) {
        const j = kf[actor].joints;
        const up = new THREE.Vector3(j.neck[0] - j.spine[0], j.neck[1] - j.spine[1], j.neck[2] - j.spine[2]).normalize();
        const h = new THREE.Vector3(...s.head).normalize();
        const deg = Math.acos(Math.min(1, Math.max(-1, up.dot(h)))) * 180 / Math.PI;
        if (deg > HEAD_WARN) {
          out.push({ level: 'warn', text: `${actor}: testa a ${deg.toFixed(0)}° dall'asse del busto (oltre ${HEAD_WARN}°, soglia nostra: il modello non ha i limiti del collo)` });
        }
      }
    }
    return out;
  }

  diagnostics() {
    const out = [];
    if (this.compileError) out.push({ level: 'err', text: `compilazione: ${this.compileError}` });
    for (const o of this.orphans ?? []) {
      out.push({ level: 'err', text: `correzione orfana '${o}': il keyframe non c'e' piu' nella spec generata` });
    }
    for (const e of (this.errors ?? []).slice(0, 8)) out.push({ level: 'err', text: e });
    const kfA = this.compiledKf;
    if (kfA) {
      const kfS = this.spec.keyframes[this.kf];
      for (const actor of this.spec.actors) {
        for (const side of ['l', 'r']) {
          const target = kfS[actor]?.hands?.[side];
          if (!target) continue;
          const d = dist(target, kfA[actor].joints[`${side}Wrist`]);
          if (d > REACH_WARN) {
            out.push({ level: 'warn', text: `${actor}.${side}: il polso resta a ${(d * 100).toFixed(1)} cm dal bersaglio (braccio corto)` });
          }
        }
      }
    }
    for (const v of this.violations ?? []) {
      out.push({ level: 'err', text: `${v.phase ?? 'globale'}/${v.rule}: ${v.message}` });
    }
    out.push(...this.palmGaps());
    out.push(...this.bodyWarnings());
    if (this.violations && !this.violations.length) out.push({ level: 'ok', text: 'regole delle fasi: nessuna violazione' });
    return out;
  }

  // ------------------------------------------------------------------ pannello
  /**
   * Altezza della fascia del pannello. Sta fra un minimo che lascia leggere la testata e un massimo che
   * lascia vedere la scena: un pannello alto quanto la finestra si e' mangiato la cosa che si stava
   * guardando. Cambiarla restringe `#view` nella griglia, e il ResizeObserver di stage.js rifa' la misura
   * del canvas da se'.
   */
  setAltezza(px) {
    const max = Math.max(ALTEZZA_MIN * 2, Math.round(window.innerHeight * 0.7));
    this.altezza = Math.round(Math.min(max, Math.max(ALTEZZA_MIN, px)));
    document.documentElement.style.setProperty('--ed-h', `${this.altezza}px`);
  }

  /** Trascinamento del bordo superiore. Doppio clic sul bordo: torna alla misura di partenza. */
  avviaRidimensiona(e) {
    e.preventDefault();
    const ora = Date.now();
    if (this.clicGrip && ora - this.clicGrip < 450) {
      this.clicGrip = null;
      this.setAltezza(ALTEZZA_DEFAULT);
      return this.ricordaAltezza();
    }
    this.clicGrip = ora;
    const y0 = e.clientY;
    const h0 = this.panel.getBoundingClientRect().height;
    const muovi = (ev) => this.setAltezza(h0 + (y0 - ev.clientY));
    const molla = () => {
      window.removeEventListener('pointermove', muovi);
      window.removeEventListener('pointerup', molla);
      this.ricordaAltezza();
    };
    window.addEventListener('pointermove', muovi);
    window.addEventListener('pointerup', molla);
    return undefined;
  }

  ricordaAltezza() {
    try { localStorage.setItem(ALTEZZA_KEY, String(this.altezza)); } catch { /* finestra privata */ }
  }

  /**
   * Ripiega la fascia sulla sola testata, e la riapre. Serve a guardare la scena senza uscire
   * dall'editor: chiudere l'editor vorrebbe dire ricaricare la pagina e ricompilare 27 pose, mentre qui
   * non si perde niente — le correzioni, la selezione e la compilazione restano dove sono.
   */
  piega(chiuso, { disegna = true } = {}) {
    this.chiuso = chiuso;
    this.panel.classList.toggle('ed-chiuso', chiuso);
    this.grip.style.display = chiuso ? 'none' : ''; // con la fascia chiusa non c'e' altezza da trascinare
    try { localStorage.setItem(CHIUSO_KEY, chiuso ? '1' : '0'); } catch { /* finestra privata */ }
    if (disegna) this.draw();
  }

  draw(message = null) {
    if (message !== null) this.message = message;
    // Chi sta scrivendo in una casella continua a scriverci: il pannello si rifa' da capo a ogni
    // modifica, e senza questo ogni ritocco di un numero toglierebbe il fuoco dalla casella.
    const active = document.activeElement;
    const focused = this.panel.contains(active) ? active.dataset.editorKey : null;
    // Il punto del cursore di scrittura si salva solo dove esiste: su un cursore a slitta non c'e', e
    // `selectionStart` fuori dalle caselle di testo non e' una proprieta' da leggere.
    const caret = focused && (active.type === 'text' || active.type === 'password')
      ? [active.selectionStart, active.selectionEnd] : null;
    try {
      this.drawPanel();
    } catch (e) {
      // Un errore nel disegno non deve fermare l'editor. Prima lo fermava, e il danno era sproporzionato:
      // `draw()` e' la prima riga di quasi ogni comando, quindi un campo di forma inattesa arrivato
      // dall'API bloccava Salva, Compila e tutto il resto PRIMA che partissero, lasciando il pannello
      // congelato all'ultimo stato valido. Nessun messaggio, nessuna richiesta, niente da guardare: la
      // stessa faccia di un programma che non fa niente.
      const detto = `pannello non disegnato: ${String(e?.message ?? e)}`;
      this.body.replaceChildren(
        el('p', { className: 'ed-msg', textContent: `${detto}. Gli altri comandi funzionano lo stesso.` }),
      );
      if (!this.drawRotto) {
        this.drawRotto = true; // una volta sola: `draw` viene chiamata di continuo
        this.nota(detto);
      }
      return;
    }
    if (focused) {
      const back = this.panel.querySelector(`[data-editor-key="${CSS.escape(focused)}"]`);
      if (back) {
        back.focus();
        if (caret) { try { back.setSelectionRange(...caret); } catch { /* niente */ } }
      }
    }
  }

  drawPanel() {
    const p = this.body;
    const c = this.comandi;
    p.replaceChildren();
    c.replaceChildren();
    this.head.replaceChildren(
      el('strong', { textContent: 'Editor pose' }),
      // Salva, Compila, Annulla e Verifica stanno nella testata, sulla riga del titolo: li' c'era posto
      // vuoto, e toglierli dalla fascia qui sotto le fa guadagnare una riga.
      this.spec
        ? el('div', { className: 'ed-gruppo' },
          el('button', { textContent: 'Salva', title: 'Scrive le correzioni in data/authoring/<tipo>/<id>.edits.json', onclick: () => this.save() }),
          el('button', { textContent: 'Compila', title: 'Compila questa voce e riscrive le sue pose, quelle che il viewer mostra', onclick: () => this.build() }),
          el('button', { textContent: 'Annulla', disabled: !this.undo.length, onclick: () => this.undoLast() }),
          el('button', { textContent: 'Verifica regole', disabled: !!this.pending, onclick: () => this.verifyRules() }))
        : null,
      el('span', { className: 'ed-dim', textContent: this.chiuso ? 'ripiegato' : (this.spec ? `${this.key} · ${this.insertIndex >= 0 ? 'aggiunto a mano' : (this.edits?.patch?.[this.key] ? 'generato + corretto' : 'generato')}` : '') }),
      el('span', { className: `ed-state ${this.saved ? 'ok' : 'dirty'}`, textContent: this.saved ? 'salvato' : 'da salvare' }),
      el('button', {
        className: 'ed-piega',
        textContent: this.chiuso ? '▴' : '▾',
        title: this.chiuso ? 'Riapre il pannello' : 'Ripiega il pannello sulla sola testata, per guardare la scena',
        onclick: () => this.piega(!this.chiuso),
      }));

    if (!this.spec) {
      p.append(el('p', { className: 'ed-msg', textContent: this.message ?? '' }));
      // Voce del programma senza spec: si comincia da qui, scegliendo quante persone ci sono dentro.
      if (this.missing) {
        p.append(el('div', { className: 'ed-title', textContent: 'crea la spec' }),
          el('div', { className: 'ed-row' },
            el('button', {
              textContent: 'una persona',
              title: 'Un movimento che si fa da soli (tai sabaki, ukemi): un keyframe in guardia',
              onclick: () => this.createSpec(['tori']),
            }),
            el('button', {
              textContent: 'due persone',
              title: 'Una tecnica: tori e uke in guardia, uno di fronte all\'altro a distanza di ma-ai',
              onclick: () => this.createSpec(['tori', 'uke']),
            })),
          el('div', { className: 'ed-row ed-sub' }, el('span', {
            textContent: `${this.missing.kind}/${this.missing.id} — parte con un keyframe in guardia, poi si aggiungono gli step`,
          })));
      }
      return;
    }

    // ----- comandi: una fascia orizzontale sotto la testata, non una colonna. Sono le azioni, e le
    // azioni si tengono tutte sott'occhio invece di farle scorrere insieme ai campi.
    const kfs = this.spec.keyframes;
    const sel = el('select', { title: 'Keyframe' });
    kfs.forEach((kf2, i) => {
      const edited = this.edits.patch[kfKey(kf2)] || (this.edits.insert ?? []).some((x) => kfKey(x) === kfKey(kf2));
      sel.append(option(String(i), `${i}  t=${kf2.t}  ${edited ? '• ' : ''}${kf2.label.slice(0, 40)}`, { selected: i === this.kf }));
    });
    sel.addEventListener('change', () => this.selectKeyframe(Number(sel.value)));
    // La parola d'ordine si chiede quando il server l'ha chiesta, non prima: in sviluppo non serve, e
    // dietro Access non serve mai. Compare dopo il primo rifiuto, con dentro quella che c'e' gia'.
    if (this.authNeeded || this.editToken) {
      const input = el('input', { type: 'password', value: this.editToken, placeholder: 'parola d\'ordine per salvare' });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.setEditToken(input.value); });
      c.append(el('div', { className: 'ed-gruppo' },
        input,
        el('button', { textContent: 'Usa', onclick: () => this.setEditToken(input.value) }),
        el('button', { textContent: 'Dimentica', disabled: !this.editToken, onclick: () => this.setEditToken('') })));
    }

    const kf = this.keyframe;
    c.append(el('div', { className: 'ed-gruppo' },
      el('button', { textContent: '‹', title: 'Keyframe precedente', onclick: () => this.selectKeyframe(this.kf - 1) }),
      sel,
      el('button', { textContent: '›', title: 'Keyframe successivo', onclick: () => this.selectKeyframe(this.kf + 1) }),
      this.pending ? el('span', { className: 'ed-dim', textContent: `ricompilo: ne mancano ${this.pending}` }) : null));

    const labelInput = el('input', { type: 'text', value: kf.label ?? '' });
    labelInput.dataset.editorKey = 'label';
    labelInput.addEventListener('change', () => this.write('label', labelInput.value));
    c.append(el('div', { className: 'ed-gruppo' },
      this.numberRow('t (s)', 't', kf.t, 0.01),
      el('label', { className: 'ed-field' }, el('span', { className: 'ed-nome', textContent: 'etichetta' }), labelInput),
      el('label', { className: 'ed-field ed-stretta' },
        el('input', { type: 'checkbox', checked: !!kf.minor, onchange: (e) => this.write('minor', e.target.checked) }),
        el('span', { textContent: 'intermedio' }))));

    // Portare avanti quello che si e' appena sistemato: il caso tipico e' un arto che fra due keyframe
    // non si muove (nell'uscita il piede destro resta piantato per otto keyframe intermedi).
    const toCopy = this.editedPaths();
    const last = this.kf + 1 >= kfs.length;
    c.append(el('div', { className: 'ed-gruppo' },
      el('button', { textContent: '+ kf', title: 'Nuovo keyframe: copia questo a meta\' strada verso il successivo', onclick: () => this.addKeyframe() }),
      el('button', { textContent: '− kf', title: 'Toglie questo keyframe', onclick: () => this.deleteKeyframe() }),
      el('button', { textContent: 'Azzera', title: 'Toglie tutte le correzioni a mano di questo keyframe', onclick: () => this.resetKeyframe() }),
      el('button', {
        textContent: 'Copia avanti →',
        title: toCopy.length && !last
          ? `Scrive gli stessi valori nel keyframe ${this.kf + 1} e ci si sposta:\n${toCopy.join('\n')}`
          : (last ? 'Ultimo keyframe: non c\'e\' un successivo' : 'Nessuna correzione da portare avanti'),
        disabled: !toCopy.length || last,
        onclick: () => this.copyToNext(),
      })));

    // ----- attore
    const actors = el('div', { className: 'ed-gruppo' });
    for (const a of this.spec.actors) {
      actors.append(el('button', {
        textContent: a, className: a === this.actor ? 'on' : '',
        onclick: () => { this.actor = a; this.selectedHandle = null; this.draw(); this.syncHandles(); },
      }));
    }
    if (this.selectedHandle) {
      actors.append(el('button', { textContent: 'Inquadra', title: 'Centra la camera sulla maniglia selezionata', onclick: () => this.frameHandle() }),
        el('button', {
          textContent: 'Copia maniglia →',
          title: last
            ? 'Ultimo keyframe'
            : `Scrive nel keyframe ${this.kf + 1} solo i campi di «${this.handles.descOf(this.selectedHandle)?.label ?? ''}»`,
          disabled: last,
          onclick: () => this.copyToNext(this.handlePaths(this.selectedHandle)),
        }));
    }
    c.append(actors);

    // ----- maniglie: non piu' un elenco a parte, ma un tasto accanto al campo che ognuna governa.
    // Quale campo: si chiede alla maniglia che cosa scriverebbe dov'e' adesso (la stessa funzione del
    // trascinamento, quindi non c'e' un secondo elenco da tenere in pari) e si prende il PRIMO dei campi,
    // perche' una maniglia puo' governarne due — quella del bacino scrive `root` e `hip`.
    const manigliaDi = new Map();
    for (const h of this.handles.items.keys()) {
      const d = this.handles.descOf(h);
      const primo = d?.write(d.pos)?.[0]?.path;
      if (primo && !manigliaDi.has(primo)) manigliaDi.set(primo, h);
    }

    // ----- campi numerici
    const aSpec = kf[this.actor] ?? {};
    const fields = el('div', { className: 'ed-fields' });
    const usate = new Set();
    for (const f of ACTOR_FIELDS) {
      const v = getPath(aSpec, f.path);
      if (v === undefined || v === null) continue;
      const h = manigliaDi.get(f.path);
      if (h) usate.add(h);
      fields.append(this.actorRow(f, v, h));
    }
    for (const cr of CREATABLE) {
      if (getPath(aSpec, cr.path) !== undefined && getPath(aSpec, cr.path) !== null) continue;
      const joints = this.compiledKf?.[this.actor]?.joints;
      if (!joints) continue;
      fields.append(el('button', {
        className: 'ed-create', textContent: `+ ${cr.label}`,
        onclick: () => this.writeActor(cr.path, cr.from(joints).map((n) => round(n))),
      }));
    }
    p.append(el('div', { className: 'ed-title', textContent: `spec di ${this.actor}` }), this.posaRow(), fields);

    // Maniglie che in questo keyframe non hanno un campo a cui attaccarsi (il campo non c'e' ancora nella
    // spec): restano qui, perche' sono proprio quelle con cui si scrive il campo la prima volta.
    const orfane = [...this.handles.items.keys()].filter((h) => !usate.has(h));
    if (orfane.length) {
      const list = el('div', { className: 'ed-row ed-handles' });
      for (const h of orfane) {
        list.append(el('button', {
          textContent: this.handles.descOf(h).label,
          className: h === this.selectedHandle ? 'on' : '',
          onclick: () => { this.handles.select(h); this.selectHandle(h); },
        }));
      }
      p.append(el('div', { className: 'ed-title', textContent: 'maniglie senza un campo qui (trascinandole lo scrivono)' }), list);
    }

    // Girare un piede sul posto: e' il quarto numero di `feet`, ma a mano vuol dire aprire la riga,
    // contare i gradi e riscriverli. La caviglia non si sposta: gira solo la punta.
    for (const side of ['r', 'l']) {
      p.append(el('div', { className: 'ed-row' },
        el('span', { className: 'ed-dim', textContent: `gira piede ${side === 'r' ? 'dx' : 'sx'}` }),
        ...[-45, -15, 15, 45].map((d) => el('button', {
          textContent: `${d > 0 ? '+' : ''}${d}°`,
          title: `Gira il piede ${side === 'r' ? 'destro' : 'sinistro'} di ${d}° sul posto (la caviglia resta dov'e')`,
          onclick: () => this.rotateFoot(side, d),
        }))));
    }

    // ----- mani
    for (const side of ['r', 'l']) {
      const h = aSpec.hand?.[side];
      const state = typeof h === 'string' ? h : h?.state ?? 'open';
      const stateSel = el('select', {},
        ...HAND_STATES.map((s) => option(s, s, { selected: s === state })));
      stateSel.addEventListener('change', () => {
        const cur = typeof h === 'string' ? { state: h } : { ...(h ?? {}) };
        this.writeActor(`hand.${side}`, { ...cur, state: stateSel.value });
      });
      const on = typeof h === 'object' && h?.on ? `appoggio: ${h.on[0]}.${h.on[1]}` : 'mano libera';
      p.append(el('div', { className: 'ed-field' },
        el('span', { textContent: `mano ${side === 'r' ? 'destra' : 'sinistra'}` }), stateSel,
        el('span', { className: 'ed-dim', textContent: on })));
      // Prono-supinazione: la mano gira attorno all'avambraccio senza spostare il braccio. E' il
      // movimento su cui si gioca il taglio, quindi vale un paio di tasti invece di tre numeri a mano.
      p.append(el('div', { className: 'ed-row' },
        el('span', { className: 'ed-dim', textContent: `ruota palmo ${side === 'r' ? 'dx' : 'sx'}` }),
        ...[-30, -15, 15, 30].map((d) => el('button', {
          textContent: `${d > 0 ? '+' : ''}${d}°`,
          title: `Ruota il palmo di ${d}° attorno all'asse dell'avambraccio (prono-supinazione)`,
          onclick: () => this.rotatePalm(side, d),
        })),
        el('button', {
          textContent: 'gomito giù',
          title: 'Scrive [0, -1, 0] come direzione preferita del gomito: la regola numero uno di tori',
          onclick: () => this.elbowDown(side),
        })));
    }

    // ----- copia della posa sull'altro attore
    const other = this.spec.actors.find((a) => a !== this.actor);
    if (other) {
      p.append(el('div', { className: 'ed-title', textContent: `copia la posa di ${this.actor} su ${other}` }),
        el('div', { className: 'ed-row' },
          el('button', {
            textContent: 'ai-hanmi',
            title: `Mette ${other} davanti in guardia con lo STESSO piede avanti (mezzo giro attorno al punto di mezzo)`,
            onclick: () => this.copyPoseToOther(true),
          }),
          el('button', {
            textContent: 'gyaku-hanmi',
            title: `Mette ${other} davanti in guardia con il piede OPPOSTO (riflessione: destra e sinistra si scambiano)`,
            onclick: () => this.copyPoseToOther(false),
          }),
          el('span', { className: 'ed-dim', textContent: 'sostituisce la sua posa' })));
    }

    // ----- importa una posa da un altro file (e' cosi' che un tai sabaki entra in una tecnica a due)
    if (this.library?.length) {
      const specSel = el('select', { title: 'Da quale file' },
        ...this.library.map((s) => option(`${s.kind}/${s.id}`,
          `${s.title}${s.actors.length === 1 ? ' (solo)' : ''}`, { selected: `${s.kind}/${s.id}` === this.libSel })));
      specSel.addEventListener('change', () => { this.libSel = specSel.value; this.libKf = 0; this.draw(); });
      const src = this.librarySpec;
      const kfSel = el('select', { title: 'Quale keyframe' },
        ...(src?.keyframes ?? []).map((k) => option(String(k.i), `${k.i}  t=${k.t}  ${(k.label ?? '').slice(0, 28)}`,
          { selected: k.i === this.libKf })));
      kfSel.addEventListener('change', () => { this.libKf = Number(kfSel.value); this.draw(); });
      p.append(el('div', { className: 'ed-title', textContent: `importa una posa su ${this.actor}` }),
        el('div', { className: 'ed-row' }, specSel),
        el('div', { className: 'ed-row' }, kfSel),
        el('div', { className: 'ed-row' },
          el('button', {
            textContent: 'qui dov\'è',
            title: `Porta la posa dove ${this.actor} si trova adesso: stesso punto e stesso verso del bacino, il resto ruotato di conseguenza`,
            onclick: () => this.importPose(true),
          }),
          el('button', {
            textContent: 'com\'era',
            title: 'Mette la posa nel punto del tatami in cui stava nel suo file',
            onclick: () => this.importPose(false),
          }),
          el('span', { className: 'ed-dim', textContent: 'sostituisce la posa' })));
    }

    // ----- JSON dell'attore (tutto quello che il pannello non mostra: `on`, `fingers`, `slide`, ...)
    const ta = el('textarea', { className: 'ed-json', rows: 8, value: JSON.stringify(aSpec, null, 1) });
    p.append(el('details', {},
      el('summary', { textContent: 'JSON dell\'attore (campi avanzati)' }), ta,
      el('button', {
        textContent: 'Applica JSON',
        onclick: () => {
          try {
            this.write(this.actor, JSON.parse(ta.value));
          } catch (e) { this.draw(`JSON non valido: ${e.message}`); }
        },
      })));

    // ----- diagnostica
    const diag = el('div', { className: 'ed-diag' });
    for (const d of this.diagnostics()) diag.append(el('div', { className: `ed-${d.level}`, textContent: d.text }));
    p.append(el('div', { className: 'ed-title', textContent: 'controlli' }), diag);
    if (this.message) p.append(el('p', { className: 'ed-msg', textContent: this.message }));
    if (this.buildLog) p.append(el('pre', { className: 'ed-log', textContent: this.buildLog }));
  }

  /**
   * Un cursore e il suo numero. E' il mattone di tutti i campi del pannello: niente caselle da digitare,
   * perche' correggere una posa vuol dire cercare un valore guardando il corpo, non conoscerlo in
   * anticipo — e con un cursore la mano trova quel valore in un gesto solo.
   *
   * Tre cose che non si vedono ma contano:
   * - il numero accanto e' il valore VERO della spec, non la posizione del cursore: le maniglie scrivono
   *   al millimetro e il passo del cursore e' il centimetro, quindi a schermo si continua a leggere
   *   0,325 anche dove il cursore puo' fermarsi solo su 0,32. Il valore nella spec si muove soltanto
   *   quando si muove il cursore.
   * - si scrive al rilascio (`change`), non mentre si trascina (`input`): durante il trascinamento si
   *   aggiorna solo il numero, altrimenti ogni pixel costerebbe una ricompilazione.
   * - doppio clic = azzeramento (vedi `resetComponent`).
   */
  slider({ key, path, value, step, range, name, title, onWrite, onReset }) {
    const r = range ?? { min: -1, max: 1, step };
    const num = el('span', { className: 'ed-num', textContent: mostra(value, step) });
    const input = el('input', {
      type: 'range',
      min: String(r.min),
      max: String(r.max),
      step: String(r.step),
      value: String(value ?? 0),
    });
    input.dataset.editorKey = key;
    input.dataset.cifre = String(cifre(step));
    if (path) input.dataset.comp = path;
    input.addEventListener('input', () => { num.textContent = mostra(Number(input.value), step); });
    input.addEventListener('change', () => {
      // Il secondo clic di un doppio clic sposta comunque il cursore, e la scrittura che ne seguirebbe
      // rimetterebbe il valore appena azzerato. Si riconosce dalla chiave, non dal nodo: a quel punto il
      // nodo e' gia' un altro (vedi sotto).
      if (this.azzerato?.key === key && Date.now() - this.azzerato.at < 900) {
        this.azzerato = null;
        return;
      }
      onWrite(Number(input.value));
    });
    // Doppio clic = azzeramento, riconosciuto a mano invece che con l'evento `dblclick`.
    //
    // Il motivo e' che `dblclick` qui non arriva quasi mai: il primo dei due clic scrive, la scrittura
    // ricompila, la ricompilazione ridisegna il pannello e il pannello si ricostruisce da zero
    // (`replaceChildren`). A quel punto l'elemento su cui si e' premuto non esiste piu', e il browser il
    // secondo clic lo conta su un nodo nuovo: niente `dblclick`. Con Playwright, che clicca due volte in
    // pochi millisecondi, il ridisegno non fa in tempo e sembra funzionare — una mano umana, che fra i due
    // clic ne mette 200, lo prenderebbe in pieno. Per questo l'identita' del cursore qui e' la sua CHIAVE
    // (`tori.feet.r.2`), che sopravvive al ridisegno, e non il nodo del DOM, che no.
    if (onReset) {
      input.addEventListener('pointerdown', () => {
        const ora = Date.now();
        const doppio = this.clicCursore?.key === key && ora - this.clicCursore.at < 450;
        this.clicCursore = { key, at: ora };
        if (!doppio) return;
        this.clicCursore = null;
        this.azzerato = { key, at: ora };
        onReset();
      });
    }
    const fuori = value !== null && value !== undefined && (value < r.min || value > r.max);
    const comp = el('div', { className: `ed-comp${fuori ? ' ed-fuori' : ''}` },
      // La colonna del nome c'e' sempre, anche vuota: senza, i cursori dei campi con un numero solo
      // partirebbero piu' a sinistra degli altri e non si potrebbero piu' confrontare a colpo d'occhio.
      el('span', { className: 'ed-cname', textContent: name ?? '' }),
      input, num);
    comp.title = [
      title,
      `corsa del cursore: da ${mostra(r.min, step)} a ${mostra(r.max, step)}, passo ${r.step}`,
      fuori ? 'il valore e\' FUORI dalla corsa: il cursore sta a fondo, il numero accanto e\' quello vero' : null,
      onReset ? 'doppio clic: azzera' : null,
    ].filter(Boolean).join('\n');
    return comp;
  }

  /** Riga per un campo del keyframe (non dell'attore): oggi solo il tempo. */
  numberRow(label, path, value, step) {
    const kfs = this.spec?.keyframes ?? [];
    const ultimo = kfs.length ? kfs[kfs.length - 1].t : 1;
    const gen = this.generatedKeyframe();
    return el('div', { className: 'ed-field' },
      el('span', { className: 'ed-nome', textContent: label }),
      el('div', { className: 'ed-comps' }, this.slider({
        key: path,
        value,
        step,
        range: { min: 0, max: round(ultimo + 1, 2), step },
        title: 'Quando questo keyframe accade',
        onWrite: (n) => this.write(path, n),
        onReset: gen?.t === undefined ? null : () => {
          this.write(path, gen.t);
          this.draw(`tempo: tornato a com'era nella spec generata, ${gen.t} s.`);
        },
      })));
  }

  /** Riga di un campo dell'attore: un cursore per componente (o uno solo, per i campi scalari). */
  /**
   * Riga della posa base: da dove vengono i campi che questo keyframe non scrive.
   * Sta sopra i campi perche' e' la risposta alla domanda «questo numero chi lo decide», e quella domanda
   * viene prima di muovere il cursore, non dopo.
   */
  posaRow() {
    const posa = this.posaBase;
    const eredita = posa ? ACTOR_FIELDS.filter((f) => this.ereditato(f.path)).length : 0;
    const sel = el('select', { title: 'La posa da cui questo keyframe prende i campi che non scrive' },
      option('', '— nessuna —', { selected: !posa }),
      ...POSE_BASE_NOMI.map((n) => option(n, POSE_BASE[n].label, { selected: n === posa })));
    sel.addEventListener('change', () => this.setPosaBase(sel.value || null));
    sel.dataset.editorKey = 'posa';
    return el('div', { className: 'ed-row ed-posa' },
      el('span', { className: 'ed-dim', textContent: 'posa base' }),
      sel,
      posa
        ? el('button', {
          textContent: 'aggancia i campi uguali',
          title: `Toglie da questo keyframe i campi che ripetono «${posa}», cosi' tornano a venire da li'`
            + ' e una correzione alla posa base arriva anche qui',
          onclick: () => this.agganciaCampi(),
        })
        : null,
      el('span', {
        className: 'ed-dim',
        textContent: posa
          ? `${eredita} camp${eredita === 1 ? 'o eredita' : 'i ereditano'} da qui`
          : 'tutti i campi sono scritti nel keyframe',
      }),
      this.posaError ? el('span', { className: 'ed-warn', textContent: this.posaError }) : null);
  }

  actorRow(f, value, manigliaId = null) {
    const full = `${this.actor}.${f.path}`;
    const titolo = el('span', { className: 'ed-nome', textContent: f.label + (f.unit ? ` (${f.unit})` : '') });
    const row = el('div', { className: 'ed-field' },
      // Il tasto della maniglia sta accanto al titolo del campo che governa: sono la stessa cosa vista
      // da due parti, la pallina nella scena e i numeri qui. Prima erano un elenco a parte, e per sapere
      // quale pallina muovesse quale numero bisognava provarle.
      manigliaId
        ? el('button', {
          className: `ed-maniglia${manigliaId === this.selectedHandle ? ' on' : ''}`,
          textContent: '◉',
          title: `${this.handles.descOf(manigliaId)?.label ?? manigliaId}\nclic: la seleziona nella scena, poi si trascina dalle frecce`,
          onclick: () => { this.handles.select(manigliaId); this.selectHandle(manigliaId); },
        })
        : el('span', { className: 'ed-maniglia-vuota' }),
      titolo);
    const gen = this.valoreRiferimento(f.path);
    const eredita = this.ereditato(f.path);
    const vector = Array.isArray(value);
    const vals = vector ? value : [value];
    const comps = el('div', { className: 'ed-comps' });
    vals.forEach((v, i) => {
      const genComp = vector ? (Array.isArray(gen) ? gen[i] : undefined) : gen;
      const corretto = genComp !== undefined && genComp !== null && Number(genComp) !== Number(v);
      const aggiunto = genComp === undefined || genComp === null;
      comps.append(this.slider({
        key: vector ? `${full}.${i}` : full,
        path: f.path,
        value: v,
        step: f.step,
        range: this.ranges?.[measOf(f, i)],
        // Nome della componente solo dove ce n'e' una: nei campi con un numero solo l'unita' e' gia'
        // nell'etichetta della riga, e ripeterla qui la farebbe leggere due volte.
        name: (f.comps?.[i] ?? '') + (corretto ? ' •' : ''),
        title: [
          `${f.label}${f.comps?.[i] ? ` — ${f.comps[i]}` : ''}`,
          eredita ? `viene dalla posa base «${eredita}»: muovendolo si stacca solo questo campo,`
            + ' doppio clic lo riaggancia' : null,
          corretto ? `corretto a mano (il generatore diceva ${mostra(genComp, f.step)})` : null,
          aggiunto ? 'non c\'e\' nella spec generata: l\'ha scritto l\'editor' : null,
        ].filter(Boolean).join('\n'),
        onWrite: (n) => this.writeActor(f.path, vector ? vals.map((x, k) => (k === i ? n : x)) : n),
        onReset: () => this.resetComponent(f, i),
      }));
    });
    row.append(comps);
    // `data-path` sta sulla RIGA, scalari compresi: e' da qui che il trascinamento di una maniglia
    // ritrova i cursori da aggiornare (vedi previewHandle).
    row.dataset.path = full;
    return row;
  }

  dispose() {
    this.handles.dispose();
    this.panel.remove();
    document.body.classList.remove('editing');
  }
}
