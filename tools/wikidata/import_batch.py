"""Weekly Wikidata import: add the next batch of people to each pack.

    python3 tools/wikidata/import_batch.py [--batch 100] [--report path]

Rules
- New people are added with record_status = imported.
- Rows marked researched, needs_source or user_verified are never changed.
  Where Wikidata disagrees with them, a row is added to conflicts.csv instead.
- Each pack follows its seed person: down (descendants) and, where configured,
  up (ancestors). Spouses are added but their own families are not followed.
- Progress is kept in each pack's import-state.json, so every run continues
  where the last one stopped.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import unicodedata
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import model  # noqa: E402
import wd  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CONFIG = Path(__file__).parent / "config.json"
TODAY = date.today().isoformat()
PROTECTED = {"researched", "needs_source", "user_verified"}
# Placeholder records for people whose name is unknown ("NN" = nomen nescio).
PLACEHOLDER = re.compile(r"^(nn|n\.n\.|unnamed|unknown|anonymous|\?)\b", re.I)

PEOPLE_FIELDS = ["id", "name", "type", "birth_name", "sex", "birth", "birth_from", "birth_to", "death",
                 "death_from", "death_to", "birth_order", "birth_place", "death_place", "burial_place",
                 "died_young", "living", "public_figure", "house", "titles", "occupation", "aliases", "summary",
                 "notes", "uncertainty", "sources", "further_reading", "portrait", "portrait_licence", "wikidata",
                 "record_status", "checked_by", "checked_on"]
REL_FIELDS = ["from_id", "to_id", "type", "status", "legitimate", "start", "end", "end_reason", "note", "sources",
              "record_status", "checked_by", "checked_on"]
CONFLICT_FIELDS = ["person_id", "related_id", "field", "value_a", "source_a", "value_b", "source_b", "chosen",
                   "reason", "checked_by", "checked_on"]


def read(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def write(path: Path, fields: list[str], rows: list[dict]) -> None:
    for row in rows:  # keep any extra columns a person added by hand
        for key in row:
            if key not in fields:
                fields.append(key)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\r\n", extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def slug(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-") or "person"


def wd_url(qid: str) -> str:
    return f"https://www.wikidata.org/wiki/{qid}"


class Pack:
    def __init__(self, seed: dict):
        self.seed = seed
        self.dir = ROOT / "data" / "packs" / seed["pack"]
        self.dir.mkdir(parents=True, exist_ok=True)
        self.people = read(self.dir / "people.csv")
        self.rels = read(self.dir / "relationships.csv")
        self.conflicts = read(self.dir / "conflicts.csv")
        self.by_qid = {p["wikidata"]: p for p in self.people if p.get("wikidata")}
        self.ids = {p["id"] for p in self.people}
        self.rel_keys = {self._key(r) for r in self.rels}
        self.conflict_keys = {(c["person_id"], c["field"], c["value_b"]) for c in self.conflicts}
        state_path = self.dir / "import-state.json"
        self.state = json.loads(state_path.read_text()) if state_path.exists() else {"queue": [], "done": []}
        self.done = set(self.state["done"])
        self.report: dict[str, list[str]] = {"added": [], "conflicts": [], "checks": [], "living": [], "skipped": [], "notes": []}
        if not (self.dir / "pack.json").exists():
            (self.dir / "pack.json").write_text(json.dumps({
                "id": seed["pack"], "title": seed.get("title", seed["pack"]), "version": "1.0", "updated": TODAY,
                "builds_on": [], "coverage": seed.get("coverage", "Imported from Wikidata; not individually checked."),
            }, indent=2), encoding="utf-8")

    @staticmethod
    def _key(r: dict) -> tuple:
        a, b = r["from_id"], r["to_id"]
        return (r["type"], a, b) if "parent" in r["type"] else (r["type"], *sorted([a, b]))

    def start(self) -> None:
        if not self.state["queue"] and not self.state.get("started"):
            s = self.seed
            self.state["queue"] = [[s["qid"], s.get("up", 0), s.get("down", 0), "seed"]]
            self.state["started"] = True

    def take(self, n: int) -> list[list]:
        out = []
        while self.state["queue"] and len(out) < n:
            item = self.state["queue"].pop(0)
            if item[0] not in self.done and item[0] not in {i[0] for i in out}:
                out.append(item)
        return out

    def enqueue(self, qid: str, up: int, down: int, role: str) -> None:
        if qid in self.done or any(item[0] == qid for item in self.state["queue"]):
            return
        self.state["queue"].append([qid, up, down, role])

    def new_id(self, label: str, birth_from: str, qid: str) -> str:
        base = slug(label)
        for candidate in (base, f"{base}-{birth_from}" if birth_from else "", f"{base}-{qid.lower()}"):
            if candidate and candidate not in self.ids:
                self.ids.add(candidate)
                return candidate
        raise RuntimeError(f"Could not make an ID for {label}")

    def add_rel(self, row: dict) -> None:
        key = self._key(row)
        if key in self.rel_keys:
            return
        # A pack-curated link in the opposite direction or the same pair already covers it.
        self.rel_keys.add(key)
        self.rels.append({**{f: "" for f in REL_FIELDS}, **row, "sources": row.get("sources", ""),
                          "record_status": "imported", "checked_by": "Wikidata import", "checked_on": TODAY})

    def add_conflict(self, person: dict, field: str, ours: str, theirs: str, qid: str, related: str = "") -> None:
        key = (person["id"], field, theirs)
        if key in self.conflict_keys:
            return
        self.conflict_keys.add(key)
        self.conflicts.append({"person_id": person["id"], "related_id": related, "field": field, "value_a": ours,
                               "source_a": (person.get("sources", "").split("|") or [""])[0] or "this pack",
                               "value_b": theirs, "source_b": wd_url(qid), "chosen": "a",
                               "reason": "Kept the existing checked record; Wikidata value recorded for review.",
                               "checked_by": "Wikidata import", "checked_on": TODAY})
        self.report["conflicts"].append(f"{person['name']}: {field} — this pack has “{ours or 'nothing'}”, Wikidata has “{theirs}”")

    def save(self) -> None:
        self.state["done"] = sorted(self.done)
        (self.dir / "import-state.json").write_text(json.dumps(self.state, indent=1))
        write(self.dir / "people.csv", list(PEOPLE_FIELDS), self.people)
        write(self.dir / "relationships.csv", list(REL_FIELDS), self.rels)
        write(self.dir / "conflicts.csv", list(CONFLICT_FIELDS), self.conflicts)
        meta_path = self.dir / "pack.json"
        meta = json.loads(meta_path.read_text())
        meta["updated"] = TODAY
        meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")


def person_row(rec: dict, pid: str) -> dict:
    birth, bf, bt, bnote = model.describe_date(rec["birth"])
    death, df, dt, dnote = model.describe_date(rec["death"])
    died_young = ""
    if bf and dt:
        age = int(dt) - int(bf)
        died_young = "infant" if age < 2 else "child" if age < 12 else ""
    alive = model.living(rec)
    notes = " ".join(n for n in (f"Birth: {bnote}" if bnote else "", f"Death: {dnote}" if dnote else "") if n)
    return {
        "id": pid, "name": rec.get("label") or rec["qid"],
        "type": "monarch" if "monarch" in rec.get("occupations", []) else "",
        "sex": rec.get("sex", ""), "birth": birth, "birth_from": bf, "birth_to": bt,
        "death": death, "death_from": df, "death_to": dt,
        "birth_place": rec.get("birth_place", ""), "death_place": rec.get("death_place", ""),
        "burial_place": rec.get("burial_place", ""), "died_young": died_young, "living": alive,
        # Someone with an English Wikipedia article is treated as a public figure; review living ones.
        "public_figure": "yes" if alive == "yes" and rec.get("article") else "",
        "house": "|".join(rec.get("houses", [])[:2]), "titles": "|".join(rec.get("titles", [])[:6]),
        "occupation": "|".join(o for o in rec.get("occupations", [])[:4] if o != "monarch"),
        "aliases": "|".join(a for a in rec.get("aliases", [])[:6] if a != rec.get("label")),
        "summary": (rec.get("description") or "").capitalize(), "notes": "", "uncertainty": notes,
        "sources": wd_url(rec["qid"]), "further_reading": rec.get("article", ""), "wikidata": rec["qid"],
        "record_status": "imported", "checked_by": "Wikidata import", "checked_on": TODAY,
    }


def overlap(a: tuple[str, str], b: tuple[str, str]) -> bool:
    if not all(a) or not all(b):
        return True
    return int(a[0]) <= int(b[1]) + 1 and int(b[0]) <= int(a[1]) + 1


def parents_of(qids: list[str]) -> dict[str, list[str]]:
    """Father and mother QIDs for each person (entity API only; used to find how the crown connects)."""
    out: dict[str, list[str]] = {}
    for qid, entity in wd.entities(qids).items():
        claims = entity.get("claims", {})
        out[qid] = [q for prop in ("P22", "P25") for q in model._item_values(claims, prop)]
    return out


def plan_crown(pack: Pack) -> list[list]:
    """The crown line, in order: for each monarch, the ancestors that connect them to people
    already in the pack (or to an earlier monarch), then the monarch.

    Example: Henry VII is reached through Margaret Beaufort and the two John Beauforts back to
    John of Gaunt, and through Edmund Tudor back to Catherine of Valois.
    """
    crown = pack.seed["crown"]
    known = set(pack.by_qid)
    parents: dict[str, list[str]] = {}
    plan: list[list] = []
    # Look up every monarch's ancestors together, a generation at a time (50 people per request).
    frontier, seen = list(crown["targets"]), set(crown["targets"])
    for _ in range(crown.get("connect_up", 6)):
        need = [q for q in frontier if q not in known and q not in parents]
        if not need:
            break
        parents.update(parents_of(need))
        frontier = [p for q in need for p in parents.get(q, []) if p not in seen]
        seen.update(frontier)
    for target in crown["targets"]:
        links: list[str] = []
        memo: dict[str, bool] = {}

        def connects(q: str, depth: int = 0) -> bool:
            if q in known:
                return True
            if q in memo or depth > 12:
                return memo.get(q, False)
            memo[q] = False  # guards against loops in bad data
            ok = False
            for p in parents.get(q, []):
                ok = connects(p, depth + 1) or ok
            memo[q] = ok
            if ok and q != target:
                links.append(q)  # added after its own ancestors, so parents come first
            return ok

        if not connects(target):
            pack.report["notes"].append(f"Crown: could not connect {target} to the pack within "
                                         f"{crown.get('connect_up', 6)} generations; added without a parent link")
        for q in links:
            plan.append([q, 0, 0, "crown-link"])
            known.add(q)
        plan.append([target, 0, 0, "crown"])
        known.add(target)
    return plan


def process(pack: Pack, items: list[list], budget: int, added: int, deferred_to: list) -> int:
    """Add the new people among `items`, link them to relatives already in the pack and queue
    further relatives. People over the budget are put back at the front of `deferred_to`."""
    records = model.fetch([i[0] for i in items])
    plan = {i[0]: i for i in items}
    deferred = []
    # First pass: rows for new people, so links within the batch resolve.
    for item in items:  # keep the planned order (crown line oldest first)
        qid = item[0]
        rec = records.get(qid)
        if not rec or qid in pack.by_qid:
            continue
        if not rec.get("label") or PLACEHOLDER.match(rec["label"]):
            pack.report["skipped"].append(f"{rec.get('label') or qid} ({qid}): no name recorded")
            continue
        if added >= budget:
            deferred.append(plan[qid])  # over this week's limit: keep for next time
            continue
        row = person_row(rec, "")
        row["id"] = pack.new_id(row["name"], row["birth_from"], qid)
        # An alternative name already used by someone else would make search ambiguous.
        taken = {n.strip().lower() for p in pack.people for n in [p["name"], *p.get("aliases", "").split("|")] if n.strip()}
        row["aliases"] = "|".join(a for a in row["aliases"].split("|") if a and a.strip().lower() not in taken)
        pack.people.append(row)
        pack.by_qid[qid] = row
        added += 1
        label = " (crown line)" if plan[qid][3].startswith("crown") else ""
        pack.report["added"].append(f"{row['name']} ({row['birth'] or '?'} – {row['death'] or '?'}){label}")
        if row["living"] == "yes":
            pack.report["living"].append(f"{row['name']} — {'public figure' if row['public_figure'] else 'private: details hidden when shared'}")
    deferred_to[:0] = deferred
    later = {item[0] for item in deferred}
    family: list[list] = []
    # Second pass: compare, link and queue relatives.
    for qid, rec in records.items():
        if qid in later:
            continue
        _, up, down, role = plan[qid]
        if not role.startswith("crown"):
            # Crown people stay open so the wider tree still grows through them later.
            pack.done.add(qid)
        me = pack.by_qid.get(qid)
        if not me:
            continue
        if role == "crown":
            # A monarch's spouses and children come straight after the monarch.
            family += [[r["qid"], 0, 0, "crown-family"] for r in rec["relations"]
                       if r["kind"] in ("spouse", "child") and r["qid"] not in pack.by_qid]
        link(pack, me, rec, up, down, role)
    if family:
        seen = set()
        family = [f for f in family if not (f[0] in seen or seen.add(f[0]))]
        deferred_to[len(deferred):len(deferred)] = family
    return added


def run_crown(pack: Pack, budget: int) -> int:
    """Monarchs, the ancestors connecting them, their spouses and their children, before anyone else."""
    state = pack.state
    if "crown" not in pack.seed or state.get("crown_done"):
        return 0
    if "crown_queue" not in state:
        state["crown_queue"] = plan_crown(pack)
        state["crown_links"] = [i[0] for i in state["crown_queue"] if i[3] == "crown-link"]
    queue = state["crown_queue"]
    added = 0
    while queue and added < budget:
        items, ids = [], set()
        while queue and len(items) < 50:
            item = queue.pop(0)
            if item[0] not in ids:
                items.append(item)
                ids.add(item[0])
        added = process(pack, items, budget, added, queue)
    if not queue:
        state["crown_done"] = True
        # Then fill in around the crown first: siblings along the line, and the monarchs'
        # children's spouses. After that the wider tree continues as before.
        crown_people = [q for q in pack.seed["crown"]["targets"] if q in pack.by_qid]
        links = [q for q in state.get("crown_links", []) if q in pack.by_qid]
        front = [[q, 0, 1, "line"] for q in links + crown_people]
        pack.state["queue"] = front + [i for i in pack.state["queue"] if i[0] not in {f[0] for f in front}]
        pack.report["notes"].append("Crown line complete: the import now fills in around it, then continues the wider tree.")
    return added


def run_pack(pack: Pack, budget: int) -> int:
    pack.start()
    added = run_crown(pack, budget)
    rounds = 0
    # Each round looks at up to 50 people (one request); people already in the
    # pack cost a look but are not counted, so the number of rounds is capped too.
    while added < budget and pack.state["queue"] and rounds < max(4, budget // 8):
        rounds += 1
        items = pack.take(50)
        if not items:
            break
        added = process(pack, items, budget, added, pack.state["queue"])
    checks(pack)
    return added


def link(pack: Pack, me: dict, rec: dict, up: int, down: int, role: str) -> None:
    qid = rec["qid"]
    if me["record_status"] in PROTECTED:
        compare(pack, me, rec)
    for rel in rec["relations"]:
        other = pack.by_qid.get(rel["qid"])
        kind = rel["kind"]
        if kind in ("father", "mother"):
            sibling_down = 1 if role == "seed" and pack.seed.get("siblings") else 0
            if other and up > 0:
                pack.enqueue(rel["qid"], up - 1, sibling_down, "ancestor")  # keep going up
            if other and me["record_status"] in PROTECTED:
                pass  # handled by compare(): a checked person's parents are not changed
            elif other:
                pack.add_rel({"from_id": other["id"], "to_id": me["id"], "type": model.parent_type(rel),
                              "status": model.parent_status(rel), "legitimate": model.legitimacy(rel),
                              "note": rel["circumstance"].capitalize(), "sources": wd_url(qid)})
            elif up > 0:
                # Ancestors are followed up, not down — except the seed's parents, for siblings.
                pack.enqueue(rel["qid"], up - 1, sibling_down, "ancestor")
        elif kind == "child":
            if other and down > 0:
                pack.enqueue(rel["qid"], 0, down - 1, "line")  # keep going down through known people
            if other and other["record_status"] in PROTECTED:
                # Never give a checked person a parent automatically; record it for review.
                known = {r["from_id"] for r in pack.rels if r["to_id"] == other["id"] and "parent" in r["type"]}
                if me["id"] not in known:
                    pack.add_conflict(other, "parent", "not recorded", f"{me['name']} as parent", other["wikidata"], me["id"])
            elif other:
                pack.add_rel({"from_id": me["id"], "to_id": other["id"], "type": "parent",
                              "status": "secure", "sources": wd_url(qid)})
            elif down > 0:
                pack.enqueue(rel["qid"], 0, down - 1, "line")
        elif kind in ("spouse", "partner"):
            if other:
                pack.add_rel({"from_id": me["id"], "to_id": other["id"], "type": kind,
                              "status": "married" if kind == "spouse" else "",
                              "start": str(rel["start"] or ""), "end": str(rel["end"] or ""),
                              "end_reason": model.end_reason(rel["end_cause"]), "sources": wd_url(qid)})
            elif role in ("seed", "line") and pack.seed.get("spouses", True):
                pack.enqueue(rel["qid"], 0, 0, "spouse")


def compare(pack: Pack, me: dict, rec: dict) -> None:
    for kind in ("birth", "death"):
        text, lo, hi, _ = model.describe_date(rec[kind])
        if text and not overlap((me[f"{kind}_from"], me[f"{kind}_to"]), (lo, hi)):
            pack.add_conflict(me, kind, me[kind], text, rec["qid"])
    ours = {r["from_id"] for r in pack.rels if r["to_id"] == me["id"] and "parent" in r["type"]}
    for rel in rec["relations"]:
        if rel["kind"] in ("father", "mother"):
            other = pack.by_qid.get(rel["qid"])
            if other and other["id"] not in ours:
                pack.add_conflict(me, "parent", "not recorded", f"{other['name']} as {rel['kind']}", rec["qid"], other["id"])


def checks(pack: Pack) -> None:
    by_id = {p["id"]: p for p in pack.people}
    for r in pack.rels:
        if r["type"] != "parent" or r["record_status"] != "imported":
            continue
        parent, child = by_id.get(r["from_id"]), by_id.get(r["to_id"])
        if not parent or not child or not parent["birth_from"] or not child["birth_to"]:
            continue
        # Flag only what is impossible under every reading of approximate dates.
        gap = int(child["birth_to"]) - int(parent["birth_from"])
        if gap < 12:
            pack.report["checks"].append(f"{parent['name']} would have been under 12 at {child['name']}'s birth — check the dates or the link")
        if parent["death_to"] and child["birth_from"] and int(child["birth_from"]) > int(parent["death_to"]) + 1:
            pack.report["checks"].append(f"{child['name']} was born after {parent['name']}'s recorded death — check")


def report(packs: list[Pack]) -> str:
    lines = [f"## Wikidata import, {TODAY}", "",
             "New people are marked **imported** (unchecked). Nothing already researched or verified was changed.", ""]
    for pack in packs:
        r = pack.report
        lines += [f"### {pack.seed.get('title', pack.seed['pack'])}", "",
                  f"- **{len(r['added'])} people added**; {len(pack.state['queue'])} more waiting for later weeks.",
                  f"- **{len(r['conflicts'])} disagreements** with checked records (recorded in conflicts.csv).",
                  f"- **{len(r['checks'])} things to check** (impossible-looking dates).",
                  *[f"- {note}" for note in r.get("notes", [])], ""]
        for title, key, limit in (("Disagreements", "conflicts", 40), ("Things to check", "checks", 40),
                                  ("Possibly living people", "living", 40), ("Added", "added", 150),
                                  ("Skipped", "skipped", 40)):
            if r[key]:
                lines.append(f"<details><summary>{title} ({len(r[key])})</summary>\n")
                lines += [f"- {x}" for x in r[key][:limit]]
                if len(r[key]) > limit:
                    lines.append(f"- … and {len(r[key]) - limit} more")
                lines.append("\n</details>\n")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    config = json.loads(CONFIG.read_text())
    parser.add_argument("--batch", type=int, default=config.get("batch_size", 100))
    parser.add_argument("--report", default=str(Path(__file__).parent / "last-report.md"))
    parser.add_argument("--only", help="run a single pack")
    args = parser.parse_args()
    seeds = [s for s in config["seeds"] if not args.only or s["pack"] == args.only]
    packs = [Pack(s) for s in seeds]
    remaining = args.batch
    for index, pack in enumerate(packs):
        share = remaining // (len(packs) - index)
        print(f"{pack.seed['pack']}: up to {share} new people", flush=True)
        remaining -= run_pack(pack, share)
        pack.save()
    text = report(packs)
    Path(args.report).write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
