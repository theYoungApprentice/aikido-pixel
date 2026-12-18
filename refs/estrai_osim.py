"""Estrae i range delle coordinate da modelli OpenSim pubblici, senza salvare i file nel progetto.
Uso: python3 refs/estrai_osim.py > refs/limiti_osim_estratti.csv
I valori sono limiti PRESCRITTI dal modello (scelte di modellazione per simulare cammino/corsa),
non range anatomici misurati. Licenza dei file non verificata: si registrano solo i numeri.
"""
import csv, math, sys, urllib.request
import xml.etree.ElementTree as ET

REPO = "https://raw.githubusercontent.com/opensim-org/opensim-models/{sha}/Models/Rajagopal/{name}.osim"
SHA = "d9b05d470b1a481c222372c85b75772faf8f7792"
MODELS = ["Rajagopal2016", "RajagopalLaiUhlrich2023"]

w = csv.writer(sys.stdout)
w.writerow(["modello", "coordinata", "min_rad", "max_rad", "min_gradi", "max_gradi", "clamped", "locked", "url", "commit"])
for name in MODELS:
    url = REPO.format(sha=SHA, name=name)
    root = ET.fromstring(urllib.request.urlopen(url, timeout=120).read())
    for c in root.iter("Coordinate"):
        rng = c.findtext("range")
        n = c.get("name")
        if not rng or n in ("pelvis_tx", "pelvis_ty", "pelvis_tz") or n.endswith("_beta"):
            continue  # traslazioni e coordinate dipendenti: non sono angoli
        a, b = map(float, rng.split())
        w.writerow([name, n, a, b, round(math.degrees(a), 1), round(math.degrees(b), 1), c.findtext("clamped"), c.findtext("locked"), url, SHA])
