/* global uPlot, Sim, MARKET_DATA, UI */
/* Markets page: the same Monthly DCA plan in every market, on one chart. */
(function () {
  "use strict";

  const { $, usd0, money, moneyShort, pct, cls, ymLabel, dateLabel, ts, isYm, css, baseOpts, draw } = UI;

  // ------------------------------------------------------------- data

  const markets = MARKET_DATA.markets.map((m, k) => ({ ...m, slot: k + 1, data: Sim.prepare(m) }));
  const MIN_START = "2017-01"; // earlier data is only used to warm up the indicators on the other page
  const DEFAULT_START = "2017-01";
  // Only months that are full in every market can be compared.
  const MONTHS = markets
    .map((m) => m.data.months.filter((x) => x >= MIN_START))
    .reduce((a, b) => a.filter((x) => b.includes(x)));
  const shortName = (m) => m.name.replace(" (FTSE All-World)", "");
  const colorOf = (m) => css(`--series-${m.slot}`);

  const state = { start: DEFAULT_START, end: null, budget: 500, hidden: new Set(), log: false };

  // URL hash keeps the scenario, so it can be bookmarked. Missing or invalid values fall back to the defaults.
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const ids = new Set(markets.map((m) => m.id));
    state.start = isYm(p.get("s")) ? p.get("s") : DEFAULT_START;
    state.end = isYm(p.get("e")) ? p.get("e") : null; // null = latest full month
    state.budget = (p.has("b") && Sim.cleanSetting("budget", p.get("b"))) || 500;
    state.hidden = new Set((p.get("h") || "").split(",").filter((id) => ids.has(id)));
    state.log = p.get("log") === "1";
  }
  function writeHash() {
    const p = new URLSearchParams({ s: state.start, e: state.end, b: state.budget });
    if (state.hidden.size) p.set("h", [...state.hidden].join(","));
    if (state.log) p.set("log", "1");
    history.replaceState(null, "", "#" + p.toString());
  }

  // ------------------------------------------------------------- controls

  function syncMonths() {
    const last = MONTHS[MONTHS.length - 1];
    if (!state.end || !MONTHS.includes(state.end)) state.end = last;
    if (!MONTHS.includes(state.start)) state.start = MONTHS.includes(DEFAULT_START) ? DEFAULT_START : MONTHS[0];
    if (state.start > state.end) state.start = state.end;
    UI.fillMonths($("start"), MONTHS, state.start);
    UI.fillMonths($("end"), MONTHS.filter((m) => m >= state.start), state.end);
  }

  function buildChips() {
    const box = $("market-chips");
    box.innerHTML = "";
    for (const m of markets) {
      const lab = document.createElement("label");
      lab.className = "chip" + (state.hidden.has(m.id) ? " off" : "");
      lab.title = `${m.ticker} — ${m.note}`;
      lab.style.setProperty("--c", colorOf(m));
      lab.innerHTML = `<input type="checkbox" ${state.hidden.has(m.id) ? "" : "checked"}>` +
        `<span class="sw" style="background:${colorOf(m)}"></span>${shortName(m)}`;
      lab.querySelector("input").onchange = (e) => {
        if (e.target.checked) state.hidden.delete(m.id); else state.hidden.add(m.id);
        update();
      };
      box.appendChild(lab);
    }
  }

  $("start").onchange = (e) => { state.start = e.target.value; syncMonths(); update(); };
  $("end").onchange = (e) => { state.end = e.target.value; update(); };
  const L = Sim.LIMITS.budget;
  Object.assign($("budget"), { min: L.min, max: L.max, step: L.step });
  $("budget").onchange = (e) => {
    const v = Sim.cleanSetting("budget", e.target.value);
    if (v != null) state.budget = v; // invalid input: keep the previous value
    e.target.value = state.budget;
    update();
  };
  $("logscale").onchange = (e) => { state.log = e.target.checked; update(); };
  UI.initTheme(() => { buildChips(); update(); });

  // ------------------------------------------------------------- simulation

  /** Monthly DCA in every market for the chosen period. */
  function runAll() {
    return markets.map((m) => {
      const r = Sim.simulate(m.data, { budget: state.budget, start: state.start, end: state.end });
      const dca = r.methods.find((x) => x.id === "dca");
      const dates = m.data.d.slice(r.i0, r.i1 + 1);
      let peak = 0, fall = { pct: 0, date: dates[0] };
      dca.value.forEach((v, k) => {
        if (v > peak) peak = v;
        else if (peak > 0 && v / peak - 1 < fall.pct) fall = { pct: v / peak - 1, date: dates[k] };
      });
      return { m, r, dca, dates, fall };
    });
  }

  /**
   * One time axis for all markets: every date on which at least one market traded. On a day a market
   * is closed (weekend, holiday), its value is the last known one; before its first day it is empty.
   */
  function alignSeries(runs) {
    const xsDates = [...new Set(runs.flatMap((x) => x.dates))].sort();
    const fwd = (x, arr) => {
      const out = new Array(xsDates.length).fill(null);
      let k = 0, last = null;
      xsDates.forEach((d, j) => {
        while (k < x.dates.length && x.dates[k] <= d) last = arr[k++];
        out[j] = last;
      });
      return out;
    };
    const value = runs.map((x) => fwd(x, x.dca.value));
    const invested = runs.map((x) => fwd(x, x.dca.invested));
    // money put in: the same budget each month in every market; take the first market that received it
    const put = xsDates.map((d, j) => Math.max(...invested.map((a) => a[j] || 0)));
    return { xs: xsDates.map(ts), value, invested, put };
  }

  // ------------------------------------------------------------- render

  function lineSeries(m, fmt, extra = {}) {
    return { label: shortName(m), stroke: colorOf(m), width: 2, show: !state.hidden.has(m.id),
      value: (u, v) => (v == null ? "–" : fmt(v)), ...extra };
  }

  function renderSummary(runs) {
    const tb = $("summary").querySelector("tbody");
    tb.innerHTML = runs.map(({ m, dca, fall }) => {
      const s = dca.summary;
      return `<tr class="${state.hidden.has(m.id) ? "hidden-method" : ""}" title="${m.ticker} — ${m.note}">
        <td><span class="sw" style="background:${colorOf(m)}"></span>${shortName(m)}<small>${m.ticker}</small></td>
        <td class="num">${s.buyCount}</td>
        <td class="num">${money(s.invested)}</td>
        <td class="num"><b>${money(s.value)}</b></td>
        <td class="num ${cls(s.profit)}">${money(s.profit)} <small>${pct(s.profitPct)}</small></td>
        <td class="num">${pct(s.xirr, 2, false)}</td>
        <td class="num ${cls(s.worst.pct)}">${s.worst.pct < 0 ? `${pct(s.worst.pct)} <small>${dateLabel(s.worst.date)}</small>` : "never below"}</td>
        <td class="num ${cls(fall.pct)}">${fall.pct < 0 ? `${pct(fall.pct)} <small>${dateLabel(fall.date)}</small>` : "–"}</td>
      </tr>`;
    }).join("");

    const shown = runs.filter((x) => !state.hidden.has(x.m.id));
    const kpi = (label, value, sub, hero) =>
      `<div class="kpi${hero ? " hero" : ""}"><div class="k-label">${label}</div><div class="k-value">${value}</div><div class="k-sub">${sub}</div></div>`;
    const first = runs[0];
    const items = [kpi("Money put in", money(first.dca.summary.invested), `${usd0.format(state.budget)} × ${first.r.months} months, in each market`)];
    if (shown.length) {
      const best = shown.reduce((a, b) => (b.dca.summary.value > a.dca.summary.value ? b : a));
      const worst = shown.reduce((a, b) => (b.dca.summary.value < a.dca.summary.value ? b : a));
      const calmest = shown.reduce((a, b) => (b.fall.pct > a.fall.pct ? b : a));
      items.push(
        kpi("Highest final value", shortName(best.m), `${money(best.dca.summary.value)} · ${pct(best.dca.summary.xirr, 2, false)} a year`, true),
        kpi("Lowest final value", shortName(worst.m), `${money(worst.dca.summary.value)} · ${pct(worst.dca.summary.xirr, 2, false)} a year`),
        kpi("Smallest fall", shortName(calmest.m), `its biggest fall was ${pct(calmest.fall.pct)} from a high`));
    }
    $("kpis").innerHTML = items.join("");
    $("headline").innerHTML =
      `<b>${usd0.format(state.budget)}/month</b> with Monthly DCA from <b>${ymLabel(state.start)}</b> to ` +
      `<b>${ymLabel(state.end)}</b>, in each market separately:`;
  }

  function renderCharts(runs) {
    const A = alignSeries(runs);

    // 1. Portfolio value
    {
      const el = $("chart-value");
      const o = baseOpts(el, { yFmt: moneyShort, logY: state.log });
      o.series.push({
        label: "Money put in", stroke: css("--ref"), width: 1.5, dash: [3, 3],
        paths: uPlot.paths.stepped({ align: 1 }), value: (u, v) => (v == null ? "–" : money(v)),
      });
      runs.forEach((x) => o.series.push(lineSeries(x.m, money)));
      draw("chart-value", o, [A.xs, A.put, ...A.value]);
    }

    // 2. Profit over time
    {
      const el = $("chart-profit");
      const o = baseOpts(el, { yFmt: (v) => pct(v, 0) });
      runs.forEach((x) => o.series.push(lineSeries(x.m, (v) => pct(v, 1))));
      const series = A.value.map((vals, k) => vals.map((v, j) => (A.invested[k][j] > 0 ? v / A.invested[k][j] - 1 : null)));
      draw("chart-profit", o, [A.xs, ...series]);
    }

    // 3. Start-date scan: yearly return for every start month, same end month
    {
      const el = $("chart-scan");
      $("scan-sub").textContent =
        `If you had started Monthly DCA in a given month (with at least 12 months to go) and kept going until ` +
        `${ymLabel(state.end)}: the yearly return (XIRR) in each market. The end month stays fixed.`;
      const starts = MONTHS.filter((s) => Sim.monthsBetween(s, state.end) >= 12);
      if (starts.length < 2) {
        UI.clearChart("chart-scan");
        el.innerHTML = `<p class="sub">Pick an end month at least 13 months after ${ymLabel(MONTHS[0])}.</p>`;
        return;
      }
      const o = baseOpts(el, { yFmt: (v) => pct(v, 0), xFmtMonth: true });
      o.series[0].label = "Start month";
      runs.forEach((x) => o.series.push(lineSeries(x.m, (v) => pct(v, 2), { points: { show: true, size: 4 } })));
      const ys = runs.map(({ m }) => {
        const rows = Sim.scanStarts(m.data, state.end, { budget: state.budget, minStart: starts[0] }, 12);
        const by = new Map(rows.map((r) => [r.start, r.methods[0].xirr]));
        return starts.map((s) => (by.has(s) ? by.get(s) : null));
      });
      draw("chart-scan", o, [starts.map((s) => ts(s + "-01")), ...ys]);
    }
  }

  function renderNotes() {
    const rules = [
      "Each market gets the same plan: the monthly budget is bought at the open of the first weekday of each month (the next trading day if that market is closed). Bitcoin is also bought on weekdays only.",
      "Prices are dividend-adjusted, so dividends are reinvested. Fractional units are allowed. No fees, no taxes, everything in USD.",
      "The yearly return (XIRR) is money-weighted: each monthly buy counts from its own date.",
      "Biggest fall = the largest drop of the portfolio value from its previous high. New monthly money softens the drops a little.",
      "Markets close on different days (US and London holidays; Bitcoin trades every day). On the charts, a market's value stays at its last close on the days it is closed.",
      "Only months that are complete in every market can be chosen. The other page compares ways to time the buys inside one market.",
    ];
    $("rules").innerHTML = rules.map((r) => `<li>${r}</li>`).join("");
    UI.renderSources(markets, MARKET_DATA.generated_utc);
  }

  // ------------------------------------------------------------- main

  function update() {
    for (const [k, lab] of [...$("market-chips").children].entries()) lab.classList.toggle("off", state.hidden.has(markets[k].id));
    $("budget").value = state.budget;
    $("logscale").checked = state.log;
    let runs;
    try {
      runs = runAll();
    } catch (e) {
      $("kpis").innerHTML = "";
      $("headline").textContent = "Cannot run this simulation: " + e.message;
      return;
    }
    renderSummary(runs);
    renderCharts(runs);
    writeHash();
  }

  window.addEventListener("hashchange", () => { readHash(); syncMonths(); buildChips(); update(); });

  readHash();
  buildChips();
  syncMonths();
  renderNotes();
  update();
})();
