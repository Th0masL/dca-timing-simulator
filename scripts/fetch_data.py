# /// script
# requires-python = ">=3.11"
# dependencies = ["yfinance>=0.2.50", "pandas>=2.2", "requests>=2.32"]
# ///
"""Download daily candles for the simulator and check their quality.

Main source: Yahoo Finance (via yfinance), dividend-adjusted, for the ETFs;
Bitstamp (a USD exchange) for Bitcoin.
Cross-checks: Nasdaq API (SPY, QQQ), Coinbase + Yahoo (BTC) and
EODHD (VWRD, needs an API key: env EODHD_API_KEY, the file ~/.tokens/eodhd/api_key
with a line EODHD_API_KEY=<key>, or the GNOME keyring entry
`secret-tool store --label="EODHD API key" service eodhd account dca-timing-simulator`).

Writes:
  data/<id>.csv           daily candles, dividend-adjusted OHLC + raw close
  data/manifest.json      sources, date ranges, download time
  data/quality-report.md  results of the cross-checks and sanity checks
  web/data.js             the same data for the web page (scripts/build_web_data.py)

Run:  uv run scripts/fetch_data.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from urllib.parse import urlsplit
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import requests
import yfinance as yf

START = "2015-01-01"  # 2 years before the earliest simulation start (Jan 2017): warm-up for RSI and moving averages
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
USER_AGENT = "dca-timing-simulator/0.1 (personal research script)"
MAX_RETRY_WAIT = 300.0       # seconds: cap on a server's Retry-After
YAHOO_MIN_INTERVAL = 2.0     # seconds between Yahoo (yfinance) downloads


@dataclass
class Market:
    id: str
    name: str
    yahoo: str
    note: str
    crosscheck: list[str]  # any of "nasdaq", "coinbase", "eodhd", "yahoo"
    source: str = "yahoo"  # main source: "yahoo" or "bitstamp"
    clean_ref: str | None = None  # Yahoo ticker used to detect bad wicks
    # thresholds for the cross-check report (fraction, e.g. 0.005 = 0.5%)
    close_tol: float = 0.005
    range_tol: float = 0.01


MARKETS = [
    Market("SPY", "S&P 500", "SPY", "SPDR S&P 500 ETF (stands in for CSPX)", ["nasdaq"]),
    Market("QQQ", "Nasdaq-100", "QQQ", "Invesco QQQ (stands in for EQQQ / CNDX)", ["nasdaq"]),
    Market(
        "VWRD",
        "World (FTSE All-World)",
        "VWRD.L",
        "Vanguard FTSE All-World, USD, London. Same fund as VWCE (which only started in 2019).",
        ["eodhd"],
        clean_ref="VT",
    ),
    Market(
        "BTC",
        "Bitcoin",
        "BTC-USD",
        "Bitcoin in USD on Bitstamp, trades every day (UTC days)",
        ["coinbase", "yahoo"],
        source="bitstamp",
        close_tol=0.01,
        range_tol=0.03,
    ),
]


SOURCE_NAMES = {"yahoo": "Yahoo Finance", "bitstamp": "Bitstamp", "nasdaq": "Nasdaq", "coinbase": "Coinbase", "eodhd": "EODHD"}


# ---------------------------------------------------------------- HTTP helper


class Http:
    """Small polite HTTP client: minimum delay between calls, retries, Retry-After."""

    def __init__(self, min_interval: float = 1.0):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self.min_interval = min_interval
        self._last = 0.0

    def get(self, url: str, params: dict | None = None, headers: dict | None = None, tries: int = 5):
        for attempt in range(tries):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            try:
                r = self.session.get(url, params=params, headers=headers, timeout=30)
            except requests.RequestException as e:
                print(f"    network error ({type(e).__name__}), retry {attempt + 1}/{tries}")  # no URL: it may hold an API key
                time.sleep(2 ** attempt)
                continue
            if r.status_code == 429 or r.status_code >= 500:
                retry_after = r.headers.get("Retry-After")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else 2 ** (attempt + 1)
                delay = min(delay, MAX_RETRY_WAIT)
                print(f"    HTTP {r.status_code}, waiting {delay:.0f}s")
                time.sleep(delay)
                continue
            if r.status_code >= 400:
                # Our own message without the query string: requests' HTTPError text contains the full URL,
                # and for EODHD that URL holds the API key.
                raise RuntimeError(f"HTTP {r.status_code} from {urlsplit(url).netloc}")
            return r
        raise RuntimeError(f"giving up on {urlsplit(url).netloc} after {tries} tries")


# ---------------------------------------------------------------- sources


_yahoo_last = 0.0


def fetch_yahoo(ticker: str) -> pd.DataFrame:
    """Daily candles. OHLC are dividend-adjusted with the Adj Close / Close factor."""
    global _yahoo_last
    for attempt in range(4):
        # yfinance does its own HTTP calls, so keep a minimum gap between them here
        wait = YAHOO_MIN_INTERVAL - (time.monotonic() - _yahoo_last)
        if wait > 0:
            time.sleep(wait)
        _yahoo_last = time.monotonic()
        df = yf.Ticker(ticker).history(start=START, auto_adjust=False, actions=True)
        if len(df):
            break
        time.sleep(5 * (attempt + 1))
    else:
        raise RuntimeError(f"Yahoo returned no data for {ticker}")

    df.index = pd.to_datetime(df.index.date)
    df.index.name = "date"
    out = pd.DataFrame(
        {
            "raw_open": df["Open"],
            "raw_high": df["High"],
            "raw_low": df["Low"],
            "raw_close": df["Close"],
            "factor": df["Adj Close"] / df["Close"],
            "dividend": df["Dividends"],
            "volume": df["Volume"],
        }
    )
    return out


def add_adjusted(df: pd.DataFrame) -> pd.DataFrame:
    """Dividend-adjusted OHLC (dividends reinvested), used by the simulator."""
    df = df.copy()
    for col in ("open", "high", "low", "close"):
        df[col] = df[f"raw_{col}"] * df["factor"]
    cols = ["open", "high", "low", "close", "raw_open", "raw_high", "raw_low", "raw_close", "dividend", "volume"]
    return df[cols]


def fetch_nasdaq(http: Http, symbol: str) -> pd.DataFrame:
    """Raw (not adjusted) daily OHLC from the Nasdaq website API."""
    today = datetime.now(timezone.utc).date().isoformat()
    r = http.get(
        f"https://api.nasdaq.com/api/quote/{symbol}/historical",
        params={"assetclass": "etf", "fromdate": START, "todate": today, "limit": 9999},
        # The Nasdaq API does not answer requests without a browser-like User-Agent (the call just hangs).
        # This is a plain header for a public JSON endpoint, not a way around a captcha or JS challenge;
        # calls stay rate-limited by Http (one per second, Retry-After respected).
        headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"},
    )
    rows = r.json()["data"]["tradesTable"]["rows"]

    def num(s: str) -> float:
        return float(s.replace("$", "").replace(",", ""))

    df = pd.DataFrame(
        {
            "date": pd.to_datetime([x["date"] for x in rows], format="%m/%d/%Y"),
            "open": [num(x["open"]) for x in rows],
            "high": [num(x["high"]) for x in rows],
            "low": [num(x["low"]) for x in rows],
            "close": [num(x["close"]) for x in rows],
        }
    )
    return df.set_index("date").sort_index()


def fetch_bitstamp(http: Http) -> pd.DataFrame:
    """Daily BTC/USD candles from Bitstamp (UTC days, max 1000 per request), in the same
    layout as fetch_yahoo (no dividends, factor 1)."""
    rows = []
    start = int(datetime.fromisoformat(START).replace(tzinfo=timezone.utc).timestamp())
    end = int(datetime.now(timezone.utc).timestamp())
    while start < end:
        r = http.get("https://www.bitstamp.net/api/v2/ohlc/btcusd/",
                     params={"step": 86400, "limit": 1000, "start": start})
        data = r.json()["data"]["ohlc"]
        if not data:
            break
        rows += data
        start = int(data[-1]["timestamp"]) + 86400
    df = pd.DataFrame(rows).astype(float)
    df.index = pd.to_datetime(df["timestamp"], unit="s")
    df.index.name = "date"
    df = df[~df.index.duplicated()].sort_index()
    return pd.DataFrame({
        "raw_open": df.open, "raw_high": df.high, "raw_low": df.low, "raw_close": df.close,
        "factor": 1.0, "dividend": 0.0, "volume": df.volume,
    })


def fetch_coinbase(http: Http) -> pd.DataFrame:
    """Daily BTC-USD candles from Coinbase Exchange (max 300 per request)."""
    start = datetime.fromisoformat(START).replace(tzinfo=timezone.utc)
    end = datetime.now(timezone.utc)
    rows = []
    while start < end:
        stop = min(start + timedelta(days=299), end)
        r = http.get(
            "https://api.exchange.coinbase.com/products/BTC-USD/candles",
            params={"granularity": 86400, "start": start.isoformat(), "end": stop.isoformat()},
        )
        rows.extend(r.json())
        start = stop + timedelta(days=1)
    # [time, low, high, open, close, volume]
    df = pd.DataFrame(rows, columns=["time", "low", "high", "open", "close", "volume"])
    df["date"] = pd.to_datetime(df["time"], unit="s")
    df = df.drop_duplicates("date").set_index("date").sort_index()
    return df[["open", "high", "low", "close"]]


def eodhd_key() -> str | None:
    key = os.environ.get("EODHD_API_KEY")
    if key:
        return key.strip()
    # File with a line EODHD_API_KEY=<key> (or just the key)
    path = Path(os.environ.get("EODHD_API_KEY_FILE", "~/.tokens/eodhd/api_key")).expanduser()
    if path.is_file():
        for line in path.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            name, sep, value = line.partition("=")
            if sep and name.strip() == "EODHD_API_KEY":
                return value.strip().strip('"').strip("'") or None
            if not sep:
                return line
    try:
        r = subprocess.run(
            ["secret-tool", "lookup", "service", "eodhd", "account", "dca-timing-simulator"],
            capture_output=True, text=True, timeout=10,
        )
        return r.stdout.strip() or None
    except (OSError, subprocess.TimeoutExpired):
        return None


def fetch_eodhd(http: Http, symbol: str, key: str) -> pd.DataFrame:
    """Raw daily OHLC from EODHD (the free plan may only return about one year)."""
    r = http.get(
        f"https://eodhd.com/api/eod/{symbol}",
        params={"api_token": key, "fmt": "json", "from": START, "period": "d"},
    )
    rows = r.json()
    df = pd.DataFrame(rows)
    df["date"] = pd.to_datetime(df["date"])
    return df.set_index("date").sort_index()[["open", "high", "low", "close"]]


# ---------------------------------------------------------------- checks


def sanity_checks(m: Market, df: pd.DataFrame) -> list[str]:
    """Checks that need no second source. Returns markdown lines."""
    out = []
    bad_ohlc = df[(df.raw_high < df[["raw_open", "raw_close"]].max(axis=1) - 1e-9)
                  | (df.raw_low > df[["raw_open", "raw_close"]].min(axis=1) + 1e-9)]
    out.append(f"- Candles where high/low is outside open/close: **{len(bad_ohlc)}**")
    for d, r in bad_ohlc.head(10).iterrows():
        out.append(f"  - {d.date()}: O {r.raw_open:.2f} H {r.raw_high:.2f} L {r.raw_low:.2f} C {r.raw_close:.2f}")

    nonpos = df[(df[["raw_open", "raw_high", "raw_low", "raw_close"]] <= 0).any(axis=1)]
    out.append(f"- Candles with a zero or negative price: **{len(nonpos)}**")

    # Spikes: the day's low/high far from both the open/close of that day.
    # This matters because methods 3 and 4 buy at the monthly low/high.
    spike_tol = 0.08 if m.id == "BTC" else 0.04
    body_lo = df[["raw_open", "raw_close"]].min(axis=1)
    body_hi = df[["raw_open", "raw_close"]].max(axis=1)
    low_spike = df[df.raw_low < body_lo * (1 - spike_tol)]
    high_spike = df[df.raw_high > body_hi * (1 + spike_tol)]
    out.append(
        f"- Wicks more than {spike_tol:.0%} beyond the open/close (possible bad ticks): "
        f"**{len(low_spike)}** low, **{len(high_spike)}** high"
    )
    spikes = df.loc[low_spike.index.union(high_spike.index)]
    for d, r in spikes.head(15).iterrows():
        out.append(f"  - {d.date()}: O {r.raw_open:.2f} H {r.raw_high:.2f} L {r.raw_low:.2f} C {r.raw_close:.2f}")

    # Big close-to-close moves
    move_tol = 0.20 if m.id == "BTC" else 0.07
    ret = df.raw_close.pct_change()
    big = ret[ret.abs() > move_tol]
    out.append(f"- Daily close moves larger than {move_tol:.0%}: **{len(big)}**")
    for d, v in big.head(15).items():
        out.append(f"  - {d.date()}: {v:+.1%}")

    # Gaps in the calendar
    gap_days = 1 if m.id == "BTC" else 4
    gaps = df.index.to_series().diff().dt.days
    big_gaps = gaps[gaps > gap_days]
    out.append(f"- Gaps longer than {gap_days} calendar day(s): **{len(big_gaps)}**")
    for d, g in big_gaps.head(15).items():
        out.append(f"  - {int(g)} days before {d.date()}")

    if m.id != "BTC":
        zero_vol = int((df.volume == 0).sum())
        out.append(f"- Days with zero volume: **{zero_vol}**")
        divs = df[df.dividend > 0]
        out.append(f"- Dividends found: **{len(divs)}** (total {divs.dividend.sum():.2f} USD per share)")
    return out


def outlier_scan(m: Market, df: pd.DataFrame) -> list[str]:
    """Statistical outlier scan on raw prices (from 2016-06, what the simulator and indicators use).
    Flags are for a human to look at: most are real market events."""
    import numpy as np

    df = df[df.index >= "2016-06-01"]
    o, h, l, c = df.raw_open, df.raw_high, df.raw_low, df.raw_close
    pc = c.shift(1)
    ret = np.log(c / pc)
    vol = ret.rolling(60, min_periods=20).std().shift(1)
    z = ret / vol
    out = []
    big = z[z.abs() > 6].dropna()
    out.append(f"- Daily moves larger than 6x the 60-day volatility: **{len(big)}**")
    out += [f"  - {d.date()}: {ret[d]:+.2%}" for d in big.index]
    nxt = ret.shift(-1)
    sr = df[(z.abs() > 4) & ((nxt / vol).abs() > 4) & (np.sign(ret) != np.sign(nxt))]
    out.append(f"- Spike then reversal the next day (both > 4x volatility): **{len(sr)}**")
    out += [f"  - {d.date()}: {ret[d]:+.2%} then {nxt[d]:+.2%}" for d in sr.index]
    gz = (np.log(o / pc) / vol).dropna()
    gaps = gz[gz.abs() > 6]
    out.append(f"- Opening gaps larger than 6x volatility: **{len(gaps)}**")
    out += [f"  - {d.date()}: previous close {pc[d]:.2f}, open {o[d]:.2f}" for d in gaps.index]
    stale = df[o == o.shift(1)]
    out.append(f"- Opens equal to the previous day's open (possibly stale): **{len(stale)}**; "
               f"closes unchanged from the day before: **{int((c == pc).sum())}**; "
               f"flat candles (O=H=L=C): **{int(((o == h) & (h == l) & (l == c)).sum())}**")
    rows = []
    for per, g in df[df.index >= "2017-01-01"].groupby(df[df.index >= "2017-01-01"].index.to_period("M")):
        rows.append((str(per), g.raw_close.min() / g.raw_low.min() - 1, g.raw_high.max() / g.raw_close.max() - 1))
    mm = pd.DataFrame(rows, columns=["month", "lo", "hi"]).set_index("month")
    out.append(f"- Monthly low below the month's lowest close: median {mm.lo.median():.2%}, "
               f"largest {mm.lo.max():.2%} ({mm.lo.idxmax()}). Monthly high above the highest close: "
               f"median {mm.hi.median():.2%}, largest {mm.hi.max():.2%} ({mm.hi.idxmax()})")
    if m.source == "bitstamp":
        missing = pd.date_range(df.index.min(), df.index.max()).difference(df.index)
    else:
        missing = pd.bdate_range(df.index.min(), df.index.max()).difference(df.index)
    per_year = pd.Series(missing.year).value_counts().sort_index()
    out.append(f"- Missing {'days' if m.source == 'bitstamp' else 'weekdays (holidays)'} per year: "
               + (", ".join(f"{y}: {n}" for y, n in per_year.items()) or "none"))
    out.append(f"- Duplicate dates: **{int(df.index.duplicated().sum())}**")
    return out


def cross_check(m: Market, ours: pd.DataFrame, other: pd.DataFrame, source: str) -> list[str]:
    """Compare our raw OHLC with a second source, day by day."""
    me = SOURCE_NAMES[m.source]
    j = ours[["raw_open", "raw_high", "raw_low", "raw_close"]].join(other, how="inner")
    only_ours = ours.index.difference(other.index)
    only_other = other.index.difference(ours.index)
    # ignore today's partial candle
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    only_ours = only_ours[only_ours < today]
    only_other = only_other[(only_other < today) & (only_other >= ours.index.min())]

    out = [
        f"- Days compared: **{len(j)}**. Only in {me}: {len(only_ours)}, only in {source}: {len(only_other)}"
    ]
    for label, days in ((f"only in {me}", only_ours), (f"only in {source}", only_other)):
        if len(days):
            out.append(f"  - {label}: " + ", ".join(str(d.date()) for d in days[:10]) + (" …" if len(days) > 10 else ""))

    out.append("")
    out.append(f"| Field | median diff | max diff | days over tolerance |")
    out.append(f"|---|---|---|---|")
    worst_rows = []
    for field, tol in (("open", m.close_tol), ("close", m.close_tol), ("high", m.range_tol), ("low", m.range_tol)):
        diff = (j[f"raw_{field}"] / j[field] - 1).abs()
        over = diff[diff > tol]
        out.append(f"| {field} | {diff.median():.3%} | {diff.max():.2%} ({diff.idxmax().date()}) | {len(over)} (tol {tol:.1%}) |")
        for d in over.sort_values(ascending=False).head(5).index:
            worst_rows.append((field, d, j.loc[d, f"raw_{field}"], j.loc[d, field], diff[d]))
    if worst_rows:
        out.append("")
        out.append(f"Worst days ({me} vs {source}):")
        for field, d, a, b, dd in worst_rows:
            out.append(f"- {d.date()} {field}: {a:.2f} vs {b:.2f} ({dd:.2%})")
    return out


# ---------------------------------------------------------------- cleaning


def fix_inconsistent(df: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Make high >= open/close >= low. On London ETFs the closing auction price can
    fall outside the intraday range that Yahoo reports."""
    df = df.copy()
    hi = df[["raw_open", "raw_close"]].max(axis=1)
    lo = df[["raw_open", "raw_close"]].min(axis=1)
    n = int(((df.raw_high < hi) | (df.raw_low > lo)).sum())
    df["raw_high"] = df[["raw_high"]].join(hi.rename("b")).max(axis=1)
    df["raw_low"] = df[["raw_low"]].join(lo.rename("b")).min(axis=1)
    return df, n


def clean_wicks(df: pd.DataFrame, ref: pd.DataFrame, tol: float = 0.015, window: int = 3,
                margin: float = 0.01) -> tuple[pd.DataFrame, list[str]]:
    """Remove fake highs/lows (bad ticks) using a reference fund on the same day.

    A high is treated as a bad tick when BOTH:
      - its wick (high above max(open, close)) is more than `tol` bigger than the
        reference fund's wick that day, and
      - it is more than `margin` above every close within `window` trading days.
    It is then replaced by max(open, close) * (1 + reference wick). Same for lows.
    """
    df = df.copy()
    body_hi = df[["raw_open", "raw_close"]].max(axis=1)
    body_lo = df[["raw_open", "raw_close"]].min(axis=1)
    r_hi = ref[["raw_open", "raw_close"]].max(axis=1)
    r_lo = ref[["raw_open", "raw_close"]].min(axis=1)
    ref_up = (ref.raw_high / r_hi - 1).clip(lower=0).reindex(df.index).fillna(0)
    ref_dn = (1 - ref.raw_low / r_lo).clip(lower=0).reindex(df.index).fillna(0)
    up = df.raw_high / body_hi - 1
    dn = 1 - df.raw_low / body_lo
    roll = 2 * window + 1
    near_max = df.raw_close.rolling(roll, center=True, min_periods=1).max()
    near_min = df.raw_close.rolling(roll, center=True, min_periods=1).min()

    bad_hi = (up > ref_up + tol) & (df.raw_high > near_max * (1 + margin))
    bad_lo = (dn > ref_dn + tol) & (df.raw_low < near_min * (1 - margin))
    lines = []
    for d in df.index[bad_hi | bad_lo]:
        r = df.loc[d]
        new_h = body_hi[d] * (1 + ref_up[d]) if bad_hi[d] else r.raw_high
        new_l = body_lo[d] * (1 - ref_dn[d]) if bad_lo[d] else r.raw_low
        what = []
        if bad_hi[d]:
            what.append(f"high {r.raw_high:.2f} → {new_h:.2f}")
        if bad_lo[d]:
            what.append(f"low {r.raw_low:.2f} → {new_l:.2f}")
        lines.append(f"  - {d.date()}: O {r.raw_open:.2f} C {r.raw_close:.2f}; " + ", ".join(what))
        df.loc[d, "raw_high"] = new_h
        df.loc[d, "raw_low"] = new_l
    return df, lines


def cross_check_section(http: Http, m: Market, df: pd.DataFrame, cc: str) -> list[str]:
    name = SOURCE_NAMES[cc]
    head = [f"### Cross-check with {name}", ""]
    print(f"{m.id}: cross-check with {name}")
    if cc == "nasdaq":
        return head + cross_check(m, df, fetch_nasdaq(http, m.yahoo), name) + [""]
    if cc == "coinbase":
        return head + ["Coinbase is another USD exchange. It has a few broken prints of its own "
                       "(e.g. a near-zero low on 2017-04-15).", ""] + cross_check(m, df, fetch_coinbase(http), name) + [""]
    if cc == "yahoo":
        y = fetch_yahoo(m.yahoo)[["raw_open", "raw_high", "raw_low", "raw_close"]]
        y.columns = ["open", "high", "low", "close"]
        return head + ["Yahoo's crypto price is an average over many exchanges, so it differs more "
                       "than two single exchanges differ from each other.", ""] + cross_check(m, df, y, name) + [""]
    if cc == "eodhd":
        key = eodhd_key()
        if not key:
            return head + ["Skipped: no EODHD API key found.", ""]
        try:
            other = fetch_eodhd(http, "VWRD.LSE", key)
        except Exception as e:  # never write the key: only our own messages (no URL query) or the error type
            msg = str(e) if isinstance(e, RuntimeError) else type(e).__name__
            return head + [f"Failed: {msg.replace(key, '***')}", ""]
        return head + [f"EODHD returned {len(other)} days, {other.index.min().date()} → {other.index.max().date()}.", ""] \
            + cross_check(m, df, other, name) + [""]
    raise ValueError(cc)


# ---------------------------------------------------------------- main


def main() -> int:
    DATA.mkdir(exist_ok=True)
    http = Http(min_interval=1.0)
    report = [
        "# Data quality report",
        "",
        f"Generated {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC by `scripts/fetch_data.py`.",
        "",
        "Checks compare the raw (not dividend-adjusted) prices.",
        "",
    ]
    manifest = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "markets": []}

    for m in MARKETS:
        src = SOURCE_NAMES[m.source]
        print(f"{m.id}: downloading from {src}")
        if m.source == "bitstamp":
            df = fetch_bitstamp(http)
        else:
            df = fetch_yahoo(m.yahoo)  # rate-limited inside fetch_yahoo

        report += [f"## {m.name} — {m.yahoo}", "", m.note, "",
                   f"Main source: {src}. Rows: {len(df)}, {df.index.min().date()} → {df.index.max().date()}", ""]
        report += ["### Sanity checks", ""] + sanity_checks(m, df) + [""]
        report += ["### Outlier scan", "",
                   "Statistical flags to look at by hand; most are real market events.", ""] + outlier_scan(m, df) + [""]

        for cc in m.crosscheck:
            report += cross_check_section(http, m, df, cc)

        df, n_fixed = fix_inconsistent(df)
        report += ["### Cleaning", "", f"- Highs/lows widened to include open/close: **{n_fixed}** days"]
        if m.clean_ref:
            print(f"{m.id}: checking wicks against {m.clean_ref}")
            ref = fetch_yahoo(m.clean_ref)
            df, lines = clean_wicks(df, ref)
            report += [f"- Bad highs/lows replaced (compared with {m.clean_ref} on the same day): **{len(lines)}**"] + lines
        report.append("")
        df = add_adjusted(df)

        # Do not keep today's unfinished candle.
        today = pd.Timestamp(datetime.now(timezone.utc).date())
        df = df[df.index < today]

        path = DATA / f"{m.id}.csv"
        df.round(6).to_csv(path, date_format="%Y-%m-%d")
        manifest["markets"].append({
            "id": m.id, "name": m.name, "ticker": m.yahoo, "note": m.note,
            "file": path.name, "first": str(df.index.min().date()), "last": str(df.index.max().date()),
            "rows": len(df),
            "source": src + (" (dividend-adjusted)" if m.source == "yahoo" else ""),
            "crosscheck": [SOURCE_NAMES[c] for c in m.crosscheck],
        })
        print(f"{m.id}: wrote {path.relative_to(ROOT)} ({len(df)} rows)")

    (DATA / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (DATA / "quality-report.md").write_text("\n".join(report) + "\n")
    print("wrote data/manifest.json and data/quality-report.md")

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_web_data

    build_web_data.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
