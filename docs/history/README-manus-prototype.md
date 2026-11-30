# Family Explorer

A separate CSV-driven family decomposition prototype. This does not change the original uploaded decomposition-tree application or the linked monarch-chart project.

## Use the viewer

The app opens with William I and the included children. Click a person's name/arrow to display their children in the next generation column. Compact rows leave more of the family visible. The sliding window automatically fits one to six columns to the available width; the visible-columns menu also lets you choose explicitly. Back and forward move that window without discarding the selected family branch; breadcrumbs bring earlier people into view. Selecting a different person at an earlier generation replaces the later branch.

Each row has separate **information** and **descendant report** buttons. Information opens a detailed card without selecting a different branch or moving the generation window. The card is closed initially to leave more room, and can be hidden/reopened with its toolbar control. Search by a person's name, aliases or ID to start anywhere in the loaded family. The details card shows available dates, aliases, notes, sources, parents and siblings. Clicking a parent or child in the card starts a new branch from that person; clicking a sibling only inspects them. Siblings mean people sharing at least one recorded parent; the prototype does not classify full, half or step siblings.

## Colour categories

**Colour by** can use the recognised `type` field or any non-empty extra CSV column. Choose **None** for neutral rows. The category legend lets you change each colour; category meanings come from your CSV rather than an assumed universal scheme. Monarchs retain gold in the starter type palette. A blue outline marks the selected branch regardless of category colour, while uncertainty remains a separate icon/dashed-parentage marker. Colour choices are view settings for the current session; CSV exports preserve category data, not these display preferences.

## Descendant reports

Open the report button on any person, or **Descendant report** in their card, to view children, grandchildren and all further recorded descendants of that person. The default scope is the entire loaded CSV, with optional generation limits. Each unique descendant is listed once, grouped by their nearest generation from the starting person, even if they can be reached through more than one recorded lineage. Recorded parents, dates, uncertainty, notes and sources remain available. Spouses, siblings and ancestors are not included unless they are independently recorded descendants. Missing descendant records are not proof of childlessness; disputed parentage is included as supplied rather than adjudicated.

**Back to explorer** and browser Back preserve the selected branch, loaded CSV and display settings. **Explore** on a report person deliberately starts a new branch. Reports use the in-memory local CSV; report URLs are not self-contained shared datasets. On a full page reload, an imported CSV is restored only if **Remember this dataset** was selected; otherwise re-import it from the explorer. Reports do not upload data, collect new records or verify genealogy.

## Two-person relationship map

Open **Relationship map** and select any two people from the loaded CSV. Search names, aliases or IDs, then create a map. A shortest recorded connection is highlighted across the full available relationship graph, without a fixed generation-depth limit. A missing route means no connection is recorded in this file, not that the people are unrelated. The route distinguishes parent/child steps from explicitly recorded marriage, including an annulled marriage.

The separate view uses traditional generation rows with earlier ancestors above and later descendants below. Choose the connecting route, nearby family context, or all connected records. Recorded couples and shared-parent groups are placed together where ancestry constraints allow it; pedigree collapse keeps one identity per person. Zoom, fit, drag the background or use the scrollbars to navigate. Earlier/later arrows move through generation rows; map-history Back/Forward revisits comparisons. Clicking a person inspects their details and allows either comparison endpoint to be replaced. Back to explorer preserves its CSV and selected branch. Map controls are a first iteration, not a claim to show every possible relationship interpretation.

The selected lineage is aligned across generations. Children with the same recorded parent set use a single traditional sibling bar, with separate drops to each child; unrelated families do not share that bar. Blue follows only the selected connection, not every sibling. Repeated date-qualification labels are omitted from parent lines; the qualifications remain on cards and in the record details. New comparisons start with readable connection cards, not a tiny fit of every surrounding sibling. All people in the selected scope remain on the scrollable canvas. **Fit overview** shows the entire scope; **Create map** returns to the readable connection framing. Close the details panel to reclaim chart space in either regular or full-screen mode.

The **Read the highlighted connection** strip names each pair and explicitly says **is a recorded parent of**, **is a recorded child of**, or the supplied marriage status. Click a step to emphasize that exact line and inspect the relevant parent/partner; click a person to emphasize their own immediate relationships, or **Show all lines** to return to the whole chart. Parent arrows point to the child, and crossing lines do not establish junctions. The generic CSV has no required mother/father role, so the UI does not guess gender. Person details list recorded children as well as parents. The expanded starter now includes Stephen, Count of Blois and Chartres as a distinct person, Adela's explicitly sourced husband and King Stephen's recorded father. The Count and his royal son are not the same identity. For other notes-only relationships, **No linked spouse record** still differs from no marriage: open **Read the supplied family notes** for context.

Use **Full screen**, next to **Fit overview**, to expand the chart while retaining zoom, generation navigation, comparison history and person inspection. **Exit full screen** or **Esc** restores the regular layout without reloading the CSV or resetting the comparison and zoom. The browser's native full-screen view is used where allowed; if embedded Preview permissions prevent it, the chart fills the available Preview pane and displays a notice. Use **Fit overview** if you want to see the entire selected scope in the larger area. The information panel uses space only while a person is selected; close it to reclaim that space.

Parent links alone do not establish marriage. The previous 75-person snapshot contains no structured marriages; the 92-person starter adds six explicitly sourced marriages, not inferred ones. For your own CSV, optional extra column `spouse_ids` lists explicit spouse IDs separated by `|`. Optional `spouse_details` is a JSON object keyed by spouse ID. Each value may contain `start`, `end`, `status` (`married`, `annulled` or `uncertain`), `notes`, and a `sources` array. These fields round-trip as ordinary extra metadata; missing IDs and malformed details appear as map notices, not invented people.

**Load Joan’s marriage example** explicitly loads a separate historical 77-person CSV: the unchanged previous 75 records plus Thomas Holland and William Montagu. It records Joan of Kent's three marriage relationships, distinguishes the Montagu annulment in 1349, and retains the Black Prince as Richard II's father. It does not include the new third-batch branches and does not modify the canonical 92-person file. Export your own edits before switching datasets; browser remembrance applies to the loaded example only if you enabled it. The example does not include all children from Joan's earlier marriage. **Load William’s family** returns to the expanded master.

## Import and export CSV

Use **Import CSV**, select or drop a CSV/TSV, then map the person-name column, optional unique-ID column, and parent-reference columns. A parent can be identified by ID or an unambiguous name or alias. IDs are strongly recommended when names repeat. Multiple references in one cell are separated with `|`. Blank parent cells are allowed for roots or unknown ancestry. At least one parent-reference column must be mapped; unrelated flat CSVs cannot establish a genealogy.

IDs must not contain `|` or `;`, because those characters separate parent references. If a source ID contains them, map another unique-ID column or omit the ID mapping so the viewer generates row IDs.

The importer prefers UTF-8, reads BOM-declared UTF-16, and falls back to Windows-1252 for non-UTF-8 legacy files. It accepts quoted multiline text, escaped quotes, CRLF, and comma, semicolon or tab delimiters. Duplicate IDs, ambiguous parent names, circular ancestry, malformed quoting and inconsistent row widths block import without replacing the current dataset. A parent outside the file is retained as an unresolved reference with a notice.

Complete garbled sequences such as `â€™`, `â€“` and `JosÃ©` are repaired on loading to `’`, `–` and `José`, including in the preview and remembered datasets. Valid accented and non-Latin names are retained; incomplete or unrecoverable text is not guessed. A data notice explains when repairs were made. Your original file is not overwritten: use **Export CSV** to save the repaired data. Exports and starter downloads include a UTF-8 encoding marker to help Windows/Excel display punctuation correctly. Other legacy encodings are not automatically identified; convert those files to UTF-8 before importing.

Known metadata headers such as birth, death, aliases, notes, sources and uncertainty are recognised automatically; other columns are preserved as detail fields. **Export CSV** creates a canonical reusable file, including mapped relationships and extra fields. The original imported file is not overwritten.

The canonical starter is `data/william-family.csv`, with an identical web copy under `client/public/data/`. See `data/README.md` for schema, historical scope and provenance. It now includes **92 people, 141 parent links and six explicitly sourced marriages**: the original 25 people, the first 16-person extension down to Henry VI, the second batch of 34 missing parents and siblings, and a third batch of 17 partners and descendants in less-developed branches. William I's report lists 71 unique recorded descendants across 12 generations below him, including disputed Agatha as flagged. The exact earlier 25, 41 and 75-person files remain in `data/seed-v1.csv`, `data/seed-v2-41.csv` and `data/seed-v3-75.csv`. This is not a complete genealogy. Disputed and approximate information is preserved.

Click **Load William’s family** in Preview to fetch the expanded starter if the app still shows your previously loaded or remembered file. Your saved dataset is not silently replaced on opening the app. Try Adela → Stephen → Marie of Boulogne, Geoffrey of Brittany → Arthur I, Lionel of Antwerp → Philippa of Clarence → Roger Mortimer, or Edmund of Langley → Edward of Norwich/Richard of Conisburgh. Their newly included mothers and partners are searchable roots. Arthur's disappearance and Richard's recorded/legal lineage retain their uncertainties. The earlier John of Gaunt, Black Prince and Edmund of Woodstock routes remain available, with Richard II counted once in reports. This update is saved for Preview, not newly published.

`children_status=unknown` means no conclusion about childlessness. `none` means the source reports no children, with qualifications retained in notes. `recorded` means children are linked in this dataset. Displayed counts are recorded children, not verified lifetime totals.

## Privacy and persistence

CSV files are parsed in the browser and are not uploaded to an application server. Optional **Remember this dataset in this browser** stores a canonical CSV and filename together in browser storage. Storage failures do not prevent use; CSV downloads remain the portable backup. Data is not synchronised between devices.

No ongoing research, scheduled collection, server or database is enabled. Future gathering can be added after the prototype is approved, with stable IDs, source evidence and a defined collection scope.

The project-local `data/research-queue.csv` tracks recorded child coverage and next research actions, not a certification of complete family groups. `data/batches/extension-v2.json` preserves the second-batch log and `data/batches/extension-v3.json` records the new backfill. The prior queue is preserved in `data/research-queue-v2.csv`. Future batches should reuse existing IDs, verify each proposed relationship, preserve a snapshot, and retain uncertainty before merging into the portable master CSV.

## Development

Use the pinned package manager in `package.json`.

```bash
pnpm dev:static
pnpm check
pnpm test
pnpm build:static
```

Frontend: `client/src/pages/Home.tsx`; UI components: `client/src/components/family/`; pure CSV, validation and relationship code: `client/src/lib/family/data.ts`; generation-window state: `client/src/lib/family/useExplorer.ts`; focused tests: `server/family.test.ts`. Static output is `dist/public`. The unused backend files are part of the starter; this prototype does not enable backend services.
