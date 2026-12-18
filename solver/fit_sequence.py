"""Adatta in sequenza tutti i fotogrammi di un intervallo, ognuno inizializzato dal precedente.

E' il gate della pipeline: dice se la posa si riesce a tenere con tutti i vincoli imposti insieme per tutta
la fase, quanto costa in tempo, e quanto e' continua la soluzione (variazione degli angoli fra fotogrammi).
Uso:  solver/.venv/bin/python solver/fit_sequence.py
"""
import json
import time
from pathlib import Path

import numpy as np

from fit_frame import ACTORS, build, fit

ROOT = Path(__file__).resolve().parent

built = build()
data = json.loads((ROOT / "targets" / "1.69-2.72.json").read_text())
n = len(data["frames"])
print(f"{n} fotogrammi da {data['from']} a {data['to']} s ({data['hz']} Hz)\n")

t0 = time.time()
# Il primo fotogramma parte dalla posa a angoli zero: due passate (senza e con le collisioni).
first = fit(0, verbose=False, skip_collisions=True, max_seconds=60, built=built)
prev = fit(0, verbose=False, q_init=first["q"], max_seconds=60, built=built)
rows = [prev]
for i in range(1, n):
    # Warm start dal fotogramma precedente: e' anche il primo passo verso la continuita'.
    rows.append(fit(i, verbose=False, q_init=prev["q"], max_seconds=60, built=built))
    prev = rows[-1]
elapsed = time.time() - t0

print(f"{'t':>5} {'ok':>5} {'s':>5} {'scarto medio':>13} {'peggiore':>9} {'contatto':>9} {'pen.':>6} {'dq max':>7}")
worst_dq = 0.0
for i, r in enumerate(rows):
    c = r["vincoli"]
    contact = next((v[0] for k, v in c.items() if k.startswith("contatto")), float("nan"))
    dq = 0.0
    if i:
        # Variazione massima di un angolo fra due fotogrammi (gradi): la misura della continuita'.
        dq = float(np.degrees(np.max(np.abs(np.array(r["q"])[7:] - np.array(rows[i - 1]["q"])[7:]))))
        worst_dq = max(worst_dq, dq)
    print(f"{r['t']:5.2f} {str(r['ok']):>5} {r['secondi']:5.2f} {r['scarto_medio_cm']:12.1f} "
          f"{r['scarto_peggiore'][1]:9.1f} {contact:9.1f} {c['compenetrazione massima (cm)']:6.1f} {dq:7.1f}")

ok = sum(1 for r in rows if r["ok"])
print(f"\nconvergenza: {ok}/{n} fotogrammi | tempo totale {elapsed:.0f} s ({elapsed / n:.1f} s a fotogramma)")
print(f"scarto medio complessivo: {np.mean([r['scarto_medio_cm'] for r in rows]):.1f} cm")
print(f"salto massimo di un angolo fra due fotogrammi: {worst_dq:.0f} gradi "
      f"(a 30 Hz sono {worst_dq * 30:.0f} gradi/s)")
viol = [(r["t"], k, v) for r in rows for k, v in r["vincoli"].items()
        if k.startswith("contatto") and not (v[1][0] <= v[0] <= v[1][1])]
print("contatti fuori intervallo:", viol if viol else "nessuno")
pen = max(r["vincoli"]["compenetrazione massima (cm)"] for r in rows)
print(f"compenetrazione peggiore su tutta la fase: {pen:.1f} cm")
out = ROOT / "targets" / "fit-1.69-2.72.json"
out.write_text(json.dumps({"q": [list(map(float, r["q"])) for r in rows],
                           "t": [r["t"] for r in rows]}, indent=1))
print("soluzione salvata in", out)
