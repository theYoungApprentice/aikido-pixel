// Il server di authoring sul sito pubblicato: le stesse rotte del plugin di Vite
// (scripts/authoring-server.mjs), ma con R2 al posto del filesystem e la verifica del token di Access
// davanti a chi scrive.
//
//   GET  /api/authoring/entra              -> 302 al viewer in editing, passando dal login se serve
//   GET  /api/authoring/nota?m=...         <- un appunto dal pannello, finisce nella traccia
//   GET  /api/authoring/list                 -> { specs: [...] }  che cosa si puo' aprire o importare
//   GET  /api/authoring/<tipo>/<id>          -> { spec, edits, hasPoses }
//   GET  /api/authoring/<tipo>/<id>/poses    -> { poses }   le pose compilate, quelle che il viewer mostra
//   PUT  /api/authoring/<tipo>/<id>/poses    <- le pose compilate dal browser: si validano e si scrivono
//   POST /api/authoring/<tipo>/<id>          <- crea una spec che non esiste (mai sovrascrive)
//   PUT  /api/authoring/<tipo>/<id>/edits    <- scrive le correzioni (o le cancella, se vuote)
//
// Qui NON si compila: vedi la rotta `build`. Compilare una tecnica costa piu' tempo di quanto una Function
// ne abbia, e il browser l'ha gia' fatto per mostrare l'anteprima.
//
// Che cosa sta dove, e perche':
//   - le SPEC generate viaggiano col deploy (specs.generated.json, vedi scripts/bundle-specs.mjs): sono
//     codice generato e versionato, non dati che cambiano;
//   - le CORREZIONI a mano e le POSE ricompilate stanno su R2, perche' sono proprio quello che cambia
//     mentre si lavora;
//   - una spec creata dall'editor finisce su R2 e si sovrappone a quelle del deploy. E' la stessa forma
//     che hanno gia' le correzioni sopra la spec e le pose sopra il bundle: dove si corregge a mano, si
//     sovrappone, non si sostituisce.
//
// Le GET sono aperte: spec e pose stanno in chiaro in un repository pubblico, proteggerle sarebbe teatro.
// Le scritture no: vedi `verifyWriter` in src/server/access.js.
import specs from './specs.generated.json';
// Impacchettata da Vite (vite.function.config.js): il bundler delle Functions non capisce gli
// import attributes che src/rig/skeleton.js usa per le misure dei corpi.
import { validateAnimation } from './pipeline.generated.js';
// Niente JSON e niente sintassi da negoziare: questo modulo il bundler delle Functions lo digerisce.
import { applyEdits } from '../../../src/rig/edits.js';
import { verifyWriter } from '../../../src/server/access.js';

const KINDS = ['combo', 'move', 'attack'];
const SAFE_ID = /^[a-z0-9][a-z0-9.-]*$/i;
const json = (body, status = 200) => new Response(`${JSON.stringify(body)}\n`,
  { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const keyEdits = (kind, id) => `authoring/${kind}/${id}.edits.json`;
const keySpec = (kind, id) => `authoring/${kind}/${id}.spec.json`;
const keyPoses = (kind, id) => `poses/${kind}/${id}.json`;

async function readJson(bucket, key) {
  const obj = await bucket.get(key);
  return obj ? obj.json() : null;
}

/** La spec di una voce: quella del deploy, oppure quella creata dall'editor (che sta su R2). */
async function specOf(bucket, kind, id) {
  return (await readJson(bucket, keySpec(kind, id))) ?? specs[`${kind}/${id}`] ?? null;
}

// --------------------------------------------------------------------------- traccia
// Gli ultimi passaggi da qui, su R2, leggibili da `GET /api/stato`.
//
// Serve a una cosa sola: capire perché una scrittura non arriva, quando chi la prova e chi può guardare il
// codice non sono la stessa persona. Senza, l'unica fonte è il racconto di chi ci ha provato («non salva»),
// che non dice se la richiesta sia mai arrivata, se portasse il token di Access, né con che motivo sia stata
// rifiutata. Con, bastano due righe per sapere a quale passo si ferma.
//
// Che cosa si scrive: istante, rotta, metodo, se c'era il token, esito e motivo del rifiuto. **Non**
// l'email di chi entra (l'elenco è pubblico come il resto di `/api/stato`) e non il contenuto di quello che
// si salva. Tenere solo gli ultimi passaggi è voluto: questa è una traccia per capire un guasto, non un
// registro di chi ha fatto cosa.
const DIAG_KEY = 'diag/ultimi.json';
const DIAG_MAX = 20;
async function traccia(bucket, evento) {
  if (!bucket) return;
  try {
    const prima = (await readJson(bucket, DIAG_KEY)) ?? [];
    const dopo = [{ quando: new Date().toISOString(), ...evento }, ...prima].slice(0, DIAG_MAX);
    await bucket.put(DIAG_KEY, `${JSON.stringify(dopo, null, 2)}\n`);
  } catch {
    // Una traccia che fa fallire la richiesta che sta tracciando sarebbe peggio del guasto che cerca.
  }
}

export async function onRequest({ request, env, params }) {
  const parts = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  const method = request.method;
  // Quale versione del programma sta chiamando (vedi `versione()` in vite.config.js). Finisce nella traccia:
  // una chiamata SENZA `v` viene da un bundle vecchio rimasto in cache nel browser, ed e' un'informazione
  // che vale piu' di molte ipotesi.
  const ver = new URL(request.url).searchParams.get('v') ?? null;

  // La porta dell'editor: sta DENTRO l'area protetta e rimbalza nel viewer in editing, portandosi dietro i
  // parametri (tecnica e istante). Perche' qui e non in `edit.html`: Access protegge per percorso, e un
  // file statico resta pubblico finche' non lo si aggiunge a mano all'applicazione — cosa che si dimentica,
  // e allora la porta non autentica nessuno e il rifiuto arriva solo al primo salvataggio, dove sembra un
  // guasto. Questo indirizzo invece e' protetto per costruzione: sta insieme a quelli che scrivono. Chi non
  // ha la sessione finisce sul login e ci torna subito dopo, con il cookie in mano.
  // Viene prima del controllo del bucket: la porta deve funzionare anche su un progetto configurato a
  // meta', altrimenti l'unica strada per arrivare al pannello (e leggere che cosa manca) sarebbe chiusa.
  if (method === 'GET' && parts.length === 1 && parts[0] === 'entra') {
    const url = new URL(request.url);
    const q = new URLSearchParams(url.search);
    q.delete('edit');
    q.set('edit', '1');
    await traccia(env.AUTHORING, { rotta: 'entra', metodo: 'GET', token: !!request.headers.get('cf-access-jwt-assertion'), v: ver });
    return new Response(null, {
      status: 302,
      headers: {
        location: `${url.pathname.replace(/api\/authoring\/entra\/?$/, '')}?${q}`,
        'cache-control': 'no-store',
      },
    });
  }

  // Una nota dal browser: quello che il pannello sta per fare, o il motivo per cui non gli riesce.
  //
  // Perche' serve: la traccia vede solo le richieste che ARRIVANO. Se una scrittura non arriva — il
  // cancello la respinge senza inoltrarla, la rete cade, il bottone non esegue — dal server quel tentativo
  // non si distingue dal non aver premuto niente, e si finisce a chiedere a chi ha il browser di leggere
  // messaggi e riferirli. Questa e' una GET, cioe' passa dove una PUT verrebbe fermata, e sta DENTRO l'area
  // protetta: se compare nella traccia, il browser di chi e' autorizzato e' arrivato fin qui.
  if (method === 'GET' && parts.length === 1 && parts[0] === 'nota') {
    const m = new URL(request.url).searchParams.get('m') ?? '';
    await traccia(env.AUTHORING, {
      rotta: 'nota',
      metodo: 'GET',
      token: !!request.headers.get('cf-access-jwt-assertion'),
      v: ver,
      nota: m.slice(0, 300), // tagliata: e' un appunto per capire un guasto, non un posto dove scrivere
    });
    return json({ ok: true });
  }

  const bucket = env.AUTHORING;
  if (!bucket) return json({ error: 'manca il binding R2 `AUTHORING` su questo progetto' }, 503);

  // Elenco: serve al viewer per sapere se qui si puo' salvare, e all'editor per il menu "importa da".
  //
  // La forma di ogni voce deve essere **la stessa** del server di sviluppo (scripts/authoring-server.mjs):
  // `keyframes` e' l'elenco { i, t, label }, non il loro numero. Qui c'era scritto `.length`, e il menu
  // "importa da" fa `.map` su quel campo: sul sito pubblicato il pannello andava in eccezione a ogni
  // ridisegno, cioe' alla prima riga di Salva e di Compila, prima che partisse qualunque richiesta. Il
  // risultato era un editor che non faceva niente senza dire niente. Due implementazioni della stessa
  // rotta vanno tenute in parita' campo per campo: non basta che rispondano, devono rispondere uguale.
  if (method === 'GET' && parts.length === 1 && parts[0] === 'list') {
    await traccia(bucket, { rotta: 'list', metodo: 'GET', token: !!request.headers.get('cf-access-jwt-assertion'), v: ver });
    const created = await bucket.list({ prefix: 'authoring/' });
    const fromR2 = new Set(created.objects
      .filter((o) => o.key.endsWith('.spec.json'))
      .map((o) => o.key.replace(/^authoring\//, '').replace(/\.spec\.json$/, '')));
    const poses = await bucket.list({ prefix: 'poses/' });
    const posed = new Set(poses.objects.map((o) => o.key.replace(/^poses\//, '').replace(/\.json$/, '')));
    const keys = [...new Set([...Object.keys(specs), ...fromR2])].sort();
    const out = [];
    for (const k of keys) {
      const [kind, ...rest] = k.split('/');
      const id = rest.join('/');
      const spec = await specOf(bucket, kind, id);
      if (!spec) continue;
      // Con le correzioni applicate, come in sviluppo: da questo elenco si pesca una posa, e dev'essere
      // la posa corretta, non quella che il generatore aveva prodotto.
      const merged = applyEdits(spec, await readJson(bucket, keyEdits(kind, id))).spec;
      out.push({
        kind,
        id,
        title: merged.title ?? id,
        actors: merged.actors,
        keyframes: merged.keyframes.map((kf, i) => ({ i, t: kf.t, label: kf.label })),
        hasPoses: posed.has(k), // in piu' rispetto allo sviluppo: li' le pose stanno sempre su disco
      });
    }
    return json({ specs: out });
  }

  const [kind, rawId, sub] = parts;
  const id = rawId ? decodeURIComponent(rawId) : '';
  if (!KINDS.includes(kind) || !SAFE_ID.test(id) || id.includes('..') || (sub && !['edits', 'poses', 'build'].includes(sub))) {
    return json({ error: 'tipo o id non validi' }, 400);
  }

  // Da qui in giu' si scrive: prima si guarda chi e' (Access, o la parola d'ordine; vedi access.js).
  if (method !== 'GET') {
    const who = await verifyWriter(request, env);
    await traccia(bucket, {
      rotta: `${kind}/${id}${sub ? `/${sub}` : ''}`,
      metodo: method,
      token: !!request.headers.get('cf-access-jwt-assertion'),
      v: ver,
      esito: who.ok ? 'autorizzato' : `rifiutato ${who.status}`,
      motivo: who.ok ? null : who.reason,
    });
    if (!who.ok) return json({ error: who.reason }, who.status);
  }

  if (method === 'GET' && sub === 'poses') {
    const poses = await readJson(bucket, keyPoses(kind, id));
    // Nessuna posa su R2 non e' un errore del viewer: vuol dire che quella buona e' ancora quella del
    // bundle, cioe' nessuno l'ha ancora ricompilata da qui.
    if (!poses) return json({ error: `pose non compilate qui: ${kind}/${id}` }, 404);
    return json({ kind, id, poses });
  }

  if (method === 'GET' && !sub) {
    const spec = await specOf(bucket, kind, id);
    if (!spec) return json({ error: `spec assente: ${kind}/${id}` }, 404);
    const head = await bucket.head(keyPoses(kind, id));
    return json({ kind, id, spec, edits: await readJson(bucket, keyEdits(kind, id)), hasPoses: !!head });
  }

  if (method === 'POST' && !sub) {
    if (await specOf(bucket, kind, id)) return json({ error: `la spec esiste gia': ${kind}/${id}` }, 409);
    const spec = await request.json();
    if (spec.id !== id || spec.kind !== kind) {
      return json({ error: `la spec dice ${spec.kind}/${spec.id}, l'indirizzo dice ${kind}/${id}` }, 400);
    }
    await bucket.put(keySpec(kind, id), `${JSON.stringify(spec, null, 2)}\n`);
    return json({ created: true, file: keySpec(kind, id) }, 201);
  }

  if (method === 'PUT' && sub === 'edits') {
    const edits = await request.json();
    const empty = !Object.keys(edits.patch ?? {}).length
      && !(edits.insert ?? []).length && !(edits.remove ?? []).length;
    if (empty) {
      await bucket.delete(keyEdits(kind, id));
      return json({ saved: false, removed: true, file: keyEdits(kind, id) });
    }
    await bucket.put(keyEdits(kind, id), `${JSON.stringify(edits, null, 2)}\n`);
    return json({ saved: true, file: keyEdits(kind, id) });
  }

  // Le pose compilate dal browser: si scrivono dopo averle validate. Il calcolo l'ha fatto chi corregge,
  // sulla sua macchina, e sono quelle che ha davanti agli occhi mentre preme "Compila".
  if (method === 'PUT' && sub === 'poses') {
    const anim = await request.json();
    if (anim?.id !== id) {
      return json({ error: `le pose dicono ${anim?.id}, l'indirizzo dice ${id}` }, 400);
    }
    // Validate, non fidate: chi scrive e' autorizzato, ma un'animazione malformata rotta nel bundle del
    // viewer si vedrebbe solo dopo, come un viewer che non parte.
    const errors = validateAnimation(anim);
    if (errors.length) {
      return json({ error: `pose non valide: ${errors.slice(0, 3).join('; ')}` }, 400);
    }
    await bucket.put(keyPoses(kind, id), `${JSON.stringify(anim, null, 2)}\n`);
    return json({ written: true, file: keyPoses(kind, id), log: `OK ${anim.id} -> ${keyPoses(kind, id)}` });
  }

  if (method === 'POST' && sub === 'build') {
    // Qui non si compila, e non e' una scelta di stile: compilare l'ikkyo costa 44 secondi di calcolo
    // (misurati sul motore vero), e una Function non ne ha cosi' tanti — verrebbe uccisa a meta', senza un
    // errore che spieghi niente. Le pose le ha gia' compilate il browser per l'anteprima, cioe' sono
    // esattamente quelle che chi corregge sta guardando: si mandano con PUT .../poses.
    return json({ error: 'qui non si compila: le pose gia\' compilate si mandano con PUT .../poses' }, 410);
  }

  return json({ error: 'metodo non ammesso' }, 405);
}
