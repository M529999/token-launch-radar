# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/M529999/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/M529999/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that prices every pre-token protocol with the multiple the market already pays for live protocols in its own category. On the sealed snapshot it ranks 289 pre-token protocols (the 40-protocol watchlist plus 249 early protocols below the $50M floor) by implied value, and gives each one a seven-step farm plan with costs, times and a risk check. The dashboard is a static dark radar board: top-5 spotlight, search, category / chain / size filters, a watchlist-only toggle, sortable columns, a per-protocol pricing breakdown, and a live-token view that shows the peer protocols whose market caps price the board.

The model (radar-2, in `lib/model.ts`) is computed from the snapshot alone: peer multiple = the category median of live protocols' market cap / TVL, winsorised and shrunk toward the global median (x0.1857 from 133 live peers on this snapshot), then adjusted for 7-day momentum (clamped, weighted 0.75), maturity (years listed with no token on record, up to four) and chain reach (+5% per extra chain, capped at five). No protocol name is special-cased; run it on a future snapshot and the multiples, board and plans rebuild themselves.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22.18 or later, standard library only, no install. This writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`; open `out/dashboard/index.html` in a browser to use the board. Two runs on the same snapshot write identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=v21frjcx&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
