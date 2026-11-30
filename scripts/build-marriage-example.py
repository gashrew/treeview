#!/usr/bin/env python3
"""Build an optional marriage example from saved evidence; never modify the master."""
import csv
import hashlib
import io
import json
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
DATA = APP / "data"
PUBLIC = APP / "client" / "public" / "data"
HEADERS = ["id", "name", "parent_ids", "birth", "death", "type", "aliases", "notes", "sources", "children_status", "uncertainty"]
BASE_SHA256 = "de88060c973e8d93761a55a2cc2169f46a4c616b1d4ec4f912505f8dc8a2dc46"


def main():
    master_before = (DATA / "william-family.csv").read_bytes()
    original = (DATA / "seed-v3-75.csv").read_bytes()
    assert hashlib.sha256(original).hexdigest() == BASE_SHA256, "The example's historical 75-person base was changed."
    reader = csv.DictReader(io.StringIO(original.decode("utf-8")))
    assert reader.fieldnames == HEADERS
    rows = list(reader)
    assert len(rows) == 75
    existing = {row["id"]: dict(row) for row in rows}
    evidence = json.loads((DATA / "research" / "joan-marriage-example.json").read_text(encoding="utf-8"))
    opened_sources = {source["url"] for source in evidence["evidence"] if source["support"].strip()}
    for person in evidence["new_people"]:
        assert person["id"] not in existing
        assert set(person["sources"]).issubset(opened_sources)
        row = {field: "" for field in HEADERS}
        for field in ["id", "name", "birth", "death", "type", "notes", "uncertainty"]:
            row[field] = person[field]
        row["aliases"] = "|".join(person["aliases"])
        row["sources"] = "|".join(person["sources"])
        row["children_status"] = "unknown"
        rows.append(row)
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows)
    spouses = {person_id: [] for person_id in by_id}
    details = {person_id: {} for person_id in by_id}
    for marriage in evidence["marriages"]:
        a, b = marriage["a"], marriage["b"]
        assert a in by_id and b in by_id and a != b
        assert marriage["status"] in ("married", "annulled", "uncertain")
        assert marriage["sources"] and set(marriage["sources"]).issubset(opened_sources)
        value = {key: marriage[key] for key in ("start", "end", "status", "notes", "sources")}
        for person_id, partner_id in ((a, b), (b, a)):
            assert partner_id not in spouses[person_id]
            spouses[person_id].append(partner_id)
            details[person_id][partner_id] = value
    for row in rows:
        for parent_id in row["parent_ids"].split("|"):
            assert not parent_id or parent_id in by_id
        if row["id"] in existing:
            assert {field: row[field] for field in HEADERS} == existing[row["id"]]
        row["spouse_ids"] = "|".join(spouses[row["id"]])
        row["spouse_details"] = json.dumps(details[row["id"]], ensure_ascii=False, separators=(",", ":")) if details[row["id"]] else ""
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=HEADERS + ["spouse_ids", "spouse_details"], lineterminator="\r\n")
    writer.writeheader()
    writer.writerows(rows)
    payload = output.getvalue().encode("utf-8")
    name = "william-family-marriage-example.csv"
    (DATA / name).write_bytes(payload)
    (PUBLIC / name).write_bytes(payload)
    (PUBLIC / "william-family-marriage-example-excel.csv").write_bytes(b"\xef\xbb\xbf" + payload)
    assert (DATA / "william-family.csv").read_bytes() == master_before
    print(json.dumps({"people": len(rows), "added_people": len(evidence["new_people"]), "documented_marriages": len(evidence["marriages"]), "canonical_master_unchanged": True, "example": str(DATA / name), "sha256": hashlib.sha256(payload).hexdigest()}, indent=2))


if __name__ == "__main__":
    main()
