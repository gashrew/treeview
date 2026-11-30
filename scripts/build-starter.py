#!/usr/bin/env python3
"""Rebuild the selected family CSV from the original seed and saved research.

No network, external project paths, new research, or ongoing automation is used.
The original 25-person seed remains unchanged in data/seed-v1.csv.
"""
import csv
import hashlib
import io
import json
import re
import sys
from collections import Counter, deque
from pathlib import Path
from urllib.parse import urlparse

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
from scripts.family_batches import apply_batch2, write_queue_and_log
from scripts.family_batch3 import OPTIONAL_FIELDS, apply_batch3, write_queue_and_log3

DATA = APP / "data"
FIELDS = ["id", "name", "parent_ids", "birth", "death", "type", "aliases",
          "notes", "sources", "children_status", "uncertainty"]
ARRAY_FIELDS = ["parent_ids", "aliases", "sources"]
SCALAR_FIELDS = [field for field in FIELDS if field not in ARRAY_FIELDS]


def parse_seed(path):
    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle, strict=True)
        assert reader.fieldnames == FIELDS, "Original seed schema changed"
        rows = list(reader)
    assert len(rows) == 25, "Original seed must remain 25 people"
    assert all(set(row) == set(FIELDS) and all(isinstance(value, str) for value in row.values())
               for row in rows), "Malformed original seed"
    return rows


def array_cell(values, record_id, field):
    assert isinstance(values, list), (record_id, field, "Expected list")
    assert all(isinstance(value, str) and value and value == value.strip()
               and "|" not in value for value in values), (record_id, field, "Invalid array value")
    assert len(values) == len(set(values)), (record_id, field, "Duplicate array value")
    return "|".join(values)


def build_v1():
    manifest = json.loads((DATA / "extension-v1.json").read_text(encoding="utf-8"))
    assert manifest["version"] == 1
    base = parse_seed(DATA / manifest["base_csv"])
    rows = [dict(row) for row in base]
    additions = []
    for expected in manifest["records"]:
        path = DATA / manifest["records_directory"] / (expected["id"] + ".json")
        record = json.loads(path.read_text(encoding="utf-8"))
        assert record.get("verified") is True, (expected["id"], "Unverified record cannot be added")
        assert record["id"] == expected["id"]
        assert record["parent_ids"] == [expected["parent_id"]], (record["id"], "Parent differs from selected link")
        assert record["type"] == expected["type"]
        assert record.get("mother_name"), (record["id"], "Document mother or qualify missing evidence")
        assert record.get("evidence"), (record["id"], "Missing saved evidence")
        assert record["sources"], (record["id"], "Missing source URLs")
        evidence_urls = {evidence["url"] for evidence in record["evidence"]}
        assert set(record["sources"]).issubset(evidence_urls), (record["id"], "Source lacks saved evidence")
        row = {}
        for field in SCALAR_FIELDS:
            assert isinstance(record[field], str), (record["id"], field, "Expected text")
            row[field] = record[field]
        for field in ARRAY_FIELDS:
            row[field] = array_cell(record[field], record["id"], field)
        row["children_status"] = "unknown"  # A leaf is missing coverage, not proof of childlessness.
        for field in ("birth", "death"):
            if field in expected:
                assert isinstance(expected[field], str) and expected[field]
                row["notes"] += " Source " + field + " text: " + row[field] + "."
                row[field] = expected[field]
        row["notes"] += (" Data extension v1, researched 29 November 2026: this is a selected record "
                         "for deeper explorer testing, not a complete list of descendants.")
        additions.append(row)
    assert len({row["id"] for row in additions}) == len(additions)
    assert not {row["id"] for row in base}.intersection(row["id"] for row in additions)
    rows.extend(additions)
    alias_counts = Counter(alias.casefold() for row in rows
                           for alias in row["aliases"].split("|") if alias)
    for row in additions:
        aliases = row["aliases"].split("|") if row["aliases"] else []
        shared = [alias for alias in aliases if alias_counts[alias.casefold()] > 1]
        if shared:
            row["aliases"] = "|".join(alias for alias in aliases if alias not in shared)
            row["notes"] += (" Source labels shared by several records (not used as unique aliases): "
                             + "; ".join(shared) + ".")
    new_children = {}
    for row in additions:
        for parent in row["parent_ids"].split("|"):
            new_children.setdefault(parent, []).append(row["name"])
    for row in rows[:len(base)]:
        if row["id"] in new_children:
            row["notes"] += (" Extension v1 adds these selected children: "
                             + "; ".join(new_children[row["id"]])
                             + ". Any preceding statement that these children are outside the starter subset "
                             "describes the original 25-person seed, not this expanded file. "
                             "Other children may remain outside the selected coverage.")
    included_parents = {parent for row in rows for parent in row["parent_ids"].split("|") if parent}
    for row in rows:
        if row["id"] in included_parents:
            row["children_status"] = "recorded"
    return rows, base, additions, manifest


def build():
    rows, base, additions, manifest = build_v1()
    validate(rows, base)
    rows, next_additions, next_manifest = apply_batch2(APP, rows, FIELDS)
    validate(rows, base)
    historical_rows = rows
    historical_manifest = next_manifest
    rows, third_additions, third_manifest = apply_batch3(APP, rows, FIELDS)
    return (rows, base, additions + next_additions + third_additions,
            third_manifest or next_manifest or manifest, historical_rows, historical_manifest)


def validate(rows, base):
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows), "Duplicate ID"
    assert len({row["name"] for row in rows}) == len(rows), "Duplicate display name"
    children = {person_id: [] for person_id in by_id}
    incoming = {person_id: 0 for person_id in by_id}
    fields = FIELDS + OPTIONAL_FIELDS if any("spouse_ids" in row for row in rows) else FIELDS
    for row in rows:
        assert set(row) == set(fields)
        assert re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", row["id"])
        assert row["type"] in ("monarch", "relative")
        assert row["children_status"] in ("unknown", "recorded", "none")
        for field in ARRAY_FIELDS:
            values = row[field].split("|") if row[field] else []
            assert array_cell(values, row["id"], field) == row[field]
        for parent in row["parent_ids"].split("|") if row["parent_ids"] else []:
            assert parent in by_id, (row["id"], "Parent outside dataset", parent)
            assert parent != row["id"], "Self-parent link"
            children[parent].append(row["id"])
            incoming[row["id"]] += 1
        for source in row["sources"].split("|") if row["sources"] else []:
            url = urlparse(source)
            assert url.scheme in ("http", "https") and url.netloc, (row["id"], "Invalid source URL")
        if "spouse_ids" in row:
            partners = row["spouse_ids"].split("|") if row["spouse_ids"] else []
            assert array_cell(partners, row["id"], "spouse_ids") == row["spouse_ids"]
            details = json.loads(row["spouse_details"]) if row["spouse_details"] else {}
            assert isinstance(details, dict) and set(details) == set(partners)
            for partner_id in partners:
                assert partner_id in by_id and partner_id != row["id"]
                partner = by_id[partner_id]
                assert row["id"] in partner["spouse_ids"].split("|")
                other_details = json.loads(partner["spouse_details"])
                assert other_details[row["id"]] == details[partner_id], "Asymmetric spouse evidence"
                assert details[partner_id]["status"] in ("married", "annulled", "uncertain")
                assert details[partner_id]["sources"]
                assert set(details[partner_id]["sources"]).issubset(row["sources"].split("|"))
    queue = deque(person_id for person_id, count in incoming.items() if count == 0)
    processed = 0
    while queue:
        parent = queue.popleft()
        processed += 1
        for child in children[parent]:
            incoming[child] -= 1
            if incoming[child] == 0:
                queue.append(child)
    assert processed == len(rows), "Ancestry cycle"
    for row in rows:
        assert (row["children_status"] == "recorded") == bool(children[row["id"]])
    for old in base:
        new = by_id[old["id"]]
        for field in FIELDS:
            if field == "children_status":
                assert new[field] == ("recorded" if children[old["id"]] else old[field])
            elif field == "notes":
                assert new[field].startswith(old[field]), (old["id"], "Original notes lost")
            elif field in ("parent_ids", "sources"):
                original_values = old[field].split("|") if old[field] else []
                current_values = new[field].split("|") if new[field] else []
                assert current_values[:len(original_values)] == original_values, (old["id"], "Original references lost", field)
            else:
                assert new[field] == old[field], (old["id"], "Original field changed", field)
    assert "Disputed identity/parentage" in by_id["agatha-of-normandy"]["uncertainty"]
    # Shortest recorded generations, matching the app's descendant report semantics.
    seen = {"william-i"}
    queue = deque([("william-i", 0)])
    generations = Counter()
    while queue:
        parent, depth = queue.popleft()
        for child in children[parent]:
            if child not in seen:
                seen.add(child)
                generations[depth + 1] += 1
                queue.append((child, depth + 1))
    return generations


def main():
    rows, base, additions, manifest, historical_rows, historical_manifest = build()
    generations = validate(rows, base)
    if manifest["version"] == 3:
        write_queue_and_log(APP, historical_rows, historical_manifest, "research-queue-v2.csv")
        write_queue_and_log3(APP, rows, manifest)
    else:
        write_queue_and_log(APP, rows, manifest if manifest["version"] == 2 else None)
    fields = FIELDS + OPTIONAL_FIELDS if manifest["version"] == 3 else FIELDS
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    content = stream.getvalue()
    reader = csv.DictReader(io.StringIO(content, newline=""), strict=True)
    assert reader.fieldnames == fields and list(reader) == rows, "CSV round-trip differs"
    encoded = content.encode("utf-8")
    assert encoded.endswith(b"\n")
    canonical = DATA / "william-family.csv"
    public = APP / "client/public/data/william-family.csv"
    for path in (canonical, public):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(encoded)
    assert canonical.read_bytes() == public.read_bytes()
    excel_download = APP / "client/public/data/william-family-excel.csv"
    excel_download.write_bytes(b"\xef\xbb\xbf" + encoded)
    assert excel_download.read_bytes()[3:] == canonical.read_bytes()
    print("VALIDATED: original seed preserved, sourced additions, unique IDs, resolved parents, no cycles, exact CSV round-trip and identical copies.")
    print(json.dumps({
        "people": len(rows), "original_people": len(base), "added_people": len(additions),
        "parent_links": sum(len(row["parent_ids"].split("|")) if row["parent_ids"] else 0 for row in rows),
        "documented_marriages": len(manifest.get("marriages", [])),
        "types": dict(Counter(row["type"] for row in rows)),
        "children_status": dict(Counter(row["children_status"] for row in rows)),
        "william_i_unique_descendants": sum(generations.values()),
        "max_descendant_generation": max(generations, default=0),
        "generation_counts": dict(sorted(generations.items())),
        "research_date": manifest["research_date"],
        "sha256": hashlib.sha256(encoded).hexdigest(),
        "canonical": str(canonical), "public": str(public),
        "excel_download": str(excel_download),
    }, indent=2))


if __name__ == "__main__":
    main()
