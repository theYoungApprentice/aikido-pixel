#!/usr/bin/env python3
"""Valida data/taxonomy.json e stampa il coverage report.

Uso:
    python3 tools/validate.py [--taxonomy PATH] [--poses DIR] [--strict]

Le animazioni stanno in data/poses/<tipo>/<id>.json con tipo in
{combo, move, attack}. Lo stato di ogni voce e' 'missing' (nessun file),
'draft' o 'reviewed' (campo "status" del file). Con --strict esce con codice 1
se c'e' qualcosa di mancante o ancora in draft (utile per il Task 8).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
COMBO_ID_RE = re.compile(r"^(tachi|suwari|hanmi-handachi)\.[a-z0-9-]+\.[a-z0-9-]+$")
POSITIONS = {"tachi", "suwari", "hanmi-handachi"}
VARIANTS = {None, "omote", "ura"}
MOVE_CATEGORIES = {"tai-sabaki", "ukemi"}
ATTACK_TYPES = {"strike", "kick", "grab"}
STATUSES = ("missing", "draft", "reviewed")


def validate_taxonomy(t: dict) -> list[str]:
    """Restituisce la lista degli errori (vuota se tutto ok)."""
    errors: list[str] = []

    def err(msg: str) -> None:
        errors.append(msg)

    for key in ("schemaVersion", "scope", "grades", "moves", "attacks", "techniques", "combinations"):
        if key not in t:
            err(f"manca la chiave '{key}'")
    if errors:
        return errors

    grade_ids = {g["id"] for g in t["grades"]}
    if set(t["scope"]) != grade_ids:
        err("scope e grades non coincidono")

    def check_unique(items, label):
        ids = [i.get("id") for i in items]
        for dup, n in Counter(ids).items():
            if n > 1:
                err(f"{label}: id duplicato '{dup}'")
        for i in items:
            if not isinstance(i.get("id"), str) or not (ID_RE.match(i["id"]) or label == "combinazione"):
                err(f"{label}: id non valido {i.get('id')!r}")
            if not i.get("name") and label != "combinazione":
                err(f"{label} '{i.get('id')}': manca il nome")

    check_unique(t["moves"], "movimento")
    check_unique(t["attacks"], "attacco")
    check_unique(t["techniques"], "tecnica")
    check_unique(t["combinations"], "combinazione")

    attack_ids = {a["id"] for a in t["attacks"]}
    tech_ids = {x["id"] for x in t["techniques"]}

    for m in t["moves"]:
        if m["category"] not in MOVE_CATEGORIES:
            err(f"movimento '{m['id']}': categoria non valida {m['category']!r}")
        if m["grade"] not in grade_ids or not set(m["grades"]) <= grade_ids:
            err(f"movimento '{m['id']}': grado fuori ambito")
    for a in t["attacks"]:
        if a["type"] not in ATTACK_TYPES:
            err(f"attacco '{a['id']}': tipo non valido {a['type']!r}")
        if not set(a["grades"]) <= grade_ids:
            err(f"attacco '{a['id']}': grado fuori ambito")
    for c in t["combinations"]:
        cid = c["id"]
        if not COMBO_ID_RE.match(cid):
            err(f"combinazione: id non valido {cid!r}")
        if c["position"] not in POSITIONS:
            err(f"combinazione '{cid}': position non valida")
        if c["variant"] not in VARIANTS:
            err(f"combinazione '{cid}': variant non valida")
        if c["attack"] not in attack_ids:
            err(f"combinazione '{cid}': attacco inesistente '{c['attack']}'")
        if c["technique"] not in tech_ids:
            err(f"combinazione '{cid}': tecnica inesistente '{c['technique']}'")
        expected = f"{c['position']}.{c['attack']}.{c['technique']}"
        if cid != expected:
            err(f"combinazione '{cid}': l'id dovrebbe essere '{expected}'")
        if not c["grades"] or not set(c["grades"]) <= grade_ids:
            err(f"combinazione '{cid}': gradi non validi")
    return errors


def pose_status(poses_dir: Path, kind: str, entry_id: str) -> str:
    f = poses_dir / kind / f"{entry_id}.json"
    if not f.exists():
        return "missing"
    try:
        status = json.loads(f.read_text(encoding="utf-8")).get("status", "draft")
    except json.JSONDecodeError:
        return "missing"
    return status if status in STATUSES else "draft"


def coverage(t: dict, poses_dir: Path) -> dict:
    groups = {
        "combo": ("combinazioni", t["combinations"]),
        "move": ("movimenti base", t["moves"]),
        "attack": ("attacchi", t["attacks"]),
    }
    report = {}
    for kind, (label, items) in groups.items():
        counts = Counter(pose_status(poses_dir, kind, i["id"]) for i in items)
        report[kind] = {"label": label, "total": len(items),
                        **{s: counts.get(s, 0) for s in STATUSES}}
    return report


def glossary_report(t: dict) -> tuple[int, int, list[str]]:
    entries = t["moves"] + t["attacks"] + t["techniques"]
    linked = [e for e in entries if e.get("glossary")]
    missing = [e["id"] for e in entries if not e.get("glossary")]
    return len(linked), len(entries), missing


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--taxonomy", type=Path, default=ROOT / "data" / "taxonomy.json")
    ap.add_argument("--poses", type=Path, default=ROOT / "data" / "poses")
    ap.add_argument("--strict", action="store_true")
    args = ap.parse_args(argv)

    t = json.loads(args.taxonomy.read_text(encoding="utf-8"))
    errors = validate_taxonomy(t)
    if errors:
        print("ERRORI di validazione:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(f"Tassonomia valida - ambito: {', '.join(t['scope'])}")
    rep = coverage(t, args.poses)
    incomplete = False
    for r in rep.values():
        done = r["reviewed"]
        print(f"  {r['label']:<16} {done}/{r['total']} riviste  "
              f"({r['draft']} draft, {r['missing']} mancanti)")
        incomplete |= done != r["total"]
    linked, total, missing = glossary_report(t)
    print(f"  glossario        {linked}/{total} voci collegate")
    if missing:
        print(f"    senza glossario: {', '.join(missing)}")
    if args.strict and incomplete:
        print("STRICT: ci sono voci mancanti o ancora in draft", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
