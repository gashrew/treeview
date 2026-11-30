# Two-person relationship map — first version

Add a separate traditional-style relationship map alongside the existing decomposition explorer and descendant reports. Keep the original uploaded application and the 75-person canonical starter unchanged. The user's latest request authorizes a first working iteration rather than a final genealogy product.

## Behavior

Choose any two people from the currently loaded CSV with searchable selectors, including names, aliases and IDs. Find a shortest recorded connection across the entire loaded dataset without a fixed generation-depth limit. Highlight that route, retain its typed parent/child or documented marriage steps, and explain when no connection is recorded. Do not claim that a missing route means the people are unrelated.

Show generation rows with ancestors above and descendants below. Provide connection-only, nearby family context and all-connected-records scopes. Partner groups are placed together where ancestry constraints allow it; explicit marriages and annulled marriages have distinct labels. Sharing a recorded child does not establish marriage: such grouping is labelled shared parenthood. Keep one identity per person, including pedigree-collapse cases. A bounded context limit must be disclosed with a hidden-record count, and must never silently truncate the actual connecting route.

Provide pan by dragging, scrollbars, zoom controls, fit, earlier/later generation movement and map-history Back/Forward. Clicking a person opens their dates, notes, sources, recorded parents and marriages and allows either comparison endpoint to be replaced. Returning to the explorer preserves its loaded CSV, selected branch and display settings. Switching to another CSV resets incompatible map selections.

## Marriage data and Joan example

The existing parent-reference schema cannot establish marriages. Recognize optional extra CSV fields `spouse_ids` and `spouse_details` without changing the canonical parser or the 11 required starter fields. Spouse IDs are explicit relationship declarations; unresolved IDs and malformed details produce map notices rather than invented people. `spouse_details` is JSON keyed by spouse ID, with optional start, end, status, notes and sources. Status distinguishes married, annulled and uncertain relationships. These fields already round-trip as CSV extra metadata.

Produce a separately loadable, sourced Joan-of-Kent example CSV derived from the preserved 75-person master. Add only Thomas Holland and William Montagu, with explicit marriage metadata on Joan and the Black Prince as appropriate. Preserve the source's annulment and date qualifications. This is not a replacement master batch or automatic research. Provide a clear load-example action and preserve browser-only operation. Never use filename alone to attach historical marriages to an unrelated imported CSV.

Joan of Kent, not an assumed Joan of Woodstock identity, is the sourced mother of Richard II. The Institute of Historical Research Richard II project and Nigel Saul's scholarly review document the Thomas Holland marriage, the Montagu marriage declared void in 1349, and the 1361 Black Prince marriage.

## Structure and design

`client/src/lib/family/relationships.ts` owns explicit spouse extraction, graph pathfinding, context selection and deterministic generational layout. `client/src/components/family/RelationshipMap.tsx` and its CSS own selectors, history, SVG connections, accessible person cards, map controls and detail inspection. Home retains dataset ownership and mounts the map in an additional route while remaining mounted itself. The route manifest is updated. Focused tests cover graph semantics and the sourced example.

Reuse the existing Family Explorer's restrained blue, gold monarch accents, typography and rounded cards, but use a vertically layered family-chart canvas instead of decomposition columns. Selected endpoints and the highlighted route remain distinct from category color and uncertainty. Do not add decorative portraits or generated historical likenesses.

`data/research/joan-marriage-example.json` retains the new source evidence. `scripts/build-marriage-example.py` deterministically derives the example and its Excel-friendly download; canonical master and snapshot hashes stay unchanged. No backend, database, recurring collection or publication is added.

## Correction after user feedback — 29 November 2026

The individual curved parent-edge display was rejected as a mess. Replace the rendered adjacent-generation parent curves with traditional shared family connectors: one junction for an actual recorded parent set, one sibling bar, and separate child drops. Do not merge unrelated families. Align the selected connection’s generation blocks so the main lineage is readable instead of stretching diagonally through the surrounding siblings. Keep all selected-scope people and graph assertions, but initially frame the connection at a readable scale; the existing Fit control still shows the whole selected scope. Remove repeated date-qualification labels from parent lines (qualifications remain on cards and in details). Preserve CSV semantics: shared parenthood is not marriage, and missing spouses are not invented. No new display-control layer is required.
