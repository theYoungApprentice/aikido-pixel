"""Verifica che ogni grado di liberta' faccia il MOVIMENTO che il suo nome dichiara.

Perche' esiste. Tutti i difetti trovati finora nel modello sono della stessa famiglia: un asse scritto a mano
invece che ricavato dal corpo. La caviglia aveva l'asse quasi parallelo al piede (quindi non la muoveva),
flessione e abduzione di anca e spalla erano scambiate (quindi la flessione aveva l'arco dell'abduzione), la
prono-supinazione aveva l'asse disallineato di 61 gradi dall'avambraccio. In tutti e tre i casi il
risolutore rispettava i limiti articolari alla lettera e produceva lo stesso una posa impossibile: il limite
era giusto, ma applicato a un grado di liberta' che faceva un altro movimento.

Un limite articolare ha senso SOLO se l'asse a cui e' applicato fa davvero quel movimento. Questo script lo
verifica misurando, un giunto per volta, cosa succede al corpo:

  cerniera (flessione, abduzione, deviazione)  l'asse deve essere PERPENDICOLARE all'osso che muove, e il
                                               punto distale deve spostarsi nel piano dichiarato e nel verso
                                               dichiarato
  torsione (rotazione assiale, pronazione)     l'asse deve essere PARALLELO all'osso, e il punto distale NON
                                               deve spostarsi (ruota su se stesso)

Non assume niente: il riferimento del corpo (laterale, avanti, alto) e gli ossi sono ricavati dalla posa del
modello a angoli zero, con la stessa corrispondenza giunti->link che usa il risolutore.

Uso:  solver/.venv/bin/python solver/audit_axes.py [attore]
Esce con codice 1 se almeno un grado di liberta' non fa quello che dichiara.
"""
import sys

import numpy as np
from pydrake.all import RigidTransform

from fit_frame import ACTORS, build, point_of

# Quanto ruotare il giunto per misurare l'effetto (gradi): abbastanza da vedere il movimento, abbastanza
# poco da restare dentro i limiti di tutti i giunti.
PROBE_DEG = 20.0
# Un asse si considera allineato all'osso se |cos| supera questa soglia (circa 8 gradi di scarto).
ALIGNED = 0.99
# ... e perpendicolare se |cos| sta sotto questa (circa 8 gradi di scarto).
PERPENDICULAR = 0.14
# Spostamento del punto distale ammesso per una TORSIONE pura, in frazione della lunghezza dell'osso.
TWIST_SLIP = 0.02
# Quanto deve essere netta la direzione dominante del movimento di una cerniera.
DOMINANT = 0.70
# Scarto ammesso fra lo zero del giunto e lo zero anatomico (gradi).
ZERO_OFFSET_DEG = 3.0
# Scarto ammesso fra il limite anatomico voluto e quello che il giunto concede davvero (gradi).
LIMIT_TOL = 2.0

# Per ogni giunto: che tipo di movimento dichiara, su quale osso, e cosa deve fare un angolo POSITIVO.
#   kind  'hinge' | 'twist'
#   bone  (prossimale, distale) fra i punti anatomici del progetto
#   plane 'sagittal' (avanti/indietro) | 'frontal' (di lato) -- solo per le cerniere
#   sign  direzione attesa del punto distale per un angolo positivo, nel riferimento del corpo
SPEC = {
    "trunk_1": dict(kind="hinge", bone=("pelvis", "neck"), plane="sagittal", sign="forward",
                    what="tronco flessione in avanti", neutral=None),
    "trunk_2": dict(kind="hinge", bone=("pelvis", "neck"), plane="frontal", sign="left",
                    what="tronco inclinazione laterale", neutral=None),
    "trunk_3": dict(kind="twist", bone=("pelvis", "neck"), what="tronco rotazione assiale", neutral=None),
}
for _s in ("l", "r"):
    _S = "left" if _s == "l" else "right"
    _out = "left" if _s == "l" else "right"  # verso l'esterno del corpo per quel lato
    SPEC.update({
        f"{_S}_shoulder_1": dict(kind="hinge", bone=(f"{_s}Shoulder", f"{_s}Elbow"), plane="sagittal",
                                 sign="forward", what="spalla flessione (braccio in avanti)",
                                 neutral=("trunk", "down")),
        f"{_S}_shoulder_2": dict(kind="hinge", bone=(f"{_s}Shoulder", f"{_s}Elbow"), plane="frontal",
                                 sign=_out, what="spalla abduzione (braccio in fuori)",
                                 neutral=("trunk", "down")),
        f"{_S}_shoulder_3": dict(kind="twist", bone=(f"{_s}Shoulder", f"{_s}Elbow"),
                                 what="omero rotazione assiale", neutral=None),
        f"{_S}_elbow": dict(kind="hinge", bone=(f"{_s}Elbow", f"{_s}Wrist"),
                            parent_bone=(f"{_s}Shoulder", f"{_s}Elbow"), plane="chain", sign="flex",
                            what="gomito flessione", neutral=("straight", None)),
        f"{_S}_forearm_pron": dict(kind="twist", bone=(f"{_s}Elbow", f"{_s}Wrist"),
                                   what="avambraccio prono-supinazione", neutral=None),
        f"{_S}_hip_1": dict(kind="hinge", bone=(f"{_s}Hip", f"{_s}Knee"), plane="sagittal", sign="forward",
                            what="anca flessione (coscia in avanti)", neutral=("trunk", "down")),
        f"{_S}_hip_2": dict(kind="hinge", bone=(f"{_s}Hip", f"{_s}Knee"), plane="frontal", sign=_out,
                            what="anca abduzione (coscia in fuori)", neutral=("trunk", "down")),
        f"{_S}_hip_3": dict(kind="twist", bone=(f"{_s}Hip", f"{_s}Knee"), what="coscia rotazione assiale",
                            neutral=None),
        f"{_S}_knee": dict(kind="hinge", bone=(f"{_s}Knee", f"{_s}Ankle"),
                           parent_bone=(f"{_s}Hip", f"{_s}Knee"), plane="chain", sign="flex",
                           what="ginocchio flessione (tallone indietro)", neutral=("straight", None)),
        # La caviglia: il progetto definisce lo zero della dorsiflessione come l'angolo gamba-piede nella
        # posa di riposo del corpo (limits.js, ankleNeutral), quindi qui l'offset e' zero per definizione.
        f"{_S}_ankle": dict(kind="hinge", bone=(f"{_s}Ankle", f"{_s}Toe"),
                            parent_bone=(f"{_s}Knee", f"{_s}Ankle"), plane="chain", sign="flex",
                            what="caviglia dorsiflessione (punta in su)", neutral=None),
        # Il polso muove la MANO, il cui punto distale non sta nella mappa dei giunti: si usa l'estremita'
        # della capsula della mano, cioe' le nocche. L'offset dello zero NON si verifica qui: la flessione
        # e la deviazione del polso si scompongono con la convenzione di arm.js (wristAngles), che e'
        # quella con cui l'animazione viene verificata, e replicarla qui creerebbe una seconda
        # definizione. Il generatore la usa direttamente (make-urdf.mjs, wristOffsets) e dichiara gli
        # offset applicati in anatomicalLimits.
        f"{_S}_wrist_flex": dict(kind="hinge", bone=(f"{_s}Wrist", f"{_s}Knuckles"),
                                 parent_bone=(f"{_s}Elbow", f"{_s}Wrist"), plane="chain", sign="any",
                                 what="polso flessione/estensione", neutral=None),
        f"{_S}_wrist_dev": dict(kind="hinge", bone=(f"{_s}Wrist", f"{_s}Knuckles"),
                                parent_bone=(f"{_s}Elbow", f"{_s}Wrist"), plane="chain", sign="any",
                                what="polso deviazione radiale/ulnare", neutral=None),
    })


def body_frame(points):
    """Riferimento del corpo dalla posa a angoli zero: lat (verso destra), fwd (avanti), up."""
    lat = points["rHip"] - points["lHip"]
    lat /= np.linalg.norm(lat)
    foot = points["lToe"] - points["lAnkle"]
    fwd = np.array([foot[0], foot[1], 0.0])
    fwd /= np.linalg.norm(fwd)
    return {"lat": lat, "fwd": fwd, "up": np.array([0.0, 0.0, 1.0])}


def joint_axis_world(plant, context, joint):
    """Asse del giunto in coordinate mondo (l'asse e' dato nel frame del padre)."""
    axis = joint.revolute_axis()
    X_WP = plant.CalcRelativeTransform(context, plant.world_frame(), joint.frame_on_parent())
    return X_WP.rotation() @ axis


def anatomical_points(plant, context, models, jointmaps, actor):
    """Tutti i punti anatomici in coordinate mondo, piu' le nocche dalla capsula della mano."""
    out = {}
    for name in jointmaps[actor]:
        if name in ("handAxes", "anatomicalLimits"):
            continue
        frame_b, p_bq = point_of(plant, models, jointmaps, actor, name)
        out[name] = plant.CalcPointsPositions(context, frame_b, p_bq, plant.world_frame()).flatten()
    hand = jointmaps[actor]["handAxes"]
    for s in ("l", "r"):
        S = "left" if s == "l" else "right"
        frame_b = plant.GetFrameByName(f"{S}_hand", models[actor])
        # L'aim della mano e' nel frame del link: il punto delle nocche sta a quella distanza lungo l'aim.
        aim = np.array(hand[s]["aim"], dtype=float)
        length = np.linalg.norm(out[f"{s}Wrist"] - out[f"{s}Elbow"]) * 0.45  # ordine di grandezza del palmo
        out[f"{s}Knuckles"] = plant.CalcPointsPositions(
            context, frame_b, aim * length, plant.world_frame()).flatten()
    return out


def audit(actor, built):
    diagram, plant, scene_graph, models, jointmaps = built
    diagram_context = diagram.CreateDefaultContext()
    context = plant.GetMyContextFromRoot(diagram_context)

    # Posa a angoli zero, con gli attori nell'origine: e' la posa in cui gli assi sono scritti nell'URDF.
    # Si azzerano i giunti UNO PER UNO: azzerare tutte le posizioni del modello azzererebbe anche il
    # quaternione del bacino (che e' un corpo libero), e un quaternione nullo non e' una rotazione.
    for name in ACTORS:
        for jid in plant.GetJointIndices(models[name]):
            j = plant.get_joint(jid)
            if j.num_positions() == 1:
                j.set_angle(context, 0.0)
        plant.SetFreeBodyPose(context, plant.GetBodyByName("pelvis", models[name]), RigidTransform())

    rest = anatomical_points(plant, context, models, jointmaps, actor)
    F = body_frame(rest)

    rows = []
    for jid in plant.GetJointIndices(models[actor]):
        j = plant.get_joint(jid)
        if j.num_positions() != 1 or j.name() not in SPEC:
            continue
        spec = SPEC[j.name()]
        prox, dist = spec["bone"]
        bone = rest[dist] - rest[prox]
        bone_len = np.linalg.norm(bone)
        bone_u = bone / bone_len
        axis = joint_axis_world(plant, context, j)
        cos_bone = float(np.dot(axis, bone_u))

        # Effetto misurato: dove va il punto distale ruotando questo solo giunto di PROBE_DEG.
        # Si usa set_angle e non l'indice nel vettore delle posizioni: position_start() e' l'indice GLOBALE
        # del plant (che contiene tutti e due gli attori), non quello dentro il modello.
        lo, hi = j.position_lower_limits()[0], j.position_upper_limits()[0]
        delta = np.radians(PROBE_DEG)
        if hi < delta:
            delta = hi * 0.9  # il giunto non arriva a PROBE_DEG: si prova quanto concede
        j.set_angle(context, delta)
        moved = anatomical_points(plant, context, models, jointmaps, actor)
        j.set_angle(context, 0.0)

        disp = moved[dist] - rest[dist]
        slip = float(np.linalg.norm(disp)) / bone_len
        comp = {"lat": float(np.dot(disp, F["lat"])), "fwd": float(np.dot(disp, F["fwd"])),
                "up": float(np.dot(disp, F["up"]))}

        # --- Offset dello zero: a q=0 il giunto e' gia' a un certo angolo ANATOMICO, perche' la posa di
        # riposo del rig non e' la posa neutra della clinica (arti lungo il corpo, gomito e ginocchio tesi).
        # Se l'offset non e' compensato, [lo, hi] non sono i limiti anatomici ma quelli traslati.
        offset = None
        if spec.get("neutral") == ("straight", None):
            pb = spec["parent_bone"]
            pbone = rest[pb[1]] - rest[pb[0]]
            pbone = pbone / np.linalg.norm(pbone)
            offset = float(np.degrees(np.arccos(np.clip(np.dot(pbone, bone_u), -1, 1))))
        elif spec.get("neutral") == ("trunk", "down"):
            trunk_down = -(rest["neck"] - rest["pelvis"])
            trunk_down = trunk_down / np.linalg.norm(trunk_down)
            if spec["plane"] == "sagittal":
                offset = float(np.degrees(np.arctan2(np.dot(bone_u, F["fwd"]), np.dot(bone_u, trunk_down))))
            else:
                out_dir = F["lat"] if spec["sign"] == "right" else -F["lat"]
                offset = float(np.degrees(np.arcsin(np.clip(np.dot(bone_u, out_dir), -1, 1))))

        problems = []
        if spec["kind"] == "twist":
            if abs(cos_bone) < ALIGNED:
                problems.append(f"asse disallineato dall'osso di "
                                f"{np.degrees(np.arccos(min(1, abs(cos_bone)))):.1f} gradi")
            if slip > TWIST_SLIP:
                problems.append(f"il punto distale si sposta del {100 * slip:.0f}% dell'osso: "
                                f"non e' una torsione")
        else:
            if abs(cos_bone) > PERPENDICULAR:
                problems.append(f"asse non perpendicolare all'osso: "
                                f"{np.degrees(np.arccos(min(1, abs(cos_bone)))):.1f} gradi")
            if spec["plane"] == "chain":
                # Cerniera fra due segmenti (gomito, ginocchio, caviglia, polso): l'asse deve essere
                # perpendicolare a ENTRAMBI, cosi' la flessione avviene nel loro piano. Il piano del CORPO
                # non c'entra: a braccio sollevato di lato il gomito non flette nel piano sagittale.
                pb = spec["parent_bone"]
                pbone = rest[pb[1]] - rest[pb[0]]
                pbone = pbone / np.linalg.norm(pbone)
                cos_parent = float(np.dot(axis, pbone))
                if abs(cos_parent) > PERPENDICULAR:
                    problems.append(f"asse non perpendicolare al segmento prossimale: "
                                    f"{np.degrees(np.arccos(min(1, abs(cos_parent)))):.1f} gradi "
                                    f"(la flessione esce dal piano dei due segmenti)")
                if spec["sign"] == "flex":
                    mb = moved[dist] - moved[prox]
                    mb = mb / np.linalg.norm(mb)
                    a0 = np.degrees(np.arccos(np.clip(np.dot(pbone, bone_u), -1, 1)))
                    a1 = np.degrees(np.arccos(np.clip(np.dot(pbone, mb), -1, 1)))
                    if a1 < a0:
                        problems.append(f"verso invertito: +{np.degrees(delta):.0f} gradi STENDONO invece "
                                        f"di flettere ({a0:.1f} -> {a1:.1f} gradi fra i segmenti)")
            elif spec["plane"] != "any":
                horiz = {"sagittal": abs(comp["fwd"]), "frontal": abs(comp["lat"])}[spec["plane"]]
                other = {"sagittal": abs(comp["lat"]), "frontal": abs(comp["fwd"])}[spec["plane"]]
                # La caviglia e il ginocchio muovono molto in verticale: conta il rapporto fra i due assi
                # orizzontali, non il peso del verticale.
                if horiz + other > 1e-6 and horiz / (horiz + other) < DOMINANT:
                    problems.append(f"movimento non nel piano {spec['plane']}: "
                                    f"avanti {100 * comp['fwd']:+.1f} cm, lato {100 * comp['lat']:+.1f} cm")
            if spec["sign"] in ("forward", "back", "up", "down", "left", "right"):
                got = {"forward": comp["fwd"], "back": -comp["fwd"], "up": comp["up"], "down": -comp["up"],
                       "left": -comp["lat"], "right": comp["lat"]}[spec["sign"]]
                if got < 0:
                    problems.append(f"verso invertito: +{np.degrees(delta):.0f} gradi vanno nella "
                                    f"direzione opposta a '{spec['sign']}'")
        if offset is not None and abs(offset) > ZERO_OFFSET_DEG:
            # Lo zero del giunto non e' lo zero anatomico: va bene, purche' il limite sia stato traslato di
            # conseguenza. Il limite voluto lo dichiara il generatore in anatomicalLimits; qui si controlla
            # che il limite EFFETTIVO del giunto, riportato all'angolo anatomico, coincida.
            declared = jointmaps[actor].get("anatomicalLimits", {}).get(j.name())
            if declared is None:
                problems.append(f"lo zero del giunto NON e' lo zero anatomico (a q=0 l'angolo vero e' "
                                f"{offset:+.1f} gradi) e il generatore non dichiara il limite anatomico: "
                                f"il limite [{np.degrees(lo):.0f}, {np.degrees(hi):.0f}] vale in realta' "
                                f"[{offset + np.degrees(lo):+.0f}, {offset + np.degrees(hi):+.0f}]")
            else:
                want_lo, want_hi = declared["anatomical"]
                got_lo, got_hi = offset + np.degrees(lo), offset + np.degrees(hi)
                if abs(got_lo - want_lo) > LIMIT_TOL or abs(got_hi - want_hi) > LIMIT_TOL:
                    problems.append(f"il limite applicato non e' quello voluto: anatomicamente concede "
                                    f"[{got_lo:+.0f}, {got_hi:+.0f}] invece di [{want_lo:+.0f}, "
                                    f"{want_hi:+.0f}] (offset dello zero {offset:+.1f} gradi)")

        rows.append(dict(name=j.name(), what=spec["what"], kind=spec["kind"], cos=cos_bone, slip=slip,
                         comp=comp, lo=np.degrees(lo), hi=np.degrees(hi), problems=problems,
                         probe=np.degrees(delta), offset=offset))
    return rows


def main(only=None):
    built = build()
    bad = 0
    for actor in ([only] if only else list(ACTORS)):
        rows = audit(actor, built)
        ok = [r for r in rows if not r["problems"]]
        print(f"\n===== {actor}: {len(rows)} gradi di liberta' verificati, "
              f"{len(ok)} fanno quello che dichiarano =====")
        for r in rows:
            if not r["problems"]:
                continue
            bad += 1
            print(f"\n  {r['name']}  [{r['lo']:.0f}, {r['hi']:.0f}] gradi - {r['what']}")
            print(f"    asse . osso = {r['cos']:+.3f}   spostamento del distale = {100 * r['slip']:.0f}% dell'osso"
                  f"   (sonda {r['probe']:.0f} gradi)")
            for p in r["problems"]:
                print(f"    PROBLEMA: {p}")
        if ok:
            print("\n  in regola: " + ", ".join(r["name"] for r in ok))
    if bad:
        print(f"\n{bad} gradi di liberta' NON fanno il movimento che il loro nome dichiara: i limiti "
              f"applicati a questi assi non vincolano quello che credono di vincolare.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
