# Optional Joan of Kent marriage example

`william-family-marriage-example.csv` is a separate, optional historical example for the two-person relationship map. It contains 77 people: the previous 75-person master preserved exactly in `seed-v3-75.csv`, plus Thomas Holland and William Montagu. The current canonical master has 92 people and additional minor-character branches; this example intentionally retains its original 77 people and bytes rather than silently absorbing that new batch. Loading it explicitly switches the in-memory dataset; it is never merged into another CSV merely because a filename or ID looks familiar. **Load William’s family** returns to the expanded master.

Joan of Kent is Richard II's mother. The opened Institute of Historical Research account documents her first marriage to Thomas Holland in 1340, the William Montagu marriage during Holland's absence, and the 1361 marriage to the Black Prince. Nigel Saul's scholarly review specifies that the Montagu marriage, celebrated in winter 1340–41, was declared null and void in 1349 when the earlier Holland marriage was upheld. Both sources establish the Black Prince marriage that produced Richard II.[1] [2]

The map therefore distinguishes the annulled relationship from the other recorded marriages. Holland's death year is supported; Montagu's lifespan is left blank because these reviewed example pages do not establish it. No extra parent or child records are invented. In particular, Holland is not inserted as Richard II's father. Joan's other children remain outside this limited example, with the omission explained rather than presented as childlessness.

## Portable marriage metadata

The existing 11 canonical columns remain unchanged. Two optional extra columns carry the recorded marriages:

```text
spouse_ids,spouse_details
```

`spouse_ids` contains included person IDs separated by `|`. It is an explicit declaration, not inferred from a shared child. `spouse_details` is JSON keyed by a listed spouse ID. For example:

```json
{
  "william-montagu-earl-of-salisbury": {
    "start": "1340–1341",
    "end": "1349",
    "status": "annulled",
    "notes": "Declared null and void in 1349 when the earlier Holland marriage was upheld.",
    "sources": ["https://scholarworks.iu.edu/journals/index.php/tmr/article/view/24226"]
  }
}
```

The CSV writer quotes the JSON correctly; do not hand-remove its doubled quotes in a CSV editor. A declaration on one person is enough to establish a recorded pair. The supplied example records both directions, with the same details. Allowed statuses are `married`, `annulled` and `uncertain`. Dates are display text, not automatically calculated chronological facts. Invalid or unresolved metadata is disclosed by the map, and conflicting assertions should remain qualified.

The map still works with a parent-only CSV. Shared-parent groups are labelled as such rather than married. Relationship pathfinding uses recorded parent/child edges and explicit marriages; a shared-parent visual grouping is not treated as an invented one-step marriage.

## Load, preserve and rebuild

In Relationship map, use **Load Joan’s marriage example**, or import its Excel-friendly download. Export your edited CSV before loading another file. If browser remembrance is on, the selected example can be remembered like any other imported CSV; the canonical master on disk remains intact.

The app serves byte-identical copies under `client/public/data/`. `william-family-marriage-example-excel.csv` adds exactly one UTF-8 BOM for Windows/Excel. The sources and new record metadata are saved in `research/joan-marriage-example.json`.

Rebuild the example with:

```bash
python3 scripts/build-marriage-example.py
```

The builder is deterministic and network-free. It checks the exact historical snapshot hash, preserves every old canonical field, verifies source membership, and produces byte-identical example, served and BOM-bearing copies. It reads `seed-v3-75.csv` rather than the mutable current master, and asserts that rebuilding leaves the live master unchanged. The immutable base hash still guards against accidental changes to the example's historical source. No research automation, database or publication is enabled.

## References

[1]: https://archives.history.ac.uk/richardII/joan.html "Institute of Historical Research and Royal Holloway: Joan of Kent"
[2]: https://scholarworks.iu.edu/journals/index.php/tmr/article/view/24226 "Nigel Saul: Review of Anthony Goodman, Joan, the Fair Maid of Kent"
