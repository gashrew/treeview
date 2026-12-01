"""One-off: find the Wikidata ID for each person already in a pack.

Walks down from a person whose ID is known (William I), one generation per
query. Each person's candidates are only the Wikidata children or spouses of
someone already matched, compared by name and dates. Uncertain matches are
listed for review rather than written.

    python3 tools/wikidata/match_existing.py data/packs/william-i Q37594 william-i
"""
from __future__ import annotations

import csv
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import wd  # noqa: E402

pack = Path(sys.argv[1])
seed_qid, seed_id = sys.argv[2], sys.argv[3]

people = {r["id"]: r for r in csv.DictReader((pack / "people.csv").open(encoding="utf-8-sig"))}
rels = list(csv.DictReader((pack / "relationships.csv").open(encoding="utf-8-sig")))
children_of: dict[str, list[str]] = {}
spouses_of: dict[str, list[str]] = {}
for r in rels:
    if r["type"] == "parent":
        children_of.setdefault(r["from_id"], []).append(r["to_id"])
    elif r["type"] == "spouse":
        spouses_of.setdefault(r["from_id"], []).append(r["to_id"])
        spouses_of.setdefault(r["to_id"], []).append(r["from_id"])

STOP = {"of", "the", "de", "and", "king", "queen", "england", "duke", "duchess", "count", "countess",
        "earl", "prince", "princess", "lord", "lady", "i", "ii", "iii", "iv", "v", "vi", "1st", "2nd",
        "3rd", "4th", "holy", "roman", "empress", "emperor", "consort", "saint"}


def tokens(text: str) -> set[str]:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return {t for t in re.findall(r"[a-z0-9]+", text) if t not in STOP or t in {"ii", "iii", "iv", "v", "vi"}}


def years(row: dict, kind: str) -> tuple[int, int] | None:
    lo, hi = row.get(f"{kind}_from", ""), row.get(f"{kind}_to", "")
    if lo and hi:
        return int(lo), int(hi)
    return None


def score(person: dict, cand: dict) -> float:
    names = {person["name"], *filter(None, person.get("aliases", "").split("|")), person.get("birth_name", "")}
    ours = set().union(*(tokens(n) for n in names if n))
    theirs = set().union(*(tokens(n) for n in [cand["label"], *cand["aliases"]] if n))
    overlap = len(ours & theirs) / max(1, min(len(ours), len(theirs)))
    s = overlap
    for kind, value in (("birth", cand["birth"]), ("death", cand["death"])):
        span = years(person, kind)
        if span and value:
            s += 0.6 if span[0] - 2 <= value <= span[1] + 2 else -0.8
    return s


def year(binding: dict, key: str) -> int | None:
    value = binding.get(key, {}).get("value", "")
    m = re.match(r"^([+-]?\d{1,4})-", value)
    return int(m.group(1)) if m else None


def relatives(qids: list[str]) -> dict[str, dict[str, dict]]:
    """For each QID: its Wikidata children and spouses with labels, aliases and years."""
    values = " ".join(f"wd:{q}" for q in qids)
    query = f"""
SELECT ?p ?kind ?o ?label (GROUP_CONCAT(DISTINCT ?alias; separator="|") AS ?aliases) (MIN(?b) AS ?birth) (MIN(?d) AS ?death) WHERE {{
  VALUES ?p {{ {values} }}
  {{ ?p wdt:P40 ?o . BIND("child" AS ?kind) }}
  UNION {{ ?o wdt:P22 ?p . BIND("child" AS ?kind) }}
  UNION {{ ?o wdt:P25 ?p . BIND("child" AS ?kind) }}
  UNION {{ ?p wdt:P26 ?o . BIND("spouse" AS ?kind) }}
  UNION {{ ?o wdt:P26 ?p . BIND("spouse" AS ?kind) }}
  OPTIONAL {{ ?o rdfs:label ?label FILTER(lang(?label) = "en") }}
  OPTIONAL {{ ?o skos:altLabel ?alias FILTER(lang(?alias) = "en") }}
  OPTIONAL {{ ?o wdt:P569 ?b }}
  OPTIONAL {{ ?o wdt:P570 ?d }}
}} GROUP BY ?p ?kind ?o ?label"""
    out: dict[str, dict[str, dict]] = {}
    for b in wd.sparql(query):
        p, o = wd.qid(b["p"]["value"]), wd.qid(b["o"]["value"])
        entry = out.setdefault(p, {}).setdefault(o, {
            "qid": o, "label": b.get("label", {}).get("value", o), "kinds": set(),
            "aliases": [a for a in b.get("aliases", {}).get("value", "").split("|") if a],
            "birth": year(b, "birth"), "death": year(b, "death")})
        entry["kinds"].add(b["kind"]["value"])
    return out


matched: dict[str, str] = {seed_id: seed_qid}
review: list[str] = []
frontier = [seed_id]
generation = 0
while frontier:
    generation += 1
    print(f"Generation {generation}: looking up relatives of {len(frontier)} people", flush=True)
    found = relatives([matched[i] for i in frontier])
    next_frontier: list[str] = []
    for pid in frontier:
        cands = found.get(matched[pid], {})
        wanted = [(c, "child") for c in children_of.get(pid, [])] + [(s, "spouse") for s in spouses_of.get(pid, [])]
        for other, kind in wanted:
            if other in matched:
                continue
            options = sorted(((score(people[other], c), c) for c in cands.values() if kind in c["kinds"]
                              and c["qid"] not in matched.values()), key=lambda x: -x[0])
            if not options:
                review.append(f"{other}: no Wikidata {kind} of {pid} ({matched[pid]}) to match")
                continue
            best_score, best = options[0]
            runner = options[1][0] if len(options) > 1 else -9
            if best_score >= 1.0 and best_score - runner >= 0.4:
                matched[other] = best["qid"]
                next_frontier.append(other)
            else:
                shown = "; ".join(f"{c['label']} {c['qid']} ({c['birth']}–{c['death']}) score {s:.1f}" for s, c in options[:3])
                review.append(f"{other} ({people[other]['name']}, {people[other]['birth']} – {people[other]['death']}): unsure — {shown}")
    frontier = next_frontier

missing = [p for p in people if p not in matched]
result = {"matched": matched, "review": review, "unmatched": missing}
out = pack.parent.parent.parent / "tools" / "wikidata" / f"match-{pack.name}.json"
out.write_text(json.dumps(result, indent=1, ensure_ascii=False))
print(f"Matched {len(matched)} of {len(people)}; {len(review)} for review; written to {out}")
