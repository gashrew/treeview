# Family Explorer data

`william-family.csv` is the canonical master dataset. `../client/public/data/william-family.csv` is its byte-identical app-served copy. Both use UTF-8 CSV with standard quoting and a trailing newline. The original 25-person seed remains in `seed-v1.csv`, the previous 41-person starter in `seed-v2-41.csv`, and the accepted 75-person file in `seed-v3-75.csv`, each preserved byte-identically. The original uploaded decomposition application and linked monarch project are unchanged.

Download links use `../client/public/data/william-family-excel.csv`. It contains the exact same **92 people** with one three-byte UTF-8 BOM prepended so Windows/Excel can identify the encoding. Importing repairs complete garbled encoding sequences with a notice, preserves valid text, and never overwrites the imported file.

## Current coverage

The master now contains **92 people, 141 recorded parent links and six explicitly sourced marriages**. William I's descendant report contains **71 unique recorded descendants across 12 generations below him**, including disputed Agatha as a flagged record rather than a confirmed child. With William in the first explorer column, the longest included path reaches the thirteenth generation column. The categories contain 15 `monarch` and 77 `relative` rows, following the selected English-monarch sequence rather than every royal title. There are 42 people with linked children, 49 with unknown child coverage, and Constance of Normandy alone retains the original qualified `none` status.

The third batch adds **17 people and 23 parent links** to backfill four less-developed branches. Twenty-two links belong to new records; the remaining link adds Stephen, Count of Blois and Chartres as King Stephen's father without replacing his existing Adela parent link. Adela and her husband have an explicit marriage relationship, and the count is a distinct identity from their royal son. The existing relationship-map renderer and original explorer are unchanged.

Start at **Adela of Normandy** to see King Stephen alongside his brothers Theobald II of Champagne, also Theobald IV of Blois, and Henry of Blois, Bishop of Winchester. Continue through **Stephen** to Eustace IV, William I and Marie I of Boulogne. Their mother, **Matilda of Boulogne**, is searchable and can be used as a new root. Other Blois and Boulogne children, spouses and descendants still remain outside coverage.

Start at **Geoffrey of Brittany** to reach **Arthur I of Brittany** and **Eleanor of Brittany, Fair Maid**; their mother **Constance, Duchess of Brittany** is now represented with an explicit marriage to Geoffrey. Arthur's disappearance in 1203 is not presented as a certain death day, murder method or identified personal killer.

Follow **Lionel of Antwerp → Philippa of Clarence, Countess of Ulster → Roger Mortimer, fourth Earl of March**. Elizabeth de Burgh, Countess of Ulster is Philippa's recorded mother, and Edmund Mortimer, third Earl of March is Roger's father and Philippa's explicitly recorded husband. Namesakes are kept separate, and the sources' conflicting marriage years and death dates remain qualified.

Start at **Edmund of Langley** to reach **Edward of Norwich, second Duke of York** and **Richard of Conisburgh, Earl of Cambridge**. Their mother **Isabella of Castile, Duchess of York** is included with an explicit marriage to Edmund. Richard's Langley parent link represents recorded/legal lineage, not a resolution of disputed biological paternity; no alternative father is asserted. Edward's traditional Norwich label is qualified in his notes because Oxford DNB cautions about its origin.

The principal path remains William I → Henry I → Empress Matilda → Henry II → John → Henry III → Edward I → Edward II → Edward III → John of Gaunt → Henry IV → Henry V → Henry VI. At Edward III, the Black Prince → Richard II fork remains. At Edward I, children by Eleanor of Castile and Margaret of France have their appropriate mothers, and Edmund of Woodstock → Joan of Kent → Richard II meets the Black Prince's route at the same Richard II identity. Reports count each descendant once at the shortest recorded generation.

This is selected coverage, not a complete genealogy or offspring census. Six sourced marriages do not imply other represented couples were unmarried. Empty child lists do not establish childlessness. Newly sourced descriptions of spouses or children outside the selected roster remain notes, not unresolved graph references.

## CSV fields

The original eleven fields retain their existing order, followed by the two optional extra fields already supported by the viewer:

```text
id,name,parent_ids,birth,death,type,aliases,notes,sources,children_status,uncertainty,spouse_ids,spouse_details
```

The required import interface is unchanged. `id` is a stable lowercase slug, with one row per person. `parent_ids` lists included parents separated by `|`; every reference resolves. Earlier parent IDs retain their original order with approved additions appended. Agatha's inherited links remain explicitly tentative in notes and uncertainty.

`birth` and `death` contain lifespan date text, never reigns. Existing dates and blank fields are preserved. Approximate dates, date ranges and material disagreements remain visible. New display overrides retain the researched original text in notes and save the supporting evidence. Unsupported exact-date precision is not promoted to a settled date.

`aliases` retains sourced, unambiguous names. Ambiguous new labels remain only in notes; older aliases are unchanged. `notes` preserves earlier text and appends coverage and relationship provenance. `sources` contains pipe-separated citation URLs, available in information cards and reports. Accepted new citations refer to saved opened evidence, not discovery-only navigation shells.

`children_status=recorded` means a linked child is included. `unknown` means this subset does not establish childlessness. `none` retains the inherited qualified absence of children. These statuses concern represented relationships, not verified lifetime totals.

`spouse_ids` contains explicitly sourced spouse IDs separated by `|`. `spouse_details` is a JSON object keyed by spouse ID; each value records `start`, `end`, `status`, `notes` and `sources`. Metadata is symmetric on both spouses and preserves uncertainty. Unsettled marriage dates may be blank with alternatives documented in notes. These extra fields round-trip through the generic CSV importer/exporter. Shared parenthood never manufactures marriage.

The separate **77-person Joan marriage example** stays unchanged: it uses the historical 75-person snapshot plus Thomas Holland and William Montagu, with Joan's three explicit marriages and the Montagu annulment. It is not the new 92-person master, and loading it is an explicit dataset switch, not a merge. See `marriage-example-README.md`.

## Saved evidence and preservation

The seed came from the supplied `William_I_family.json`, `original_nodes.json`, `Monarch_Chart_Qualifying_Offspring_Notes.md` and first two pages of `Monarch_Chart_A4_Qualifying_Offspring.pdf` in the linked earlier task. Its inherited URLs were not rechecked during these extensions. William's supplied family includes nine secure children plus disputed Agatha, excluding Gundred and the other categories excluded by that chart.

The first 16 additions were individually researched on 29 November 2026; `extension-v1.json` and `research/extension-v1/<person-id>.json` preserve that layer. The second batch's 34 accepted missing parents and selected siblings are defined in `extension-v2.json`, with individual evidence in `research/extension-v2/`. It added 26 parent links to existing people and 43 links on new records.

The third batch's 17 individually researched relatives are defined in `extension-v3.json`, with evidence in `research/extension-v3/<person-id>.json`. Its four-branch sourced summary is `research/extension-v3/accepted-summary.md`. All seventeen candidates were accepted. The manifest explicitly lists omitted assertions, date curation, six marriages and the one approved existing-person parent patch. Sources include Columbia University's Epistolae, Oxford DNB, Britannica, Dictionary of Irish Biography, Welsh Biography, Westminster Abbey and supporting reference works.

All prior IDs, names, lifespan dates, aliases, types and uncertainty fields remain exact. Earlier notes and citations remain prefixes. Existing parent links change only through approved sourced additions; child status is derived from included children. Historical coverage notes are retained with appended batch updates rather than silently rewritten. The accepted 75-person graph and no-marriage tests now use its immutable snapshot instead of assuming the expanding master will always remain 75 people.

## Continue family by family

`research-queue.csv` has one row per current person with included-child count, child-coverage status, priority and next action. `inherited_partial` concerns inherited coverage, `reviewed_partial` means included children were touched by sourced extension work, and `unresearched` means child coverage has not been established. These labels do not assess whether the person's identity was researched. No row claims a complete lifetime family. The prior queue remains byte-identical in `research-queue-v2.csv`.

Useful next starting points include Theobald's Champagne descendants, Marie's Boulogne daughters, Roger Mortimer's children, and Richard of Conisburgh's family. John of Gaunt, Henry IV, Thomas of Woodstock and Elizabeth of Rhuddlan also remain possible backfill directions. These are proposed priorities, not an automatically running collection. Check existing IDs, verify every proposed relationship, preserve the preceding snapshot, retain disagreements and merge one accepted family batch at a time.

`batches/extension-v2.json` remains the historical second-batch log; `batches/extension-v3.json` records the current additions, links, marriages, omissions, totals and provenance. Neither the queue nor the logs run research or change the viewer's required fields.

## Load or rebuild

In Preview, click **Load William’s family** or import the expanded CSV. A previously remembered dataset is not silently overwritten. Export your own edited dataset first if you want to retain it. The app-served CSV is updated here; this task does not publish the update to the previously published domain.

Rebuild the canonical, served, Excel-friendly, queue and batch-log files with:

```bash
python3 scripts/build-starter.py
```

The builder is deterministic and network-free. It verifies exact previous snapshots, preservation, explicit saved edge evidence, source URLs, unique IDs/names, resolved ancestry and marriage references, symmetric spouse metadata, no ancestry cycles, CSV round-trip and byte parity. It reports descendant generations and a SHA-256 hash. `scripts/accept-batch2.py` still reconstructs only the historical second-batch acceptance manifest from saved evidence and documented curation choices.

Rebuild the separate unchanged Joan example with `python3 scripts/build-marriage-example.py`; it now reads `seed-v3-75.csv` and verifies the live master is untouched. Real-data tests cover all four new explorer paths, maternal re-rooting, explicit marriages, Adela's husband in the accepted traditional map, unique nearest-generation reports, source evidence, current queue membership, BOM parity and deterministic rebuilds. No ongoing collection, application server or database has been enabled.
