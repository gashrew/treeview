"""Offline tests for the Wikidata importer (no network). Run: python3 -m unittest discover tools/wikidata"""
import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import import_batch as ib  # noqa: E402
import model  # noqa: E402


def date_stmt(time, precision=11, rank="NormalRank", circa=False, julian=False, early=None, late=None):
    return {"time": time, "precision": precision, "rank": rank, "circa": circa, "julian": julian,
            "early": early, "late": late}


def person(qid, label, birth=None, death=None, relations=(), **extra):
    return {"qid": qid, "label": label, "description": extra.get("description", ""), "sex": extra.get("sex", ""),
            "article": extra.get("article", ""), "houses": [], "titles": [], "occupations": extra.get("occupations", []),
            "aliases": [], "birth_place": "", "death_place": "", "burial_place": "",
            "birth": [date_stmt(birth)] if birth else [], "death": [date_stmt(death)] if death else [],
            "relations": [dict({"circumstance": "", "kinship": "", "start": None, "end": None, "end_cause": ""}, **r)
                          for r in relations]}


class DateTests(unittest.TestCase):
    def test_precisions(self):
        self.assertEqual(model.describe_date([date_stmt("+1812-02-07T00:00:00Z")])[:3], ("7 February 1812", "1812", "1812"))
        self.assertEqual(model.describe_date([date_stmt("+1812-02-00T00:00:00Z", 10)])[:3], ("February 1812", "1812", "1812"))
        self.assertEqual(model.describe_date([date_stmt("+1050-00-00T00:00:00Z", 8)])[:3], ("1050s", "1050", "1059"))
        self.assertEqual(model.describe_date([date_stmt("+1100-00-00T00:00:00Z", 7)])[:3], ("11th century", "1001", "1100"))
        self.assertEqual(model.describe_date([date_stmt("+1028-00-00T00:00:00Z", 9, circa=True)])[:3], ("c. 1028", "1026", "1030"))

    def test_disagreeing_dates_are_kept_visible(self):
        text, lo, hi, note = model.describe_date([date_stmt("+1241-00-00T00:00:00Z", 9), date_stmt("+1246-00-00T00:00:00Z", 9)])
        self.assertEqual((text, lo, hi), ("1241 or 1246", "1241", "1246"))
        self.assertIn("more than one date", note)

    def test_preferred_rank_wins(self):
        text, *_ = model.describe_date([date_stmt("+1241-00-00T00:00:00Z", 9), date_stmt("+1246-00-00T00:00:00Z", 9, rank="PreferredRank")])
        self.assertEqual(text, "1246")

    def test_relationship_qualifiers(self):
        self.assertEqual(model.parent_status({"circumstance": "disputed"}), "disputed")
        self.assertEqual(model.parent_status({"circumstance": "presumably"}), "probable")
        self.assertEqual(model.parent_type({"kinship": "adoptive son"}), "adoptive_parent")
        self.assertEqual(model.legitimacy({"kinship": "illegitimate child"}), "no")
        self.assertEqual(model.end_reason("death of spouse"), "death")


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        ib.ROOT = Path(self.tmp.name)
        self.dir = ib.ROOT / "data" / "packs" / "test"
        self.dir.mkdir(parents=True)
        # An existing, checked record for the seed with a different birth year and no parents.
        with (self.dir / "people.csv").open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["id", "name", "birth", "birth_from", "birth_to", "death", "death_from",
                                              "death_to", "wikidata", "record_status", "sources", "summary"])
            w.writeheader()
            w.writerow({"id": "seed-person", "name": "Seed Person", "birth": "1800", "birth_from": "1800",
                        "birth_to": "1800", "death": "1870", "death_from": "1870", "death_to": "1870",
                        "wikidata": "Q1", "record_status": "user_verified", "sources": "my-notes",
                        "summary": "My own words"})
        self.world = {
            "Q1": person("Q1", "Seed Person", "+1812-02-07T00:00:00Z", "+1870-06-09T00:00:00Z", [
                {"kind": "father", "qid": "Q2"}, {"kind": "child", "qid": "Q3"}, {"kind": "spouse", "qid": "Q4", "start": 1836}]),
            "Q2": person("Q2", "Father Person", "+1785-00-00T00:00:00Z", "+1851-00-00T00:00:00Z", [{"kind": "child", "qid": "Q1"}, {"kind": "child", "qid": "Q5"}]),
            "Q3": person("Q3", "Child Person", "+1837-01-06T00:00:00Z", "+1896-01-01T00:00:00Z", [{"kind": "father", "qid": "Q1"}, {"kind": "mother", "qid": "Q4"}]),
            "Q4": person("Q4", "Spouse Person", "+1815-05-19T00:00:00Z", "+1879-11-22T00:00:00Z", [{"kind": "spouse", "qid": "Q1"}, {"kind": "child", "qid": "Q3"}]),
            "Q5": person("Q5", "Sibling Person", "+1810-10-28T00:00:00Z", "+1848-09-02T00:00:00Z", [{"kind": "father", "qid": "Q2"}]),
        }
        model.fetch = lambda qids: {q: self.world[q] for q in qids if q in self.world}
        self.seed = {"pack": "test", "title": "Test", "qid": "Q1", "up": 1, "down": 1, "spouses": True, "siblings": True}

    def tearDown(self):
        self.tmp.cleanup()

    def rows(self, name):
        with (self.dir / name).open(encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))

    def run_once(self, budget=50):
        pack = ib.Pack(self.seed)
        ib.run_pack(pack, budget)
        pack.save()
        return pack

    def test_checked_record_unchanged_and_conflict_recorded(self):
        self.run_once()
        seed = next(p for p in self.rows("people.csv") if p["id"] == "seed-person")
        self.assertEqual((seed["birth"], seed["summary"], seed["record_status"]), ("1800", "My own words", "user_verified"))
        conflicts = self.rows("conflicts.csv")
        self.assertTrue(any(c["field"] == "birth" and c["value_b"] == "7 February 1812" for c in conflicts))

    def test_family_added_and_linked(self):
        self.run_once()
        people = {p["wikidata"]: p for p in self.rows("people.csv")}
        self.assertEqual(set(people), {"Q1", "Q2", "Q3", "Q4", "Q5"})  # sibling via the seed's parent
        self.assertEqual(people["Q3"]["record_status"], "imported")
        rels = {(r["from_id"], r["to_id"], r["type"]) for r in self.rows("relationships.csv")}
        self.assertIn(("seed-person", "child-person", "parent"), rels)
        self.assertIn(("spouse-person", "child-person", "parent"), rels)
        self.assertIn(("father-person", "sibling-person", "parent"), rels)
        # The checked seed is not given a parent automatically.
        self.assertNotIn(("father-person", "seed-person", "parent"), rels)
        self.assertEqual(sum(1 for r in rels if r[2] == "spouse"), 1)

    def test_runs_continue_and_never_duplicate(self):
        self.run_once(budget=2)
        first = len(self.rows("people.csv"))
        self.run_once(budget=50)
        self.run_once(budget=50)
        ids = [p["wikidata"] for p in self.rows("people.csv")]
        self.assertGreater(len(ids), first)
        self.assertEqual(len(ids), len(set(ids)))
        rels = [(r["from_id"], r["to_id"], r["type"]) for r in self.rows("relationships.csv")]
        self.assertEqual(len(rels), len(set(rels)))
        self.assertEqual(len(self.rows("conflicts.csv")), 1 + 1)  # birth date + father not recorded

    def test_batch_limit_is_exact(self):
        pack = self.run_once(budget=2)
        self.assertEqual(len(pack.report["added"]), 2)
        self.assertEqual(len(self.rows("people.csv")), 3)  # the existing record plus two

    def test_walks_down_through_people_already_in_the_pack(self):
        # Make the child already known (checked); its own new child must still be reached.
        self.world["Q3"]["relations"].append({"kind": "child", "qid": "Q6", "circumstance": "", "kinship": "",
                                              "start": None, "end": None, "end_cause": ""})
        self.world["Q6"] = person("Q6", "Grandchild Person", "+1860-01-01T00:00:00Z", None, [{"kind": "father", "qid": "Q3"}])
        with (self.dir / "people.csv").open("a", encoding="utf-8", newline="") as f:
            csv.writer(f).writerow(["child-person", "Child Person", "1837", "1837", "1837", "1896", "1896", "1896",
                                    "Q3", "researched", "notes", ""])
        self.seed["down"] = 2
        self.run_once()
        people = {p["wikidata"] for p in self.rows("people.csv")}
        self.assertIn("Q6", people)

    def test_unnamed_placeholders_are_skipped(self):
        self.world["Q1"]["relations"].append({"kind": "child", "qid": "Q9", "circumstance": "", "kinship": "",
                                              "start": None, "end": None, "end_cause": ""})
        self.world["Q9"] = person("Q9", "NN", None, None, [])
        pack = self.run_once()
        self.assertNotIn("Q9", {p["wikidata"] for p in self.rows("people.csv")})
        self.assertTrue(any("NN" in line for line in pack.report["skipped"]))

    def test_aliases_already_used_are_dropped(self):
        self.world["Q3"]["aliases"] = ["Seed Person", "Charley"]
        self.run_once()
        child = next(p for p in self.rows("people.csv") if p["wikidata"] == "Q3")
        self.assertEqual(child["aliases"], "Charley")

    def crown_world(self):
        # A later monarch (Q30) reached through Child Person (Q3) and Q31; Q34 is a side branch.
        rel = lambda kind, qid: {"kind": kind, "qid": qid}  # noqa: E731
        self.world["Q3"]["relations"] += [{"kind": "child", "qid": q, "circumstance": "", "kinship": "", "start": None,
                                           "end": None, "end_cause": ""} for q in ("Q31", "Q34")]
        self.world.update({
            "Q31": person("Q31", "Link Person", "+1860-01-01T00:00:00Z", "+1920-01-01T00:00:00Z",
                          [rel("mother", "Q3"), rel("child", "Q30")]),
            "Q34": person("Q34", "Side Person", "+1862-01-01T00:00:00Z", "+1930-01-01T00:00:00Z", [rel("mother", "Q3")]),
            "Q30": person("Q30", "Later Monarch", "+1890-01-01T00:00:00Z", "+1950-01-01T00:00:00Z",
                          [rel("father", "Q31"), rel("spouse", "Q32"), rel("child", "Q33")]),
            "Q32": person("Q32", "Consort Person", "+1892-01-01T00:00:00Z", "+1960-01-01T00:00:00Z", [rel("spouse", "Q30")]),
            "Q33": person("Q33", "Royal Child", "+1915-01-01T00:00:00Z", "+1990-01-01T00:00:00Z", [rel("father", "Q30")]),
        })
        ib.parents_of = lambda qids: {q: [r["qid"] for r in self.world[q]["relations"] if r["kind"] in ("father", "mother")]
                                      for q in qids if q in self.world}
        self.seed["crown"] = {"targets": ["Q1", "Q30"], "connect_up": 4}

    def test_crown_line_comes_first_in_order(self):
        self.crown_world()
        pack = self.run_once(budget=3)
        added = [line.split(" (")[0] for line in pack.report["added"]]
        self.assertEqual(added, ["Child Person", "Link Person", "Later Monarch"])  # connectors, then the monarch
        rels = {(r["from_id"], r["to_id"]) for r in self.rows("relationships.csv")}
        self.assertIn(("child-person", "link-person"), rels)
        self.assertIn(("link-person", "later-monarch"), rels)

    def test_crown_family_then_wider_tree(self):
        self.crown_world()
        pack = self.run_once(budget=50)
        people = {p["wikidata"] for p in self.rows("people.csv")}
        self.assertTrue({"Q30", "Q31", "Q32", "Q33", "Q4"} <= people)  # monarchs' spouses and children
        state = json.loads((self.dir / "import-state.json").read_text())
        self.assertTrue(state["crown_done"])
        self.assertIn("Q34", people)  # then filled in around the crown line
        rels = {(r["from_id"], r["to_id"], r["type"]) for r in self.rows("relationships.csv")}
        self.assertIn(("later-monarch", "royal-child", "parent"), rels)
        self.assertTrue(any(r[2] == "spouse" and "consort-person" in r for r in rels))
        self.assertEqual(len(people), len(self.rows("people.csv")))  # no duplicates

    def test_pack_json_and_state(self):
        self.run_once()
        meta = json.loads((self.dir / "pack.json").read_text())
        self.assertEqual(meta["title"], "Test")
        state = json.loads((self.dir / "import-state.json").read_text())
        self.assertIn("Q1", state["done"])


if __name__ == "__main__":
    unittest.main()
