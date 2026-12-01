# KinWindow data format (draft 2)

## How data is held

- The **app** (e.g. on Netlify) is only a reader. It contains no family data.
- **Packs** live on your own devices or cloud storage and are opened in the app. They are read in the browser and never uploaded.
- A pack is either a **folder of CSV files** or a **single Excel workbook** with one sheet per file (`people`, `relationships`, `conflicts`, `periods`). The workbook is the safer choice for editing in Excel (see "Editing in Excel").

```
packs/william-i/
  pack.json           what the pack is (in a workbook: a sheet called "pack")
  people.csv          one row per person                      required
  relationships.csv   parent links, marriages, partners, siblings   required
  conflicts.csv       recorded source disagreements           optional
  periods.csv         "their times" context text              optional
```

Several packs can be open at once. IDs are global, so packs join up where families meet. Multiple values in one cell are separated by `|`. CSV files are UTF-8.

---

## people.csv

| Column | Meaning |
|---|---|
| `id` | Permanent unique ID, lower-case with hyphens. Add a birth year for common names (`john-dickens-1785`). Never reused or changed once shared. |
| `name` | Display name. |
| `type` | Optional free category, e.g. `monarch` (shown with a crown). |
| `birth_name` | Name at birth if different (`Catherine Hogarth`). |
| `sex` | `M`, `F` or blank. |
| `birth`, `death` | Date as displayed, any wording (`c. 1053`, `1366 or 1367`). |
| `birth_from`, `birth_to`, `death_from`, `death_to` | Earliest and latest possible **year**, for sorting, timelines and age. Blank = unknown. |
| `birth_order` | Position among the same parents' children (1, 2, 3…), for when dates are too vague to sort. Optional. |
| `birth_place`, `death_place`, `burial_place` | Plain place names. |
| `died_young` | `infant` (under 2), `child` (under 12) or blank. The app can hide these. |
| `living` | `yes`, `no` or `unknown`. If blank, anyone born within the last 100 years with no death date is treated as possibly living. |
| `public_figure` | `yes` if their life is a matter of public record through a public role. |
| `house` | Family or dynasty by birth, for colouring. |
| `titles` | Titles held. Kept separate from aliases because titles are shared. |
| `occupation` | For non-titled people (`novelist`, `naval pay clerk`). |
| `aliases` | Other names unique to this person, used by search. |
| `summary` | One or two sentences for the top of the card. |
| `notes` | Longer biographical or research notes. |
| `uncertainty` | Plain statement of what is uncertain or disputed about this person (identity, dates). Blank if nothing material. |
| `sources` | Evidence for the record. |
| `further_reading` | Reading suggestions, separate from evidence. |
| `portrait`, `portrait_licence` | Image link and its licence (e.g. Wikimedia Commons, `CC BY-SA 4.0`). |
| `wikidata` | Wikidata ID (`Q129247`) if known, so future imports can match people safely. |
| `record_status` | See below. |
| `checked_by`, `checked_on` | Who last checked the record, and when. |

## relationships.csv

| Column | Meaning |
|---|---|
| `from_id`, `to_id` | Parent → child for parent types. Either order for the others (each pair appears once). |
| `type` | `parent`, `adoptive_parent`, `step_parent`, `spouse`, `partner` (unmarried relationship), `sibling` (only when the shared parents are not in the data). |
| `status` | Parent types: `secure`, `probable`, `disputed`, `legal` (recorded/legal parent; biological parentage questioned). Spouse/partner: `married`, `annulled`, `betrothed`, `uncertain`. Sibling: `full`, `half`, `unknown`. |
| `legitimate` | Parent types only: `yes`, `no` or blank (unknown). |
| `start`, `end` | Years, blank if unknown or sources disagree. |
| `end_reason` | Spouse/partner: `death`, `divorce`, `annulment`, `separation` or blank. |
| `note` | What is uncertain about this link. |
| `sources` | Evidence for this link. |
| `record_status`, `checked_by`, `checked_on` | As for people. |

## conflicts.csv (optional)

One row per disagreement between sources, so conflicts are visible rather than buried in prose.

| Column | Meaning |
|---|---|
| `person_id` | Whose record. For a relationship, also fill `related_id`. |
| `related_id` | Other person, if the conflict is about a relationship. |
| `field` | What is disputed (`birth`, `death`, `parent`, `marriage start`…). |
| `value_a`, `source_a`, `value_b`, `source_b` | The competing values and where each comes from. Add `value_c`/`source_c` if needed. |
| `chosen` | Which value the record uses (`a`, `b`, or blank if unresolved). |
| `reason` | Why. |
| `checked_by`, `checked_on` | Who decided. |

## periods.csv (optional)

Context text written once per period and shown on the card of anyone alive during it.

| Column | Meaning |
|---|---|
| `id`, `title` | e.g. `anarchy`, `The Anarchy`. |
| `from_year`, `to_year` | Span of the period. |
| `region` | e.g. `England`. Optional. |
| `summary` | A paragraph of context. |
| `further_reading`, `sources` | As for people. |

## record_status

| Value | Meaning |
|---|---|
| `user_verified` | You researched and confirmed it. Never overwritten by imports. |
| `researched` | Checked against cited sources in a research batch. |
| `imported` | Bulk import (e.g. Wikidata), not individually checked. Shown as unverified. |
| `needs_source` | Believed correct but no source yet. Shown with a "needs source" marker. |

## Rules

- **Your own research:** edit the row, set `record_status = user_verified`, fill `checked_by`/`checked_on`, add your source.
- **Same person in two packs:** the record with the stronger status wins (`user_verified` > `researched` > `needs_source` > `imported`). Differences are added to the conflicts list.
- **References to other packs:** a relationship can name an ID defined in another pack. If that pack isn't open, the person is shown as "in another pack", not as an error.
- **Calendar:** years use the modern count (year starting 1 January). Before 1752, English sources often started the year on 25 March. Where a date has been adjusted (e.g. 1 February 1351 → 1352), say so in `uncertainty`.
- **Sharing:** the app's "Prepare for sharing" step lists, then removes, the dates, places, notes and portraits of anyone living who is not a public figure, keeping their name and relationships. It writes a separate copy; the original pack is never changed.

## Editing in Excel

- Excel converts date-like text after 1900 into its own date format, which can damage records. Workbook packs avoid this if those columns are formatted as Text.
- When saving a CSV, choose **CSV UTF-8**, or accented names will be garbled.
- The app checks every pack on opening and reports anything malformed rather than guessing.

## pack.json

```json
{
  "id": "william-i",
  "title": "Descendants of William I (selected)",
  "version": "2.0",
  "updated": "2026-11-30",
  "builds_on": [],
  "coverage": "Selected lines and siblings; not a complete genealogy."
}
```
