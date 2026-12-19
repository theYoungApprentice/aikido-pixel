"""Estrae i VINCOLI DI ACCOPPIAMENTO fra coordinate dai modelli OpenSim pubblici.

Perche'. I limiti che usiamo sono intervalli indipendenti per asse, e questo concede combinazioni che un
corpo vero non fa (la voce "limiti indipendenti per angolo" in problemi_e_soluzioni.md). Dove un modello
OpenSim esprime la dipendenza di una coordinata da un'altra lo fa con `CoordinateCouplerConstraint`, la cui
funzione contiene i numeri della dipendenza: sono quelli che ci servono per sostituire la scatola.

Compagno di `estrai_osim.py`, che estrae i soli range per coordinata. Come quello: NON salva i file nel
progetto, registra solo i numeri; licenza dei file non verificata.

Uso: python3 refs/estrai_osim_vincoli.py > refs/vincoli_osim_estratti.csv
     python3 refs/estrai_osim_vincoli.py --riassunto    (solo il conteggio per modello, su stderr)
"""
import csv
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET

SHA = "d9b05d470b1a481c222372c85b75772faf8f7792"
TREE = f"https://api.github.com/repos/opensim-org/opensim-models/git/trees/{SHA}?recursive=1"
RAW = "https://raw.githubusercontent.com/opensim-org/opensim-models/" + SHA + "/{path}"
# Le funzioni con cui OpenSim esprime una dipendenza fra coordinate.
FUNCS = ("SimmSpline", "NaturalCubicSpline", "LinearFunction", "PiecewiseLinearFunction",
         "PiecewiseConstantFunction", "Constant", "MultiplierFunction", "PolynomialFunction")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "aikido-pixel-refs"})
    return urllib.request.urlopen(req, timeout=120).read()


def osim_paths():
    tree = json.loads(fetch(TREE))["tree"]
    return sorted(e["path"] for e in tree
                  if e["type"] == "blob" and e["path"].lower().endswith(".osim"))


def describe_function(node):
    """Il contenuto numerico della funzione del vincolo, in forma leggibile."""
    for f in FUNCS:
        fn = node.find(f".//{f}")
        if fn is None:
            continue
        x = (fn.findtext("x") or "").split()
        y = (fn.findtext("y") or "").split()
        if x and y:
            punti = "; ".join(f"{a}->{b}" for a, b in zip(x, y))
            return f, len(x), punti
        coef = (fn.findtext("coefficients") or fn.findtext("value") or "").strip()
        return f, 0, coef
    return "", 0, ""


def main(riassunto=False):
    w = csv.writer(sys.stdout)
    w.writerow(["modello", "percorso", "vincolo", "coordinata_indipendente", "coordinata_dipendente",
                "funzione", "n_punti", "punti_o_coefficienti", "url", "commit"])
    totali = {}
    for path in osim_paths():
        url = RAW.format(path=path)
        try:
            root = ET.fromstring(fetch(url))
        except Exception as e:                      # modello non leggibile: si registra e si va avanti
            print(f"  {path}: NON letto ({type(e).__name__})", file=sys.stderr)
            continue
        n = 0
        for c in root.iter("CoordinateCouplerConstraint"):
            indep = (c.findtext("independent_coordinate_names") or "").strip()
            dep = (c.findtext("dependent_coordinate_name") or "").strip()
            fname, npts, punti = describe_function(c)
            w.writerow([path.split("/")[1] if "/" in path else path, path, c.get("name") or "",
                        indep, dep, fname, npts, punti, url, SHA])
            n += 1
        totali[path] = n
        print(f"  {path}: {n} vincoli di accoppiamento", file=sys.stderr)
    tot = sum(totali.values())
    print(f"\n{len(totali)} modelli letti, {tot} vincoli di accoppiamento in totale", file=sys.stderr)
    if riassunto:
        for p, n in sorted(totali.items(), key=lambda kv: -kv[1]):
            if n:
                print(f"  {n:3d}  {p}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main("--riassunto" in sys.argv))
