# AGENTS.md — notes for AI coding agents

Read this before changing anything. `README.md` is the user-facing doc; this file explains how the project
works inside, the decisions already made, and the traps already found.

## What this is

A static, dependency-free web page that answers one question: **does the moment you buy matter, compared
with plain monthly DCA?** The same monthly budget goes into one market at a time; 8 methods are compared
**within that market only** (never between markets). Markets: SPY, QQQ, VWRD (USD twin of VWCE, history
since 2012) and BTC-USD. Everything in USD, dividends reinvested. Published with GitHub Pages.

## Working with the owner

- Plain, simple English in the UI, docs and replies. Short sentences, no jargon without an explanation.
- **Do not commit, push, tag, publish releases or post anything on GitHub** unless the owner asks in that
  moment. Don't end replies by offering to commit. Don't add CI workflows beyond the existing deploy.
- **Never commit secrets.** API keys live outside the repo (see "Data" below). Before any commit the
  owner asks for, scan the files to be added for keys.
- Keep personal information (names, emails, home paths, account details) out of the repo: it is public.
- When calling external APIs, keep the rate limiting and `Retry-After` handling (`Http` class in
  `scripts/fetch_data.py`; yfinance calls are spaced by `YAHOO_MIN_INTERVAL`). Do not work around
  anti-bot protection such as captchas or JS challenges (Stooq blocks scripts with a JS challenge: it was
  dropped on purpose). The Nasdaq call sends a browser-like User-Agent because that public JSON endpoint
  does not answer without one; it is a plain header, explained in a comment there.
- Error messages written to files or the console must never contain a URL with its query string (the
  EODHD key is a query parameter). `Http.get` raises its own messages with the host only.
- Explain results honestly: if a rule loses against DCA, say so. Most of them do.

## Layout

```
web/            the site (this folder is what gets published)
  index.html    "Timing comparison": markup, early theme script
  markets.html  "Market comparison": Monthly DCA in all 4 markets on the same charts
  sim.js        simulation engine (UMD: window.Sim in the browser, module.exports in Node)
  app.js        index.html: controls, URL hash state, table, charts (uPlot)
  markets.js    markets.html: same, for the markets comparison
  common.js     shared by both pages (window.UI): formatting, theme control, chart setup + resize, sources list
  style.css     page styles; consumes tokens.css
  tokens.css    shared "Nordic Utility" design tokens (copied from the owner's other sites; do not edit here)
  data.js       generated: window.MARKET_DATA = {...} (do not edit by hand)
  vendor/       uPlot 1.6.32 (MIT), vendored so the page works offline and from file://
scripts/
  fetch_data.py       download + checks + cleaning -> data/*.csv, data/quality-report.md, then builds web/data.js
  build_web_data.py   data/*.csv -> web/data.js (7 significant digits)
  fetch_ibkr.py       unfinished, untested IBKR download (IB Gateway, read-only); not used by the page
data/           generated candles, manifest.json, quality-report.md (committed: the site needs them)
tests/sim.test.js   engine tests (node:test), incl. one run on the real data
.github/workflows/deploy.yml   Pages deploy on release published / manual dispatch
LICENSE         MIT for the code; the price data is not covered (belongs to the providers, see README)
```

No build step, no npm dependencies. The page must keep working when opened straight from disk
(`file://`), so: classic `<script>` tags, no ES modules, no fetch() of local files.

## Commands

```bash
node --test tests/*.test.js        # tests (use the glob: `node --test tests/` fails with MODULE_NOT_FOUND)
uv run scripts/fetch_data.py       # refresh all data (~30 s), also rewrites web/data.js
python3 -m http.server -d web 8000 # serve locally (or just open web/index.html)
```

When checking the page in a browser after editing JS/CSS, force a reload that ignores the cache: the
browser kept serving old `sim.js` several times.

## Engine rules (web/sim.js) — keep these invariants

- **Money arrives on the first weekday (Mon–Fri) of each month**, for every method (`wallet.add`). The
  yearly return (XIRR) uses these dates for every method, so waiting money is counted fairly.
- **Trades only on weekdays**, also for Bitcoin (which has weekend candles). Signal checks happen on
  weekdays, using the previous trading day's close: for Bitcoin, Monday uses **Sunday's** close, so a
  signal seen only on Saturday is not acted on (accepted, and tested).
- **No look-ahead:** a signal uses the close of day `i-1` and trades at the **open** of day `i`.
  Exceptions on purpose: Perfect low / high buy at the month's intraday low / high (weekdays only).
- **Same total invested:** methods that hold savings (Twice a year, Dip reserve) buy what
  is left on the **last weekday of the period**. RSI dip / SMA cross never wait past the month's last
  weekday. No method sells (owner's choice: buy-only strategies).
- Waiting cash earns 0%. Fees (optional) = fixed $ + % of the trade, taken out of the money
  spent (`wallet.buy`). Fractional units allowed.
- Prices are dividend-adjusted (Yahoo Adj Close / Close factor applied to OHLC), so dividends are
  reinvested implicitly.
- Final value uses the close of the last trading day of the end month. Only **full months** can be used:
  `simulate` / `lumpVsSpread` throw otherwise. `prepare()` decides: the last month is full when no
  weekday is missing at its end (weekday markets) or when it reaches the last calendar day (7-day markets).
  The earliest selectable start is 2017-01 (data from 2015 only warms up indicators).
- Indicators are cached per dataset in `data.ind` (`indicator(data, "rsi"|"sma"|"hi", n)`); RSI is Wilder's,
  SMA is simple, `hi` = highest close of the last n calendar days.

### The methods (`METHODS` in sim.js, order = table order)

| id | name | rule |
|---|---|---|
| dca | Monthly DCA | budget at the open of the first weekday. Reference for every "vs DCA" number |
| weekly | Weekly DCA | budget / number of Mondays, each Monday (next trading day if closed; if that is after the period, the period's last weekday) |
| low / high | Perfect low / high | month's intraday low / high, hindsight limits, drawn grey dashed |
| semi | Twice a year | save; buy all savings on the first weekday of June and December |
| rsi | RSI dip | month's budget waits for RSI(14) < 30; else last weekday of the month |
| sma | SMA cross | same, waiting for SMA(20) < SMA(50) |
| dip | Dip reserve | 80% at once; 20% reserve spent after a close ≥ 10% under the 1-year high |

All parameters live in `DEFAULTS` and are editable on the page. Their allowed ranges live in `LIMITS`, the
single source of truth: the page sets the input boxes from it, the URL hash is checked with
`cleanSetting(name, value)` (invalid -> default), and the engine pulls every value into range
(`cleanSetting(..., true)`), so it never runs on impossible settings. Separate feature: `lumpVsSpread` /
`scanLump` (a sum all at once vs spread over N months; `months` is rounded, at least 1, at most the period).

**To add a method:** add it to `METHODS` (give it a free color `slot`), implement it in the month loop of
`simulate()` using its wallet, add its text in `shortOf` / `descOf` in app.js, add inputs + an `IND_KEYS`
hash key + a `LIMITS` entry if it has settings, add tests, and update README + this file.

## Pages (web/app.js, web/markets.js, web/common.js, style.css)

- Two pages, linked by the "Timing comparison / Market comparison" switch in the header. Both load
  `common.js` before their own script. The markets page only uses Monthly DCA (no fees), offers only months
  that are full in every market, and draws all markets on one time axis (union of trading days; a closed
  market keeps its last value). Its hash keys: `s e b` always, `h` (hidden market ids) and `log` when set.
  Market colors = `--series-1..4` in data order.

- All settings are in the URL hash (`m s e b h bm log rp rl sf ss ds dl ff fp la lm`), so scenarios
  can be bookmarked. `m s e b` are always written; the other keys only when they differ from the default.
  Reading a hash resets every missing or invalid value to its default.
- Theme: Light / System / Dark control (same as the owner's other sites), stored in `localStorage` key
  `dts-theme`; "system" = no `data-theme` attribute. Chart colors are read from CSS variables when
  charts are drawn, so charts and chips are rebuilt on theme change.
- Chart colors: the 8 categorical slots `--series-1..8` are a **validated palette** (color-blind safe,
  checked against the light `#ffffff` and dark `#1b2236` surfaces). Slots 7 and 8 are free (Value averaging and Trend filter were removed: the owner wants simple, buy-only methods). Don't add a 9th hue: if a new method
  is added, reuse the grey dashed "bound" style or drop/merge something. Perfect low/high use `--bound`
  with different dashes.
- uPlot legends are tables: scope table styles to `.table-wrap` (an unscoped `th` rule broke the legends
  once).

## Data (scripts/fetch_data.py)

| Market | Main source | Cross-checks | Notes |
|---|---|---|---|
| SPY, QQQ | Yahoo (yfinance, `auto_adjust=False`) | Nasdaq API (~10 years deep) | match to the cent |
| VWRD | Yahoo `VWRD.L` | EODHD (free plan: last 252 days) | `fix_inconsistent` widens H/L to include O/C (London closing auction); `clean_wicks` replaces off-book spike highs/lows using VT the same day + a ±3-day close window |
| BTC | Bitstamp OHLC API | Coinbase, Yahoo | Yahoo BTC is a multi-exchange average (2–3% off on some days), so Bitstamp is the main source; Coinbase has bad prints (e.g. 2017-04-15 low ≈ $0) |

- EODHD key lookup order: env `EODHD_API_KEY`; file `~/.tokens/eodhd/api_key` (or env
  `EODHD_API_KEY_FILE`) with a line `EODHD_API_KEY=<key>`; GNOME keyring
  (`secret-tool lookup service eodhd account dca-timing-simulator`). Without a key the check is skipped.
  Network errors print only the exception type, never the URL (it can contain the key). Keep it that way.
- `START = 2015-01-01` for indicator warm-up. Every run is a full re-download (that is fine).
- After each new dividend Yahoo rescales all older adjusted prices, so a data refresh changes most rows.
- The update routine for the owner is in README ("Update the data").

## Research findings (so you don't redo them)

Done on Jan 2017 – Nov 2026 (4 markets) and on 2000 – 2026 (SPY, QQQ, with and without T-bill interest
on waiting cash):

- No signal rule (RSI, SMA cross, below an average, drawdown, VWAP, 300+ variants) beat monthly DCA
  reliably when settings were chosen on one period and tested on another. Waiting costs more than the
  lower price saves; in falling markets some rules win a little, then lose more in rising ones.
- Buy day inside the month and option-expiry days (3rd Friday etc.): effect ≤ ~0.1–0.3 points a year,
  not reliable.
- Investing earlier (lump sum / prepaying) wins in rising markets only because the money is invested
  longer; it loses in 2000–2009. The old "Twice a year = prepay 6 months" version was unrealistic and
  was replaced by the save-first version.
- A daily VWAP rule behaves like the SMA rule (no extra value from volume).
- A Trend filter (sell below SMA200) was tried and removed: its result depends mostly on the end month.

## Deploy

`.github/workflows/deploy.yml` runs on a published release or by hand: runs the tests, copies the
files the page loads from `web/` into `_site/`, adds `?v=<sha>` cache-busting to local js/css, and
deploys with the Pages actions. Repo settings needed:
- Settings → Pages → Source = "GitHub Actions".
- Settings → Environments → github-pages → "Deployment branches and tags": add a tag rule (e.g. `v*`).
  A release run starts from its tag, and by default only the main branch may deploy, so without this rule
  a release deploy is refused.

If you add a file that a page loads (or a new page), add it to the "Assemble site" step too, and add new
HTML pages to the cache-busting `sed` line.
