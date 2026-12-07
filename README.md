# 📈 DCA Timing Simulator

Does **when** you buy matter? This static web page puts the same monthly budget into one market and
compares **plain monthly DCA** (dollar-cost averaging: buy for the same amount every month) with seven other
ways to time the buys, on real daily prices since 2017.

👉 **Live:** https://th0masl.github.io/dca-timing-simulator/

Markets: **S&P 500** (SPY), **Nasdaq-100** (QQQ), **World** (VWRD, the USD twin of VWCE) and **Bitcoin**
(BTC-USD). Everything in USD, dividends reinvested.

## The eight methods

The budget arrives on the first weekday of each month, for every method. Trades only happen on weekdays
(also for Bitcoin), and every signal uses the previous day's close, so no method sees the future (except
the two "perfect" ones, on purpose).

1. **Monthly DCA:** buy on the first weekday of each month. This is the reference.
2. **Weekly DCA:** split the month's budget over its Mondays.
3. **Perfect low:** buy at the lowest price of each month. This is a hindsight limit, not possible in practice.
4. **Perfect high:** buy at the highest price of each month. This is the worst case.
5. **Twice a year:** save the budget, buy with all savings in June and December.
6. **RSI dip:** each month, wait for the daily RSI(14) to close below 30; otherwise buy on the month's last
   weekday.
7. **SMA cross:** same, waiting for SMA(20) to close below SMA(50).
8. **Dip reserve:** buy 80% right away; keep 20% for when the price is 10% under its 1-year high.

All rule settings, the period, the budget and **fees per trade** can be changed on the page. A separate
section compares **investing a lump sum at once vs spreading it** over 3–36 months.

A second page, **Market comparison** (`markets.html`), runs the same Monthly DCA plan in all four markets and
shows them on the same charts: value, profit over time, and the yearly return for every start month.

The settings are kept in the URL, so any scenario can be bookmarked or shared.

## Run locally

It's a dependency-free static page. Open `web/index.html` in a browser (it works straight from disk), or
serve the folder:

```bash
python3 -m http.server -d web 8000   # then visit http://localhost:8000
```

## Update the data (every few months)

The prices are saved in the repo, so the page only shows new months after you re-download them. The
scripts are in `scripts/` and take about 30 seconds.

**You need:** [uv](https://docs.astral.sh/uv/) (it installs Python and the packages by itself) and Node.js
(for the tests). The EODHD key is optional (see below).

1. **Download.** From the repo folder:

   ```bash
   uv run scripts/fetch_data.py
   ```

   This downloads daily candles from 2015 to today (Yahoo Finance for the ETFs, Bitstamp for Bitcoin),
   cross-checks them (Nasdaq for SPY/QQQ, Coinbase and Yahoo for Bitcoin, EODHD for VWRD), fixes known
   bad ticks, and rewrites:
   - `data/<id>.csv`: daily candles (dividend-adjusted and raw)
   - `data/manifest.json` and `data/quality-report.md`: what was checked and changed
   - `web/data.js`: the data the page loads

   Best done in the first days of a month: the page only offers full months, so the month that just ended
   becomes the new default end month.

2. **Check the quality report** (`data/quality-report.md`). For each market:
   - **Cross-check** tables: the median difference should be about 0.000%, and "days over tolerance" should
     be 0 or only a few. If the new weeks show many days over tolerance, a source had a problem, so wait a
     few days and download again.
   - **Daily close moves larger than 7%** and **Outlier scan**: any new date listed should match a real
     market event (a crash or rally in the news). A single strange day that the other source does not
     confirm is a bad tick.

3. **Run the tests:** `node --test tests/*.test.js` (they include a run on the real data).

4. **Look at the page:** open `web/index.html`. The end month should be the month that just ended.

5. **Publish:** commit the changed files (`data/` and `web/data.js`), then publish a new release on GitHub
   with a tag like `v1.2` (see Deploy below for the one-time tag rule). The release starts the deploy.

Note: after each new dividend, Yahoo recalculates all earlier dividend-adjusted prices, so most rows of the
SPY, QQQ and VWRD files change slightly. That is normal. The raw prices (`raw_*` columns) of old days should
not change.

**EODHD key (optional).** The free EODHD plan is only used to cross-check the last year of VWRD. Put the key
in the `EODHD_API_KEY` environment variable, or as a line `EODHD_API_KEY=<key>` in
`~/.tokens/eodhd/api_key` (outside the repo). Without a key, that check is skipped and everything else
still works. **Never put a key inside this folder.**

`scripts/fetch_ibkr.py` is an unfinished extra: it downloads the ETFs from Interactive Brokers through a
running IB Gateway. The page does not use it.

## Tests

```bash
node --test tests/*.test.js
```

The engine tests use small made-up price series (calendar rules, holidays, weekends, every method, fees,
lump sum) plus one run on the real data.

## Deploy

GitHub Pages is published by `.github/workflows/deploy.yml` when a release is published, or by hand from
the Actions tab. The workflow runs the tests first, then publishes only the files the page loads (from
`web/`).

One-time setup on GitHub:

1. Settings → Pages → Source: **GitHub Actions**.
2. Settings → Environments → **github-pages** → "Deployment branches and tags": add a **tag** rule such as
   `v*`, and name your releases accordingly (`v1.0`, `v1.1`, …). A release runs from its tag, and by
   default only the main branch is allowed to deploy, so without this rule the release deploy is refused.

## Layout

- `web/`: the pages. `sim.js` is the simulation engine, `app.js` runs the methods page (`index.html`),
  `markets.js` the markets page (`markets.html`), `common.js` holds what both share, `tokens.css` the
  shared design tokens, and [uPlot](https://github.com/leeoniya/uPlot) (MIT) is in `vendor/`.
- `scripts/`: data download and preparation (Python, run with `uv`).
- `data/`: the downloaded candles and the data quality report.
- `tests/`: engine tests.

## License, data and disclaimer

The code is free and open source under the [MIT license](LICENSE). uPlot (in `web/vendor/`) has its own
MIT license.

The price data (`data/` and `web/data.js`) is **not** covered by that license: the prices come from public
sources (Yahoo Finance, Bitstamp, Nasdaq, Coinbase, EODHD) and belong to them. They are included only so the
page works, for personal and educational use.

This is a learning tool, **not financial advice**. Past prices do not predict future ones.
