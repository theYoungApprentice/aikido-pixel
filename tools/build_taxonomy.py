#!/usr/bin/env python3
"""Genera data/taxonomy.json dal programma d'esame (criteria.txt) del dojo Musubi.

Uso:
    python3 tools/build_taxonomy.py [--criteria PATH] [--glossary PATH] [--out PATH]

Ambito del primo prototipo: dal 6° al 4° kyu. Il parser e' volutamente rigido:
una voce sconosciuta fa fallire la generazione, cosi' nessuna tecnica viene
persa in silenzio.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Copia archiviata del programma d'esame e del glossario. Gli originali vivono nel repository del dojo
# (`../my-dojo`), che non viaggia con questo: senza una copia qui dentro, chi clona il progetto si
# ritrova la tassonomia gia' compilata ma non puo' rigenerarla, e i test dei tools non partono nemmeno.
# Per aggiornarla: `--criteria ../my-dojo/criteria.txt --glossary ../my-dojo/docs/glossario_aikido.json`,
# poi si ricopiano i file qui e si committa la copia insieme alla tassonomia rigenerata.
DEFAULT_CRITERIA = ROOT / "data" / "source" / "criteria.txt"
DEFAULT_GLOSSARY = ROOT / "data" / "source" / "glossario_aikido.json"
DOJO_CRITERIA = ROOT.parent / "my-dojo" / "criteria.txt"
DOJO_GLOSSARY = ROOT.parent / "my-dojo" / "docs" / "glossario_aikido.json"
DEFAULT_OUT = ROOT / "data" / "taxonomy.json"

SCHEMA_VERSION = 1

# Ambito: TUTTO il programma d'esame, dal 6o kyu al 4o dan, in ordine.
# Fino a dicembre erano i primi tre gradi ("gradi inclusi nel prototipo"): la restrizione stava qui e il
# file del dojo conteneva gia' tutto il resto. Le voci dei gradi alti ci sono anche dove non sappiamo
# ancora animarle: una voce in elenco segnata "non disponibile" dice la verita', una voce assente no.
SCOPE = [("kyu", 6), ("kyu", 5), ("kyu", 4), ("kyu", 3), ("kyu", 2), ("kyu", 1),
         ("dan", 1), ("dan", 2), ("dan", 3), ("dan", 4)]
ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6}


def compact(text: str) -> str:
    """Chiave di confronto: senza accenti, minuscola, solo lettere/cifre."""
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_text = "".join(c for c in nfkd if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", ascii_text.lower())


# --- Vocabolario canonico: chiave compatta -> (id, nome visualizzato) -----------

TAI_SABAKI = {
    "kaiten": ("kaiten", "Kaiten"),
    "tenkan": ("tenkan", "Tenkan"),
    "tenshin": ("tenshin", "Tenshin"),
    "irimitenkan": ("irimi-tenkan", "Irimi-tenkan"),
    "ushirotenkan": ("ushiro-tenkan", "Ushiro-tenkan"),
    "maeshikko": ("mae-shikko", "Mae Shikko"),
    "ushiroshikko": ("ushiro-shikko", "Ushiro Shikko"),
}
UKEMI = {
    "maeukemi": ("mae-ukemi", "Mae Ukemi"),
    "maeuemi": ("mae-ukemi", "Mae Ukemi"),  # refuso presente in criteria.txt
    "ushiroukemi": ("ushiro-ukemi", "Ushiro Ukemi"),
}
TECHNIQUES = {
    "ikkyo": ("ikkyo", "Ikkyo"),
    "nikkyo": ("nikkyo", "Nikkyo"),
    "iriminage": ("iriminage", "Iriminage"),
    "kotegaeshi": ("kotegaeshi", "Kotegaeshi"),
    "shihonage": ("shihonage", "Shihonage"),
    "nanamekokyunage": ("naname-kokyunage", "Naname Kokyunage"),
    "kokyuho": ("kokyu-ho", "Kokyu-ho"),
    # dal 3o kyu in su
    "udekimenage": ("udekimenage", "Udekimenage"),
    "sankyo": ("sankyo", "Sankyo"),
    "yonkyo": ("yonkyo", "Yonkyo"),
    "kaitennage": ("kaitennage", "Kaitennage"),
    "tenchinage": ("tenchinage", "Tenchinage"),
    "sumiotoshi": ("sumiotoshi", "Sumiotoshi"),
    "kokyunage": ("kokyunage", "Kokyunage"),
    "kotegeshi": ("kotegaeshi", "Kotegaeshi"),  # refuso presente in criteria.txt (II dan)
}
# Attacchi: (id, nome, tipo)
ATTACKS = {
    "shomenuchi": ("shomen-uchi", "Shomen-uchi", "strike"),
    "yokomenuchi": ("yokomen-uchi", "Yokomen-uchi", "strike"),
    "gyakuyokomenuchi": ("gyaku-yokomen-uchi", "Gyaku-yokomen-uchi", "strike"),
    "tsuki": ("tsuki", "Tsuki", "strike"),
    "maegeri": ("mae-geri", "Mae-geri", "kick"),
    "katatedoriaihanmi": ("katate-dori-ai-hanmi", "Katate-dori ai-hanmi", "grab"),
    "katatedorigyakuhanmi": ("katate-dori-gyaku-hanmi", "Katate-dori gyaku-hanmi", "grab"),
    "ryotedori": ("ryote-dori", "Ryote-dori", "grab"),
    # dal 2o kyu in su
    "morotedori": ("morote-dori", "Morote-dori", "grab"),
    "ushiroryotedori": ("ushiro-ryote-dori", "Ushiro ryote-dori", "grab"),
    "chudantsuki": ("chudan-tsuki", "Chudan-tsuki", "strike"),
    "jodantsuki": ("jodan-tsuki", "Jodan-tsuki", "strike"),
    "katadorimenuchi": ("kata-dori-men-uchi", "Kata-dori men-uchi", "grab"),
    # Katate-dori senza hanmi: in hanmi-handachi il programma non lo specifica (uke e' in piedi, tori
    # in ginocchio, e la distinzione ai-hanmi/gyaku-hanmi li' non si pone come in piedi).
    "katatedori": ("katate-dori", "Katate-dori", "grab"),
}

# Termini del glossario usati come ripiego quando manca la voce esatta.
GLOSSARY_FALLBACK = {
    "naname-kokyunage": "kokyunage",
    "kokyu-ho": "kokyu",
    "katate-dori-ai-hanmi": "katatedori",
    "katate-dori-gyaku-hanmi": "katatedori",
    "gyaku-yokomen-uchi": "yokomenuchi",
    "mae-geri": None,
}
GLOSSARY_EXACT_KEYS = {
    "kaiten": "kaiten",
    "irimi-tenkan": "irimitenkan",
    "katate-dori-ai-hanmi": "katatedori",
}

HEADING_RE = re.compile(r"(?<![A-Za-z])(VI|IV|V|III|II|I)\s+(KYU|DAN)\b")
SPLIT_RE = re.compile(r"\s*[–—]\s*|\s+-\s+")


class ParseError(ValueError):
    pass


def split_grade_blocks(text: str) -> dict[tuple[str, int], str]:
    """Divide il file nei blocchi per grado (le intestazioni possono stare a meta' riga)."""
    matches = list(HEADING_RE.finditer(text))
    blocks: dict[tuple[str, int], str] = {}
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        key = (m.group(2).lower(), ROMAN[m.group(1)])
        blocks[key] = text[m.end():end]
    return blocks


def parse_sections(block: str) -> list[tuple[str, list[str]]]:
    """Restituisce [(intestazione, [voci])]; le righe senza ':' proseguono la sezione."""
    sections: list[tuple[str, str]] = []
    for raw in block.splitlines():
        line = raw.strip()
        if not line:
            continue
        if ":" in line:
            head, _, rest = line.partition(":")
            sections.append((head.strip(), rest.strip()))
        elif sections:
            head, body = sections[-1]
            # A capo senza separatore equivale a un separatore tra due voci.
            joiner = " " if (not body or body.endswith(("-", "–", "—"))) else " – "
            sections[-1] = (head, f"{body}{joiner}{line}".strip())
        # righe iniziali senza sezione (es. "20 lezioni regolari") vengono ignorate
    result = []
    for head, body in sections:
        items = [p.strip(" -–—") for p in SPLIT_RE.split(body) if p.strip(" -–—")]
        result.append((head, items))
    return result


def lookup(table: dict, item: str, ctx: str):
    key = compact(item)
    if key not in table:
        raise ParseError(f"Voce sconosciuta '{item}' in '{ctx}' (chiave '{key}')")
    return table[key]


def load_glossary(path: Path) -> dict[str, dict]:
    entries = json.loads(path.read_text(encoding="utf-8"))
    return {compact(e["termine"]): e for e in entries}


def glossary_ref(entry_id: str, name: str, glossary: dict[str, dict]):
    exact = glossary.get(GLOSSARY_EXACT_KEYS.get(entry_id) or compact(name))
    if exact:
        match = "exact" if compact(exact["termine"]) == compact(name) else "related"
        return _gl(exact, match)
    fb = GLOSSARY_FALLBACK.get(entry_id)
    if fb and fb in glossary:
        return _gl(glossary[fb], "related")
    return None


def _gl(entry: dict, match: str) -> dict:
    return {
        "termine": entry["termine"],
        "kanji": entry.get("kanji"),
        "significato": entry.get("significato"),
        "match": match,
    }


# Sezioni del programma che NON sono una tecnica fra due persone, e che per ora si registrano e basta.
# Scelta dichiarata: una voce in elenco segnata "non disponibile" dice la verita' sul programma, una voce
# assente la nasconde. Il contenuto si conserva COME STA nel file, senza interpretarlo: le righe delle
# armi mescolano l'arma (JO, KEN), il nome della forma e i singoli movimenti, e fingere di averle capite
# produrrebbe un elenco plausibile e sbagliato. Si modelleranno quando si sapra' come.
PRACTICE = {
    "bukiwaza": ("buki-waza", "armi"),
    "buziwaza": ("buki-waza", "armi"),  # refuso presente in criteria.txt (III dan)
    "jiyuwaza": ("jiyu-waza", "pratica libera"),
    "tantodori": ("tanto-dori", "difesa da coltello"),
}


def practice_category(hkey: str):
    """La categoria di una sezione non modellabile, o None. Confronta per PREFISSO: le intestazioni
    portano appresso l'arma o l'attacco (`BUKI-WAZA JO`, `TANTO-DORI YOKOMEN-UCHI GYAKUTE`)."""
    for key, value in PRACTICE.items():
        if hkey.startswith(key):
            return value
    return None


def split_attack_technique(item: str, ctx: str):
    """"Shomen-Uchi Sankyo" -> (attacco, tecnica). Serve dove l'intestazione e' la sola posizione
    (`SUWARI-WAZA:`, I kyu) e attacco e tecnica stanno insieme nella voce."""
    parti = item.split()
    for i in range(len(parti) - 1, 0, -1):
        akey, tkey = compact(" ".join(parti[:i])), compact(" ".join(parti[i:]))
        if akey in ATTACKS and tkey in TECHNIQUES:
            return ATTACKS[akey], TECHNIQUES[tkey]
    raise ParseError(f"Voce '{item}' in '{ctx}': non la so leggere come attacco + tecnica")


WEAPONS = {"jo", "ken"}


def practice_name(head: str, items: list[str]) -> str:
    """Nome leggibile di una voce non modellabile.

    Due accorgimenti, tutti e due per difetti visti nel risultato: il refuso `BUZI-WAZA` del file si
    corregge nel nome (come gia' si fa per `Mae Uemi`) ma NON nel contenuto, che resta il testo del
    programma; e dove la prima voce e' solo l'arma si tira dentro anche la seconda, che e' il nome della
    forma — altrimenti a I e II dan ci sono due «BUKI-WAZA: JO» diversi che si chiamano uguale.
    """
    testa = re.sub(r"(?i)^buzi-waza", "BUKI-WAZA", head.strip()).rstrip(":")
    coda = []
    for item in items[:2]:
        coda.append(item.strip().rstrip(":"))
        if compact(item) not in WEAPONS:
            break
    return f"{testa}: {' – '.join(coda)}" if coda else testa


def _add_practice(practices, cat, head, items, label):
    kind, etichetta = cat
    nome = practice_name(head, items)
    pid = f"{kind}.{label}.{re.sub(r'[^a-z0-9]+', '-', compact(nome)[:40])}".strip("-")
    n = 2
    base = pid
    while any(x["id"] == pid for x in practices):
        pid = f"{base}-{n}"
        n += 1
    practices.append({
        "id": pid, "name": nome, "category": kind, "categoryLabel": etichetta,
        "grade": label, "grades": [label],
        # Contenuto NON interpretato: e' il testo del programma, spezzato solo sui trattini.
        "content": list(items),
    })


def build(criteria_path: Path, glossary_path: Path) -> dict:
    blocks = split_grade_blocks(criteria_path.read_text(encoding="utf-8"))
    glossary = load_glossary(glossary_path)

    moves: dict[str, dict] = {}
    attacks: dict[str, dict] = {}
    techniques: dict[str, dict] = {}
    combos: dict[str, dict] = {}
    skipped: list[dict] = []
    practices: list[dict] = []
    grades: list[dict] = []

    def grade_label(kind: str, n: int) -> str:
        return f"{kind}{n}"

    for kind, n in SCOPE:
        if (kind, n) not in blocks:
            raise ParseError(f"Grado {n}° {kind} non trovato in {criteria_path}")
        label = grade_label(kind, n)
        grades.append({"id": label, "kind": kind, "number": n})
        for head, items in parse_sections(blocks[(kind, n)]):
            hkey = compact(head)
            if hkey == "reishiki":
                skipped.append({"grade": label, "section": head, "items": items,
                                "reason": "etichetta, non rappresentabile come movimento"})
                continue
            if hkey in ("taisabaki", "ukemi"):
                table, category = (TAI_SABAKI, "tai-sabaki") if hkey == "taisabaki" else (UKEMI, "ukemi")
                for item in items:
                    mid, name = lookup(table, item, head)
                    entry = moves.setdefault(mid, {
                        "id": mid, "name": name, "category": category,
                        "grade": label, "grades": [],
                        "glossary": glossary_ref(mid, name, glossary),
                    })
                    if label not in entry["grades"]:
                        entry["grades"].append(label)
                continue
            if hkey == "kogeki":
                for item in items:
                    aid, name, atype = lookup(ATTACKS, item, head)
                    _add_attack(attacks, aid, name, atype, label, glossary)
                continue
            if hkey == "teoria":
                skipped.append({"grade": label, "section": head, "items": items,
                                "reason": "prova orale, non rappresentabile come movimento"})
                continue
            cat = practice_category(hkey)
            if cat:
                _add_practice(practices, cat, head, items, label)
                continue
            # Sezione tecnica: "[SUWARI-WAZA |HANMI HANDACHI-WAZA ]ATTACCO"
            position = "tachi"
            attack_head = head
            if hkey.startswith("suwariwaza"):
                position = "suwari"
                attack_head = re.sub(r"(?i)^suwari-?waza\s*", "", head)
            elif hkey.startswith("hanmiha"):  # handachi, e il refuso "hamdachi" del file
                position = "hanmi-handachi"
                attack_head = re.sub(r"(?i)^hanmi\s+ha[mn]dachi-?waza\s*", "", head)
            if not attack_head:
                # "SUWARI-WAZA: Shomen-Uchi Sankyo": attacco e tecnica stanno insieme nella voce.
                for item in items:
                    (aid, aname, atype), (tid, tname) = split_attack_technique(item, head)
                    _add_attack(attacks, aid, aname, atype, label, glossary)
                    techniques.setdefault(tid, {
                        "id": tid, "name": tname,
                        "glossary": glossary_ref(tid, tname, glossary),
                    })
                    cid = f"{position}.{aid}.{tid}"
                    e = combos.setdefault(cid, {
                        "id": cid, "position": position, "attack": aid, "technique": tid,
                        "variant": None, "grade": label, "grades": [],
                    })
                    if label not in e["grades"]:
                        e["grades"].append(label)
                continue
            aid, aname, atype = lookup(ATTACKS, attack_head, head)
            _add_attack(attacks, aid, aname, atype, label, glossary)
            for item in items:
                # "SUWARI-WAZA SHOMEN-UCHI: Jiyu-Waza": l'attacco e la posizione sono dichiarati, ma la
                # tecnica e' libera. Non e' una tecnica con un nome: e' pratica libera, e va registrata
                # come tale invece di inventare una tecnica che si chiama "jiyu-waza".
                if compact(item) == "jiyuwaza":
                    _add_practice(practices, PRACTICE["jiyuwaza"], head, items, label)
                    continue
                tid, tname = lookup(TECHNIQUES, item, head)
                techniques.setdefault(tid, {
                    "id": tid, "name": tname,
                    "glossary": glossary_ref(tid, tname, glossary),
                })
                cid = f"{position}.{aid}.{tid}"
                entry = combos.setdefault(cid, {
                    "id": cid, "position": position, "attack": aid, "technique": tid,
                    "variant": None, "grade": label, "grades": [],
                })
                if label not in entry["grades"]:
                    entry["grades"].append(label)

    return {
        "schemaVersion": SCHEMA_VERSION,
        "dojo": "Musubi",
        "source": "my-dojo/criteria.txt",
        "scope": [grade_label(k, n) for k, n in SCOPE],
        "grades": grades,
        "moves": sorted(moves.values(), key=lambda e: (e["grade"], e["id"])),
        "attacks": list(attacks.values()),
        "techniques": list(techniques.values()),
        "combinations": list(combos.values()),
        "practices": practices,
        "skipped": skipped,
    }


def _add_attack(attacks, aid, name, atype, label, glossary):
    entry = attacks.setdefault(aid, {
        "id": aid, "name": name, "type": atype, "grade": label, "grades": [],
        "glossary": glossary_ref(aid, name, glossary),
    })
    if label not in entry["grades"]:
        entry["grades"].append(label)


def warn_if_stale() -> None:
    """Avvisa se la copia archiviata non combacia piu' con l'originale nel repository del dojo.

    Una copia che invecchia in silenzio e' peggio di nessuna copia: la tassonomia continuerebbe a
    rigenerarsi uguale mentre il programma d'esame e' cambiato. Se il dojo non e' accanto (il caso di
    chi clona solo questo repository) non c'e' niente da confrontare e non si dice niente.
    """
    for copy, original, flag in ((DEFAULT_CRITERIA, DOJO_CRITERIA, "--criteria"),
                                 (DEFAULT_GLOSSARY, DOJO_GLOSSARY, "--glossary")):
        if not original.exists() or not copy.exists():
            continue
        if original.read_bytes() != copy.read_bytes():
            print(f"AVVISO: {copy.relative_to(ROOT)} non combacia con {original} "
                  f"(l'originale e' cambiato: rigenera con {flag} {original} e ricopia il file)",
                  file=sys.stderr)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--criteria", type=Path, default=DEFAULT_CRITERIA)
    ap.add_argument("--glossary", type=Path, default=DEFAULT_GLOSSARY)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args(argv)
    warn_if_stale()
    try:
        data = build(args.criteria, args.glossary)
    except ParseError as e:
        print(f"ERRORE: {e}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Scritto {args.out} ({len(data['combinations'])} combinazioni, "
          f"{len(data['moves'])} movimenti, {len(data['attacks'])} attacchi)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
