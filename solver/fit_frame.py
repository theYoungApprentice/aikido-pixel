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


def fit(frame_index=0, verbose=True):
    diagram, plant, scene_graph, models, jointmaps = build()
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
    # Pesi: i piedi e il bacino tengono la posa a terra, le braccia seguono la tecnica, il resto accompagna.
    weights = {"Ankle": 40.0, "Toe": 20.0, "pelvis": 20.0, "Wrist": 10.0, "Elbow": 4.0, "Shoulder": 4.0}
    for actor in ACTORS:
        for joint, target in fr[actor]["joints"].items():
            w = next((v for k, v in weights.items() if joint.endswith(k) or joint == k), 1.0)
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
                p_AQ_lower=target - 0.02, p_AQ_upper=target + 0.02,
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
    if phase.get("noPenetration"):
        ik.AddMinimumDistanceLowerBoundConstraint(0.005, influence_distance_offset=0.05)

    # --- 5. inizializzazione: la posa del builder a keyframe (warm start).
    context = plant_context
    for actor in ACTORS:
        pelvis = plant.GetBodyByName("pelvis", models[actor])
        plant.SetFreeBodyPose(
            context, pelvis, RigidTransform(RotationMatrix(), yup2z(fr[actor]["joints"]["pelvis"]))
        )
    q0 = plant.GetPositions(context)
    prog.SetInitialGuess(q, q0)

    t0 = time.time()
    result = Solve(prog)
    elapsed = time.time() - t0

    qs = result.GetSolution(q)
    plant.SetPositions(context, qs)
    report = {"t": fr["t"], "ok": result.is_success(), "solver": result.get_solver_id().name(),
              "secondi": round(elapsed, 2), "costo": round(result.get_optimal_cost(), 4)}
    # Scarto fra posa ottenuta e bersaglio, giunto per giunto.
    errs = {}
    for actor in ACTORS:
        for joint, target in fr[actor]["joints"].items():
            frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
            got = plant.CalcPointsPositions(context, frame_b, p_bq, world).flatten()
            errs[f"{actor}.{joint}"] = float(np.linalg.norm(got - yup2z(target)))
    report["scarto_medio_cm"] = round(100 * float(np.mean(list(errs.values()))), 1)
    report["scarto_peggiore"] = (max(errs, key=errs.get), round(100 * max(errs.values()), 1))
    if verbose:
        print(json.dumps(report, ensure_ascii=False, indent=1))
        print("scarti per giunto (cm), i dieci peggiori:")
        for k in sorted(errs, key=errs.get, reverse=True)[:10]:
            print(f"  {k:18s} {100 * errs[k]:6.1f}")
    return report


if __name__ == "__main__":
    fit(int(sys.argv[1]) if len(sys.argv) > 1 else 0)
