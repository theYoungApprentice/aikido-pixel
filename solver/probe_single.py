"""Mette in posa UN attore per volta, senza l'altro, e dice quali gradi di liberta' vanno a fondo corsa.

Perche' esiste. Nel problema completo i due attori, i contatti e le collisioni sono tutti insieme: quando una
posa non viene, il resoconto dice che il risultato e' scadente ma non dice DI CHI e' la colpa. Quasi tutti i
difetti trovati finora erano invece di un corpo solo e di un arto solo (la caviglia a fondo corsa, il polso
piegato al massimo, il ginocchio iperesteso, l'anca al limite con il piede troppo aperto): questioni di
raggiungibilita' del singolo, che non c'entrano niente con l'altro attore. Qui si guardano da sole, in
secondi invece che nei minuti di una traiettoria intera.

Cosa toglie rispetto a fit_frame: l'altro attore (quindi niente contatti ne' compenetrazione fra i due).
Restano i bersagli dei giunti, i piedi, i limiti articolari e le collisioni con se stessi.
Cosa aggiunge: il MARGINE di ogni giunto rispetto ai suoi limiti, giunto per giunto e fotogramma per
fotogramma, cosi' si vede quale grado di liberta' si esaurisce per primo e dove.

Uso:  solver/.venv/bin/python solver/probe_single.py [intervallo] [attore]
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from pydrake.all import RigidTransform, RotationMatrix
from pydrake.multibody.inverse_kinematics import InverseKinematics
from pydrake.solvers import Solve

from fit_frame import (
    ACTORS,
    FOOT_TOL,
    INFLUENCE,
    PEN_BOUND,
    build,
    point_of,
    weight_of,
    yup2z,
)

ROOT = Path(__file__).resolve().parent
FEET = tuple(f"{s}{p}" for s in "lr" for p in ("Ankle", "Toe"))
# Asse dei fianchi nella posa di riposo (Z-alto): lo zero da cui si misura l'imbardata del bacino.
REST_HIPS = np.array([-1.0, 0.0, 0.0])
# Sotto questo margine un giunto si considera "a fondo corsa": sta spingendo contro il proprio limite.
MARGIN_DEG = 2.0


def fit_one(actor, fr, built, q_init=None, skip_collisions=False):
    """Posa di un solo attore sui suoi bersagli: gli altri corpi non esistono."""
    diagram, plant, scene_graph, models, jointmaps = built
    diagram_context = diagram.CreateDefaultContext()
    plant_context = plant.GetMyContextFromRoot(diagram_context)
    ik = InverseKinematics(plant, plant_context, with_joint_limits=True)
    world = plant.world_frame()

    for joint, target in fr[actor]["joints"].items():
        frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
        ik.AddPositionCost(frameA=world, p_AP=yup2z(target), frameB=frame_b, p_BQ=p_bq,
                           C=np.eye(3) * weight_of(joint))
    for joint in FEET:
        target = yup2z(fr[actor]["joints"][joint])
        frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
        ik.AddPositionConstraint(frameB=frame_b, p_BQ=p_bq, frameA=world,
                                 p_AQ_lower=target - FOOT_TOL, p_AQ_upper=target + FOOT_TOL)
    # L'altro attore resta dov'e' (non e' vincolato), quindi le uniche collisioni che contano sono le proprie.
    if not skip_collisions:
        ik.AddMinimumDistanceLowerBoundConstraint(PEN_BOUND, influence_distance_offset=INFLUENCE)

    # Il bacino va portato dove lo vogliono i bersagli PRIMA di risolvere, POSIZIONE E ORIENTAMENTO: uke e'
    # girato di 180 gradi verso tori, e partendo con la rotazione identita' la IK deve girarlo tutto, finendo
    # in un minimo dove tronco e spalle saturano per compensare (misurato: 10,8 cm di scarto medio e sei
    # gradi di liberta' a fondo corsa in 31 fotogrammi su 31).
    hips = yup2z(fr[actor]["joints"]["rHip"]) - yup2z(fr[actor]["joints"]["lHip"])
    yaw = np.arctan2(hips[1], hips[0]) - np.arctan2(REST_HIPS[1], REST_HIPS[0])
    pelvis = plant.GetBodyByName("pelvis", models[actor])
    plant.SetFreeBodyPose(plant_context, pelvis,
                          RigidTransform(RotationMatrix.MakeZRotation(yaw),
                                         yup2z(fr[actor]["joints"]["pelvis"])))

    q = ik.q()
    ik.get_mutable_prog().SetInitialGuess(
        q, q_init if q_init is not None else plant.GetPositions(plant_context))
    result = Solve(ik.prog())
    qs = result.GetSolution(q)
    plant.SetPositions(plant_context, qs)

    errs = {}
    for joint, target in fr[actor]["joints"].items():
        frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
        got = plant.CalcPointsPositions(plant_context, frame_b, p_bq, world).flatten()
        errs[joint] = float(np.linalg.norm(got - yup2z(target)))

    # Margine di ogni giunto dell'attore rispetto ai propri limiti.
    margins = {}
    for jid in plant.GetJointIndices(models[actor]):
        j = plant.get_joint(jid)
        if j.num_positions() != 1:
            continue
        v = qs[j.position_start()]
        lo, hi = j.position_lower_limits()[0], j.position_upper_limits()[0]
        margins[j.name()] = (np.degrees(v), np.degrees(min(v - lo, hi - v)),
                            np.degrees(lo), np.degrees(hi))
    return {"ok": result.is_success(), "q": qs, "errs": errs, "margins": margins}


def main(range_name="1.69-2.72", only=None):
    built = build()
    data = json.loads((ROOT / "targets" / f"{range_name}.json").read_text())
    frames = data["frames"]
    actors = [only] if only else list(ACTORS)

    for actor in actors:
        print(f"\n===== {actor}: {len(frames)} fotogrammi, messo in posa DA SOLO "
              f"(niente contatti ne' l'altro attore) =====")
        rows = []
        prev = None
        for fr in frames:
            # Due passate per fotogramma, come fa fit_frame: la prima senza collisioni porta la posa vicino
            # al bersaglio, la seconda la sistema con tutti i vincoli. Incatenare soltanto il fotogramma
            # precedente lasciava uke collassato in 7 fotogrammi su 31, e il collasso si propagava.
            first = fit_one(actor, fr, built, q_init=prev, skip_collisions=True)
            r = fit_one(actor, fr, built, q_init=first["q"])
            # Il fotogramma successivo riparte da qui solo se questo e' venuto bene: una posa collassata
            # altrimenti se la trascina dietro.
            prev = r["q"] if np.mean(list(r["errs"].values())) < 0.15 else None
            rows.append(r)
        mean = np.mean([np.mean(list(r["errs"].values())) for r in rows])
        worst = max(((j, e, r["t"] if "t" in r else None) for r in rows for j, e in r["errs"].items()),
                    key=lambda x: x[1])
        print(f"scarto medio dai bersagli: {100 * mean:.1f} cm   |   peggiore: {worst[0]} a {100 * worst[1]:.0f} cm")
        print(f"convergenza: {sum(1 for r in rows if r['ok'])}/{len(rows)}")

        # Quali gradi di liberta' si esauriscono, e in quanti fotogrammi.
        at_limit = defaultdict(list)
        for fr, r in zip(frames, rows):
            for name, (val, margin, lo, hi) in r["margins"].items():
                if margin < MARGIN_DEG:
                    at_limit[name].append((fr["t"], val, lo, hi))
        if not at_limit:
            print("nessun grado di liberta' a fondo corsa: il corpo DA SOLO ci arriva")
        else:
            print(f"\ngradi di liberta' a fondo corsa (margine < {MARGIN_DEG:.0f} gradi):")
            for name in sorted(at_limit, key=lambda n: -len(at_limit[n])):
                hits = at_limit[name]
                vals = [h[1] for h in hits]
                lo, hi = hits[0][2], hits[0][3]
                print(f"  {name:20s} {len(hits):2d}/{len(frames)} fotogrammi   "
                      f"valore {min(vals):7.1f}..{max(vals):7.1f}   limiti [{lo:.0f}, {hi:.0f}]")

        # I giunti anatomici che restano lontani: li' il bersaglio non e' raggiungibile da questo corpo.
        per_joint = defaultdict(list)
        for r in rows:
            for j, e in r["errs"].items():
                per_joint[j].append(e)
        print("\ngiunti piu' lontani dal bersaglio (cm):")
        for j in sorted(per_joint, key=lambda j: -np.mean(per_joint[j]))[:6]:
            print(f"  {j:10s} medio {100 * np.mean(per_joint[j]):5.1f}   peggiore {100 * max(per_joint[j]):5.1f}")
    return 0


if __name__ == "__main__":
    args = sys.argv[1:]
    sys.exit(main(args[0] if args else "1.69-2.72", args[1] if len(args) > 1 else None))
