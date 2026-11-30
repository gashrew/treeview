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
