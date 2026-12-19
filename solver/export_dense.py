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
from fit_trajectory import hand_axes

ROOT = Path(__file__).resolve().parent
POSES = ROOT.parent / "data" / "poses" / "combo"


def z2yup(p):
    """Da Z-alto (x, y, z) a Y-alto (x, z, -y): l'inversa di yup2z() in fit_frame.py."""
    return [round(float(p[0]), 4), round(float(p[2]), 4), round(-float(p[1]), 4)]


# Vicino di ogni giunto afferrabile, per ricavare l'asse dell'arto (stessa scelta di grip.js: il polso ha
# per asse l'avambraccio, il gomito ha per asse l'omero).
LIMB_NEIGHBOUR = {"rWrist": "rElbow", "lWrist": "lElbow", "rElbow": "rShoulder", "lElbow": "lShoulder"}


def _grip_side(joints_self, frame, grip, side, actor):
    """Versore radiale dall'arto afferrato verso il palmo, ortogonale all'asse dell'arto (come gripSide)."""
    other = grip["actor"]
    joint = grip["joint"]
    nb = LIMB_NEIGHBOUR.get(joint)
    if nb is None:
        return None
    a = np.array(frame[other]["joints"][joint], dtype=float)
    b = np.array(frame[other]["joints"][nb], dtype=float)
    axis = b - a
    n = np.linalg.norm(axis)
    if n < 1e-9:
        return None
    axis = axis / n
    radial = np.array(joints_self[f"{side}Wrist"], dtype=float) - a
    radial = radial - axis * float(np.dot(radial, axis))
    n = np.linalg.norm(radial)
    if n < 1e-9:
        return None
    return [round(float(x), 4) for x in radial / n]


def clean_hand(h, palm_solved=None):
    """La mano come la vuole lo schema: niente campi a null (validatePoseActor li rifiuta).

    `palm_solved`, se dato, sostituisce il palmo dichiarato dall'authoring con quello RISOLTO. Serve perche'
    la mano libera prende l'orientamento da qui (`hands[lato].palm`), mentre la mano in presa lo prende da
    `handFrame`: se i due non coincidono, nel passaggio da libera a in presa il player mescola due direzioni
    diverse e il palmo fa un gradino. Misurato: 797 gradi/s a 2,16 s, dove la presa viene dichiarata.
    """
    out = {"state": h["state"]}
    if h.get("grip"):
        out["grip"] = h["grip"]
    palm = palm_solved if palm_solved is not None else h.get("palm")
    if palm:
        out["palm"] = [round(float(x), 4) for x in palm]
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
            # Orientamento della mano COME L'HA RISOLTO il risolutore, non ricavato di nuovo dal viewer.
            # Senza questo, il player ricostruisce aim e palmo con gripHandFrame dalla sola geometria della
            # presa: non sa niente dell'arco della prono-supinazione e chiede al palmo rotazioni che un
            # avambraccio non fa. E' il motivo per cui le correzioni al modello non si vedevano a schermo.
            hand_frame = {}
            for s in ("l", "r"):
                aim_ax, palm_ax = hand_axes(jointmaps, actor, s)
                rot = plant.CalcRelativeTransform(
                    pc, world, plant.GetFrameByName(f"{'left' if s == 'l' else 'right'}_hand",
                                                    models[actor])).rotation().matrix()
                fr = {"aim": z2yup(rot @ aim_ax), "palm": z2yup(rot @ palm_ax)}
                # `side` come lo definisce grip.js: versore radiale dall'arto afferrato verso il palmo,
                # ortogonale all'asse dell'arto. Il player lo usa per raddrizzare l'aim e per riconoscere
                # che due keyframe tengono la presa dallo stesso lato.
                grip = (data["frames"][k]["hands"][actor][s].get("grip") or {})
                if grip.get("actor") and grip.get("joint"):
                    side_v = _grip_side(joints, data["frames"][k], grip, s, actor)
                    if side_v is not None:
                        fr["side"] = side_v
                hand_frame[s] = fr
            kf[actor] = {
                "joints": joints,
                "hands": {s: clean_hand(data["frames"][k]["hands"][actor][s], hand_frame[s]["palm"])
                          for s in ("l", "r")},
                "handFrame": hand_frame,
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
