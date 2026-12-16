# Weekly research task

Instructions for the scheduled Claude task that checks imported records. Edit this file to change what the task does.

## Scope each week

- Up to **20 people** whose `record_status` is `imported`, split between the packs in `tools/wikidata/config.json` (about half each).
- In the William I pack, take the crown line first: monarchs (`type` = `monarch`), then the people connecting one monarch to the next (for example the Beauforts and Tudors between Henry VI and Henry VII), then monarchs' spouses and children. Work forward in date order.
- After that, choose people closest to the family's main line: people who have parents or children already marked `researched` or `user_verified`, then people with an English Wikipedia article (`further_reading`).
- **Skip** anyone with `living = yes` who is not a `public_figure`. Do not research private living people.
- Never change a row marked `user_verified`. Never change `researched` rows except to add a `conflicts.csv` entry.

## For each person

1. Look the person up with web search. Prefer, in order: Oxford DNB, History of Parliament, Britannica, Westminster Abbey, Historic Royal Palaces, the Peerage-type reference works cited by those, national archives and museums (for the Dickens family: the Charles Dickens Museum, the Dickens Fellowship, the Pilgrim/Clarendon edition of the letters as cited). Use Wikipedia only to find sources, never as the only source.
2. Check: name, birth and death dates, both parents, and spouses.
3. Update the row:
   - `summary`: one or two sentences in your own words.
   - `birth`/`death` text and `_from`/`_to` years, if sources show the import was wrong.
   - `uncertainty`: what is genuinely uncertain or disputed (blank if nothing material).
   - `sources`: URLs you actually opened that support the record (keep the Wikidata link last).
   - `further_reading`: the best one or two readable references.
   - `record_status` = `researched`, `checked_by` = `Claude research`, `checked_on` = today (YYYY-MM-DD).
4. Relationships for that person (`relationships.csv`): correct `status` (`secure`, `probable`, `disputed`, `legal`) and `legitimate` where sources say so; mark checked links `researched` with the same `checked_by`/`checked_on`.
5. Where reliable sources disagree (with each other or with the import), add a row to `conflicts.csv` with both values and sources, `chosen` set to the one the record now uses, and a one-line `reason`.
6. If you cannot verify something, leave the row `imported` and add a short note to `uncertainty` saying what could not be confirmed. Do not guess.

## Rules

- Never invent dates, people, relationships or sources. Every new fact must come from a page you opened.
- Do not copy text from sources; write summaries in your own words.
- Edit CSV files with a CSV library (Python `csv`), keeping all columns and the UTF-8 BOM, never by hand-splitting lines.
- Keep IDs unchanged.

## Delivering the work

- Work on a new branch `research/YYYY-MM-DD` from `main`.
- Before committing, check the files still load: `python3 -m unittest discover -s tools/wikidata -p "test_*.py"`, and that every `from_id`/`to_id` in relationships exists in people (or in another pack).
- Open a pull request to `main` titled "Research: N people checked (date)". The description lists each person with one line on what changed and any conflicts found, plus anyone skipped and why.
- If there are no `imported` people to check, do nothing and say so.
