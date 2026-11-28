[![bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
![rank](https://make.fun/badge/token-radar-01/masslametsore/token-radar-makefun/rank.svg)
![reward](https://make.fun/badge/token-radar-01/masslametsore/token-radar-makefun/reward.svg)

# Token Launch Radar — make.fun entry

Entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).

A Node 22 program (`main.ts`, standard library only) that reads the sealed DefiLlama snapshot at `/input/snapshot.json` and builds a ranked radar of pre-token protocols:

- **Value model (`lib/model.ts`)** — each protocol's implied value is derived from the snapshot's own figures: TVL multiplied by a per-category multiple calibrated from the tokenised protocols in the same snapshot (median market-cap/TVL per category, winsorised and shrunk toward the global median), adjusted for 7-day TVL momentum, protocol age without a token, and chain reach. No protocol names are hardcoded.
- **Board** — 289 rows: the full 40-protocol watchlist plus every other rankable pre-token protocol, each with a concrete 8-step farm plan (actions, estimated costs, durations) generated from its category, chains and TVL tier.
- **Dashboard (`dashboard/`)** — a static, offline "radar scope" page: sortable and filterable board, watchlist highlighting, live-token separation, and a per-protocol detail view that recomputes the model in the page so the screenshots and the code agree.
- **Outputs** — `/output/board.json`, dashboard data, copied `dashboard/` and `screenshots/`, and `/output/dossier.json` written with `buildDossier` from `vendor/makefun-board.ts`. Two runs are byte-identical.

See `CATATAN.md` for build notes and verification results.

## License

MIT — see `LICENSE`.
