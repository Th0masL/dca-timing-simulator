/*
 * Investment simulator engine. No dependencies.
 * Works as a classic <script> (exposes window.Sim) and in Node (module.exports).
 *
 * Prices are dividend-adjusted daily candles, so reinvested dividends are
 * already inside the price. Fractional units are allowed. Optional fees per
 * trade: a fixed amount plus a % of the amount (taken out of the money spent).
 *
 * Rules (details in METHODS below)
 *  - The monthly budget arrives on the first weekday (Mon-Fri) of each month,
 *    for every method. Trades only happen on weekdays (Bitcoin trades at
 *    weekends: those days are skipped). Buys and sells are at the OPEN, except
 *    Perfect low / high, which use the month's intraday LOW / HIGH (hindsight).
 *  - Signals use the close of the previous trading day, so there is no look-ahead.
 *    For Bitcoin a Monday decision uses Sunday's close (a signal seen only on Saturday is not acted on).
 *  - Weekly DCA: a Monday whose next trading day falls after the period is bought on the last weekday.
 *  - Money that waits (Twice a year, Dip reserve, Value averaging) is bought on
 *    the last weekday of the period, so these methods end fully invested.
 *    RSI dip and SMA cross never wait longer than the month itself.
 *    The Trend filter can end in cash: that is part of the method.
 *  - Waiting cash earns nothing.
 *  - Portfolio value = units x close of each day + cash. Final value uses the
 *    close of the last trading day of the end month.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Sim = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // slot: categorical color slot (1-8); "bound" = grey dashed hindsight limit
  const METHODS = [
    { id: "dca", slot: 1, name: "Monthly DCA", short: "1st weekday",
      desc: "Buy for the full monthly budget on the first weekday (Monday to Friday) of each month, at the open; the next trading day if the market is closed." },
    { id: "weekly", slot: 2, name: "Weekly DCA", short: "every Monday",
      desc: "Split the monthly budget by the number of Mondays in the month; buy every Monday at the open (next trading day if closed; if that day is after the end of the period, the period's last weekday instead)." },
    { id: "low", slot: "bound", dash: [6, 4], name: "Perfect low", short: "hindsight",
      desc: "Buy the monthly budget at the lowest price of the month (intraday low, weekdays only). Impossible in practice: the best case." },
    { id: "high", slot: "bound", dash: [2, 3], name: "Perfect high", short: "hindsight",
      desc: "Buy the monthly budget at the highest price of the month (intraday high, weekdays only). The worst case." },
    { id: "semi", slot: 3, name: "Twice a year", short: "Jun + Dec",
      desc: "Save the monthly budget; buy with all saved cash on the first weekday of June and December, at the open. Whatever is still saved at the end is bought on the last weekday of the period." },
    { id: "rsi", slot: 4, name: "RSI dip", short: "RSI < 30", signal: true,
      desc: "Each month, the budget waits for the daily RSI to close below the level; then buy the next weekday at the open. If that does not happen, buy on the last weekday of the month." },
    { id: "sma", slot: 5, name: "SMA cross", short: "SMA20 < SMA50", signal: true,
      desc: "Each month, the budget waits for the fast SMA to close below the slow SMA; then buy the next weekday at the open. If that does not happen, buy on the last weekday of the month." },
    { id: "dip", slot: 6, name: "Dip reserve", short: "20% for dips",
      desc: "Buy most of the budget on the first weekday; put the rest in a reserve. Spend the whole reserve the weekday after the close is X% below its highest close of the last 12 months." },
    { id: "va", slot: 7, name: "Value averaging", short: "target +7%/yr",
      desc: "Aim for a portfolio value that grows by the budget each month plus a yearly growth rate. Each month buy what is missing (never sell), limited to the money saved so far." },
    { id: "trend", slot: 8, name: "Trend filter", short: "SMA200",
      desc: "Stay invested while the close is above its long SMA; sell everything the weekday after it closes below, and buy back the weekday after it closes above again. New money is invested only while above." },
  ];

  const DEFAULTS = { rsiPeriod: 14, rsiLevel: 30, smaFast: 20, smaSlow: 50,
    dipShare: 20, dipLevel: 10, vaGrowth: 7, trendN: 200, feeFixed: 0, feePct: 0 };

  /**
   * Allowed range of every setting: one source of truth for the page inputs, the URL hash and the engine.
   * dec = decimals kept (0 = whole numbers). options = the only values allowed.
   */
  const LIMITS = {
    budget: { min: 10, max: 1e7, dec: 0, step: 10 },
    rsiPeriod: { min: 2, max: 100, dec: 0 },
    rsiLevel: { min: 1, max: 99, dec: 0 },
    smaFast: { min: 2, max: 400, dec: 0 },
    smaSlow: { min: 3, max: 400, dec: 0 },
    dipShare: { min: 1, max: 100, dec: 0 },
    dipLevel: { min: 1, max: 80, dec: 0 },
    vaGrowth: { min: 0, max: 50, dec: 1, step: 0.5 },
    trendN: { min: 10, max: 400, dec: 0 },
    feeFixed: { min: 0, max: 100, dec: 2, step: 0.1 },
    feePct: { min: 0, max: 5, dec: 2, step: 0.05 },
    lumpAmount: { min: 100, max: 1e8, dec: 0, step: 100 },
    lumpMonths: { min: 1, max: 120, dec: 0, options: [3, 6, 12, 24, 36] },
  };

  /**
   * Clean one setting. Returns the value rounded to its allowed decimals, or null if it is not a number
   * or outside the allowed range. With clamp = true, out-of-range values are pulled into the range
   * instead (used by the engine, so it never runs on impossible settings).
   */
  function cleanSetting(name, value, clamp = false) {
    const L = LIMITS[name];
    let v = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
    if (!Number.isFinite(v)) return null;
    if (!L) return v;
    const f = Math.pow(10, L.dec);
    v = Math.round(v * f) / f;
    if (v < L.min || v > L.max) {
      if (!clamp) return null;
      v = Math.min(L.max, Math.max(L.min, v));
    }
    return v;
  }

  // ------------------------------------------------------------- indicators

  /** Wilder's RSI. out[i] uses closes up to and including i. NaN until enough data. */
  function rsi(c, n) {
    const out = new Array(c.length).fill(NaN);
    if (!(n >= 1) || c.length <= n) return out;
    const val = (g, l) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = val(g, l);
    for (let i = n + 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      g = (g * (n - 1) + Math.max(d, 0)) / n;
      l = (l * (n - 1) + Math.max(-d, 0)) / n;
      out[i] = val(g, l);
    }
    return out;
  }

  /** Simple moving average of the last n closes. NaN until enough data. */
  function sma(c, n) {
    const out = new Array(c.length).fill(NaN);
    if (!(n >= 1)) return out;
    let sum = 0;
    for (let i = 0; i < c.length; i++) {
      sum += c[i];
      if (i >= n) sum -= c[i - n];
      if (i >= n - 1) out[i] = sum / n;
    }
    return out;
  }

  /** Highest close of the last `days` calendar days (including today). */
  function rollingHigh(d, c, days) {
    const out = new Array(c.length).fill(NaN), q = [];
    const t = d.map((s) => Date.parse(s + "T00:00:00Z") / 864e5);
    for (let i = 0; i < c.length; i++) {
      while (q.length && c[q[q.length - 1]] <= c[i]) q.pop();
      q.push(i);
      while (t[q[0]] <= t[i] - days) q.shift();
      out[i] = c[q[0]];
    }
    return out;
  }

  /** Cached indicator arrays on a prepared data object. kind: rsi | sma | hi (n = calendar days). */
  function indicator(data, kind, n) {
    const key = kind + n;
    if (!data.ind[key]) {
      data.ind[key] = kind === "rsi" ? rsi(data.c, n) : kind === "hi" ? rollingHigh(data.d, data.c, n) : sma(data.c, n);
    }
    return data.ind[key];
  }

  // ------------------------------------------------------------- dates

  function ym(dateStr) { return dateStr.slice(0, 7); }

  function parseYM(s) { const [y, m] = s.split("-").map(Number); return { y, m }; }

  function fmtYM(y, m) { return `${y}-${String(m).padStart(2, "0")}`; }

  function addMonths(s, n) {
    const { y, m } = parseYM(s);
    const t = y * 12 + (m - 1) + n;
    return fmtYM(Math.floor(t / 12), (t % 12) + 1);
  }

  function monthsBetween(a, b) { // inclusive count from a to b
    const A = parseYM(a), B = parseYM(b);
    return (B.y - A.y) * 12 + (B.m - A.m) + 1;
  }

  function daysInMonth(s) { const { y, m } = parseYM(s); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  function mondaysOf(s) {
    const { y, m } = parseYM(s);
    const out = [];
    for (let d = 1; d <= daysInMonth(s); d++) {
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (dt.getUTCDay() === 1) out.push(dt.toISOString().slice(0, 10));
    }
    return out;
  }

  function dayMs(dateStr) { return Date.parse(dateStr + "T00:00:00Z"); }

  // ------------------------------------------------------------- data

  /** candles: {d:[], o:[], h:[], l:[], c:[]} (arrays, dates ascending, YYYY-MM-DD) */
  function prepare(candles) {
    const byMonth = new Map(); // "YYYY-MM" -> [first index, last index]
    candles.d.forEach((d, i) => {
      const k = ym(d);
      const r = byMonth.get(k);
      if (r) r[1] = i; else byMonth.set(k, [i, i]);
    });
    const months = [...byMonth.keys()];
    const dow = candles.d.map((d) => new Date(d + "T00:00:00Z").getUTCDay());
    const weekendTrading = dow.some((g) => g === 0 || g === 6); // Bitcoin-style data
    // A month is "full" if data continues after it (we have the next month). The last month is full only
    // if no trading day can be missing at its end: for a weekday market, no weekday after the last date;
    // for a 7-day market, the last date is the last day of the month.
    const fullMonths = months.slice(0, -1);
    const lastDate = candles.d[candles.d.length - 1];
    const lastMonth = months[months.length - 1];
    const dim = daysInMonth(lastMonth);
    let complete = Number(lastDate.slice(8)) === dim;
    if (!complete && !weekendTrading) {
      complete = true;
      for (let day = Number(lastDate.slice(8)) + 1; day <= dim; day++) {
        const g = new Date(`${lastMonth}-${String(day).padStart(2, "0")}T00:00:00Z`).getUTCDay();
        if (g !== 0 && g !== 6) { complete = false; break; }
      }
    }
    if (complete) fullMonths.push(lastMonth);
    // First month is full only if data starts on/near its 1st trading day; we keep the
    // rule simple: a month counts if it has data from its first 4 calendar days.
    if (fullMonths.length && Number(candles.d[0].slice(8)) > 4) fullMonths.shift();
    return { ...candles, byMonth, months: fullMonths, dow, ind: {} };
  }

  /** first index with date >= dateStr, searching from `from`; -1 if none */
  function firstOnOrAfter(data, dateStr, from = 0) {
    let lo = from, hi = data.d.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (data.d[mid] < dateStr) lo = mid + 1; else hi = mid; }
    return lo < data.d.length ? lo : -1;
  }

  // ------------------------------------------------------------- simulation

  const isWeekday = (data, i) => data.dow[i] >= 1 && data.dow[i] <= 5;

  /** Month layout inside [start, end]: trading range [a, b], first and last weekday fw / lw. */
  function monthLayout(data, start, nMonths) {
    const out = [];
    for (let k = 0; k < nMonths; k++) {
      const mo = addMonths(start, k);
      const r = data.byMonth.get(mo);
      if (!r) continue; // no trading at all that month (never happens with real data)
      const [a, b] = r;
      let fw = a; while (fw < b && !isWeekday(data, fw)) fw++;
      let lw = b; while (lw > a && !isWeekday(data, lw)) lw--;
      out.push({ mo, k, a, b, fw, lw });
    }
    return out;
  }

  /**
   * A wallet records money put in (contribs) and trades with fees.
   * buy(i, price, amount): spend `amount` cash (fee included) for units.
   * sellAll(i, price): sell every unit, cash = units x price - fee.
   */
  function wallet(opts) {
    const feeOf = (a) => Math.min(a, (opts.feeFixed || 0) + (a * (opts.feePct || 0)) / 100);
    return {
      units: 0, cash: 0, contribs: [], trades: [],
      add(i, amount) { this.cash += amount; this.contribs.push({ i, amount }); },
      buy(i, price, amount) {
        if (!(amount > 1e-9)) return;
        const fee = feeOf(amount), units = (amount - fee) / price;
        this.units += units; this.cash -= amount;
        this.trades.push({ side: "buy", i, price, amount, units, fee, cash: -amount });
      },
      sellAll(i, price) {
        if (!(this.units > 1e-12)) return;
        const gross = this.units * price, fee = feeOf(gross);
        this.cash += gross - fee;
        this.trades.push({ side: "sell", i, price, amount: gross, units: -this.units, fee, cash: gross - fee });
        this.units = 0;
      },
    };
  }

  /**
   * opts: { start, end, budget, series, + DEFAULTS (indicator, rule and fee settings) }
   * Money: the budget arrives on the first weekday of each month (for every method).
   * Buys and sells only happen on weekdays (Bitcoin trades at weekends: those days are skipped).
   * returns { start, end, i0, i1, months, methods: [{...METHODS[k], buys, sells, summary, value?, invested?}] }
   */
  /** Settings for the engine: defaults filled in, every value pulled into its allowed range. */
  function engineOpts(opts) {
    const o = { ...DEFAULTS, ...opts };
    for (const k of [...Object.keys(DEFAULTS), "budget"]) {
      if (k in o) { const v = cleanSetting(k, o[k], true); o[k] = v == null ? (DEFAULTS[k] ?? LIMITS[k].min) : v; }
    }
    return o;
  }

  /** start and end must be full months that exist in the data (a month still in progress is refused). */
  function checkPeriod(data, start, end) {
    if (monthsBetween(start, end) < 1) throw new Error("end month is before start month");
    if (!data.months.includes(start) || !data.months.includes(end)) throw new Error("choose full months that exist in the data");
  }

  function simulate(data, opts) {
    opts = engineOpts(opts);
    const budget = opts.budget;
    const start = opts.start, end = opts.end;
    checkPeriod(data, start, end);
    const nMonths = monthsBetween(start, end);
    const rs = data.byMonth.get(start), re = data.byMonth.get(end);
    const i0 = rs[0], i1 = re[1];
    const months = monthLayout(data, start, nMonths);
    const lastBuyDay = months[months.length - 1].lw; // last weekday of the period
    const W = {};
    for (const m of METHODS) W[m.id] = wallet(opts);
    const o = data.o;

    // indicators (signal at the close of day i-1 -> trade at the open of day i)
    const R = indicator(data, "rsi", opts.rsiPeriod);
    const F = indicator(data, "sma", opts.smaFast), S = indicator(data, "sma", opts.smaSlow);
    const T = indicator(data, "sma", opts.trendN);
    const HI = indicator(data, "hi", 365);
    const sig = {
      rsi: (i) => R[i] < opts.rsiLevel,
      sma: (i) => F[i] < S[i],
      dip: (i) => data.c[i] <= HI[i] * (1 - opts.dipLevel / 100),
      below: (i) => data.c[i] < T[i], // NaN (not enough data) -> false -> stay invested
    };
    const weekdaysOf = (m) => { const out = []; for (let i = m.fw; i <= m.lw; i++) if (isWeekday(data, i)) out.push(i); return out; };

    let semiPot = 0, dipReserve = 0, vaTarget = 0;
    const vaRate = Math.pow(1 + opts.vaGrowth / 100, 1 / 12);
    for (const m of months) {
      const { a, fw, lw } = m;
      for (const w of Object.values(W)) w.add(fw, budget);
      const days = weekdaysOf(m);

      // 1. Monthly DCA
      W.dca.buy(fw, o[fw], budget);

      // 2. Weekly DCA (every Monday; next trading day if closed)
      const mondays = mondaysOf(m.mo);
      for (const md of mondays) {
        let i = firstOnOrAfter(data, md, a);
        if (i < 0 || i > i1) i = lastBuyDay;
        W.weekly.buy(i, o[i], budget / mondays.length);
      }

      // 3./4. Perfect low / high (weekdays only)
      let il = fw, ih = fw;
      for (const i of days) {
        if (data.l[i] < data.l[il]) il = i;
        if (data.h[i] > data.h[ih]) ih = i;
      }
      W.low.buy(il, data.l[il], budget);
      W.high.buy(ih, data.h[ih], budget);

      // 5. Twice a year: savings bought on the first weekday of June and December
      semiPot += budget;
      const mm = parseYM(m.mo).m;
      if (mm === 6 || mm === 12) { W.semi.buy(fw, o[fw], semiPot); semiPot = 0; }

      // 6./7. RSI dip / SMA cross: this month's budget waits for the signal; last weekday = buy anyway
      for (const id of ["rsi", "sma"]) {
        for (const i of days) {
          if (i === lw || (i > 0 && sig[id](i - 1))) { W[id].buy(i, o[i], budget); break; }
        }
      }

      // 8. Dip reserve: most of the budget now, the reserve when the price is X% under its 1-year high
      W.dip.buy(fw, o[fw], budget * (1 - opts.dipShare / 100));
      dipReserve += budget * (opts.dipShare / 100);
      for (const i of days) {
        if (dipReserve > 1e-9 && i > 0 && sig.dip(i - 1)) { W.dip.buy(i, o[i], dipReserve); dipReserve = 0; }
      }

      // 9. Value averaging: buy what is missing to reach the target value (never sell; limited to savings)
      vaTarget = vaTarget * vaRate + budget;
      const va = W.va;
      va.buy(fw, o[fw], Math.max(0, Math.min(va.cash, vaTarget - va.units * o[fw])));

      // 10. Trend filter: invested while the close is above its SMA(trendN), in cash below it
      const tw = W.trend;
      for (const i of days) {
        const below = i > 0 && sig.below(i - 1);
        if (below && tw.units > 0) tw.sellAll(i, o[i]);
        if (!below && tw.cash > 1e-9) tw.buy(i, o[i], tw.cash);
      }
    }
    // savings still waiting at the end are bought on the last weekday, so every method is fully invested
    W.semi.buy(lastBuyDay, o[lastBuyDay], semiPot);
    W.dip.buy(lastBuyDay, o[lastBuyDay], dipReserve);
    W.va.buy(lastBuyDay, o[lastBuyDay], W.va.cash);

    const methods = METHODS.map((meta) => {
      const w = W[meta.id];
      const trades = w.trades.map((t) => ({ ...t, date: data.d[t.i] })).sort((x, y) => x.i - y.i);
      const contribs = w.contribs.map((c) => ({ ...c, date: data.d[c.i] }));
      return { ...meta, buys: trades.filter((t) => t.side === "buy"), sells: trades.filter((t) => t.side === "sell"),
        ...run(data, trades, contribs, i0, i1, opts.series !== false) };
    });

    const ref = methods[0].summary.value;
    for (const m of methods) m.summary.vsDca = m.summary.value / ref - 1;

    return { start, end, budget, months: nMonths, i0, i1, methods,
             firstDate: data.d[i0], lastDate: data.d[i1] };
  }

  /** trades: [{i, side, amount, units, fee, cash}] sorted by day; contribs: money put in [{i, amount, date}] */
  function run(data, trades, contribs, i0, i1, withSeries) {
    const n = i1 - i0 + 1;
    const value = withSeries ? new Array(n) : null;
    const invested = withSeries ? new Array(n) : null;
    let units = 0, put = 0, cash = 0, ti = 0, ci = 0, fees = 0, boughtAmount = 0, boughtUnits = 0;
    let worst = { pct: 0, date: data.d[i0] };
    for (let i = i0; i <= i1; i++) {
      while (ci < contribs.length && contribs[ci].i === i) { put += contribs[ci].amount; cash += contribs[ci].amount; ci++; }
      while (ti < trades.length && trades[ti].i === i) {
        const t = trades[ti++];
        units += t.units; cash += t.cash; fees += t.fee;
        if (t.side === "buy") { boughtAmount += t.amount; boughtUnits += t.units; }
      }
      const v = units * data.c[i] + cash;
      if (withSeries) { value[i - i0] = v; invested[i - i0] = put; }
      if (put > 0) {
        const pct = v / put - 1;
        if (pct < worst.pct) worst = { pct, date: data.d[i] };
      }
    }
    const cashLeft = Math.abs(cash) < 1e-6 ? 0 : cash;
    const finalValue = units * data.c[i1] + cashLeft;
    const flows = contribs.map((c) => ({ t: dayMs(c.date), a: -c.amount }));
    flows.push({ t: dayMs(data.d[i1]), a: finalValue });
    const summary = {
      invested: put, value: finalValue, profit: finalValue - put,
      profitPct: put > 0 ? finalValue / put - 1 : 0,
      units, avgPrice: boughtUnits > 0 ? boughtAmount / boughtUnits : 0, cashLeft, fees,
      xirr: xirr(flows), worst,
      buyCount: trades.filter((t) => t.side === "buy").length,
      sellCount: trades.filter((t) => t.side === "sell").length,
    };
    return withSeries ? { value, invested, summary } : { summary };
  }

  /**
   * Lump sum vs spreading: `amount` is available on the first weekday of `start`.
   * Lump: all bought that day. Spread: amount / n bought on the first weekday of each of the next n months
   * (the rest waits as cash). Value until the end of `end`.
   */
  function lumpVsSpread(data, opts) {
    const { start, end } = opts;
    const amount = Number(opts.amount);
    if (!(amount > 0)) throw new Error("the amount must be more than 0");
    checkPeriod(data, start, end);
    const fees = { feeFixed: cleanSetting("feeFixed", opts.feeFixed, true) || 0, feePct: cleanSetting("feePct", opts.feePct, true) || 0 };
    opts = { ...opts, ...fees };
    const nMonths = monthsBetween(start, end);
    const i0 = data.byMonth.get(start)[0], i1 = data.byMonth.get(end)[1];
    const months = monthLayout(data, start, nMonths);
    // whole months, at least 1, at most the length of the period
    const n = Math.min(Math.max(1, Math.round(Number(opts.months) || 1)), months.length);
    const lump = wallet(opts), spread = wallet(opts);
    const day0 = months[0].fw;
    lump.add(day0, amount); spread.add(day0, amount);
    lump.buy(day0, data.o[day0], amount);
    for (let k = 0; k < n; k++) { const i = months[k].fw; spread.buy(i, data.o[i], amount / n); }
    const one = (w) => {
      const trades = w.trades.map((t) => ({ ...t, date: data.d[t.i] }));
      const contribs = w.contribs.map((c) => ({ ...c, date: data.d[c.i] }));
      return { buys: trades, ...run(data, trades, contribs, i0, i1, opts.series !== false) };
    };
    return { start, end, n, i0, i1, lump: one(lump), spread: one(spread) };
  }

  /** lumpVsSpread for every start month (with at least `months` to go), end fixed. */
  function scanLump(data, end, opts) {
    const out = [];
    for (const s of data.months) {
      if (opts.minStart && s < opts.minStart) continue;
      if (monthsBetween(s, end) < Math.max(1, Math.round(Number(opts.months) || 1))) break;
      const r = lumpVsSpread(data, { ...opts, start: s, end, series: false });
      out.push({ start: s, lump: r.lump.summary.value, spread: r.spread.summary.value });
    }
    return out;
  }

  // ------------------------------------------------------------- XIRR

  /** Money-weighted yearly return. flows: [{t: ms, a: amount}] (negative = money in). */
  function xirr(flows) {
    if (flows.length < 2) return null;
    const t0 = flows[0].t;
    const yrs = flows.map((f) => (f.t - t0) / (365 * 864e5));
    const npv = (r) => flows.reduce((s, f, k) => s + f.a / Math.pow(1 + r, yrs[k]), 0);
    // Bisection on a wide bracket: robust for any sign pattern we produce
    // (all money in first, one value out at the end -> single root).
    let lo = -0.9999, hi = 1e9; // wide upper bound: one month of +70% is already +58,000% a year
    let flo = npv(lo), fhi = npv(hi);
    if (flo * fhi > 0) return null;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2, fm = npv(mid);
      if (Math.abs(fm) < 1e-9 || hi - lo < 1e-10) return mid;
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }

  // ------------------------------------------------------------- start-date scan

  /** For every start month from `opts.minStart` up to `end` minus minMonths, the summary per method. */
  function scanStarts(data, end, opts, minMonths = 12) {
    const out = [];
    for (const s of data.months) {
      if (opts.minStart && s < opts.minStart) continue;
      if (monthsBetween(s, end) < minMonths) break;
      const r = simulate(data, { ...opts, start: s, end, series: false });
      out.push({ start: s, methods: r.methods.map((m) => m.summary) });
    }
    return out;
  }

  return { METHODS, DEFAULTS, LIMITS, cleanSetting, prepare, simulate, scanStarts, lumpVsSpread, scanLump, xirr, rsi, sma, rollingHigh, indicator,
           mondaysOf, addMonths, monthsBetween };
});
