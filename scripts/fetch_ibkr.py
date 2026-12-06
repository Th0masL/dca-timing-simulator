# /// script
# requires-python = ">=3.11"
# dependencies = ["ib_async>=1.0", "pandas>=2.2"]
# ///
"""Download daily candles from Interactive Brokers (IB Gateway or TWS must be running).

The connection is read-only: this script never places orders. Log in to the Gateway
yourself, enable "Read-Only API" in Configure → Settings → API → Settings.

For each ticker it downloads two series:
  TRADES         raw daily OHLC as traded on the exchange
  ADJUSTED_LAST  daily OHLC adjusted for splits and dividends
and writes data/ibkr/<id>.csv.

Run:  uv run scripts/fetch_ibkr.py [--port 4001] [--only VWRD]
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import pandas as pd
from ib_async import IB, Stock

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "ibkr"

# id -> (symbol, exchange to ask for, currency, primary exchange hint)
CONTRACTS = {
    "SPY": ("SPY", "SMART", "USD", "ARCA"),
    "QQQ": ("QQQ", "SMART", "USD", "NASDAQ"),
    "VWRD": ("VWRD", "LSEETF", "USD", None),
}

DURATION = "12 Y"  # covers 2015 → today
PAUSE = 12  # seconds between historical requests (IBKR pacing rules)


def find_contract(ib: IB, symbol: str, exchange: str, currency: str, primary: str | None):
    c = Stock(symbol, exchange, currency, primaryExchange=primary or "")
    details = ib.reqContractDetails(c)
    if not details:
        # Show what exists, to help fix the contract definition.
        alt = ib.reqContractDetails(Stock(symbol, "SMART", currency))
        print(f"  no match for {symbol} on {exchange}; candidates:")
        for d in alt:
            k = d.contract
            print(f"    {k.symbol} {k.exchange} {k.primaryExchange} {k.currency} conId={k.conId} {d.longName}")
        return None
    k = details[0].contract
    print(f"  contract: {k.symbol} {k.primaryExchange or k.exchange} {k.currency} conId={k.conId} — {details[0].longName}")
    return k


def bars_to_df(bars) -> pd.DataFrame:
    df = pd.DataFrame(
        {
            "date": pd.to_datetime([b.date for b in bars]),
            "open": [b.open for b in bars],
            "high": [b.high for b in bars],
            "low": [b.low for b in bars],
            "close": [b.close for b in bars],
            "volume": [b.volume for b in bars],
        }
    )
    return df.set_index("date")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=4001, help="4001 = Gateway live, 4002 = Gateway paper")
    ap.add_argument("--client-id", type=int, default=71)
    ap.add_argument("--only", nargs="*", help="ids to download, e.g. VWRD")
    args = ap.parse_args()

    ib = IB()
    try:
        ib.connect(args.host, args.port, clientId=args.client_id, readonly=True, timeout=15)
    except Exception as e:
        print(f"Cannot connect to IB Gateway on {args.host}:{args.port} ({e}).")
        print("Is the Gateway running and logged in, with the API enabled on this port?")
        return 1

    OUT.mkdir(parents=True, exist_ok=True)
    ok = True
    for i, (mid, spec) in enumerate(CONTRACTS.items()):
        if args.only and mid not in args.only:
            continue
        print(f"{mid}:")
        contract = find_contract(ib, *spec)
        if contract is None:
            ok = False
            continue

        series = {}
        for what in ("TRADES", "ADJUSTED_LAST"):
            time.sleep(PAUSE)
            bars = ib.reqHistoricalData(
                contract, endDateTime="", durationStr=DURATION, barSizeSetting="1 day",
                whatToShow=what, useRTH=True, formatDate=1, timeout=120,
            )
            if not bars:
                print(f"  {what}: no data (see the error above, e.g. missing market data permissions)")
                ok = False
                break
            series[what] = bars_to_df(bars)
            s = series[what]
            print(f"  {what}: {len(s)} days, {s.index.min().date()} → {s.index.max().date()}")
        if len(series) < 2:
            continue

        raw = series["TRADES"].add_prefix("raw_")
        adj = series["ADJUSTED_LAST"][["open", "high", "low", "close"]]
        df = adj.join(raw, how="outer").sort_index()
        df = df[df.index >= "2015-01-01"]
        path = OUT / f"{mid}.csv"
        df.round(6).to_csv(path, date_format="%Y-%m-%d")
        print(f"  wrote {path.relative_to(ROOT)}")

    ib.disconnect()
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
