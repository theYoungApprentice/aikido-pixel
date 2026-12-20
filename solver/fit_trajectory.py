"""Risolve l'INTERA traiettoria come un unico problema vincolato (punto 4 della pipeline).

Il gate (`fit_sequence.py`) ha mostrato che risolvendo un fotogramma per volta, anche partendo dal
precedente, un angolo salta fino a 64 gradi fra due fotogrammi (1928 gradi/s): la continuita' non si ottiene
suggerendo il punto di partenza, perche' nessun vincolo lega due fotogrammi vicini. Qui le variabili sono le
pose di TUTTI i nodi insieme (31 x 68 numeri), la continuita' e' un vincolo fra nodi vicini e i limiti sono
vincoli di percorso validi in ogni nodo.

Uso:  solver/.venv/bin/python solver/fit_trajectory.py [intervallo]      (predefinito 1.69-2.72)

Dati in ingresso:
  solver/models/<attore>.urdf            modello cinematico, generato da make-urdf.mjs
  solver/targets/<intervallo>.json       bersagli e regole di fase, esportati da export-targets.mjs
  solver/targets/fit-<intervallo>.json   soluzione per fotogramma, se c'e': inizializzazione (fit_sequence.py)
In uscita:
  solver/targets/traj-<intervallo>.json  la traiettoria risolta (q per nodo), da convertire con export_dense.py
"""
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
from pydrake.multibody.inverse_kinematics import (
    AddUnitQuaternionConstraintOnPlant,
    AngleBetweenVectorsConstraint,
    AngleBetweenVectorsCost,
    MinimumDistanceLowerBoundConstraint,
    PointToPointDistanceConstraint,
    PositionConstraint,
    PositionCost,
)
from pydrake.solvers import (
    MathematicalProgram,
    QuadraticConstraint,
    SnoptSolver,
    Solve,
    SolverOptions,
)

from fit_frame import (
    ACTORS,
    FOOT_TOL,
    INFLUENCE,
    PEN_BOUND,
    build,
    fit,
    point_of,
    weight_of,
    worst_overlap,
    yup2z,
)

ROOT = Path(__file__).resolve().parent
FEET = tuple(f"{s}{p}" for s in "lr" for p in ("Ankle", "Toe"))
SIDE = {"l": "left", "r": "right"}

# --- Orientamento della mano: gli assi NON si assumono, si leggono dal modello.
# `make-urdf.mjs` li esporta in `<attore>.jointmap.json` sotto `handAxes`, ricavati dalla geometria: aim
# (polso -> nocche) lungo l'avambraccio, normale del palmo perpendicolare ad aim e all'asse di flessione.
# Erano scritti qui a mano come -Z e -X: con gli assi dei giunti corretti non corrispondevano piu' a niente,
# e il risultato era che nessun costo o vincolo sul palmo poteva funzionare, perche' si riferivano a
# direzioni che sul modello non erano ne' l'aim ne' il palmo. Verifica: con gli assi letti dal modello, la
# posa della regola 13 (palmo parallelo al pavimento, pollice all'interno) cade a prono-supinazione 180,
# cioe' al fondo corsa, come l'istruttore ha indicato.


def hand_axes(jointmaps, actor, side):
    """(aim, palm) della mano `side` di `actor`, nel riferimento del link della mano."""
    a = jointmaps[actor]["handAxes"][side]
    return np.array(a["aim"], dtype=float), np.array(a["palm"], dtype=float)
# Pesi del costo c*(1-cos(theta)): a 30 gradi di errore il palmo costa 0,07, cioe' quanto una decina di
# centimetri di scarto su un giunto secondario. Tarati perche' il palmo pesi senza vincere sulle posizioni.
PALM_W = 0.5
AIM_W = 0.25
# Mano appoggiata DI TAGLIO sul polso (`mode: edge`): l'istruttore la vuole «verticalmente di taglio sul
# polso di uke, le dita come in preghiera», cioe' la mano prosegue l'avambraccio (polso neutro) e il piano
# della mano sta verticale. Sono vincoli, non costi: senza, il risolutore cercava il contatto piegando il
# polso fino a fondo corsa (misurato: flessione -60 su -60 e deviazione +20 su +20 per tutti i fotogrammi
# dopo il taglio) e il palmo si appiattiva a 43 gradi dalla verticale.
EDGE_WRIST_NEUTRAL_DEG = 12.0   # quanto il polso puo' discostarsi dal prolungamento dell'avambraccio
EDGE_PALM_VERTICAL_DEG = 15.0   # quanto il piano della mano puo' discostarsi dalla verticale
# Quanto un piede puo' staccarsi da terra in QUOTA: molto meno dei 2 cm orizzontali, altrimenti il piede si
# inclina invece di restare appoggiato (vedi il commento sui piedi in solve_trajectory).
FOOT_TOL_UP = 0.005
# Il ginocchio non si blocca in iperestensione. Il limite del modello, -10 gradi, e' il massimo PASSIVO
# misurato (Roaas 1982): e' quanto un ginocchio arriva a cedere, non una posa in cui si sta in piedi. Senza
# questo vincolo la gamba dietro di tori restava incollata a -10 per tutti i 31 fotogrammi, bloccata dritta
# all'indietro.
KNEE_MIN_DEG = 0.0
# Tetto di tempo per passata (s). Il problema con l'orientamento e le collisioni non converge sempre entro
# il monte iterazioni: oltre questo tempo si prende quello che c'e' e lo si VERIFICA, invece di tenere la
# macchina occupata a oltranza.
PASS_SECONDS = 420

# --- Continuita': quanto puo' cambiare una variabile da un nodo al successivo.
# Le velocita' delle regole di fase (handTwistRate, legRotation, turnRate, jointSpeed) sono il capitolato e
# arrivano dal file dei bersagli; qui stanno solo i valori per cio' che nessuna regola nomina.
#
# Giunto senza regola propria: la piu' permissiva fra quelle che le fasi dichiarano (handTwistRate, 360
# gradi/s). E' una scelta nostra, non una fonte: serve a escludere i salti (il peggiore misurato in sequenza
# era 1928 gradi/s), non a descrivere la velocita' di un'articolazione vera.
DEFAULT_RATE_DEG_S = 360.0
# Il bacino non si teletrasporta: stessa velocita' massima che le fasi gia' dichiarano per un giunto
# (jointSpeed, 2,5 m/s sui polsi).
PELVIS_SPEED_MS = 2.5
# Addolcimento: peso del costo sulla differenza seconda degli angoli. Tarato perche' resti circa un decimo
# del costo di aderenza (il resoconto stampa i due addendi, cosi' il rapporto si vede).
SMOOTH_W = 5.0


def load_targets(range_name):
    return json.loads((ROOT / "targets" / f"{range_name}.json").read_text())


def phase_of(data, t):
    """La fase che contiene l'istante `t` (la prima, se due fasi si toccano sul confine)."""
    return next(p for p in data["phases"] if p["time"][0] <= t <= p["time"][1])


def hinge_index(plant, models):
    """{(attore, nome del giunto): indice in q} per i giunti a cerniera (un grado di liberta')."""
    out = {}
    for jid in plant.GetJointIndices():
        j = plant.get_joint(jid)
        if j.num_positions() == 1:
            out[(plant.GetModelInstanceName(j.model_instance()), j.name())] = j.position_start()
    return out


def step_bounds(plant, models, data):
    """Variazione massima ammessa per ciascuna variabile di q fra due nodi vicini.

    E' il vincolo di continuita': lineare nelle variabili, quindi non costa nulla al risolutore. Le velocita'
    arrivano dalle regole della fase piu' permissiva fra quelle attraversate (il vincolo deve valere su tutto
    l'intervallo); il resoconto verifica poi fase per fase che le regole vere siano rispettate.
    """
    hz = data["hz"]
    idx = hinge_index(plant, models)
    rates = {key: DEFAULT_RATE_DEG_S for key in idx}

    def relax(key, deg_per_sec):
        """Tetto di un giunto che una regola nomina: la prima regola sostituisce il valore predefinito, le
        successive (altre fasi) lo alzano, perche' il vincolo e' uno solo per tutto l'intervallo e deve
        ammettere anche la fase piu' permissiva."""
        if key in rates:
            rates[key] = max(rates[key], deg_per_sec) if key in seen else deg_per_sec
            seen.add(key)

    seen = set()
    side = {"l": "left", "r": "right"}
    turn_deg_s = 0.0
    for ph in data["phases"]:
        # Prono-supinazione: e' il palmo che gira attorno al proprio avambraccio.
        for r in ph.get("handTwistRate", []):
            relax((r["actor"], f"{side[r['limb']]}_forearm_pron"), r["maxDegPerSec"])
        # Rotazione assiale della gamba: il terzo asse dell'anca, quello che il ginocchio mostra.
        for r in ph.get("legRotation", []):
            if r.get("maxRateDeg") is not None:
                relax((r["actor"], f"{side[r['leg']]}_hip_3"), r["maxRateDeg"])
        for r in ph.get("turnRate", []):
            if r.get("max") is not None:
                turn_deg_s = max(turn_deg_s, r["max"])

    step = np.full(plant.num_positions(), np.inf)
    for key, i in idx.items():
        step[i] = np.radians(rates[key]) / hz

    # Bacino: 4 componenti di quaternione + 3 di traslazione per attore.
    # Fra due quaternioni unitari che differiscono di un angolo theta, ||q1 - q0|| = 2 sin(theta/4). Qui il
    # limite e' PER COMPONENTE: e' il rilassamento lineare del vincolo vero (la norma puo' arrivare a due
    # volte tanto), che solve_trajectory impone a parte sulla norma. Serve comunque, perche' tiene il
    # quaternione sullo stesso segno: q e -q sono la stessa rotazione, ma non la stessa norma di differenza.
    if turn_deg_s == 0.0:
        turn_deg_s = DEFAULT_RATE_DEG_S
    dquat = 2 * np.sin(np.radians(turn_deg_s) / hz / 4)
    for actor in ACTORS:
        start = plant.GetJointByName("pelvis", models[actor]).position_start()
        step[start:start + 4] = dquat
        step[start + 4:start + 7] = PELVIS_SPEED_MS / hz
    return step, dquat


def model_signature(built=None):
    """Impronta del modello cinematico: il contenuto dei due URDF.

    Serve a non riusare un avvio salvato che appartiene a un modello diverso. Il controllo sul numero di
    variabili non basta: quando sono cambiati gli ASSI e gli ZERI dei giunti (non il loro numero), gli
    stessi 68 valori descrivono una posa completamente diversa, e il risolutore parte da una configurazione
    assurda senza che niente lo segnali. Misurato: con l'avvio vecchio la prima passata non convergeva in
    ore, mentre il corpo da solo raggiunge gli stessi bersagli in secondi (probe_single.py).
    """
    h = hashlib.sha1()
    for name in ACTORS:
        h.update((ROOT / "models" / f"{name}.urdf").read_bytes())
    return h.hexdigest()[:12]


def initial_guess(range_name, data, built):
    """Inizializzazione: una traiettoria gia' risolta se c'e', altrimenti la soluzione per fotogramma."""
    n = len(data["frames"])
    sig = model_signature()
    for name, what in ((f"traj-{range_name}.json", "traiettoria di una esecuzione precedente"),
                       (f"fit-{range_name}.json", "soluzione per fotogramma")):
        saved = ROOT / "targets" / name
        if not saved.exists():
            continue
        blob = json.loads(saved.read_text())
        q = np.array(blob["q"], dtype=float)
        if q.shape[0] == n and q.shape[1] == built[1].num_positions():
            if blob.get("modello") != sig:
                print(f"  {name} ignorato: e' stato prodotto con un altro modello "
                      f"({blob.get('modello', 'senza impronta')} invece di {sig}). Gli stessi valori "
                      f"descrivono un'altra posa, quindi non e' un avvio ma un punto a caso.")
                continue
            print(f"inizializzazione: {name} ({what})")
            return q
        if q.shape[0] == n:
            # Succede dopo una modifica al modello: il file salvato ha un numero di variabili diverso.
            # Senza questo controllo Drake muore dentro SetInitialGuess con un errore illeggibile.
            print(f"  {name} ignorato: {q.shape[1]} variabili, il modello ora ne ha "
                  f"{built[1].num_positions()} (il modello e' cambiato)")
    print("inizializzazione: niente di salvato, calcolo la soluzione per fotogramma adesso")
    first = fit(0, verbose=False, skip_collisions=True, max_seconds=60, built=built)
    prev = fit(0, verbose=False, q_init=first["q"], max_seconds=60, built=built)
    rows = [prev["q"]]
    for i in range(1, n):
        prev = fit(i, verbose=False, q_init=rows[-1], max_seconds=60, built=built)
        rows.append(prev["q"])
    return np.array(rows, dtype=float)


def warm_start_wrists(qs, range_name, built, verbose=True):
    """Mette i tre gradi di liberta' del polso dove il palmo guarda gia' nella direzione richiesta.

    Serve perche' il costo dell'orientamento, c*(1-cos(theta)), ha gradiente NULLO a theta = 180 gradi: se il
    palmo parte capovolto (misurato: 99 gradi medi, fino a 153, quando nessuno lo vincolava) il risolutore si
    trova su un massimo piatto e non sa da che parte girare. Qui la rotazione attorno all'avambraccio la si
    cerca per enumerazione, che su tre angoli con un arco noto e' sia esatta sia veloce, e il risolutore poi
    riconcilia il resto della catena.

    La ricerca e' in ordine di tempo e preferisce, a parita' di errore, la soluzione vicina al fotogramma
    precedente: cosi' il punto di partenza e' gia' continuo invece di saltare da un fotogramma all'altro.
    """
    diagram, plant, scene_graph, models, jointmaps = built
    data = load_targets(range_name)
    pc = plant.GetMyContextFromRoot(diagram.CreateDefaultContext())
    world = plant.world_frame()
    out = np.array(qs, dtype=float)

    # Archi da enumerare, dai limiti del modello: grossolano e poi rifinito attorno al migliore.
    def grid(joint, coarse, fine=None, around=None):
        lo = float(joint.position_lower_limits()[0])
        hi = float(joint.position_upper_limits()[0])
        if around is None:
            return np.arange(lo, hi + 1e-9, np.radians(coarse))
        g = np.arange(around - np.radians(coarse), around + np.radians(coarse) + 1e-9, np.radians(fine))
        return g[(g >= lo) & (g <= hi)]

    prev = {}
    moved = []
    for k, fr in enumerate(data["frames"]):
        for actor in ACTORS:
            for s in ("l", "r"):
                h = fr["hands"][actor][s]
                if not (h.get("aim") and h.get("palmDir")):
                    continue
                key = f"{actor}.{s}"
                want_aim = yup2z(h["aim"]) / np.linalg.norm(yup2z(h["aim"]))
                want_palm = yup2z(h["palmDir"]) / np.linalg.norm(yup2z(h["palmDir"]))
                aim_ax, palm_ax = hand_axes(jointmaps, actor, s)
                joints = [plant.GetJointByName(f"{SIDE[s]}_{n}", models[actor])
                          for n in ("forearm_pron", "wrist_flex", "wrist_dev")]
                hand_frame = plant.GetFrameByName(f"{SIDE[s]}_hand", models[actor])
                plant.SetPositions(pc, out[k])
                before = None

                def cost_of(angles, pen_prev=True):
                    for j, a in zip(joints, angles):
                        j.set_angle(pc, a)
                    R = plant.CalcRelativeTransform(pc, world, hand_frame).rotation().matrix()
                    c = (PALM_W * (1 - float(np.dot(R @ palm_ax, want_palm)))
                         + AIM_W * (1 - float(np.dot(R @ aim_ax, want_aim))))
                    if pen_prev and key in prev:
                        # continuita': a parita' di errore, sta vicino al fotogramma precedente
                        c += 0.05 * float(np.sum((np.array(angles) - prev[key]) ** 2))
                    return c

                before = cost_of([j.get_angle(pc) for j in joints], pen_prev=False)
                best, best_c = None, np.inf
                for p in grid(joints[0], 6):
                    for f in grid(joints[1], 20):
                        for dv in grid(joints[2], 18):
                            c = cost_of([p, f, dv])
                            if c < best_c:
                                best, best_c = (p, f, dv), c
                # rifinitura attorno al migliore
                for p in grid(joints[0], 6, 1.5, best[0]):
                    for f in grid(joints[1], 20, 5, best[1]):
                        for dv in grid(joints[2], 18, 6, best[2]):
                            c = cost_of([p, f, dv])
                            if c < best_c:
                                best, best_c = (p, f, dv), c
                for j, a in zip(joints, best):
                    out[k][j.position_start()] = a
                prev[key] = np.array(best)
                moved.append((before, best_c))
    if verbose and moved:
        b = np.array(moved)
        print(f"avvio del polso: costo di orientamento {b[:, 0].sum():.2f} -> {b[:, 1].sum():.2f} "
              f"su {len(moved)} mani")
    return out


def solve_trajectory(range_name, with_collisions=True, q_init=None, max_seconds=600, built=None,
                     palms=True, palm_axis=None, solver="snopt"):
    """Un solo problema per tutti i nodi: aderenza come costo, tutto il resto come vincolo.

    `palms` aggiunge i bersagli di orientamento della mano. `solver` sceglie fra SNOPT (active-set: va bene
    per le sole posizioni) e IPOPT (punto interno: regge meglio le 2108 variabili quando l'orientamento
    della mano libera molte superbasiche, dove SNOPT si fermava a 19 s con kIterationLimit).
    """
    diagram, plant, scene_graph, models, jointmaps = built
    data = load_targets(range_name)
    frames = data["frames"]
    n = len(frames)
    nq = plant.num_positions()
    world = plant.world_frame()

    # Un contesto per nodo: i vincoli di Drake tengono lo stato nel contesto che ricevono, e condividerne uno
    # solo fra nodi diversi azzera la cache a ogni valutazione.
    diagram_ctx = [diagram.CreateDefaultContext() for _ in range(n)]
    plant_ctx = [plant.GetMyContextFromRoot(c) for c in diagram_ctx]

    prog = MathematicalProgram()
    Q = prog.NewContinuousVariables(n, nq, "q")

    lo, hi = plant.GetPositionLowerLimits(), plant.GetPositionUpperLimits()
    adherence = []
    orientation = []
    for k, fr in enumerate(frames):
        phase = phase_of(data, fr["t"])
        # --- limiti articolari come vincolo di percorso: valgono in OGNI nodo, non solo nei keyframe.
        prog.AddBoundingBoxConstraint(lo, hi, Q[k])
        AddUnitQuaternionConstraintOnPlant(plant, Q[k], prog)

        for actor in ACTORS:
            for joint, target in fr[actor]["joints"].items():
                # --- aderenza ai bersagli del builder a keyframe: costo, non vincolo.
                frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
                adherence.append(prog.AddCost(
                    PositionCost(plant, world, yup2z(target), frame_b, p_bq,
                                 np.eye(3) * weight_of(joint), plant_ctx[k]),
                    Q[k],
                ))
            # --- piedi a terra. La tolleranza in QUOTA e' molto piu' stretta di quella orizzontale: il piede
            # ruota sul posto ma non si solleva. Con 2 cm su tutti e tre gli assi il risolutore abbassava la
            # caviglia di 15 mm e alzava la punta di 16 mm, cioe' inclinava il piede in su di ~13 gradi
            # rispetto al piede piatto dei bersagli (difetto segnalato dall'istruttore).
            for joint in FEET:
                target = yup2z(fr[actor]["joints"][joint])
                frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
                tol = np.array([FOOT_TOL, FOOT_TOL, FOOT_TOL_UP])
                prog.AddConstraint(
                    PositionConstraint(plant, world, target - tol, target + tol,
                                       frame_b, p_bq, plant_ctx[k]),
                    Q[k],
                )
            # --- orientamento della mano: dove punta il palmo, non solo dove sta il polso.
            # Sono COSTI, non vincoli: la fisica e' che una direzione del palmo si raggiunge, ma
            # «portandosi dietro il resto delle articolazioni di gomito ed eventualmente spalla». Con un
            # costo il risolutore fa proprio questo (muove gomito e spalla per ridurre l'errore del palmo);
            # con un vincolo rigido, dove la catena non arriva, il problema sarebbe solo infattibile.
            if palms:
                for s in ("l", "r"):
                    h = fr["hands"][actor][s]
                    if not (h.get("aim") and h.get("palmDir")):
                        continue  # orientamento non ricavabile dalla posa: niente bersaglio inventato
                    hand = plant.GetFrameByName(f"{SIDE[s]}_hand", models[actor])
                    aim_ax, palm_ax = hand_axes(jointmaps, actor, s)
                    for axis, target_dir, w in ((aim_ax, h["aim"], AIM_W),
                                                (palm_ax, h["palmDir"], PALM_W)):
                        orientation.append(prog.AddCost(
                            AngleBetweenVectorsCost(plant, hand, axis, world, yup2z(target_dir), w,
                                                    plant_ctx[k]),
                            Q[k],
                        ))
        # --- il ginocchio non si blocca in iperestensione (vedi KNEE_MIN_DEG).
        for actor in ACTORS:
            for s in ("l", "r"):
                j = plant.GetJointByName(f"{SIDE[s]}_knee", models[actor])
                prog.AddBoundingBoxConstraint(np.radians(KNEE_MIN_DEG),
                                              float(j.position_upper_limits()[0]),
                                              Q[k][j.position_start()])
        # --- mano di taglio: polso neutro e piano della mano verticale (vedi EDGE_* in testa al file).
        for actor in ACTORS:
            for s in ("l", "r"):
                if (fr["hands"][actor][s].get("grip") or {}).get("mode") != "edge":
                    continue
                lim = np.radians(EDGE_WRIST_NEUTRAL_DEG)
                for nm in ("wrist_flex", "wrist_dev"):
                    j = plant.GetJointByName(f"{SIDE[s]}_{nm}", models[actor])
                    prog.AddBoundingBoxConstraint(-lim, lim, Q[k][j.position_start()])
                # Il piano della mano e' verticale quando la normale del palmo e' ORIZZONTALE, cioe' a 90
                # gradi dalla verticale del mondo.
                prog.AddConstraint(
                    AngleBetweenVectorsConstraint(
                        plant, plant.GetFrameByName(f"{SIDE[s]}_hand", models[actor]),
                        hand_axes(jointmaps, actor, s)[1],
                        world, np.array([0.0, 0.0, 1.0]),
                        np.radians(90.0 - EDGE_PALM_VERTICAL_DEG),
                        np.radians(90.0 + EDGE_PALM_VERTICAL_DEG), plant_ctx[k]),
                    Q[k],
                )
        # --- contatti dichiarati dalla fase (musubi).
        for c in phase.get("contact", []):
            fa, pa = point_of(plant, models, jointmaps, *c["a"].split("."))
            fb, pb = point_of(plant, models, jointmaps, *c["b"].split("."))
            prog.AddConstraint(
                PointToPointDistanceConstraint(plant, fa, pa, fb, pb,
                                               c.get("min", 0.0), c["max"], plant_ctx[k]),
                Q[k],
            )
        # --- nessuna compenetrazione.
        if with_collisions and phase.get("noPenetration"):
            prog.AddConstraint(
                MinimumDistanceLowerBoundConstraint(plant, PEN_BOUND, plant_ctx[k], None, INFLUENCE),
                Q[k],
            )

    # --- continuita': il vincolo che il risolutore per fotogramma non poteva nemmeno esprimere.
    step, dquat = step_bounds(plant, models, data)
    moving = np.isfinite(step)
    for k in range(n - 1):
        d = Q[k + 1][moving] - Q[k][moving]
        prog.AddLinearConstraint(d, -step[moving], step[moving])
    # Rotazione del bacino: il limite vero (turnRate, gradi/s) e' sull'ANGOLO fra due orientamenti vicini,
    # non sulle singole componenti del quaternione; sulla norma della differenza e' esatto.
    for actor in ACTORS:
        start = plant.GetJointByName("pelvis", models[actor]).position_start()
        for k in range(n - 1):
            d = Q[k + 1][start:start + 4] - Q[k][start:start + 4]
            prog.AddQuadraticConstraint(d.dot(d), 0.0, dquat ** 2,
                                        QuadraticConstraint.HessianType.kPositiveSemidefinite)

    # --- addolcimento: differenza seconda degli angoli, cosi' la velocita' non rimbalza dentro il vincolo.
    hinges = np.array(sorted(hinge_index(plant, models).values()))
    smooth = []
    for k in range(1, n - 1):
        d2 = Q[k + 1][hinges] - 2 * Q[k][hinges] + Q[k - 1][hinges]
        smooth.append(prog.AddQuadraticCost(SMOOTH_W * d2.dot(d2), is_convex=True))

    prog.SetInitialGuess(Q, q_init)
    opts = SolverOptions()
    # Quello che conta e' la FATTIBILITA' (i vincoli sono il capitolato), non l'ultima cifra dell'ottimo:
    # con la tolleranza di ottimalita' di serie le due passate finivano il monte iterazioni (500) lasciando
    # 1,5 cm di compenetrazione. Allentarla a 1e-3 lascia il risolutore chiudere sui vincoli.
    opts.SetOption(SnoptSolver.id(), "Major optimality tolerance", 1e-3)
    opts.SetOption(SnoptSolver.id(), "Major feasibility tolerance", 1e-6)
    # Tetto al LAVORO, non al tempo: il "Time limit" di SNOPT qui non viene applicato (verificato: una
    # passata dichiarata a 30 s ha girato oltre 600 s, ed e' cosi' che la macchina si e' piantata). L'unico
    # limite che morde e' il numero di iterazioni maggiori, e con i vincoli di collisione ogni iterazione
    # costa molto di piu', quindi il tetto e' piu' basso. La qualita' si recupera con le passate e gli avvii
    # (warm_start_wrists), non lasciando correre il risolutore.
    opts.SetOption(SnoptSolver.id(), "Major iterations limit", 60 if with_collisions else 120)
    # Monte iterazioni MINORI: il valore di serie dipende dalla taglia del problema e con 2108 variabili si
    # esauriva in 19 secondi, facendo tornare kIterationLimit con il palmo ancora a 40-60 gradi dal
    # bersaglio. Era questo il limite che fermava le passate, non quello maggiore.
    opts.SetOption(SnoptSolver.id(), "Iterations limit", 500000)
    opts.SetOption(SnoptSolver.id(), "Minor iterations limit", 5000)
    # L'orientamento della mano libera parecchie variabili superbasiche: con il limite di serie SNOPT si ferma.
    opts.SetOption(SnoptSolver.id(), "Superbasics limit", 3000)
    opts.SetOption(SnoptSolver.id(), "Time limit", float(max_seconds))
    prog.SetSolverOptions(opts)

    print(f"problema: {n} nodi x {nq} variabili = {prog.num_vars()}, "
          f"{len(prog.GetAllConstraints())} vincoli, {len(prog.GetAllCosts())} addendi di costo "
          f"({'con' if with_collisions else 'senza'} non compenetrazione)")
    t0 = time.time()
    result = Solve(prog)
    elapsed = time.time() - t0
    qs = result.GetSolution(Q)
    costs = {
        "aderenza": float(sum(result.EvalBinding(b)[0] for b in adherence)),
        "orientamento": float(sum(result.EvalBinding(b)[0] for b in orientation)),
        "addolcimento": float(sum(result.EvalBinding(b)[0] for b in smooth)),
    }
    print(f"{result.get_solver_id().name()}: {'successo' if result.is_success() else result.get_solution_result()}"
          f" in {elapsed:.0f} s | costo {result.get_optimal_cost():.3f} "
          f"(aderenza {costs['aderenza']:.3f} + orientamento {costs['orientamento']:.3f} "
          f"+ addolcimento {costs['addolcimento']:.3f})")
    return {"ok": result.is_success(), "q": qs, "secondi": elapsed, "costi": costs,
            "stato": str(result.get_solution_result()), "step": step}


def measure(qs, range_name, built):
    """Verifica indipendente: che il risolutore dica 'successo' non basta, i vincoli si rimisurano sulla posa."""
    diagram, plant, scene_graph, models, jointmaps = built
    data = load_targets(range_name)
    frames = data["frames"]
    hz = data["hz"]
    world = plant.world_frame()
    ctx = diagram.CreateDefaultContext()
    pc = plant.GetMyContextFromRoot(ctx)

    rows = []
    for k, fr in enumerate(frames):
        plant.SetPositions(pc, qs[k])
        phase = phase_of(data, fr["t"])
        errs = {}
        points = {}
        box = {}
        for actor in ACTORS:
            for joint, target in fr[actor]["joints"].items():
                frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
                got = plant.CalcPointsPositions(pc, frame_b, p_bq, world).flatten()
                points[f"{actor}.{joint}"] = got
                errs[f"{actor}.{joint}"] = float(np.linalg.norm(got - yup2z(target)))
                # Lo scostamento per asse: i piedi sono vincolati con una scatola, non con una sfera.
                box[f"{actor}.{joint}"] = float(np.max(np.abs(got - yup2z(target))))
        contacts = {}
        for c in phase.get("contact", []):
            d = float(np.linalg.norm(points[c["a"]] - points[c["b"]]))
            contacts[f"{c['a']}-{c['b']}"] = (d, c.get("min", 0.0), c["max"])
        # Orientamento della mano: scarto angolare fra il palmo (e l'aim) ottenuti e quelli richiesti.
        hands = {}
        for actor in ACTORS:
            for s in ("l", "r"):
                h = fr["hands"][actor][s]
                if not (h.get("aim") and h.get("palmDir")):
                    continue
                R = plant.CalcRelativeTransform(pc, world, plant.GetFrameByName(f"{SIDE[s]}_hand",
                                                                               models[actor])).rotation()
                aim_ax, palm_ax = hand_axes(jointmaps, actor, s)
                got_palm = R.matrix() @ palm_ax
                got_aim = R.matrix() @ aim_ax
                ang = lambda a, b: float(np.degrees(np.arccos(np.clip(np.dot(a, b), -1, 1))))
                hands[f"{actor}.{s}"] = {
                    "palmo": ang(got_palm, yup2z(h["palmDir"]) / np.linalg.norm(yup2z(h["palmDir"]))),
                    "aim": ang(got_aim, yup2z(h["aim"]) / np.linalg.norm(yup2z(h["aim"]))),
                }
        pen = worst_overlap(scene_graph, ctx)
        rows.append({
            "t": fr["t"], "fase": phase["id"], "errs": errs, "points": points, "contacts": contacts,
            "pen": pen, "mani": hands,
            "scarto_medio": float(np.mean(list(errs.values()))),
            "scarto_peggiore": (max(errs, key=errs.get), max(errs.values())),
            "piedi": max(box[f"{a}.{j}"] for a in ACTORS for j in FEET),
        })

    # --- continuita' misurata sulla soluzione, giunto per giunto e fotogramma per fotogramma.
    idx = hinge_index(plant, models)
    dq = np.abs(np.diff(qs[:, sorted(idx.values())], axis=0))
    names = [k for k, _ in sorted(idx.items(), key=lambda kv: kv[1])]
    worst_i = np.unravel_index(np.argmax(dq), dq.shape)
    cont = {
        "salto_max_deg": float(np.degrees(dq.max())),
        "dove": f"{names[worst_i[1]][0]}.{names[worst_i[1]][1]} a t={frames[worst_i[0] + 1]['t']}",
        "per_giunto": {f"{a}.{j}": float(np.degrees(dq[:, i].max())) for i, (a, j) in enumerate(names)},
    }
    # Rotazione del bacino: angolo vero fra due orientamenti vicini (la regola turnRate e' in gradi/s).
    turn = {}
    for actor in ACTORS:
        start = plant.GetJointByName("pelvis", models[actor]).position_start()
        quats = qs[:, start:start + 4]
        quats = quats / np.linalg.norm(quats, axis=1, keepdims=True)
        d = np.abs(np.sum(quats[1:] * quats[:-1], axis=1)).clip(-1, 1)
        turn[actor] = np.degrees(2 * np.arccos(d)) * hz
    # Velocita' cartesiana dei giunti (la regola jointSpeed e' in m/s).
    speeds = {}
    for key in rows[0]["points"]:
        p = np.array([r["points"][key] for r in rows])
        speeds[key] = float(np.max(np.linalg.norm(np.diff(p, axis=0), axis=1)) * hz)
    # Prono-supinazione: dove sta nel suo arco e quante volte e' a fondo corsa. E' la catena descritta
    # dall'istruttore: finito l'arco dell'avambraccio, il palmo si raggiunge solo muovendo gomito e spalla.
    pron = {}
    for actor in ACTORS:
        for s in ("l", "r"):
            j = plant.GetJointByName(f"{SIDE[s]}_forearm_pron", models[actor])
            v = np.degrees(qs[:, j.position_start()])
            lo_j = float(np.degrees(j.position_lower_limits()[0]))
            hi_j = float(np.degrees(j.position_upper_limits()[0]))
            pron[f"{actor}.{s}"] = {
                "min": float(v.min()), "max": float(v.max()), "limiti": [lo_j, hi_j],
                "a_fondo_corsa": int(np.sum(np.minimum(np.abs(v - lo_j), np.abs(v - hi_j)) < 1.0)),
            }
    return {"nodi": rows, "continuita": cont, "turn": turn, "speeds": speeds, "pronazione": pron}


def verdict(m, data):
    """Confronta le misure con le regole che le fasi dichiarano. Restituisce la lista delle violazioni.

    Le soglie sono quelle IMPOSTE al problema, con un millimetro (o un grado) di tolleranza numerica: un
    risolutore soddisfa i vincoli a meno della propria precisione, non esattamente.
    """
    bad = []
    for r in m["nodi"]:
        for name, (d, lo, hi) in r["contacts"].items():
            if not (lo - 1e-3 <= d <= hi + 1e-3):
                bad.append(f"contatto {name} a t={r['t']}: {100 * d:.1f} cm fuori da [{100 * lo:.0f}, {100 * hi:.0f}]")
        if r["pen"] > -PEN_BOUND + 1e-3:
            bad.append(f"compenetrazione a t={r['t']}: {100 * r['pen']:.1f} cm")
        if r["piedi"] > FOOT_TOL + 1e-3:
            bad.append(f"piede fuori posto a t={r['t']}: {100 * r['piedi']:.1f} cm su un asse")
    side = {"l": "left", "r": "right"}
    for ph in data["phases"]:
        for r in ph.get("handTwistRate", []):
            got = m["continuita"]["per_giunto"][f"{r['actor']}.{side[r['limb']]}_forearm_pron"] * data["hz"]
            if got > r["maxDegPerSec"] + 1:
                bad.append(f"handTwistRate {r['actor']}.{r['limb']}: {got:.0f} gradi/s > {r['maxDegPerSec']}")
        for r in ph.get("legRotation", []):
            if r.get("maxRateDeg") is None:
                continue
            got = m["continuita"]["per_giunto"][f"{r['actor']}.{side[r['leg']]}_hip_3"] * data["hz"]
            if got > r["maxRateDeg"] + 1:
                bad.append(f"legRotation {r['actor']}.{r['leg']}: {got:.0f} gradi/s > {r['maxRateDeg']}")
        for r in ph.get("turnRate", []):
            got = float(np.max(m["turn"][r["actor"]]))
            if r.get("max") is not None and got > r["max"] + 1:
                bad.append(f"turnRate {r['actor']}: il bacino ruota a {got:.0f} gradi/s > {r['max']}")
        for r in ph.get("jointSpeed", []):
            got = m["speeds"][f"{r['actor']}.{r['joint']}"]
            if got > r["max"] + 0.01:
                bad.append(f"jointSpeed {r['actor']}.{r['joint']}: {got:.1f} m/s > {r['max']}")
    return bad


def main(range_name):
    built = build()
    data = load_targets(range_name)
    n = len(data["frames"])
    print(f"{n} fotogrammi da {data['from']} a {data['to']} s ({data['hz']} Hz)\n")
    q0 = initial_guess(range_name, data, built)

    # Tre passate, ognuna inizializzata dalla precedente: separare i problemi e' quello che li rende
    # trattabili. L'orientamento della mano e' la parte che costa (accoppia tutta la catena del braccio),
    # quindi entra da solo, e la non compenetrazione per ultima. Ogni passata ha un tetto di tempo: meglio
    # una soluzione verificata in piedi che un risolutore che non molla la macchina.
    print("\npassata 1 di 3: posizioni, continuita', contatti e limiti")
    a = solve_trajectory(range_name, with_collisions=False, palms=False, q_init=q0,
                         max_seconds=PASS_SECONDS, built=built)
    # Il polso va messo dove il palmo guarda gia' quasi giusto PRIMA di dare il bersaglio al risolutore:
    # a 180 gradi di errore il costo dell'orientamento ha gradiente nullo (vedi warm_start_wrists).
    print("\navvio analitico del polso sui bersagli di orientamento")
    q_warm = warm_start_wrists(a["q"], range_name, built)
    print("\npassata 2 di 3: + orientamento della mano (dove punta il palmo)")
    b = solve_trajectory(range_name, with_collisions=False, palms=True, q_init=q_warm,
                         max_seconds=PASS_SECONDS, built=built)
    print("\npassata 3 di 3: + non compenetrazione")
    res = solve_trajectory(range_name, with_collisions=True, palms=True, q_init=b["q"],
                           max_seconds=PASS_SECONDS, built=built)

    m = measure(res["q"], range_name, built)
    hinges = np.array(sorted(hinge_index(built[1], built[3]).values()))
    dq_frame = np.degrees(np.abs(np.diff(res["q"][:, hinges], axis=0))).max(axis=1)
    print(f"\n{'t':>5} {'fase':>8} {'scarto medio':>13} {'peggiore':>22} {'contatto':>9} {'pen.':>6} {'dq max':>7}")
    for i, r in enumerate(m["nodi"]):
        contact = next(iter(r["contacts"].values()), (float("nan"),))[0]
        dq = 0.0 if i == 0 else dq_frame[i - 1]
        print(f"{r['t']:5.2f} {r['fase']:>8} {100 * r['scarto_medio']:12.1f} "
              f"{r['scarto_peggiore'][0] + ' ' + format(100 * r['scarto_peggiore'][1], '.0f'):>22} "
              f"{100 * contact:9.1f} {100 * r['pen']:6.1f} {dq:7.1f}")

    cont = m["continuita"]
    print(f"\nscarto medio complessivo: {100 * np.mean([r['scarto_medio'] for r in m['nodi']]):.1f} cm")
    print(f"salto massimo di un angolo fra due fotogrammi: {cont['salto_max_deg']:.1f} gradi "
          f"({cont['salto_max_deg'] * data['hz']:.0f} gradi/s) su {cont['dove']}")
    for actor in ACTORS:
        t = m["turn"][actor]
        print(f"rotazione del bacino di {actor}: da {t.min():.0f} a {t.max():.0f} gradi/s")
    fast = max(m["speeds"], key=m["speeds"].get)
    print(f"giunto piu' veloce: {fast} a {m['speeds'][fast]:.1f} m/s")
    print(f"contatto fra i polsi: da {100 * min(v[0] for r in m['nodi'] for v in r['contacts'].values()):.1f} "
          f"a {100 * max(v[0] for r in m['nodi'] for v in r['contacts'].values()):.1f} cm")
    print(f"compenetrazione peggiore: {100 * max(r['pen'] for r in m['nodi']):.1f} cm")
    print(f"piedi, scarto massimo su un asse: {100 * max(r['piedi'] for r in m['nodi']):.1f} cm")

    print("\norientamento della mano (scarto dal bersaglio, gradi):")
    for key in sorted({k for r in m["nodi"] for k in r["mani"]}):
        vals = [r["mani"][key] for r in m["nodi"] if key in r["mani"]]
        print(f"  {key:8s} palmo: medio {np.mean([v['palmo'] for v in vals]):5.1f} "
              f"peggiore {max(v['palmo'] for v in vals):5.1f} | "
              f"aim: medio {np.mean([v['aim'] for v in vals]):5.1f} "
              f"peggiore {max(v['aim'] for v in vals):5.1f}  ({len(vals)} fotogrammi)")
    print("prono-supinazione dell'avambraccio (gradi, e fotogrammi a fondo corsa):")
    for key, p in m["pronazione"].items():
        print(f"  {key:8s} da {p['min']:7.1f} a {p['max']:7.1f}  limiti {p['limiti']}  "
              f"a fondo corsa: {p['a_fondo_corsa']}")

    bad = verdict(m, data)
    print("\nregole delle fasi violate:", "nessuna" if not bad else "")
    for b in bad:
        print(" -", b)

    out = ROOT / "targets" / f"traj-{range_name}.json"
    out.write_text(json.dumps({
        "id": data["id"], "from": data["from"], "to": data["to"], "hz": data["hz"],
        # Impronta del modello con cui questi valori sono stati calcolati: senza, un avvio salvato viene
        # riusato anche dopo che gli assi dei giunti sono cambiati, e gli stessi numeri descrivono un'altra
        # posa (vedi model_signature).
        "modello": model_signature(),
        "ok": bool(res["ok"]), "stato": res["stato"], "secondi": round(res["secondi"], 1),
        "violazioni": bad,
        "t": [r["t"] for r in m["nodi"]],
        "q": [[float(x) for x in row] for row in res["q"]],
    }, indent=1) + "\n")
    print("\ntraiettoria salvata in", out)
    return 0 if res["ok"] and not bad else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "1.69-2.72"))
