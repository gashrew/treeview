#!/usr/bin/env python3
"""Record the accepted, individually researched batch; never fetch new data."""
import json
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
DATA = APP / "data"
LABELS = {
    "matilda-of-scotland": "Matilda of Scotland",
    "geoffrey-v-of-anjou": "Geoffrey V of Anjou",
    "eleanor-of-aquitaine": "Eleanor of Aquitaine",
    "isabella-of-angouleme": "Isabella of Angoulême",
    "eleanor-of-provence": "Eleanor of Provence",
    "eleanor-of-castile": "Eleanor of Castile",
    "margaret-of-france": "Margaret of France",
    "isabella-of-france": "Isabella of France",
    "philippa-of-hainault": "Philippa of Hainault",
    "joan-of-kent": "Joan of Kent",
    "blanche-of-lancaster": "Blanche of Lancaster",
    "mary-de-bohun": "Mary de Bohun",
    "catherine-of-valois": "Catherine of Valois",
    "joan-of-england-queen-of-scots": "Joan of England, Queen of Scots",
    "isabella-of-england-empress": "Isabella of England, Empress",
    "margaret-of-england-queen-of-scots": "Margaret of England, Queen of Scots",
    "beatrice-of-england-duchess-of-brittany": "Beatrice of England, Countess of Richmond",
    "katherine-of-england": "Katherine of England",
    "eleanor-of-england-countess-of-bar": "Eleanor of England, Countess of Bar",
    "margaret-of-england-duchess-of-brabant": "Margaret of England, Duchess of Brabant",
    "mary-of-woodstock": "Mary of Woodstock",
    "elizabeth-of-rhuddlan": "Elizabeth of Rhuddlan",
    "alphonso-earl-of-chester": "Alphonso, Earl of Chester",
    "thomas-of-brotherton": "Thomas of Brotherton",
    "edmund-of-woodstock": "Edmund of Woodstock",
    "eleanor-of-england-1306": "Eleanor of England (1306)",
    "eleanor-of-woodstock": "Eleanor of Woodstock",
    "joan-of-the-tower": "Joan of the Tower",
    "isabella-of-england-countess-of-bedford": "Isabella of England, Countess of Bedford",
    "joan-of-england-1335": "Joan of England (1335)",
    "edmund-of-langley": "Edmund of Langley",
    "mary-of-england-duchess-of-brittany": "Mary of England, Duchess of Brittany",
    "margaret-of-england-countess-of-pembroke": "Margaret of England, Countess of Pembroke",
    "thomas-of-woodstock": "Thomas of Woodstock",
}
# Display-only curation; the raw researched fields/evidence remain saved unchanged.
DATES = {
    "blanche-of-lancaster": {"birth": "1340–1347", "death": "1368"},
    "mary-de-bohun": {"birth": "c. 1369", "death": "June 1394"},
    "mary-of-woodstock": {"birth": "March 1278"},
    "philippa-of-hainault": {"death": "August 1369"},
    "margaret-of-england-countess-of-pembroke": {"death": "after Oct 1361"},
    "thomas-of-woodstock": {"death": "probably Sept 1397"},
    "mary-of-england-duchess-of-brittany": {"death": "1361 or 1362"},
}
CURATION = {
    "blanche-of-lancaster": "Display dates retain the Oxford DNB birth-year range and only the death year established in the saved evidence; the exact raw death day was not supported by the reviewed excerpts.",
    "mary-de-bohun": "The display retains only the approximate birth year and death month established in the saved evidence, rather than unsupported exact-date precision.",
    "mary-of-england-duchess-of-brittany": "The display preserves the death-year disagreement between the institutional account and secondary references instead of selecting one as settled.",
}


def main():
    plan = json.loads((DATA / "extension-v2-plan.json").read_text(encoding="utf-8"))
    accepted, omitted, research = [], [], {}
    for proposed in plan["records"]:
        path = DATA / plan["records_directory"] / (proposed["id"] + ".json")
        if not path.exists():
            omitted.append({"id": proposed["id"], "reason": "No completed research record"})
            continue
        record = json.loads(path.read_text(encoding="utf-8"))
        assert record["id"] == proposed["id"]
        if record.get("verified") is not True:
            omitted.append({"id": proposed["id"], "reason": record.get("uncertainty", "Not verified")})
            continue
        assert record["parent_ids"] == proposed["expected_parent_ids"]
        research[record["id"]] = record
        # Do not present discovery-only or inaccessible navigation pages as read source evidence.
        excluded = {entry["url"] for entry in record["evidence"]
                    if "navigation shell" in entry["support"].lower()
                    or "access/navigation shell" in entry["support"].lower()
                    or "corroborating discovery metadata" in entry["support"].lower()}
        source_urls = [url for url in record["sources"] if url not in excluded]
        assert source_urls, (record["id"], "No opened citation remains")
        overrides = {"name": LABELS[record["id"]], **DATES.get(record["id"], {})}
        accepted.append({
            "id": record["id"], "type": "relative", "parent_ids": record["parent_ids"],
            "sources": source_urls, "display_overrides": overrides,
            "curation_note": CURATION.get(record["id"], ""),
        })
    # If a parent candidate is absent, defer its dependent candidates rather than add unresolved IDs.
    import csv
    import io
    existing = {row["id"] for row in csv.DictReader(io.StringIO((DATA / plan["base_csv"]).read_text(encoding="utf-8")))}
    while True:
        available = existing | {record["id"] for record in accepted}
        invalid = [record for record in accepted if not set(record["parent_ids"]).issubset(available)]
        if not invalid:
            break
        invalid_ids = {record["id"] for record in invalid}
        omitted.extend({"id": record["id"], "reason": "A proposed parent candidate is not accepted"} for record in invalid)
        accepted = [record for record in accepted if record["id"] not in invalid_ids]
    patches = []
    accepted_ids = {record["id"] for record in accepted}
    proposals = {record["id"]: record for record in plan["records"]}
    for record_id in [record["id"] for record in accepted]:
        record = research[record_id]
        for child_id in proposals[record_id]["existing_child_ids"]:
            links = [link for link in record["child_links"]
                     if link["child_id"] == child_id and link["verified"] is True]
            assert links, (record_id, child_id, "Expected existing link not verified")
            assert child_id in existing
            patches.append({"child_id": child_id, "parent_id": record_id,
                            "research_id": record_id, "url": links[0]["url"]})
    manifest = {
        "version": 2, "research_date": plan["research_date"],
        "base_csv": plan["base_csv"], "records_directory": plan["records_directory"],
        "scope": "Missing parents and selected siblings around existing families, with individually sourced parent links. This remains selected coverage, not a complete offspring census.",
        "records": accepted, "existing_parent_links": patches, "omitted_candidates": omitted,
    }
    output = DATA / "extension-v2.json"
    output.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("Accepted:", len(accepted), "new people;", len(patches), "parent links added to existing people;", len(omitted), "deferred candidates")
    print("Saved:", output)


if __name__ == "__main__":
    main()
