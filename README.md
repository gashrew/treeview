# TreeView

A browser-only family explorer (formerly the Manus "KinWindow" / Family Explorer prototype). It reads family data files on your own device and never uploads them. The published site is just the reader.

## Status

- **Done:** moved off Manus. All Manus scaffolding, server code and login plumbing removed; builds as a plain static site. The existing explorer, descendant report and relationship map work as before (324 tests pass).
- **Next:** read the new *pack* format (`docs/DATA-FORMAT.md`), use structured confidence markers, hide those who died young.
- The app still reads the old single-CSV format for now; the converted pack is in `data/packs/william-i/`.

## Data

| Path | What |
|---|---|
| `docs/DATA-FORMAT.md` | The pack format (draft 2). |
| `data/packs/william-i/` | 92 people in the new format. |
| `docs/REVIEW.md` | Items awaiting your verification. |
| `docs/CHANGES.md` | What changed in the conversion. |
| `data/*.csv`, `data/research/` | The original Manus research data and snapshots (kept as an archive; used by tests). |
| `tools/convert-v1/` | Script that produced the pack from the old CSV. |

## Growing the data automatically

- **Weekly import** (`.github/workflows/weekly-import.yml`, Mondays): adds the next batch of people from Wikidata to each pack listed in `tools/wikidata/config.json` (currently William I's descendants and the Dickens family, 100 a week shared between them) and opens a pull request with a report. In the William I pack the **crown line comes first**: every monarch from William I to Elizabeth II, the ancestors connecting each one to the pack, and their spouses and children. The import then fills in around that line (brothers, sisters and in-laws along it) before continuing the wider tree generation by generation. The list of monarchs is `crown.targets` in the config. New people are marked `imported`. Records marked `researched` or `user_verified` are never changed; disagreements go to `conflicts.csv`. Run it by hand from the Actions tab ("Run workflow").
- **Weekly research** (a scheduled Claude task, Wednesdays): checks up to 20 imported people against reliable sources and opens a pull request. Its instructions are in `docs/RESEARCH-TASK.md`.
- **You**: merge the pull requests you are happy with, and mark records you have checked yourself as `user_verified`.

## Development

```bash
pnpm install
pnpm dev      # local server on port 3000
pnpm check    # TypeScript
pnpm test     # test suite
pnpm build    # static site into dist/
```

## Netlify

`netlify.toml` is included: build command `pnpm build`, publish directory `dist`. Note that `client/public/data/` (historical sample data, no living people) is currently published with the app; it will be removed once packs are opened from your own devices.

`docs/history/` keeps the Manus-era README and task log for reference.
