"""Apply a saved, selected minor-branch batch; never infer marriage from parents."""
import csv
import hashlib
import json
from collections import defaultdict

from .family_batches import append_sources, csv_bytes, values, verify_url

BASE_75_SHA256 = "de88060c973e8d93761a55a2cc2169f46a4c616b1d4ec4f912505f8dc8a2dc46"
OPTIONAL_FIELDS = ["spouse_ids", "spouse_details"]


def _support(record, url, field, target_key, target_id):
    evidence = {item["url"]: item for item in record["evidence"]}
    assert url in evidence and evidence[url]["title"].strip() and evidence[url]["support"].strip()
    matches = [link for link in record[field]
               if link[target_key] == target_id and link["verified"] is True
               and link["url"] == url and link["support"].strip()]
    assert matches, (record["id"], target_id, field, "Missing explicit saved relationship evidence")
    return matches


def apply_batch3(app, original_rows, core_fields):
    data = app / "data"
    path = data / "extension-v3.json"
    if not path.exists():
        return original_rows, [], None
    manifest = json.loads(path.read_text(encoding="utf-8"))
    assert manifest["version"] == 3 and manifest["base_csv"] == "seed-v3-75.csv"
    assert manifest["records_directory"] == "research/extension-v3"
    snapshot = (data / manifest["base_csv"]).read_bytes()
    assert hashlib.sha256(snapshot).hexdigest() == BASE_75_SHA256, "75-person snapshot was changed"
    assert csv_bytes(original_rows, core_fields) == snapshot, "Earlier layers differ from exact snapshot"
    before = {row["id"]: dict(row) for row in original_rows}
    assert len(before) == 75
    rows = [dict(row, spouse_ids="", spouse_details="") for row in original_rows]
    accepted_ids = [item["id"] for item in manifest["records"]]
    assert len(set(accepted_ids)) == len(accepted_ids) and not set(accepted_ids).intersection(before)
    all_ids = set(before) | set(accepted_ids)
    research, additions = {}, []
    for expected in manifest["records"]:
        record = json.loads((data / manifest["records_directory"] / (expected["id"] + ".json")).read_text(encoding="utf-8"))
        assert record["verified"] is True and record["id"] == expected["id"]
        assert record["type"] == expected["type"] == "relative"
        evidence = {item["url"]: item for item in record["evidence"]}
        assert evidence and record["sources"] and expected["sources"]
        for url, item in evidence.items():
            verify_url(url)
            assert item["title"].strip() and item["support"].strip()
        assert set(record["sources"]).issubset(evidence)
        assert set(expected["sources"]).issubset(evidence)
        assert set(expected["parent_ids"]).issubset(record["parent_ids"])
        assert set(expected["parent_ids"]).issubset(all_ids)
        assert len(set(expected["parent_ids"])) == len(expected["parent_ids"])
        for parent_id in expected["parent_ids"]:
            links = [link for link in record["parent_links"]
                     if link["parent_id"] == parent_id and link["verified"] is True]
            assert links, (record["id"], parent_id, "Unsupported new parent")
            for link in links:
                _support(record, link["url"], "parent_links", "parent_id", parent_id)
        row = {}
        for field in core_fields:
            item = record[field]
            if field in ("parent_ids", "aliases", "sources"):
                assert isinstance(item, list) and len(set(item)) == len(item)
                assert all(isinstance(value, str) and value and value == value.strip() and "|" not in value for value in item)
                row[field] = "|".join(item)
            else:
                assert isinstance(item, str), (record["id"], field, "Expected text")
                row[field] = item
        row["parent_ids"] = "|".join(expected["parent_ids"])
        row["sources"] = "|".join(dict.fromkeys(expected["sources"]))
        for field, value in expected.get("display_overrides", {}).items():
            assert field in ("name", "birth", "death") and isinstance(value, str)
            if row[field] != value:
                row["notes"] += " Researched original " + field + " text: " + row[field] + "."
                row[field] = value
        assert record["coverage_note"].strip()
        row["notes"] += (" Extension v3, researched " + manifest["research_date"] + ": "
                         + record["coverage_note"] + " This remains selected coverage, not a complete offspring census.")
        if expected.get("curation_note"):
            row["notes"] += " " + expected["curation_note"]
        row.update(children_status="unknown", spouse_ids="", spouse_details="")
        research[row["id"]] = record
        additions.append(row)
    rows.extend(additions)
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows) and len({row["name"].casefold() for row in rows}) == len(rows)

    owners = defaultdict(set)
    for row in rows:
        for label in [row["name"], *values(row["aliases"])]:
            owners[label.casefold()].add(row["id"])
    for row in additions:
        removed = [alias for alias in values(row["aliases"]) if len(owners[alias.casefold()]) > 1]
        if removed:
            row["aliases"] = "|".join(alias for alias in values(row["aliases"]) if alias not in removed)
            row["notes"] += " Ambiguous source labels retained only in notes: " + "; ".join(removed) + "."

    allowed_parents = defaultdict(list)
    for patch in manifest["existing_parent_links"]:
        child_id, parent_id = patch["child_id"], patch["parent_id"]
        assert child_id in before and parent_id in research
        assert patch["research_id"] == parent_id
        _support(research[parent_id], patch["url"], "child_links", "child_id", child_id)
        child = by_id[child_id]
        assert parent_id not in values(child["parent_ids"])
        child["parent_ids"] = "|".join(values(child["parent_ids"]) + [parent_id])
        allowed_parents[child_id].append(parent_id)
        append_sources(child, [patch["url"]])
        child["notes"] += (" Extension v3 adds the sourced parent record " + by_id[parent_id]["name"]
                           + ". Earlier notes about missing parent records describe the previous selected dataset.")

    new_children = defaultdict(list)
    for child in additions:
        for parent_id in values(child["parent_ids"]):
            if parent_id in before:
                new_children[parent_id].append(child["name"])
                append_sources(by_id[parent_id], [link["url"] for link in research[child["id"]]["parent_links"]
                                                if link["parent_id"] == parent_id and link["verified"] is True])
    for parent_id, names in new_children.items():
        by_id[parent_id]["notes"] += (" Extension v3 adds these selected children: " + "; ".join(names)
                                     + ". Other children and later descendants may still remain outside coverage.")

    spouses, details, pairs = defaultdict(list), defaultdict(dict), set()
    for marriage in manifest["marriages"]:
        a, b = marriage["a"], marriage["b"]
        assert a in by_id and b in by_id and a != b and a < b
        assert (a, b) not in pairs, "Duplicate explicit marriage pair"
        pairs.add((a, b))
        record = research[marriage["research_id"]]
        assert record["id"] in (a, b)
        other = b if record["id"] == a else a
        matches = _support(record, marriage["url"], "spouse_links", "spouse_id", other)
        assert marriage["status"] in ("married", "annulled", "uncertain")
        assert any(link["status"] == marriage["status"] for link in matches)
        metadata = {key: marriage[key] for key in ("start", "end", "status", "notes")}
        assert all(isinstance(value, str) for value in metadata.values())
        metadata["sources"] = [marriage["url"]]
        for person_id, partner_id in ((a, b), (b, a)):
            spouses[person_id].append(partner_id)
            details[person_id][partner_id] = metadata
            append_sources(by_id[person_id], metadata["sources"])
            if person_id in before:
                by_id[person_id]["notes"] += (" Extension v3 records the explicitly sourced marriage to "
                                             + by_id[partner_id]["name"] + ". " + marriage["notes"])
    included_parents = {parent for row in rows for parent in values(row["parent_ids"])}
    for row in rows:
        row["spouse_ids"] = "|".join(sorted(spouses[row["id"]]))
        row["spouse_details"] = json.dumps(details[row["id"]], ensure_ascii=False, sort_keys=True, separators=(",", ":")) if details[row["id"]] else ""
        if row["id"] in included_parents:
            row["children_status"] = "recorded"
    for person_id, old in before.items():
        current = by_id[person_id]
        for field in core_fields:
            if field == "notes":
                assert current[field].startswith(old[field]), (person_id, "Earlier notes lost")
            elif field == "sources":
                assert values(current[field])[:len(values(old[field]))] == values(old[field])
            elif field == "parent_ids":
                assert values(current[field]) == values(old[field]) + allowed_parents[person_id]
            elif field == "children_status":
                assert current[field] == ("recorded" if person_id in included_parents else old[field])
            else:
                assert current[field] == old[field], (person_id, "Earlier field changed", field)
    return rows, additions, manifest


def write_queue_and_log3(app, rows, manifest):
    data = app / "data"
    with (data / "research-queue-v2.csv").open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        queue_fields = reader.fieldnames
        previous = {row["person_id"]: row for row in reader}
    children = defaultdict(list)
    for row in rows:
        for parent in values(row["parent_ids"]):
            children[parent].append(row["id"])
    added = {record["id"] for record in manifest["records"]}
    reviewed = {parent for record in manifest["records"] for parent in record["parent_ids"]}
    reviewed.update(patch["parent_id"] for patch in manifest["existing_parent_links"])
    queue = []
    priorities = {"thomas-of-woodstock", "elizabeth-of-rhuddlan", "john-of-gaunt", "henry-iv",
                  "theobald-ii-of-champagne", "marie-i-of-boulogne", "roger-mortimer-4th-earl-of-march", "richard-of-conisburgh"}
    for row in rows:
        person_id = row["id"]
        item = dict(previous.get(person_id, {
            "person_id": person_id, "research_status": "unresearched", "priority": "3",
            "next_action": "Research documented children and their other parent; do not infer childlessness from a leaf. Check existing IDs first.",
            "last_batch": "extension-v3",
        }))
        item.update(name=row["name"], children_in_dataset=str(len(children[person_id])))
        if person_id in reviewed:
            item["research_status"] = "reviewed_partial"
        if person_id in added or person_id in reviewed:
            item["last_batch"] = "extension-v3"
        if person_id in priorities:
            item["priority"] = "1"
        elif person_id in reviewed:
            item["priority"] = "3"
        queue.append(item)
    (data / "research-queue.csv").write_bytes(csv_bytes(queue, queue_fields))
    log = {
        "batch": "extension-v3", "research_date": manifest["research_date"],
        "base_people": 75, "new_people": len(added), "total_people": len(rows),
        "parent_links_added_to_existing_people": len(manifest["existing_parent_links"]),
        "new_record_parent_links": sum(len(record["parent_ids"]) for record in manifest["records"]),
        "total_parent_links": sum(len(values(row["parent_ids"])) for row in rows),
        "documented_marriages": len(manifest["marriages"]),
        "added_ids": [record["id"] for record in manifest["records"]],
        "changed_existing_parent_ids": sorted({patch["child_id"] for patch in manifest["existing_parent_links"]}),
        "omitted_candidates": manifest.get("omitted_candidates", []),
        "omitted_assertions": manifest.get("omitted_assertions", []), "scope": manifest["scope"],
        "queue_status_meaning": "Coverage of included children, not certification of complete lifetime offspring. No automatic collection runs.",
        "provenance_manifest": "data/extension-v3.json", "research_directory": "data/research/extension-v3",
    }
    (data / "batches/extension-v3.json").write_text(json.dumps(log, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
