# Changes made in converting to the pack format

Source: KinWindow `william-family.csv` (92 people). The original file is kept unchanged in `packs/william-i/archive/`.

## Applies to every record

- **summary** and **uncertainty** were rewritten by hand in plain English, using only facts already in the research records. The original research wording is in the archive.
- **notes** are the original research notes with pipeline/process sentences removed ("Extension v2 adds…", "supplied candidate IDs", etc.). They are background research notes, not polished prose.
- **birth_from/to, death_from/to** are year ranges derived from the date text; `c. 1080` is treated as 1078–1082.
- **sex** was added (needed later for relationship wording).
- **checked_by** records which research batch the record came from; existing records are `researched`.
- **Parent links** are all `secure` except Agatha (both parents `disputed`) and Richard of Conisburgh's father (`legal`).
- Six existing marriages kept as `researched`; **15 marriages added** between recorded co-parents, marked `needs_source`. A year is given only where an existing sourced record already states it.

## Draft 2 additions

- New people columns added (birth_name, birth_order, places, living, public_figure, occupation, portrait…). They are blank except `living`, set to `no` for everyone (all died centuries ago).
- `legitimate = yes` on 24 parent links, only where the child's own record explicitly calls them legitimate (William I's children, William Clito, William Adelin, Edmund of Langley). All other links are blank (unknown), not assumed.
- `end_reason = death` on the four marriages whose end year is the spouse's death.
- `conflicts.csv` created with headings only. The date disagreements are still described in each person's `uncertainty` text; moving them into conflicts rows is a later job.
- `birth_order` and places left blank: the notes give some ("fourth son", "born at Windsor") but not consistently enough to fill reliably.

## Per-person changes

**alphonso-earl-of-chester**
- died_young = child (latest possible age 11).

**beatrice-of-england-countess-of-richmond**
- ID renamed from `beatrice-of-england-duchess-of-brittany` (name says Countess of Richmond; she died before John became duke).

**edmund-crouchback**
- Moved from aliases to titles: Edmund, 1st Earl of Lancaster; Edmund, 1st Earl of Leicester; Prince Edmund; titular King of Sicily; Count Palatine of Champagne and Brie.

**edmund-of-langley**
- Removed personal email-share parameters from Oxford DNB link(s).

**edward-black-prince**
- Moved from aliases to titles: Prince of Wales; Duke of Cornwall; Earl of Chester; Prince of Aquitaine.
- Marriage to joan-of-kent added (status married, needs_source).

**edward-i**
- Marriage to eleanor-of-castile added (status married, needs_source).
- Marriage to margaret-of-france added (status married, needs_source).

**edward-ii**
- Marriage to isabella-of-france added (status married, needs_source).

**edward-iii**
- Moved from aliases to titles: Lord of Ireland.
- Marriage to philippa-of-hainault added (status married, needs_source).

**edward-of-norwich**
- Removed personal email-share parameters from Oxford DNB link(s).

**eleanor-of-aquitaine**
- Removed personal email-share parameters from Oxford DNB link(s).

**eleanor-of-castile**
- Removed personal email-share parameters from Oxford DNB link(s).

**eleanor-of-england-1306**
- died_young = child (latest possible age 5).

**eleanor-of-england-countess-of-leicester**
- Moved from aliases to titles: Countess of Pembroke; Countess of Leicester.

**elizabeth-de-burgh-countess-of-ulster**
- Moved from aliases to titles: 4th Countess of Ulster.

**empress-matilda**
- Marriage to geoffrey-v-of-anjou added (status married, needs_source).

**henry-i**
- Marriage to matilda-of-scotland added (status married, needs_source).

**henry-ii**
- Dates added from general reference knowledge: 5 March 1133 – 6 July 1189. Marked needs_source.
- Marriage to eleanor-of-aquitaine added (status married, needs_source).

**henry-iii**
- Marriage to eleanor-of-provence added (status married, needs_source).

**henry-iv**
- Moved from aliases to titles: Earl of Derby; Duke of Hereford.
- Marriage to mary-de-bohun added (status married, needs_source).

**henry-the-young-king**
- Removed personal email-share parameters from Oxford DNB link(s).

**henry-v**
- Marriage to catherine-of-valois added (status married, needs_source).

**henry-vi**
- Removed descriptive alias: England's Youngest Monarch.
- Removed descriptive alias: the Infant King.

**joan-of-acre**
- Moved from aliases to titles: English princess.

**joan-of-the-tower**
- Removed personal email-share parameters from Oxford DNB link(s).

**john**
- Dates added from general reference knowledge: 24 December 1166 – 19 October 1216. Marked needs_source.
- Marriage to isabella-of-angouleme added (status married, needs_source).

**john-of-gaunt**
- Moved from aliases to titles: Duke of Lancaster; Earl of Richmond; styled King of Castile and León.
- Marriage to blanche-of-lancaster added (status married, needs_source).

**katherine-of-england**
- died_young = child (latest possible age 4).

**lionel-of-antwerp**
- Moved from aliases to titles: Duke of Clarence; Earl of Ulster; Earl of Antwerp.

**margaret-of-england-duchess-of-brabant**
- Removed personal email-share parameters from Oxford DNB link(s).

**matilda-of-flanders**
- Dates added from general reference knowledge: c. 1031 – 2 November 1083. Marked needs_source.

**richard-i**
- Dates added from general reference knowledge: 8 September 1157 – 6 April 1199. Marked needs_source.

**richard-of-cornwall**
- Moved from aliases to titles: King of the Romans.

**robert-curthose**
- Marriage to sibyl-of-conversano added (status married, needs_source).

**roger-mortimer-4th-earl-of-march**
- Moved from aliases to titles: fourth Earl of March; sixth Earl of Ulster; seventh Earl of Ulster.

**stephen**
- Dates added from general reference knowledge: c. 1092–1096 – 25 October 1154. Marked needs_source.

**thomas-of-brotherton**
- Removed alias identical to name: Thomas of Brotherton.

**thomas-of-woodstock**
- Removed alias identical to name: Thomas of Woodstock.

**william-i**
- Dates added from general reference knowledge: c. 1028 – 9 September 1087. Marked needs_source.
- Marriage to matilda-of-flanders added (status married, needs_source).
