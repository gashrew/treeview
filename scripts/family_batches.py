"""Apply saved, accepted family research without network calls or automation."""
import csv
import hashlib
import io
import json
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse

BASE_41_SHA256 = "e58f9e639deec04d0a2b38d2e94955cc4b5d4069e45d2b9b56a14357325bdb6c"


def csv_bytes(rows, fields):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode("utf-8")


def values(cell):
    return cell.split("|") if cell else []


def append_sources(row, urls):
    row["sources"] = "|".join(dict.fromkeys(values(row["sources"]) + list(urls)))


def verify_url(url):
    parsed = urlparse(url)
    assert parsed.scheme in ("https", "http") and parsed.netloc, ("Invalid evidence URL", url)


def apply_batch2(app, original_rows, fields):
    data = app / "data"
    manifest_path = data / "extension-v2.json"
    if not manifest_path.exists():
        return original_rows, [], None
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["version"] == 2
    assert manifest["base_csv"] == "seed-v2-41.csv"
    assert manifest["records_directory"] == "research/extension-v2"
    snapshot = (data / manifest["base_csv"]).read_bytes()
    assert hashlib.sha256(snapshot).hexdigest() == BASE_41_SHA256, "41-person snapshot was changed"
    assert csv_bytes(original_rows, fields) == snapshot, "Earlier deterministic batch differs from snapshot"
    rows = [dict(row) for row in original_rows]
    before = {row["id"]: dict(row) for row in rows}
    assert len(before) == 41
    record_ids = [record["id"] for record in manifest["records"]]
    assert len(set(record_ids)) == len(record_ids)
    assert not set(record_ids).intersection(before)
    all_ids = set(before) | set(record_ids)
    research = {}
    additions = []
    for expected in manifest["records"]:
        path = data / manifest["records_directory"] / (expected["id"] + ".json")
        record = json.loads(path.read_text(encoding="utf-8"))
        assert record["verified"] is True, (expected["id"], "Not accepted as verified")
        assert record["id"] == expected["id"]
        assert record["type"] == expected["type"] == "relative"
        assert record["parent_ids"] == expected["parent_ids"]
        assert len(set(record["parent_ids"])) == len(record["parent_ids"])
        assert set(record["parent_ids"]).issubset(all_ids), (record["id"], "Unresolved new parent")
        evidence_urls = {entry["url"] for entry in record["evidence"]}
        assert evidence_urls and record["sources"]
        assert set(record["sources"]).issubset(evidence_urls)
        for entry in record["evidence"]:
            verify_url(entry["url"])
            assert entry["title"] and entry["support"], (record["id"], "Empty evidence")
        for parent_id in record["parent_ids"]:
            links = [link for link in record["parent_links"]
                     if link["parent_id"] == parent_id and link["verified"] is True]
            assert links, (record["id"], parent_id, "Missing parent evidence")
            assert all(link["url"] in evidence_urls and link["support"] for link in links)
        row = {}
        for field in fields:
            item = record[field]
            if field in ("parent_ids", "aliases", "sources"):
                assert isinstance(item, list)
                assert all(isinstance(value, str) and value and value == value.strip()
                           and "|" not in value for value in item)
                assert len(set(item)) == len(item)
                row[field] = "|".join(item)
            else:
                assert isinstance(item, str), (record["id"], field)
                row[field] = item
        assert row["name"] and record["coverage_note"]
        if "sources" in expected:
            assert expected["sources"] and set(expected["sources"]).issubset(evidence_urls)
            row["sources"] = "|".join(dict.fromkeys(expected["sources"]))
        for field, display in expected.get("display_overrides", {}).items():
            assert field in ("name", "birth", "death") and isinstance(display, str)
            if row[field] != display:
                row["notes"] += " Researched original " + field + " text: " + row[field] + "."
                row[field] = display
        if expected.get("curation_note"):
            row["notes"] += " " + expected["curation_note"]
        row["notes"] += (" Extension v2, researched " + manifest["research_date"] + ": "
                         + record["coverage_note"]
                         + " Included children remain selected coverage, not a complete offspring census.")
        row["children_status"] = "unknown"
        research[row["id"]] = record
        additions.append(row)
    rows.extend(additions)
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows)
    assert len({row["name"].casefold() for row in rows}) == len(rows), "Duplicate display name"

    # Earlier aliases remain untouched; only new aliases that would become ambiguous are excluded.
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
    patched = set()
    for patch in manifest["existing_parent_links"]:
        child_id, parent_id = patch["child_id"], patch["parent_id"]
        assert child_id in before and parent_id in research
        assert patch["research_id"] == parent_id
        assert (child_id, parent_id) not in patched
        patched.add((child_id, parent_id))
        record = research[parent_id]
        evidence_urls = {entry["url"] for entry in record["evidence"]}
        matches = [link for link in record["child_links"]
                   if link["child_id"] == child_id and link["verified"] is True
                   and link["url"] == patch["url"] and link["support"]]
        assert matches and patch["url"] in evidence_urls, (child_id, parent_id, "Missing child evidence")
        child = by_id[child_id]
        parents = values(child["parent_ids"])
        assert parent_id not in parents
        child["parent_ids"] = "|".join(parents + [parent_id])
        allowed_parents[child_id].append(parent_id)
        append_sources(child, [patch["url"]])
        child["notes"] += (" Extension v2 adds the sourced parent record " + by_id[parent_id]["name"]
                           + ". Earlier notes about this parent being outside the dataset refer to the "
                           "previous selected CSV, not this expanded version.")

    # Give already included parents additive notes about newly represented sibling branches.
    new_children = defaultdict(list)
    for child in additions:
        for parent_id in values(child["parent_ids"]):
            if parent_id in before:
                new_children[parent_id].append(child["name"])
                urls = [link["url"] for link in research[child["id"]]["parent_links"]
                        if link["parent_id"] == parent_id and link["verified"] is True]
                append_sources(by_id[parent_id], urls)
    for parent_id, child_names in new_children.items():
        by_id[parent_id]["notes"] += (" Extension v2 adds these selected children: "
                                      + "; ".join(child_names)
                                      + ". Other children and further descendants may still be outside coverage.")
    included_parents = {parent for row in rows for parent in values(row["parent_ids"])}
    for row in rows:
        if row["id"] in included_parents:
            row["children_status"] = "recorded"

    # Identity/date/uncertainty fields must be exact; structural additions must be explicitly authorized.
    for person_id, old in before.items():
        new = by_id[person_id]
        for field in fields:
            if field == "notes":
                assert new[field].startswith(old[field]), (person_id, "Earlier notes lost")
            elif field == "sources":
                old_values = values(old[field])
                assert values(new[field])[:len(old_values)] == old_values, (person_id, "Earlier citations changed")
            elif field == "parent_ids":
                assert values(new[field]) == values(old[field]) + allowed_parents[person_id]
            elif field == "children_status":
                assert new[field] == ("recorded" if person_id in included_parents else old[field])
            else:
                assert new[field] == old[field], (person_id, "Earlier field changed", field)
    return rows, additions, manifest


def write_queue_and_log(app, rows, manifest, queue_filename="research-queue.csv"):
    if manifest is None:
        return
    data = app / "data"
    by_id = {row["id"]: row for row in rows}
    children = defaultdict(list)
    for row in rows:
        for parent in values(row["parent_ids"]):
            children[parent].append(row["id"])
    new_ids = {record["id"] for record in manifest["records"]}
    reviewed_parents = {link["parent_id"] for link in manifest["existing_parent_links"]}
    reviewed_parents.update(parent for record in manifest["records"] for parent in record["parent_ids"])
    priority_ids = {"john-of-gaunt", "henry-iv", "edmund-of-langley", "thomas-of-woodstock",
                    "elizabeth-of-rhuddlan", "adela-of-normandy"}
    queue_rows = []
    for row in rows:
        person_id = row["id"]
        if person_id in reviewed_parents:
            status = "reviewed_partial"
        elif children[person_id] or row["children_status"] == "none":
            status = "inherited_partial"
        else:
            status = "unresearched"
        queue_rows.append({
            "person_id": person_id, "name": row["name"],
            "children_in_dataset": str(len(children[person_id])), "research_status": status,
            "priority": "1" if person_id in priority_ids else "3",
            "next_action": ("Research documented children and each child's other parent; do not infer "
                            "childlessness from the current leaf. Check existing IDs before adding records."),
            "last_batch": "extension-v2" if person_id in new_ids or person_id in reviewed_parents else "inherited",
        })
    queue_fields = ["person_id", "name", "children_in_dataset", "research_status", "priority", "next_action", "last_batch"]
    (data / queue_filename).write_bytes(csv_bytes(queue_rows, queue_fields))
    log = {
        "batch": "extension-v2", "research_date": manifest["research_date"],
        "base_people": 41, "new_people": len(new_ids), "total_people": len(rows),
        "parent_links_added_to_existing_people": len(manifest["existing_parent_links"]),
        "new_record_parent_links": sum(len(record["parent_ids"]) for record in manifest["records"]),
        "total_parent_links": sum(len(values(row["parent_ids"])) for row in rows),
        "added_ids": [record["id"] for record in manifest["records"]],
        "changed_existing_parent_ids": sorted({link["child_id"] for link in manifest["existing_parent_links"]}),
        "omitted_candidates": manifest.get("omitted_candidates", []),
        "scope": manifest["scope"],
        "queue_status_meaning": "Coverage of included children, not certification of complete lifetime offspring. No automatic collection runs.",
        "provenance_manifest": "data/extension-v2.json",
        "research_directory": "data/research/extension-v2",
    }
    path = data / "batches/extension-v2.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(log, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
