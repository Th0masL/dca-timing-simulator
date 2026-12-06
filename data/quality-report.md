# Data quality report

Generated 2026-12-06 22:26 UTC by `scripts/fetch_data.py`.

Checks compare the raw (not dividend-adjusted) prices.

## S&P 500 — SPY

SPDR S&P 500 ETF (stands in for CSPX)

Main source: Yahoo Finance. Rows: 2999, 2015-01-02 → 2026-12-04

### Sanity checks

- Candles where high/low is outside open/close: **0**
- Candles with a zero or negative price: **0**
- Wicks more than 4% beyond the open/close (possible bad ticks): **1** low, **3** high
  - 2015-08-24: O 187.49 H 197.48 L 182.40 C 189.50
  - 2020-03-12: O 256.00 H 266.66 L 247.68 C 248.11
  - 2020-03-13: O 263.09 H 271.48 L 248.52 C 269.32
  - 2020-03-16: O 241.18 H 256.90 L 237.36 C 239.85
- Daily close moves larger than 7%: **6**
  - 2020-03-09: -7.8%
  - 2020-03-12: -9.6%
  - 2020-03-13: +8.5%
  - 2020-03-16: -10.9%
  - 2020-03-24: +9.1%
  - 2025-04-09: +10.5%
- Gaps longer than 4 calendar day(s): **0**
- Days with zero volume: **0**
- Dividends found: **47** (total 68.56 USD per share)

### Outlier scan

Statistical flags to look at by hand; most are real market events.

- Daily moves larger than 6x the 60-day volatility: **4**
  - 2018-02-05: -4.27%
  - 2018-10-10: -3.22%
  - 2025-04-09: +9.99%
  - 2026-11-05: -4.51%
- Spike then reversal the next day (both > 4x volatility): **1**
  - 2020-03-12: -10.06% then +8.20%
- Opening gaps larger than 6x volatility: **0**
- Opens equal to the previous day's open (possibly stale): **7**; closes unchanged from the day before: **5**; flat candles (O=H=L=C): **0**
- Monthly low below the month's lowest close: median 0.51%, largest 3.75% (2020-02). Monthly high above the highest close: median 0.21%, largest 2.32% (2025-03)
- Missing weekdays (holidays) per year: 2016: 4, 2017: 9, 2018: 10, 2019: 9, 2020: 9, 2021: 9, 2022: 9, 2023: 10, 2024: 10, 2025: 11, 2026: 9
- Duplicate dates: **0**

### Cross-check with Nasdaq

- Days compared: **2514**. Only in Yahoo Finance: 485, only in Nasdaq: 0
  - only in Yahoo Finance: 2015-01-02, 2015-01-05, 2015-01-06, 2015-01-07, 2015-01-08, 2015-01-09, 2015-01-12, 2015-01-13, 2015-01-14, 2015-01-15 …

| Field | median diff | max diff | days over tolerance |
|---|---|---|---|
| open | 0.000% | 0.83% (2017-05-17) | 1 (tol 0.5%) |
| close | 0.000% | 0.20% (2026-04-20) | 0 (tol 0.5%) |
| high | 0.000% | 1.27% (2019-08-14) | 1 (tol 1.0%) |
| low | 0.000% | 0.94% (2021-03-09) | 0 (tol 1.0%) |

Worst days (Yahoo Finance vs Nasdaq):
- 2017-05-17 open: 240.08 vs 238.10 (0.83%)
- 2019-08-14 high: 288.74 vs 292.46 (1.27%)

### Cleaning

- Highs/lows widened to include open/close: **0** days

## Nasdaq-100 — QQQ

Invesco QQQ (stands in for EQQQ / CNDX)

Main source: Yahoo Finance. Rows: 2999, 2015-01-02 → 2026-12-04

### Sanity checks

- Candles where high/low is outside open/close: **0**
- Candles with a zero or negative price: **0**
- Wicks more than 4% beyond the open/close (possible bad ticks): **3** low, **4** high
  - 2015-08-24: O 94.23 H 102.53 L 84.74 C 98.46
  - 2020-03-12: O 182.09 H 190.78 L 176.94 C 177.32
  - 2020-03-13: O 187.07 H 194.48 L 178.13 C 192.34
  - 2020-03-16: O 174.15 H 184.68 L 169.16 C 169.30
  - 2020-09-04: O 285.56 H 288.93 L 271.80 C 283.58
  - 2025-04-07: O 408.66 H 443.14 L 402.39 C 423.69
- Daily close moves larger than 7%: **8**
  - 2020-03-12: -9.2%
  - 2020-03-13: +8.5%
  - 2020-03-16: -12.0%
  - 2020-03-17: +7.6%
  - 2020-03-24: +7.7%
  - 2020-04-06: +7.1%
  - 2022-11-10: +7.4%
  - 2025-04-09: +12.0%
- Gaps longer than 4 calendar day(s): **0**
- Days with zero volume: **0**
- Dividends found: **47** (total 22.30 USD per share)

### Outlier scan

Statistical flags to look at by hand; most are real market events.

- Daily moves larger than 6x the 60-day volatility: **1**
  - 2025-04-09: +11.34%
- Spike then reversal the next day (both > 4x volatility): **0**
- Opening gaps larger than 6x volatility: **0**
- Opens equal to the previous day's open (possibly stale): **6**; closes unchanged from the day before: **2**; flat candles (O=H=L=C): **0**
- Monthly low below the month's lowest close: median 0.66%, largest 3.77% (2020-02). Monthly high above the highest close: median 0.34%, largest 2.54% (2019-08)
- Missing weekdays (holidays) per year: 2016: 4, 2017: 9, 2018: 10, 2019: 9, 2020: 9, 2021: 9, 2022: 9, 2023: 10, 2024: 10, 2025: 11, 2026: 9
- Duplicate dates: **0**

### Cross-check with Nasdaq

- Days compared: **2514**. Only in Yahoo Finance: 485, only in Nasdaq: 0
  - only in Yahoo Finance: 2015-01-02, 2015-01-05, 2015-01-06, 2015-01-07, 2015-01-08, 2015-01-09, 2015-01-12, 2015-01-13, 2015-01-14, 2015-01-15 …

| Field | median diff | max diff | days over tolerance |
|---|---|---|---|
| open | 0.000% | 0.19% (2020-04-02) | 0 (tol 0.5%) |
| close | 0.000% | 0.00% (2020-07-07) | 0 (tol 0.5%) |
| high | 0.000% | 0.63% (2019-10-02) | 0 (tol 1.0%) |
| low | 0.000% | 2.81% (2019-12-03) | 1 (tol 1.0%) |

Worst days (Yahoo Finance vs Nasdaq):
- 2019-12-03 low: 199.23 vs 193.78 (2.81%)

### Cleaning

- Highs/lows widened to include open/close: **0** days

## World (FTSE All-World) — VWRD.L

Vanguard FTSE All-World, USD, London. Same fund as VWCE (which only started in 2019).

Main source: Yahoo Finance. Rows: 3014, 2015-01-02 → 2026-12-04

### Sanity checks

- Candles where high/low is outside open/close: **250**
  - 2015-01-05: O 68.50 H 68.67 L 67.47 C 67.36
  - 2015-01-06: O 67.37 H 67.54 L 66.90 C 66.85
  - 2015-01-09: O 68.44 H 68.57 L 67.96 C 67.92
  - 2015-01-22: O 68.82 H 68.99 L 68.63 C 69.12
  - 2015-01-28: O 69.28 H 69.30 L 69.00 C 68.94
  - 2015-02-20: O 71.13 H 71.23 L 70.82 C 71.26
  - 2015-02-23: O 71.39 H 71.51 L 71.27 C 71.59
  - 2015-03-03: O 71.96 H 71.97 L 71.55 C 71.51
  - 2015-03-06: O 71.36 H 71.45 L 70.80 C 70.65
  - 2015-03-10: O 70.35 H 70.35 L 69.39 C 69.26
- Candles with a zero or negative price: **0**
- Wicks more than 4% beyond the open/close (possible bad ticks): **3** low, **13** high
  - 2015-12-09: O 66.59 H 66.94 L 44.19 C 66.72
  - 2020-03-16: O 71.06 H 71.30 L 66.00 C 69.64
  - 2020-03-17: O 71.54 H 71.54 L 66.79 C 69.65
  - 2020-03-23: O 63.57 H 67.00 L 62.80 C 63.48
  - 2024-12-27: O 139.69 H 150.00 L 138.48 C 138.85
  - 2025-01-02: O 137.79 H 146.42 L 137.30 C 137.67
  - 2025-02-20: O 144.54 H 153.17 L 144.00 C 144.18
  - 2025-03-04: O 139.90 H 150.10 L 137.35 C 137.58
  - 2025-04-07: O 117.62 H 126.00 L 117.50 C 121.10
  - 2025-04-28: O 135.23 H 142.72 L 134.98 C 135.11
  - 2025-05-27: O 144.06 H 151.00 L 143.93 C 144.55
  - 2025-09-24: O 160.79 H 170.76 L 160.14 C 160.14
  - 2025-10-07: O 162.82 H 172.85 L 162.20 C 162.22
  - 2025-11-13: O 165.91 H 175.38 L 164.02 C 164.24
  - 2025-11-24: O 159.90 H 167.96 L 159.31 C 160.92
- Daily close moves larger than 7%: **2**
  - 2020-03-12: -10.1%
  - 2020-03-24: +9.0%
- Gaps longer than 4 calendar day(s): **21**
  - 5 days before 2015-04-07
  - 5 days before 2015-12-29
  - 5 days before 2016-03-29
  - 5 days before 2016-12-28
  - 5 days before 2017-04-18
  - 5 days before 2017-12-27
  - 5 days before 2018-04-03
  - 5 days before 2019-04-23
  - 5 days before 2020-04-14
  - 5 days before 2020-12-29
  - 5 days before 2021-04-06
  - 5 days before 2021-12-29
  - 5 days before 2022-04-19
  - 5 days before 2022-06-06
  - 5 days before 2022-12-28
- Days with zero volume: **0**
- Dividends found: **47** (total 21.61 USD per share)

### Outlier scan

Statistical flags to look at by hand; most are real market events.

- Daily moves larger than 6x the 60-day volatility: **2**
  - 2018-02-06: -3.69%
  - 2020-03-12: -10.60%
- Spike then reversal the next day (both > 4x volatility): **1**
  - 2018-02-06: -3.69% then +2.25%
- Opening gaps larger than 6x volatility: **1**
  - 2016-11-09: previous close 68.35, open 64.49
- Opens equal to the previous day's open (possibly stale): **26**; closes unchanged from the day before: **15**; flat candles (O=H=L=C): **0**
- Monthly low below the month's lowest close: median 0.44%, largest 2.91% (2025-04). Monthly high above the highest close: median 0.33%, largest 6.00% (2025-09)
- Missing weekdays (holidays) per year: 2016: 3, 2017: 8, 2018: 8, 2019: 8, 2020: 8, 2021: 8, 2022: 10, 2023: 9, 2024: 8, 2025: 9, 2026: 6
- Duplicate dates: **0**

### Cross-check with EODHD

EODHD returned 252 days, 2025-12-08 → 2026-12-04.

- Days compared: **252**. Only in Yahoo Finance: 2762, only in EODHD: 0
  - only in Yahoo Finance: 2015-01-02, 2015-01-05, 2015-01-06, 2015-01-07, 2015-01-08, 2015-01-09, 2015-01-12, 2015-01-13, 2015-01-14, 2015-01-15 …

| Field | median diff | max diff | days over tolerance |
|---|---|---|---|
| open | 0.000% | 0.00% (2026-03-11) | 0 (tol 0.5%) |
| close | 0.000% | 0.00% (2026-03-12) | 0 (tol 0.5%) |
| high | 0.000% | 0.07% (2026-10-07) | 0 (tol 1.0%) |
| low | 0.000% | 0.18% (2026-03-02) | 0 (tol 1.0%) |

### Cleaning

- Highs/lows widened to include open/close: **250** days
- Bad highs/lows replaced (compared with VT on the same day): **25**
  - 2015-12-09: O 66.59 C 66.72; low 44.19 → 66.25
  - 2016-11-07: O 67.66 C 67.84; high 69.79 → 67.84
  - 2017-07-20: O 79.14 C 79.16; low 77.23 → 78.99
  - 2020-04-02: O 70.96 C 70.80; low 69.33 → 70.55
  - 2020-11-09: O 98.84 C 100.30; high 101.91 → 100.32
  - 2022-10-13: O 90.00 C 91.02; low 88.05 → 89.63
  - 2024-01-29: O 120.47 C 120.35; high 124.01 → 120.48
  - 2024-08-05: O 126.00 C 125.48; low 122.65 → 124.93
  - 2024-09-13: O 134.63 C 135.20; high 138.00 → 135.44
  - 2024-12-04: O 142.04 C 142.50; high 144.89 → 142.57
  - 2024-12-27: O 139.69 C 138.85; high 150.00 → 139.85
  - 2025-01-02: O 137.79 C 137.67; high 146.42 → 138.19
  - 2025-02-20: O 144.54 C 144.18; high 153.17 → 144.60
  - 2025-03-04: O 139.90 C 137.58; high 150.10 → 141.56
  - 2025-04-28: O 135.23 C 135.11; high 142.72 → 135.49
  - 2025-05-27: O 144.06 C 144.55; high 151.00 → 144.60
  - 2025-09-24: O 160.79 C 160.14; high 170.76 → 160.87
  - 2025-10-02: O 162.14 C 161.55; high 165.00 → 162.22
  - 2025-10-07: O 162.82 C 162.22; high 172.85 → 162.94
  - 2025-11-13: O 165.91 C 164.24; high 175.38 → 166.00
  - 2025-11-24: O 159.90 C 160.92; high 167.96 → 161.04
  - 2025-12-10: O 165.00 C 165.08; high 170.00 → 165.44
  - 2025-12-22: O 165.25 C 165.71; high 170.23 → 165.87
  - 2026-01-26: O 169.88 C 170.75; high 179.72 → 171.11
  - 2026-03-03: O 169.15 C 167.02; high 175.00 → 169.82

## Bitcoin — BTC-USD

Bitcoin in USD on Bitstamp, trades every day (UTC days)

Main source: Bitstamp. Rows: 4358, 2015-01-01 → 2026-12-06

### Sanity checks

- Candles where high/low is outside open/close: **0**
- Candles with a zero or negative price: **0**
- Wicks more than 8% beyond the open/close (possible bad ticks): **48** low, **15** high
  - 2015-01-14: O 227.01 H 230.89 L 152.40 C 171.41
  - 2015-01-15: O 172.00 H 233.90 L 168.50 C 210.98
  - 2015-01-26: O 254.67 H 309.90 L 254.67 C 274.80
  - 2015-11-04: O 404.55 H 502.00 L 368.11 C 408.00
  - 2015-11-05: O 407.99 H 448.79 L 364.37 C 385.50
  - 2016-06-23: O 600.51 H 632.67 L 540.17 C 624.91
  - 2016-08-02: O 606.84 H 613.03 L 465.28 C 540.00
  - 2017-01-05: O 1114.38 H 1136.72 L 885.41 C 1004.74
  - 2017-01-07: O 894.02 H 907.05 L 812.28 C 906.20
  - 2017-03-10: O 1190.99 H 1350.00 L 975.00 C 1116.97
  - 2017-05-25: O 2420.29 H 2760.10 L 2221.00 C 2292.53
  - 2017-05-26: O 2277.01 H 2599.12 L 2060.00 C 2279.82
  - 2017-05-27: O 2280.70 H 2339.94 L 1850.00 C 2042.00
  - 2017-06-15: O 2451.42 H 2516.20 L 2120.00 C 2424.91
  - 2017-08-15: O 4320.95 H 4400.00 L 3800.00 C 4155.67
- Daily close moves larger than 20%: **5**
  - 2015-01-14: -24.5%
  - 2015-01-15: +23.1%
  - 2017-07-20: +26.9%
  - 2017-12-07: +21.8%
  - 2020-03-12: -39.0%
- Gaps longer than 1 calendar day(s): **0**

### Outlier scan

Statistical flags to look at by hand; most are real market events.

- Daily moves larger than 6x the 60-day volatility: **7**
  - 2016-11-03: -7.96%
  - 2018-11-14: -11.23%
  - 2018-11-19: -16.04%
  - 2019-04-02: +16.94%
  - 2020-03-12: -49.40%
  - 2026-02-05: -15.06%
  - 2026-12-04: -14.99%
- Spike then reversal the next day (both > 4x volatility): **4**
  - 2017-01-04: +7.41% then -10.41%
  - 2020-03-12: -49.40% then +14.96%
  - 2025-03-02: +9.15% then -9.00%
  - 2026-02-05: -15.06% then +11.62%
- Opening gaps larger than 6x volatility: **0**
- Opens equal to the previous day's open (possibly stale): **1**; closes unchanged from the day before: **1**; flat candles (O=H=L=C): **0**
- Monthly low below the month's lowest close: median 2.62%, largest 25.76% (2020-03). Monthly high above the highest close: median 1.44%, largest 14.55% (2017-11)
- Missing days per year: none
- Duplicate dates: **0**

### Cross-check with Coinbase

Coinbase is another USD exchange. It has a few broken prints of its own (e.g. a near-zero low on 2017-04-15).

- Days compared: **4158**. Only in Bitstamp: 200, only in Coinbase: 0
  - only in Bitstamp: 2015-01-01, 2015-01-02, 2015-01-03, 2015-01-04, 2015-01-05, 2015-01-06, 2015-01-07, 2015-01-08, 2015-01-09, 2015-01-10 …

| Field | median diff | max diff | days over tolerance |
|---|---|---|---|
| open | 0.025% | 6.09% (2017-12-13) | 96 (tol 1.0%) |
| close | 0.025% | 6.41% (2026-11-13) | 91 (tol 1.0%) |
| high | 0.036% | 15.64% (2017-12-07) | 17 (tol 3.0%) |
| low | 0.044% | 1941566.67% (2017-04-15) | 35 (tol 3.0%) |

Worst days (Bitstamp vs Coinbase):
- 2017-12-13 open: 16650.01 vs 17730.12 (6.09%)
- 2017-09-05 open: 4282.53 vs 4498.46 (4.80%)
- 2017-12-10 open: 14601.01 vs 15309.99 (4.63%)
- 2017-12-08 open: 16599.99 vs 17390.01 (4.54%)
- 2017-05-17 open: 1700.01 vs 1777.49 (4.36%)
- 2026-11-13 close: 68225.90 vs 64113.26 (6.41%)
- 2017-12-12 close: 16650.01 vs 17730.12 (6.09%)
- 2017-09-04 close: 4277.00 vs 4498.25 (4.92%)
- 2017-12-09 close: 14607.49 vs 15309.98 (4.59%)
- 2017-12-07 close: 16599.99 vs 17390.01 (4.54%)
- 2017-12-07 high: 16615.62 vs 19697.00 (15.64%)
- 2017-12-08 high: 16666.66 vs 17777.69 (6.25%)
- 2017-12-10 high: 15385.00 vs 16300.00 (5.61%)
- 2017-12-06 high: 13700.00 vs 14425.00 (5.03%)
- 2015-11-14 high: 356.10 vs 339.57 (4.87%)
- 2017-04-15 low: 1165.00 vs 0.06 (1941566.67%)
- 2016-06-07 low: 563.00 vs 475.00 (18.53%)
- 2017-03-07 low: 1175.97 vs 1050.00 (12.00%)
- 2015-08-18 low: 221.11 vs 200.00 (10.56%)
- 2017-12-20 low: 15343.04 vs 14001.00 (9.59%)

### Cross-check with Yahoo Finance

Yahoo's crypto price is an average over many exchanges, so it differs more than two single exchanges differ from each other.

- Days compared: **4358**. Only in Bitstamp: 0, only in Yahoo Finance: 0

| Field | median diff | max diff | days over tolerance |
|---|---|---|---|
| open | 0.092% | 6.76% (2017-12-08) | 346 (tol 1.0%) |
| close | 0.096% | 7.26% (2017-12-07) | 341 (tol 1.0%) |
| high | 0.141% | 10.79% (2015-09-15) | 33 (tol 3.0%) |
| low | 0.290% | 12.43% (2016-08-02) | 84 (tol 3.0%) |

Worst days (Bitstamp vs Yahoo Finance):
- 2017-12-08 open: 16599.99 vs 17802.90 (6.76%)
- 2015-01-08 open: 276.80 vs 294.14 (5.89%)
- 2017-12-13 open: 16650.01 vs 17500.00 (4.86%)
- 2017-12-11 open: 14690.99 vs 15427.40 (4.77%)
- 2017-05-23 open: 2088.76 vs 2191.56 (4.69%)
- 2017-12-07 close: 16599.99 vs 17899.70 (7.26%)
- 2015-08-18 close: 224.80 vs 211.08 (6.50%)
- 2015-01-07 close: 276.80 vs 294.34 (5.96%)
- 2017-12-10 close: 14691.00 vs 15455.40 (4.95%)
- 2017-12-06 close: 13623.50 vs 14291.50 (4.67%)
- 2015-09-15 high: 231.21 vs 259.18 (10.79%)
- 2017-07-07 high: 2605.00 vs 2916.14 (10.67%)
- 2017-12-08 high: 16666.66 vs 18353.40 (9.19%)
- 2015-01-07 high: 276.80 vs 298.75 (7.35%)
- 2017-12-07 high: 16615.62 vs 17899.70 (7.17%)
- 2016-08-02 low: 465.28 vs 531.33 (12.43%)
- 2019-05-17 low: 6178.00 vs 7038.12 (12.22%)
- 2015-01-14 low: 152.40 vs 171.51 (11.14%)
- 2017-03-10 low: 975.00 vs 1077.25 (9.49%)
- 2017-12-09 low: 12701.05 vs 13674.90 (7.12%)

### Cleaning

- Highs/lows widened to include open/close: **0** days

