"""Prototipo: adatta UN fotogramma della tecnica con tutti i vincoli imposti insieme.

Serve a decidere se riscrivere il builder come risolutore di traiettoria: se un singolo fotogramma non si
riesce a mettere in posa rispettando contemporaneamente limiti articolari, contatti e non compenetrazione,
non ha senso passare alla traiettoria intera.

Uso:  solver/.venv/bin/python solver/fit_frame.py [indice_fotogramma]

Dati in ingresso:
  solver/models/<attore>.urdf            modello cinematico, generato da make-urdf.mjs
  solver/models/<attore>.jointmap.json   corrispondenza giunti del progetto -> link e scostamenti
  solver/targets/1.69-2.72.json          bersagli e regole esportati da export-targets.mjs

Convenzione: i bersagli sono in Y-alto (Three.js), il modello in Z-alto. yup2z() converte.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
from pydrake.all import (
    AddMultibodyPlantSceneGraph,
    DiagramBuilder,
    Parser,
    RigidTransform,
    RotationMatrix,
    Solve,
)
from pydrake.multibody.inverse_kinematics import InverseKinematics

ROOT = Path(__file__).resolve().parent
ACTORS = ("tori", "uke")
# Asse dei fianchi nella posa di riposo (Z-alto): lo zero da cui si misura l'imbardata del bacino.
REST_HIPS = np.array([-1.0, 0.0, 0.0])

# Pesi dell'aderenza ai bersagli: i piedi e il bacino tengono la posa a terra, le braccia seguono la
# tecnica, il resto accompagna. Condivisi con fit_trajectory.py: una sola fonte di verita'.
TARGET_WEIGHTS = {"Ankle": 40.0, "Toe": 20.0, "pelvis": 20.0, "Wrist": 10.0, "Elbow": 4.0, "Shoulder": 4.0}
# Scostamento ammesso ai piedi (m): chi non fa passi non scivola.
FOOT_TOL = 0.02
# Soglia di compenetrazione (m, negativa = sovrapposizione ammessa): nel progetto un arto appoggiato conta
# come contatto, non come compenetrazione (TOLERANCE in collision.js).
PEN_BOUND = -0.01
INFLUENCE = 0.05


def weight_of(joint):
    """Peso dell'aderenza per un giunto anatomico."""
    return next((v for k, v in TARGET_WEIGHTS.items() if joint.endswith(k) or joint == k), 1.0)


def worst_overlap(scene_graph, diagram_context):
    """Compenetrazione peggiore (m, positiva = sovrapposizione), misurata come la definisce collision.js:
    distanza fra i segmenti delle capsule meno la somma dei raggi, cioe' la distanza con segno.

    NON e' ComputePointPairPenetration: per due capsule sghembe quella riporta una profondita' misurata lungo
    la normale di contatto e da' numeri piu' grandi (1,5 cm dove la distanza con segno e' 1,0), cioe' un
    numero che contraddice il vincolo imposto al risolutore, che sulla distanza con segno e' soddisfatto.
    """
    query = scene_graph.get_query_output_port().Eval(scene_graph.GetMyContextFromRoot(diagram_context))
    pairs = query.ComputeSignedDistancePairwiseClosestPoints(0.05)
    return max([-p.distance for p in pairs], default=0.0)


def yup2z(p):
    """Da Y-alto (x, y, z) a Z-alto (x, -z, y): stessa formula di make-urdf.mjs."""
    return np.array([p[0], -p[2], p[1]])


def build():
    builder = DiagramBuilder()
    plant, scene_graph = AddMultibodyPlantSceneGraph(builder, time_step=0.0)
    parser = Parser(plant)
    models = {}
    for name in ACTORS:
        (models[name],) = parser.AddModels(str(ROOT / "models" / f"{name}.urdf"))
        plant.RenameModelInstance(models[name], name)
    plant.Finalize()
    diagram = builder.Build()
    jointmaps = {n: json.loads((ROOT / "models" / f"{n}.jointmap.json").read_text()) for n in ACTORS}
    return diagram, plant, scene_graph, models, jointmaps


def point_of(plant, models, jointmaps, actor, joint):
    """Frame del link e scostamento (Z-alto) del giunto anatomico `joint` di `actor`."""
    link, off = jointmaps[actor][joint]
    frame = plant.GetFrameByName(link, models[actor])
    return frame, np.array(off, dtype=float)


def fit(frame_index=0, verbose=True, skip_collisions=False, q_init=None, max_seconds=90, built=None):
    diagram, plant, scene_graph, models, jointmaps = built or build()
    data = json.loads((ROOT / "targets" / "1.69-2.72.json").read_text())
    fr = data["frames"][frame_index]
    phase = next(p for p in data["phases"] if p["time"][0] <= fr["t"] <= p["time"][1])

    # Il contesto va preso dal diagram: senza, il vincolo di distanza minima non trova la query geometrica
    # (le capsule stanno nello SceneGraph, non nel plant).
    diagram_context = diagram.CreateDefaultContext()
    plant_context = plant.GetMyContextFromRoot(diagram_context)
    ik = InverseKinematics(plant, plant_context, with_joint_limits=True)
    prog = ik.get_mutable_prog()
    q = ik.q()
    world = plant.world_frame()

    # --- 1. aderenza ai bersagli: costo quadratico su ogni giunto anatomico.
    for actor in ACTORS:
        for joint, target in fr[actor]["joints"].items():
            w = weight_of(joint)
            frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
            ik.AddPositionCost(
                frameA=world,
                p_AP=yup2z(target),
                frameB=frame_b,
                p_BQ=p_bq,
                C=np.eye(3) * w,
            )

    # --- 2. piedi a terra: vincolo rigido, non costo (chi non fa passi non scivola).
    for actor in ACTORS:
        for joint in (f"{s}{p}" for s in "lr" for p in ("Ankle", "Toe")):
            target = yup2z(fr[actor]["joints"][joint])
            frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
            ik.AddPositionConstraint(
                frameB=frame_b, p_BQ=p_bq, frameA=world,
                p_AQ_lower=target - FOOT_TOL, p_AQ_upper=target + FOOT_TOL,
            )

    # --- 3. contatti dichiarati dalla fase (musubi): distanza fra due giunti entro [min, max].
    for c in phase.get("contact", []):
        a_actor, a_joint = c["a"].split(".")
        b_actor, b_joint = c["b"].split(".")
        fa, pa = point_of(plant, models, jointmaps, a_actor, a_joint)
        fb, pb = point_of(plant, models, jointmaps, b_actor, b_joint)
        from pydrake.multibody.inverse_kinematics import PointToPointDistanceConstraint
        prog.AddConstraint(
            PointToPointDistanceConstraint(
                plant, fa, pa, fb, pb, c.get("min", 0.0), c["max"], ik.context()
            ),
            q,
        )

    # --- 4. nessuna compenetrazione fra i corpi (capsule del modello).
    # Le coppie che si toccano per costruzione sono gia' escluse dai filtri dichiarati nell'URDF.
    if phase.get("noPenetration") and not skip_collisions:
        ik.AddMinimumDistanceLowerBoundConstraint(PEN_BOUND, influence_distance_offset=INFLUENCE)

    # --- 5. inizializzazione: la posa del builder a keyframe (warm start).
    context = plant_context
    for actor in ACTORS:
        pelvis = plant.GetBodyByName("pelvis", models[actor])
        # Anche l'ORIENTAMENTO, non solo la posizione: uke e' girato verso tori, e partendo con la rotazione
        # identita' la IK deve girarlo tutto, finendo in un minimo dove tronco e spalle saturano per
        # compensare. L'imbardata si ricava dalla linea dei fianchi dei bersagli.
        hips = yup2z(fr[actor]["joints"]["rHip"]) - yup2z(fr[actor]["joints"]["lHip"])
        yaw = np.arctan2(hips[1], hips[0]) - np.arctan2(REST_HIPS[1], REST_HIPS[0])
        plant.SetFreeBodyPose(
            context, pelvis,
            RigidTransform(RotationMatrix.MakeZRotation(yaw), yup2z(fr[actor]["joints"]["pelvis"]))
        )
    q0 = q_init if q_init is not None else plant.GetPositions(context)
    prog.SetInitialGuess(q, q0)
    # Limite di tempo: serve a sapere che non converge invece di aspettare.
    from pydrake.solvers import SnoptSolver, CommonSolverOption, SolverOptions
    opts = SolverOptions()
    opts.SetOption(SnoptSolver.id(), "Major iterations limit", 400)
    opts.SetOption(SnoptSolver.id(), "Time limit", float(max_seconds))
    prog.SetSolverOptions(opts)

    t0 = time.time()
    result = Solve(prog)
    elapsed = time.time() - t0

    qs = result.GetSolution(q)
    plant.SetPositions(context, qs)
    report = {"t": fr["t"], "ok": result.is_success(), "solver": result.get_solver_id().name(),
              "secondi": round(elapsed, 2), "costo": round(result.get_optimal_cost(), 4),
              "collisioni": "escluse" if skip_collisions else "imposte"}
    # Scarto fra posa ottenuta e bersaglio, giunto per giunto.
    errs = {}
    for actor in ACTORS:
        for joint, target in fr[actor]["joints"].items():
            frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
            got = plant.CalcPointsPositions(context, frame_b, p_bq, world).flatten()
            errs[f"{actor}.{joint}"] = float(np.linalg.norm(got - yup2z(target)))
    report["scarto_medio_cm"] = round(100 * float(np.mean(list(errs.values()))), 1)
    report["scarto_peggiore"] = (max(errs, key=errs.get), round(100 * max(errs.values()), 1))

    # --- verifica indipendente dei vincoli: che il risolutore dica "successo" non basta.
    checks = {}
    for c in phase.get("contact", []):
        a_actor, a_joint = c["a"].split(".")
        b_actor, b_joint = c["b"].split(".")
        fa, pa = point_of(plant, models, jointmaps, a_actor, a_joint)
        fb, pb = point_of(plant, models, jointmaps, b_actor, b_joint)
        pa_w = plant.CalcPointsPositions(context, fa, pa, world).flatten()
        pb_w = plant.CalcPointsPositions(context, fb, pb, world).flatten()
        d = float(np.linalg.norm(pa_w - pb_w))
        checks[f"contatto {c['a']}-{c['b']} (cm)"] = [round(100 * d, 1), [100 * c.get("min", 0), 100 * c["max"]]]
    checks["compenetrazione massima (cm)"] = round(100 * worst_overlap(scene_graph, diagram_context), 1)
    feet = max(errs[f"{a}.{s}{p}"] for a in ACTORS for s in "lr" for p in ("Ankle", "Toe"))
    checks["piedi, scarto massimo (cm)"] = round(100 * feet, 1)
    # Giunti al limite: quelli entro mezzo grado dal fondo corsa (la posa "spinge" contro il vincolo).
    at_limit = []
    for jid in plant.GetJointIndices():
        j = plant.get_joint(jid)
        if j.num_positions() != 1:
            continue
        v = qs[j.position_start()]
        lo, hi = j.position_lower_limits()[0], j.position_upper_limits()[0]
        if min(abs(v - lo), abs(v - hi)) < np.radians(0.5):
            at_limit.append(f"{plant.GetModelInstanceName(j.model_instance())}.{j.name()}")
    checks["giunti al fondo corsa"] = at_limit
    report["vincoli"] = checks
    report["q"] = qs
    if verbose:
        print(json.dumps({k: v for k, v in report.items() if k != "q"}, ensure_ascii=False, indent=1))
        print("scarti per giunto (cm), i dieci peggiori:")
        for k in sorted(errs, key=errs.get, reverse=True)[:10]:
            print(f"  {k:18s} {100 * errs[k]:6.1f}")
    return report


if __name__ == "__main__":
    idx = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    # Due passate: la prima senza il vincolo di non compenetrazione (porta la posa vicino al bersaglio in
    # fretta), la seconda partendo da li' con tutti i vincoli. Partire dalla posa a angoli zero, lontanissima,
    # mandava il risolutore oltre i cinque minuti senza concludere.
    print("passata 1 di 2: aderenza ai bersagli, senza il vincolo di non compenetrazione")
    first = fit(idx, skip_collisions=True, max_seconds=60)
    print("\npassata 2 di 2: tutti i vincoli, partendo dalla posa trovata")
    fit(idx, q_init=first["q"], max_seconds=120)
