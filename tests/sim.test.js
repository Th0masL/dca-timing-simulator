// Run: node --test tests/*.test.js   (the glob is needed: `node --test tests/` fails)
const test = require("node:test");
const assert = require("node:assert/strict");
const Sim = require("../web/sim.js");

/** Build fake daily candles. price(dateStr, k) -> {o,h,l,c}. skip(dateStr) -> true to drop a day. */
function fake({ from, to, weekdaysOnly = true, skip = () => false, price }) {
  const d = [], o = [], h = [], l = [], c = [];
  let k = 0;
  for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 864e5) {
    const dt = new Date(t);
    const s = dt.toISOString().slice(0, 10);
    if (weekdaysOnly && (dt.getUTCDay() === 0 || dt.getUTCDay() === 6)) continue;
    if (skip(s)) continue;
    const p = price(s, k++);
    d.push(s); o.push(p.o); h.push(p.h); l.push(p.l); c.push(p.c);
  }
  return Sim.prepare({ d, o, h, l, c });
}

const flat = () => ({ o: 100, h: 100, l: 100, c: 100 });
const byId = (r, id) => r.methods.find((m) => m.id === id);

test("constant price: every method invests the same and makes 0", () => {
  const data = fake({ from: "2018-01-01", to: "2018-12-31", price: flat });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-12", budget: 500 });
  for (const m of r.methods) {
    assert.ok(Math.abs(m.summary.invested - 6000) < 1e-9, `${m.id} invested ${m.summary.invested}`);
    assert.ok(Math.abs(m.summary.profit) < 1e-9);
    assert.ok(Math.abs(m.summary.vsDca) < 1e-12);
  }
});

test("monthly DCA buys on the first trading day at the open; holiday moves it", () => {
  // 2018-01-01 is a Monday holiday -> buy 2018-01-02
  const data = fake({
    from: "2018-01-01", to: "2018-02-28", skip: (s) => s === "2018-01-01",
    price: (s, k) => ({ o: 100 + k, h: 101 + k, l: 99 + k, c: 100.5 + k }),
  });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-02", budget: 500 });
  const dca = byId(r, "dca");
  assert.deepEqual(dca.buys.map((b) => b.date), ["2018-01-02", "2018-02-01"]);
  assert.equal(dca.buys[0].price, data.o[0]);
  assert.equal(dca.buys[0].units, 500 / data.o[0]);
});

test("weekly DCA splits by the number of Mondays and shifts holidays", () => {
  assert.deepEqual(Sim.mondaysOf("2018-01"), ["2018-01-01", "2018-01-08", "2018-01-15", "2018-01-22", "2018-01-29"]);
  assert.equal(Sim.mondaysOf("2018-02").length, 4);
  const data = fake({
    from: "2018-01-01", to: "2018-02-28", skip: (s) => s === "2018-01-01" || s === "2018-01-15",
    price: flat,
  });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-02", budget: 500 });
  const w = byId(r, "weekly");
  assert.deepEqual(w.buys.slice(0, 5).map((b) => [b.date, b.amount]), [
    ["2018-01-02", 100], ["2018-01-08", 100], ["2018-01-16", 100], ["2018-01-22", 100], ["2018-01-29", 100],
  ]);
  assert.deepEqual(w.buys.slice(5).map((b) => b.amount), [125, 125, 125, 125]);
  assert.equal(w.summary.invested, 1000);
});

test("weekly DCA: a holiday on the last Monday of the month spills into the next month", () => {
  // 2021-05-31 is Memorial Day (Monday) -> buy Tuesday 2021-06-01
  const data = fake({ from: "2021-05-01", to: "2021-06-30", skip: (s) => s === "2021-05-31", price: flat });
  const r = Sim.simulate(data, { start: "2021-05", end: "2021-06", budget: 500 });
  const w = byId(r, "weekly");
  assert.ok(w.buys.some((b) => b.date === "2021-06-01" && b.amount === 100));
  assert.equal(w.summary.invested, 1000);
});

test("perfect low/high pick the intraday extremes of each month", () => {
  const data = fake({
    from: "2018-01-01", to: "2018-01-31",
    price: (s) => {
      if (s === "2018-01-10") return { o: 100, h: 101, l: 80, c: 100 };
      if (s === "2018-01-24") return { o: 100, h: 130, l: 99, c: 100 };
      return { o: 100, h: 102, l: 98, c: 100 };
    },
  });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-01", budget: 500 });
  assert.deepEqual([byId(r, "low").buys[0].date, byId(r, "low").buys[0].price], ["2018-01-10", 80]);
  assert.deepEqual([byId(r, "high").buys[0].date, byId(r, "high").buys[0].price], ["2018-01-24", 130]);
  // value at close 100: low method gained 25%, high method lost ~23%
  assert.ok(Math.abs(byId(r, "low").summary.profitPct - 0.25) < 1e-12);
  assert.ok(Math.abs(byId(r, "high").summary.profitPct - (100 / 130 - 1)) < 1e-12);
});

test("twice a year: savings bought in Jun and Dec", () => {
  const data = fake({ from: "2018-01-01", to: "2019-12-31", price: flat });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-12", budget: 500 });
  const semi = byId(r, "semi");
  assert.deepEqual(semi.buys.map((b) => [b.date, b.amount]), [["2018-06-01", 3000], ["2018-12-03", 3000]]);
  assert.equal(semi.summary.cashLeft, 0);
});

test("twice a year: leftover savings bought on the last day of the period", () => {
  const data = fake({ from: "2018-01-01", to: "2019-12-31", price: flat });
  let r = Sim.simulate(data, { start: "2018-03", end: "2018-09", budget: 500 });
  assert.deepEqual(byId(r, "semi").buys.map((b) => [b.date, b.amount]), [["2018-06-01", 2000], ["2018-09-28", 1500]]);
  for (const m of r.methods) assert.equal(m.summary.invested, 3500);
  assert.equal(byId(r, "semi").summary.cashLeft, 0);
  r = Sim.simulate(data, { start: "2018-07", end: "2018-08", budget: 500 });
  assert.deepEqual(byId(r, "semi").buys.map((b) => [b.date, b.amount]), [["2018-08-31", 1000]]);
});

test("bitcoin-style data (7 days a week) works", () => {
  const data = fake({ from: "2018-01-01", to: "2018-03-31", weekdaysOnly: false, price: flat });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-03", budget: 300 });
  assert.equal(byId(r, "dca").buys[0].date, "2018-01-01");
  for (const m of r.methods) assert.ok(Math.abs(m.summary.invested - 900) < 1e-9);
});

test("rising price: perfect low > monthly DCA > perfect high", () => {
  const data = fake({ from: "2018-01-01", to: "2019-12-31", price: (s, k) => {
    const p = 100 * Math.pow(1.001, k) * (1 + 0.05 * Math.sin(k / 3));
    return { o: p, h: p * 1.02, l: p * 0.98, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2019-12", budget: 500 });
  const v = (id) => byId(r, id).summary.value;
  assert.ok(v("low") > v("dca") && v("dca") > v("high"));
});

test("xirr: 1000 -> 1100 after one year is 10%", () => {
  const t = Date.parse("2018-01-01T00:00:00Z");
  const r = Sim.xirr([{ t, a: -1000 }, { t: t + 365 * 864e5, a: 1100 }]);
  assert.ok(Math.abs(r - 0.1) < 1e-6, String(r));
});

test("value series: invested steps up on buy days, value = units x close", () => {
  const data = fake({ from: "2018-01-01", to: "2018-02-28", price: (s, k) => ({ o: 50, h: 60, l: 40, c: 55 }) });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-02", budget: 500 });
  const dca = byId(r, "dca");
  assert.equal(dca.invested[0], 500);
  assert.ok(Math.abs(dca.value[0] - (500 / 50) * 55) < 1e-9);
  assert.equal(dca.invested[dca.invested.length - 1], 1000);
});

test("scanStarts returns one row per possible start month", () => {
  const data = fake({ from: "2018-01-01", to: "2019-12-31", price: flat });
  const rows = Sim.scanStarts(data, "2019-12", { budget: 500 }, 12);
  assert.equal(rows[0].start, "2018-01");
  assert.equal(rows[rows.length - 1].start, "2019-01");
});

test("real data files load and simulate (if web/data.js exists)", () => {
  const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
  const file = path.join(__dirname, "..", "web", "data.js");
  if (!fs.existsSync(file)) return;
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), ctx);
  for (const m of ctx.window.MARKET_DATA.markets) {
    const data = Sim.prepare(m);
    const end = data.months[data.months.length - 1];
    const r = Sim.simulate(data, { start: "2017-01", end, budget: 500 });
    const months = Sim.monthsBetween("2017-01", end);
    for (const x of r.methods) {
      assert.ok(Math.abs(x.summary.invested - 500 * months) < 1e-6, `${m.id} ${x.id}`);
      assert.ok(Number.isFinite(x.summary.value) && x.summary.value > 0);
    }
    const v = (id) => r.methods.find((x) => x.id === id).summary.value;
    assert.ok(v("low") > v("dca") && v("dca") > v("high"), `${m.id}: low > dca > high`);
  }
});

test("sma: simple average of the last n closes", () => {
  const out = Sim.sma([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(out[0]) && Number.isNaN(out[1]));
  assert.deepEqual(out.slice(2), [2, 3, 4]);
});

test("rsi: Wilder's method matches a hand calculation", () => {
  // 3-day RSI. Changes: +1, +1, -1 -> first avg gain 2/3, avg loss 1/3 -> RSI 66.67
  // next change +2: gain (2/3*2+2)/3 = 10/9, loss (1/3*2+0)/3 = 2/9 -> RSI 83.33
  const out = Sim.rsi([10, 11, 12, 11, 13], 3);
  assert.ok(Number.isNaN(out[2]));
  assert.ok(Math.abs(out[3] - 200 / 3) < 1e-9, String(out[3]));
  assert.ok(Math.abs(out[4] - 250 / 3) < 1e-9, String(out[4]));
  assert.equal(Sim.rsi([1, 2, 3, 4, 5], 3)[4], 100); // only gains
  assert.equal(Sim.rsi([5, 5, 5, 5, 5], 3)[4], 50);  // no movement
});

test("RSI dip: waits for the signal inside the month, else buys on the last weekday", () => {
  // Flat at 100 (RSI 50), then a sharp fall on 2018-03-14..16, then flat again.
  const data = fake({ from: "2017-06-01", to: "2018-06-30", price: (s) => {
    let p = 100;
    if (s >= "2018-03-14") p = 90;
    if (s >= "2018-03-15") p = 80;
    if (s >= "2018-03-16") p = 70;
    return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-06", budget: 500 });
  const m = byId(r, "rsi");
  // Jan, Feb: no signal -> last weekday. Mar: RSI < 30 at the close of 03-14 -> buy 03-15 at the open (80).
  // Apr-Jun: RSI stays 0 after the fall -> buy on the first weekday.
  assert.deepEqual(m.buys.map((b) => [b.date, b.amount]), [
    ["2018-01-31", 500], ["2018-02-28", 500], ["2018-03-15", 500], ["2018-04-02", 500], ["2018-05-01", 500], ["2018-06-01", 500],
  ]);
  assert.equal(m.buys[2].price, 80);
  assert.equal(m.summary.cashLeft, 0);
});

test("RSI dip: never a signal -> every month bought on its last weekday, nothing left in cash", () => {
  const data = fake({ from: "2017-06-01", to: "2018-12-31", price: (s, k) => {
    const p = 100 + k * 0.1; return { o: p, h: p, l: p, c: p }; // steady rise: RSI 100
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-12", budget: 500 });
  const m = byId(r, "rsi");
  assert.equal(m.buys.length, 12);
  for (const b of m.buys) assert.equal(data.byMonth.get(b.date.slice(0, 7))[1], b.i, `${b.date} is the month's last day`);
  assert.equal(m.summary.cashLeft, 0);
});

test("SMA cross: each buy follows a signal or is the month's last weekday", () => {
  const data = fake({ from: "2017-11-01", to: "2018-04-30", price: (s, k) => {
    const p = s <= "2018-02-28" ? 100 + k : 100 + k - 2 * (k - 85);
    return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-04", budget: 500, smaFast: 3, smaSlow: 6 });
  const m = byId(r, "sma");
  const f = Sim.sma(data.c, 3), sl = Sim.sma(data.c, 6);
  assert.equal(m.buys.length, 4);
  for (const b of m.buys) {
    const last = data.byMonth.get(b.date.slice(0, 7))[1];
    assert.ok(f[b.i - 1] < sl[b.i - 1] || b.i === last, `no reason to buy on ${b.date}`);
  }
  assert.deepEqual(m.buys.slice(0, 2).map((b) => b.date), ["2018-01-31", "2018-02-28"]); // rising: no signal
  assert.ok(m.buys[2].date < "2018-03-31"); // falling in March: signal before the month ends
});

test("7-day market: signals are acted on weekdays only, perfect low ignores weekend lows", () => {
  // drop on Saturday 2018-03-10, flat after; a very low wick on Sunday 2018-03-04
  const data = fake({ from: "2017-10-01", to: "2018-04-30", weekdaysOnly: false, price: (s) => {
    const p = s >= "2018-03-10" ? 70 : 100;
    return { o: p, h: p, l: s === "2018-03-04" ? 1 : p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-03", end: "2018-03", budget: 500 });
  const all = r.methods.flatMap((m) => [...m.buys, ...m.sells]);
  for (const t of all) assert.ok(data.dow[t.i] >= 1 && data.dow[t.i] <= 5, `weekend trade ${t.date}`);
  assert.equal(byId(r, "rsi").buys[0].date, "2018-03-12"); // the fall shows at the weekend; Monday uses Sunday's close
  assert.equal(byId(r, "low").buys[0].price, 70);
});

test("dip reserve: part bought monthly, reserve bought after a fall from the 1-year high", () => {
  const data = fake({ from: "2017-01-01", to: "2018-06-30", price: (s) => {
    const p = s >= "2018-04-10" ? 85 : 100; return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-06", budget: 500, dipShare: 20, dipLevel: 10 });
  const m = byId(r, "dip");
  // 80% (400) on each first weekday; the reserve (4 x 100) after the close of 04-10 is 15% under the high,
  // then each new 100 right away while the price stays down
  assert.deepEqual(m.buys.map((b) => [b.date, b.amount]), [
    ["2018-01-01", 400], ["2018-02-01", 400], ["2018-03-01", 400], ["2018-04-02", 400], ["2018-04-11", 400],
    ["2018-05-01", 400], ["2018-05-01", 100], ["2018-06-01", 400], ["2018-06-01", 100],
  ]);
  assert.equal(m.summary.invested, 3000);
  assert.equal(m.summary.cashLeft, 0);
});

test("dip reserve: no dip -> reserve bought on the last weekday of the period", () => {
  const data = fake({ from: "2017-01-01", to: "2018-06-30", price: flat });
  const m = byId(Sim.simulate(data, { start: "2018-01", end: "2018-06", budget: 500 }), "dip");
  assert.deepEqual(m.buys.at(-1).date, "2018-06-29");
  assert.equal(m.buys.at(-1).amount, 600);
  assert.equal(m.summary.cashLeft, 0);
});

test("value averaging: buys what is missing to the target, limited to savings", () => {
  // price doubles in February: the target (0% growth) is reached without buying in March
  const data = fake({ from: "2018-01-01", to: "2018-04-30", price: (s) => {
    const p = s >= "2018-02-15" ? 200 : 100; return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-04", budget: 500, vaGrowth: 0 });
  const m = byId(r, "va");
  // Jan: target 500 -> buy 500 (5 units). Feb: target 1000, value 500 -> 500. Mar: 1500 vs 10 units x 200 = 2000 -> 0.
  // Apr: 2000 vs 2000 -> 0. The 1000 saved is bought on the last weekday.
  assert.deepEqual(m.buys.map((b) => [b.date, b.amount]), [["2018-01-01", 500], ["2018-02-01", 500], ["2018-04-30", 1000]]);
  assert.equal(m.summary.cashLeft, 0);
});

test("trend filter: sells below the SMA, keeps cash, buys back above", () => {
  const data = fake({ from: "2018-01-01", to: "2018-06-30", price: (s, k) => {
    let p = 100 + k;                       // rising
    if (s >= "2018-03-01") p = 160 - (k - 42) * 2; // falling in March
    if (s >= "2018-04-01") p = 120 + (k - 64) * 2; // rising again from April
    return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-02", end: "2018-06", budget: 500, trendN: 5 });
  const m = byId(r, "trend");
  const T = Sim.sma(data.c, 5);
  assert.equal(m.sells.length, 1);
  const sell = m.sells[0];
  assert.ok(sell.date >= "2018-03-01" && sell.date < "2018-04-01", sell.date);
  assert.ok(data.c[sell.i - 1] < T[sell.i - 1]);
  const back = m.buys.find((b) => b.i > sell.i);
  assert.ok(back && back.date >= "2018-04-01" && data.c[back.i - 1] >= T[back.i - 1], "buys back after the trend turns");
  assert.equal(m.summary.invested, 2500);
});

test("fees: fixed + % taken out of every trade", () => {
  const data = fake({ from: "2018-01-01", to: "2018-03-31", price: flat });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-03", budget: 500, feeFixed: 1, feePct: 0.5 });
  const d = byId(r, "dca");
  assert.ok(Math.abs(d.buys[0].units - (500 - 1 - 2.5) / 100) < 1e-12);
  assert.ok(Math.abs(d.summary.fees - 3 * 3.5) < 1e-9);
  assert.ok(Math.abs(d.summary.value - (1500 - 10.5)) < 1e-9);
  const w = byId(r, "weekly");
  assert.ok(w.summary.fees > d.summary.fees); // more trades, more fixed fees
});

test("lump sum vs spread: same money; rising price favours all at once", () => {
  const flatData = fake({ from: "2018-01-01", to: "2018-12-31", price: flat });
  let r = Sim.lumpVsSpread(flatData, { start: "2018-01", end: "2018-12", amount: 12000, months: 6 });
  assert.equal(r.spread.buys.length, 6);
  assert.ok(Math.abs(r.lump.summary.value - 12000) < 1e-9 && Math.abs(r.spread.summary.value - 12000) < 1e-9);
  const up = fake({ from: "2018-01-01", to: "2018-12-31", price: (s, k) => { const p = 100 + k; return { o: p, h: p, l: p, c: p }; } });
  r = Sim.lumpVsSpread(up, { start: "2018-01", end: "2018-12", amount: 12000, months: 6 });
  assert.ok(r.lump.summary.value > r.spread.summary.value);
  assert.equal(r.lump.summary.invested, 12000);
  const rows = Sim.scanLump(up, "2018-12", { amount: 1000, months: 6 });
  assert.equal(rows.length, 7); // starts Jan..Jul
});

test("monthly DCA on a 7-day market skips a weekend 1st", () => {
  // 2018-09-01 is a Saturday, 2018-07-01 a Sunday, 2018-08-01 a Wednesday
  const data = fake({ from: "2018-07-01", to: "2018-10-31", weekdaysOnly: false, price: flat });
  const r = Sim.simulate(data, { start: "2018-07", end: "2018-09", budget: 500 });
  assert.deepEqual(byId(r, "dca").buys.map((b) => b.date), ["2018-07-02", "2018-08-01", "2018-09-03"]);
  for (const m of r.methods) assert.equal(m.summary.invested, 1500);
});

// ------------------------------------------------------------- edge cases found in review

const series = (from, to, opts = {}) => fake({ from, to, ...opts, price: opts.price || flat });

test("prepare: when is the last month complete?", () => {
  // weekday market ending Friday 2018-06-29: only weekend days left in June -> June is complete
  assert.equal(series("2018-01-01", "2018-06-30").months.at(-1), "2018-06");
  // weekday market ending Wed 2018-06-27: Thu/Fri missing -> June is not complete
  assert.equal(series("2018-01-01", "2018-06-27").months.at(-1), "2018-05");
  // 7-day market must reach the last calendar day
  assert.equal(series("2018-01-01", "2018-06-29", { weekdaysOnly: false }).months.at(-1), "2018-05");
  assert.equal(series("2018-01-01", "2018-06-30", { weekdaysOnly: false }).months.at(-1), "2018-06");
  // data starting late in a month: that first month is dropped
  assert.equal(series("2018-01-10", "2018-06-30").months[0], "2018-02");
});

test("simulate refuses a month that is not complete", () => {
  const data = series("2018-01-01", "2018-03-14");
  assert.throws(() => Sim.simulate(data, { start: "2018-01", end: "2018-03", budget: 500 }), /full months/);
  assert.throws(() => Sim.lumpVsSpread(data, { start: "2018-01", end: "2018-03", amount: 1000, months: 3 }), /full months/);
});

test("rollingHigh: a close exactly 365 days old is no longer in the window", () => {
  const d = ["2017-01-01", "2017-06-01", "2018-01-01"], c = [200, 100, 50];
  const hi = Sim.rollingHigh(d, c, 365);
  assert.deepEqual(hi, [200, 200, 100]);
});

test("weekly DCA: a holiday Monday at the very end of the period is bought on the last weekday", () => {
  // Memorial Day 2021-05-31 (Monday, closed); the next trading day is in June, after the period
  const data = series("2021-05-01", "2021-06-30", { skip: (s) => s === "2021-05-31" });
  const w = byId(Sim.simulate(data, { start: "2021-05", end: "2021-05", budget: 500 }), "weekly");
  assert.deepEqual(w.buys.map((b) => b.date), ["2021-05-03", "2021-05-10", "2021-05-17", "2021-05-24", "2021-05-28"]);
  assert.equal(w.summary.cashLeft, 0);
});

test("7-day market: a signal seen only on Saturday is not acted on (Monday uses Sunday's close)", () => {
  const data = fake({ from: "2018-01-01", to: "2018-04-30", weekdaysOnly: false, price: (s) => {
    const p = s === "2018-03-10" ? 60 : 100; return { o: p, h: p, l: p, c: p };
  } });
  const R = Sim.rsi(data.c, 2), sat = data.d.indexOf("2018-03-10");
  assert.ok(R[sat] < 30 && R[sat + 1] >= 30, "RSI below 30 only on Saturday");
  const m = byId(Sim.simulate(data, { start: "2018-03", end: "2018-03", budget: 500, rsiPeriod: 2 }), "rsi");
  assert.equal(m.buys[0].date, "2018-03-30"); // last weekday of March
});

test("trend filter with fees: a sale pays the % fee, the cash is the sale minus the fee", () => {
  const data = fake({ from: "2018-01-01", to: "2018-06-30", price: (s, k) => {
    let p = 100 + k;
    if (s >= "2018-03-01") p = 160 - (k - 42) * 2;
    return { o: p, h: p, l: p, c: p };
  } });
  const m = byId(Sim.simulate(data, { start: "2018-02", end: "2018-03", budget: 500, trendN: 5, feePct: 1 }), "trend");
  assert.equal(m.sells.length, 1);
  const sell = m.sells[0];
  assert.ok(Math.abs(sell.fee - sell.amount * 0.01) < 1e-9);
  assert.ok(Math.abs(sell.cash - sell.amount * 0.99) < 1e-9);
  const buyFees = m.buys.reduce((t, b) => t + b.fee, 0);
  assert.ok(Math.abs(m.summary.fees - buyFees - sell.fee) < 1e-9);
});

test("with fees, every method except the trend filter invests the same and ends with no cash", () => {
  const data = fake({ from: "2017-01-01", to: "2019-12-31", price: (s, k) => {
    const p = 100 * (1 + 0.2 * Math.sin(k / 15)) * Math.pow(1.0005, k);
    return { o: p, h: p * 1.01, l: p * 0.99, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2019-12", budget: 500, feeFixed: 1, feePct: 0.1 });
  for (const m of r.methods) {
    assert.equal(m.summary.invested, 12000, m.id);
    if (m.id !== "trend") assert.equal(m.summary.cashLeft, 0, m.id);
    assert.ok(m.summary.fees > 0, m.id);
  }
});

test("yearly return (XIRR) uses the dates the money arrived, also for methods that wait", () => {
  const data = fake({ from: "2018-01-01", to: "2018-12-31", price: (s, k) => { const p = 100 + k; return { o: p, h: p, l: p, c: p }; } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-12", budget: 500 });
  const semi = byId(r, "semi");
  const flows = r.methods[0].buys.map((b) => ({ t: Date.parse(b.date + "T00:00:00Z"), a: -500 })); // DCA buys on arrival
  flows.push({ t: Date.parse("2018-12-31T00:00:00Z"), a: semi.summary.value });
  assert.ok(Math.abs(Sim.xirr(flows) - semi.summary.xirr) < 1e-9);
  assert.ok(semi.summary.xirr < r.methods[0].summary.xirr); // waiting in a rising market costs
});

test("xirr works for one month with a huge gain", () => {
  const t = Date.parse("2018-01-01T00:00:00Z");
  const v = Sim.xirr([{ t, a: -100 }, { t: t + 30 * 864e5, a: 170 }]);
  assert.ok(Number.isFinite(v) && v > 100, String(v));
});

test("settings: invalid values are refused, the engine pulls them into range", () => {
  assert.equal(Sim.cleanSetting("rsiPeriod", "14.5"), 15);
  assert.equal(Sim.cleanSetting("rsiPeriod", "0"), null);
  assert.equal(Sim.cleanSetting("dipShare", 200), null);
  assert.equal(Sim.cleanSetting("feePct", "abc"), null);
  assert.equal(Sim.cleanSetting("feePct", ""), null);
  assert.equal(Sim.cleanSetting("vaGrowth", 7.25), 7.3);
  assert.equal(Sim.cleanSetting("dipShare", 200, true), 100);
  const data = fake({ from: "2017-01-01", to: "2018-06-30", price: (s, k) => {
    const p = 100 * (1 + 0.15 * Math.sin(k / 10)); return { o: p, h: p, l: p, c: p };
  } });
  const r = Sim.simulate(data, { start: "2018-01", end: "2018-06", budget: 500, dipShare: 200, rsiPeriod: 14.5, smaFast: 0, trendN: 3 });
  for (const m of r.methods) {
    assert.equal(m.summary.invested, 3000, m.id);
    assert.ok(m.summary.cashLeft >= -1e-9, `${m.id} negative cash`);
  }
  assert.ok(Sim.indicator(data, "rsi", 15).some(Number.isFinite), "RSI computed with the rounded period");
});

test("lump sum vs spread: months are whole, at least 1, at most the period; the amount must be > 0", () => {
  const data = series("2018-01-01", "2018-06-30");
  const n = (months) => Sim.lumpVsSpread(data, { start: "2018-01", end: "2018-06", amount: 6000, months }).n;
  assert.equal(n(0.5), 1);
  assert.equal(n(0), 1);
  assert.equal(n(36), 6);
  const r = Sim.lumpVsSpread(data, { start: "2018-01", end: "2018-06", amount: 6000, months: 1.5 });
  assert.equal(r.spread.buys.reduce((t, b) => t + b.amount, 0), 6000);
  assert.ok(r.spread.summary.cashLeft >= 0);
  assert.throws(() => Sim.lumpVsSpread(data, { start: "2018-01", end: "2018-06", amount: 0, months: 3 }), /more than 0/);
});

