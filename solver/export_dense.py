"""Converte la traiettoria risolta nel formato delle pose del progetto, per il viewer.

Ultimo passo del punto 4 della pipeline: la soluzione di `fit_trajectory.py` e' una matrice di angoli in
Z-alto (Drake); il viewer vuole i 18 giunti anatomici in Y-alto (Three.js), un fotogramma per nodo.

Uso:  solver/.venv/bin/python solver/export_dense.py [intervallo]      (predefinito 1.69-2.72)
In uscita: data/poses/combo/<id>.solved.json  (stessa convenzione di <id>.resistenza.json)

Cosa viene dal risolutore e cosa no:
  - le POSIZIONI dei 18 giunti sono la soluzione della traiettoria;
  - stato della mano e prese (`hands`) restano le dichiarazioni dell'authoring, perche' il modello non ha un
    bersaglio per l'orientamento del palmo: flessione, deviazione e prono-supinazione non spostano nessuno
    dei 18 punti, quindi la mano del risolutore non direbbe nulla. Vedi refs/problemi_e_soluzioni.md.
"""
import json
import sys
from pathlib import Path

import numpy as np

from fit_frame import ACTORS, build, point_of

ROOT = Path(__file__).resolve().parent
POSES = ROOT.parent / "data" / "poses" / "combo"


def z2yup(p):
    """Da Z-alto (x, y, z) a Y-alto (x, z, -y): l'inversa di yup2z() in fit_frame.py."""
    return [round(float(p[0]), 4), round(float(p[2]), 4), round(-float(p[1]), 4)]


def clean_hand(h):
    """La mano come la vuole lo schema: niente campi a null (validatePoseActor li rifiuta)."""
    out = {"state": h["state"]}
    if h.get("grip"):
        out["grip"] = h["grip"]
    if h.get("palm"):
        out["palm"] = [round(float(x), 4) for x in h["palm"]]
    return out


def main(range_name):
    traj = json.loads((ROOT / "targets" / f"traj-{range_name}.json").read_text())
    data = json.loads((ROOT / "targets" / f"{range_name}.json").read_text())
    src = json.loads((ROOT.parent / "data" / "authoring" / "combo" / f"{data['id']}.spec.json").read_text())
    diagram, plant, scene_graph, models, jointmaps = build()
    pc = plant.GetMyContextFromRoot(diagram.CreateDefaultContext())
    world = plant.world_frame()

    qs = np.array(traj["q"], dtype=float)
    t0 = traj["t"][0]
    keyframes = []
    for k, t in enumerate(traj["t"]):
        plant.SetPositions(pc, qs[k])
        kf = {"t": round(t - t0, 4)}
        if k not in (0, len(traj["t"]) - 1):
            kf["minor"] = True  # la traccia e' densa: nella barra del viewer solo il primo e l'ultimo
        for actor in ACTORS:
            joints = {}
            for joint in data["frames"][k][actor]["joints"]:
                frame_b, p_bq = point_of(plant, models, jointmaps, actor, joint)
                joints[joint] = z2yup(plant.CalcPointsPositions(pc, frame_b, p_bq, world).flatten())
            kf[actor] = {
                "joints": joints,
                "hands": {s: clean_hand(data["frames"][k]["hands"][actor][s]) for s in ("l", "r")},
            }
        keyframes.append(kf)

    anim = {
        "schemaVersion": 1,
        "id": f"{data['id']}.solved",
        "kind": "combo",
        "variant": src.get("variant", "omote"),
        "status": "draft",
        "title": f"{src.get('title', data['id'])} - tratto risolto {data['from']}-{data['to']} s",
        "note": (
            f"Traccia densa a {data['hz']} Hz del tratto {data['from']}-{data['to']} s "
            f"(tempi riportati a 0), risolta da solver/fit_trajectory.py come traiettoria unica: "
            f"continuita' come vincolo fra nodi vicini, limiti articolari, contatti e non compenetrazione "
            f"come vincoli di percorso, aderenza ai keyframe del builder come costo. "
            f"Le posizioni dei giunti vengono dal risolutore; stato delle mani e prese restano "
            f"dell'authoring (il modello non ha un bersaglio per l'orientamento del palmo)."
        ),
        "actors": data["actors"],
        "keyframes": keyframes,
    }
    if src.get("camera"):
        anim["camera"] = src["camera"]

    POSES.mkdir(parents=True, exist_ok=True)
    out = POSES / f"{data['id']}.solved.json"
    out.write_text(json.dumps(anim, indent=1) + "\n")
    print(f"{out}: {len(keyframes)} fotogrammi, {data['hz']} Hz, "
          f"{data['from']}-{data['to']} s riportati a 0-{keyframes[-1]['t']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "1.69-2.72"))
