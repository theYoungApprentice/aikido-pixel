"""Test della tassonomia. Esecuzione: python3 -m unittest discover -s tools -v"""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_taxonomy as bt  # noqa: E402
import validate as v  # noqa: E402

# Le combinazioni dei primi tre gradi, le uniche riviste con l'istruttore: qui si pretende che ci siano
# ancora tutte e con lo stesso id. Non si elencano le 52 dell'intero programma, perche' un elenco lungo
# copiato dall'uscita non verifica niente — direbbe solo che l'uscita e' uguale a se stessa — e andrebbe
# riscritto a ogni cambio del programma del dojo. Per il resto ci sono le invarianti piu' sotto.
COMBOS_KYU_6_4 = {
    "tachi.katate-dori-ai-hanmi.ikkyo",
    "tachi.katate-dori-ai-hanmi.iriminage",
    "tachi.katate-dori-gyaku-hanmi.ikkyo",
    "tachi.katate-dori-gyaku-hanmi.iriminage",
    "tachi.katate-dori-gyaku-hanmi.kotegaeshi",
    "tachi.katate-dori-gyaku-hanmi.shihonage",
    "suwari.ryote-dori.kokyu-ho",
    "tachi.katate-dori-gyaku-hanmi.naname-kokyunage",
    "tachi.katate-dori-gyaku-hanmi.nikkyo",
    "suwari.shomen-uchi.iriminage",
}
EXPECTED_MOVES = {
    "kaiten", "tenkan", "tenshin", "irimi-tenkan", "ushiro-tenkan",
    "mae-shikko", "ushiro-shikko", "mae-ukemi", "ushiro-ukemi",
}
EXPECTED_ATTACK_STRIKES = {"shomen-uchi", "yokomen-uchi", "gyaku-yokomen-uchi", "tsuki", "mae-geri"}


class TaxonomyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tax = bt.build(bt.DEFAULT_CRITERIA, bt.DEFAULT_GLOSSARY)

    def test_schema_valido(self):
        self.assertEqual(v.validate_taxonomy(self.tax), [])

    def test_combinazioni_dei_primi_tre_gradi(self):
        ids = {c["id"] for c in self.tax["combinations"]}
        self.assertTrue(COMBOS_KYU_6_4 <= ids, COMBOS_KYU_6_4 - ids)

    def test_tutto_il_programma_e_nell_ambito(self):
        """Ogni grado del file del dojo finisce in tassonomia, e nessuna voce porta un grado di fuori."""
        attesi = [f"{k}{n}" for k, n in bt.SCOPE]
        self.assertEqual([g["id"] for g in self.tax["grades"]], attesi)
        gradi = set(attesi)
        for key in ("combinations", "moves", "practices"):
            for e in self.tax[key]:
                self.assertIn(e["grade"], gradi, f"{key} {e['id']}")
                self.assertTrue(set(e["grades"]) <= gradi, f"{key} {e['id']}")

    def test_posizioni_note(self):
        posizioni = {c["position"] for c in self.tax["combinations"]}
        self.assertTrue(posizioni <= {"tachi", "suwari", "hanmi-handachi"}, posizioni)

    def test_pratiche_non_modellabili(self):
        """Armi, pratica libera e tanto-dori: voci in elenco, con il testo del programma conservato."""
        categorie = {p["category"] for p in self.tax["practices"]}
        self.assertTrue(categorie <= {"buki-waza", "jiyu-waza", "tanto-dori"}, categorie)
        for p in self.tax["practices"]:
            self.assertTrue(p["content"], p["id"])
            # Il refuso `BUZI-WAZA` del file si corregge nel NOME ma non nel contenuto.
            self.assertNotIn("BUZI", p["name"])
        # Non devono essere diventate tecniche: "jiyu-waza" non e' una tecnica con un nome.
        self.assertNotIn("jiyu-waza", {t["id"] for t in self.tax["techniques"]})

    def test_movimenti_attesi(self):
        self.assertEqual({m["id"] for m in self.tax["moves"]}, EXPECTED_MOVES)

    def test_attacchi_attesi(self):
        ids = {a["id"] for a in self.tax["attacks"]}
        self.assertTrue(EXPECTED_ATTACK_STRIKES <= ids)

    def test_nessun_id_duplicato(self):
        for key in ("moves", "attacks", "techniques", "combinations"):
            ids = [e["id"] for e in self.tax[key]]
            self.assertEqual(len(ids), len(set(ids)), key)

    def test_duplicato_rilevato(self):
        bad = copy.deepcopy(self.tax)
        bad["moves"].append(copy.deepcopy(bad["moves"][0]))
        self.assertTrue(any("duplicato" in e for e in v.validate_taxonomy(bad)))

    def test_riferimento_inesistente_rilevato(self):
        bad = copy.deepcopy(self.tax)
        bad["combinations"][0]["technique"] = "inesistente"
        self.assertTrue(v.validate_taxonomy(bad))

    def test_glossario_collegato(self):
        ikkyo = next(t for t in self.tax["techniques"] if t["id"] == "ikkyo")
        self.assertEqual(ikkyo["glossary"]["kanji"], "一教")

    def test_voce_sconosciuta_fallisce(self):
        with tempfile.TemporaryDirectory() as d:
            crit = Path(d) / "c.txt"
            crit.write_text("VI KYU\nTAI SABAKI: Kaiten – Volo\nV KYU\nIV KYU\n", encoding="utf-8")
            with self.assertRaises(bt.ParseError):
                bt.build(crit, bt.DEFAULT_GLOSSARY)

    def test_stato_pose(self):
        with tempfile.TemporaryDirectory() as d:
            poses = Path(d)
            (poses / "move").mkdir()
            (poses / "move" / "kaiten.json").write_text(json.dumps({"status": "reviewed"}))
            self.assertEqual(v.pose_status(poses, "move", "kaiten"), "reviewed")
            self.assertEqual(v.pose_status(poses, "move", "tenkan"), "missing")


if __name__ == "__main__":
    unittest.main()
