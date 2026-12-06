/* global uPlot, Sim, MARKET_DATA */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const isBound = (m) => m.slot === "bound"; // hindsight limits: grey dashed lines (not color alone)

  // ------------------------------------------------------------- data

  const markets = MARKET_DATA.markets.map((m) => ({ ...m, data: Sim.prepare(m) }));
  const DEFAULT_START = "2017-01";
  const MIN_START = "2017-01"; // earlier data is only used to warm up the indicators

  const state = {
    market: markets[0].id,
    start: DEFAULT_START,
    end: null,
    budget: 500,
    hidden: new Set(),
    buysMethod: "dca",
    log: false,
    lumpAmount: 30000,
    lumpMonths: 12,
    ...Sim.DEFAULTS, // indicator, rule and fee settings
  };
  // URL key -> setting (all numbers)
  const IND_KEYS = { rp: "rsiPeriod", rl: "rsiLevel", sf: "smaFast", ss: "smaSlow", ds: "dipShare", dl: "dipLevel",
    vg: "vaGrowth", tn: "trendN", ff: "feeFixed", fp: "feePct", la: "lumpAmount", lm: "lumpMonths" };
  const DEFAULT_OF = { ...Sim.DEFAULTS, lumpAmount: 30000, lumpMonths: 12 };
  const simOpts = () => { const o = { budget: state.budget }; for (const k of Object.keys(Sim.DEFAULTS)) o[k] = state[k]; return o; };
  const num = (v) => String(+v.toFixed(2));
  const shortOf = (m) => ({
    rsi: `RSI${state.rsiPeriod} < ${state.rsiLevel}`,
    sma: `SMA${state.smaFast} < SMA${state.smaSlow}`,
    dip: `${num(state.dipShare)}% for −${num(state.dipLevel)}% dips`,
    va: `target +${num(state.vaGrowth)}%/yr`,
    trend: `SMA${state.trendN}`,
  })[m.id] || m.short;
  const descOf = (m) => ({
    rsi: `Each month, the budget waits for the daily RSI(${state.rsiPeriod}) to close below ${state.rsiLevel}; then buy at the next weekday's open. If that does not happen, buy on the last weekday of the month.`,
    sma: `Each month, the budget waits for the ${state.smaFast}-day SMA to close below the ${state.smaSlow}-day SMA (price dropping); then buy at the next weekday's open. If that does not happen, buy on the last weekday of the month.`,
    dip: `Buy ${num(100 - state.dipShare)}% of the budget on the first weekday; put ${num(state.dipShare)}% in a reserve. Spend the whole reserve at the next weekday's open after a close ${num(state.dipLevel)}% or more below the highest close of the last 12 months. What is left in the reserve is bought on the last weekday of the period.`,
    va: `Target value: grows by the budget each month plus ${num(state.vaGrowth)}% a year. On the first weekday of each month, buy what is missing to reach the target (nothing if the portfolio is above it; never sell), using only money saved so far. Savings left are bought on the last weekday of the period.`,
    trend: `Invested while the close is above its ${state.trendN}-day SMA: new money is bought on arrival. After a close below, sell everything at the next weekday's open and keep new money as cash; after a close above again, buy back with all the cash. Can end the period in cash. Taxes on sales are not counted.`,
  })[m.id] || m.desc;

  // URL hash keeps the scenario, so it can be bookmarked.
  function readHash() {
    // Every value is checked; anything missing or invalid falls back to its default, so a link
    // always gives the same page whatever was shown before.
    const p = new URLSearchParams(location.hash.slice(1));
    const ids = new Set(Sim.METHODS.map((m) => m.id));
    state.market = markets.some((m) => m.id === p.get("m")) ? p.get("m") : markets[0].id;
    state.start = /^\d{4}-\d{2}$/.test(p.get("s") || "") ? p.get("s") : DEFAULT_START;
    state.end = /^\d{4}-\d{2}$/.test(p.get("e") || "") ? p.get("e") : null; // null = latest full month
    state.budget = (p.has("b") && Sim.cleanSetting("budget", p.get("b"))) || 500;
    state.hidden = new Set((p.get("h") || "").split(",").filter((id) => ids.has(id)));
    state.buysMethod = ids.has(p.get("bm")) ? p.get("bm") : "dca";
    state.log = p.get("log") === "1";
    for (const [k, name] of Object.entries(IND_KEYS)) {
      let v = p.has(k) ? Sim.cleanSetting(name, p.get(k)) : null;
      if (v != null && Sim.LIMITS[name] && Sim.LIMITS[name].options && !Sim.LIMITS[name].options.includes(v)) v = null;
      state[name] = v == null ? DEFAULT_OF[name] : v;
    }
  }
  function writeHash() {
    const p = new URLSearchParams({ m: state.market, s: state.start, e: state.end, b: state.budget });
    if (state.hidden.size) p.set("h", [...state.hidden].join(","));
    if (state.buysMethod !== "dca") p.set("bm", state.buysMethod);
    if (state.log) p.set("log", "1");
    for (const [k, name] of Object.entries(IND_KEYS)) if (state[name] !== DEFAULT_OF[name]) p.set(k, state[name]);
    history.replaceState(null, "", "#" + p.toString());
  }

  const market = () => markets.find((m) => m.id === state.market);

  // ------------------------------------------------------------- formatting

  const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (v) => (v == null || !isFinite(v) ? "–" : Math.abs(v) < 1000 ? usd2.format(v) : usd0.format(v));
  const moneyShort = (v) => {
    if (v == null || !isFinite(v)) return "";
    const a = Math.abs(v);
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "k";
    return "$" + v.toFixed(a < 10 ? 2 : 0);
  };
  const pct = (v, d = 1, signed = true) =>
    v == null || !isFinite(v) ? "–" : (signed && v > 0 ? "+" : "") + (v * 100).toFixed(d) + "%";
  const cls = (v) => (v > 1e-9 ? "pos" : v < -1e-9 ? "neg" : "");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ymLabel = (s) => MONTHS[Number(s.slice(5)) - 1] + " " + s.slice(0, 4);
  const dateLabel = (s) => `${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
  const ts = (s) => Date.parse(s + "T00:00:00Z") / 1000;

  function css(name) { return getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim(); }
  const colorOf = (m) => (isBound(m) ? css("--bound") : css(`--series-${m.slot}`));

  // ------------------------------------------------------------- controls

  function buildMarketButtons() {
    const box = $("markets");
    box.innerHTML = "";
    for (const m of markets) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.id = m.id;
      b.textContent = m.name.replace(" (FTSE All-World)", "");
      b.title = `${m.ticker} — ${m.note}`;
      b.setAttribute("aria-selected", String(m.id === state.market));
      b.onclick = () => { state.market = m.id; syncMonths(); update(); };
      box.appendChild(b);
    }
  }

  function syncMonths() {
    const months = market().data.months.filter((m) => m >= MIN_START);
    const last = months[months.length - 1];
    if (!state.end || !months.includes(state.end)) state.end = last;
    if (!months.includes(state.start)) state.start = months.includes(DEFAULT_START) ? DEFAULT_START : months[0];
    if (state.start > state.end) state.start = state.end;
    fill($("start"), months, state.start);
    fill($("end"), months.filter((m) => m >= state.start), state.end);
  }
  function fill(sel, months, value) {
    sel.innerHTML = months.map((m) => `<option value="${m}">${ymLabel(m)}</option>`).join("");
    sel.value = value;
  }

  function buildMethodChips() {
    const box = $("methods");
    box.innerHTML = "";
    Sim.METHODS.forEach((m) => {
      const lab = document.createElement("label");
      lab.className = "chip" + (state.hidden.has(m.id) ? " off" : "");
      lab.title = descOf(m);
      lab.style.setProperty("--c", colorOf(m));
      lab.innerHTML = `<input type="checkbox" ${state.hidden.has(m.id) ? "" : "checked"}>` +
        `<span class="sw${isBound(m) ? " dash" : ""}" style="${isBound(m) ? "color" : "background"}:${colorOf(m)}"></span>${m.name}`;
      lab.querySelector("input").onchange = (e) => {
        if (e.target.checked) state.hidden.delete(m.id); else state.hidden.add(m.id);
        update();
      };
      box.appendChild(lab);
    });
    const sel = $("buys-method");
    sel.innerHTML = Sim.METHODS.map((m) => `<option value="${m.id}">${m.name}</option>`).join("");
    sel.value = state.buysMethod;
  }

  $("start").onchange = (e) => { state.start = e.target.value; syncMonths(); update(); };
  $("end").onchange = (e) => { state.end = e.target.value; update(); };
  // Input limits come from Sim.LIMITS (one source of truth with the URL hash and the engine).
  function setLimits(el, name) {
    const L = Sim.LIMITS[name];
    if (!L || el.tagName === "SELECT") return;
    el.min = L.min; el.max = L.max; el.step = L.step || (L.dec ? Math.pow(10, -L.dec) : 1);
  }
  setLimits($("budget"), "budget");
  $("budget").onchange = (e) => {
    const v = Sim.cleanSetting("budget", e.target.value);
    if (v != null) state.budget = v;
    e.target.value = state.budget;
    update();
  };
  $("buys-method").onchange = (e) => { state.buysMethod = e.target.value; update(); };
  $("logscale").onchange = (e) => { state.log = e.target.checked; update(); };
  const indInputs = { "rsi-period": "rsiPeriod", "rsi-level": "rsiLevel", "sma-fast": "smaFast", "sma-slow": "smaSlow",
    "dip-share": "dipShare", "dip-level": "dipLevel", "va-growth": "vaGrowth", "trend-n": "trendN",
    "fee-fixed": "feeFixed", "fee-pct": "feePct", "lump-amount": "lumpAmount", "lump-months": "lumpMonths" };
  for (const [id, name] of Object.entries(indInputs)) {
    setLimits($(id), name);
    $(id).onchange = (e) => {
      const v = Sim.cleanSetting(name, e.target.value);
      if (v != null) state[name] = v; // invalid input: keep the previous value
      e.target.value = state[name];
      buildMethodChips();
      renderNotes();
      update();
    };
  }

  // Theme: Light / System / Dark (same control as the other Nordic Utility sites)
  const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme(choice, persist) {
    choice = ["light", "system", "dark"].includes(choice) ? choice : "system";
    if (choice === "system") root.removeAttribute("data-theme"); else root.dataset.theme = choice;
    const dark = choice === "dark" || (choice === "system" && themeMedia.matches);
    root.style.colorScheme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#0f1320" : "#f6f8fb";
    document.querySelectorAll("[data-theme-choice]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === choice)));
    if (persist) { try { localStorage.setItem("dts-theme", choice); } catch (e) { /* storage unavailable */ } }
  }
  let savedTheme = "system";
  try { savedTheme = localStorage.getItem("dts-theme") || "system"; } catch (e) { /* storage unavailable */ }
  applyTheme(savedTheme, false);
  document.querySelectorAll("[data-theme-choice]").forEach((b) => {
    b.onclick = () => { applyTheme(b.dataset.themeChoice, true); buildMethodChips(); update(); };
  });

  // ------------------------------------------------------------- charts

  const charts = {};

  function baseOpts(el, { yFmt, yLabelSize = 64, logY = false, xFmtMonth = false }) {
    const axis = {
      stroke: css("--axis"),
      grid: { stroke: css("--grid"), width: 1 },
      ticks: { stroke: css("--grid"), width: 1, size: 4 },
      font: "12px system-ui, sans-serif",
    };
    return {
      width: el.clientWidth,
      height: 320,
      tzDate: (t) => uPlot.tzDate(new Date(t * 1e3), "Etc/UTC"),
      scales: { x: { time: true }, y: logY ? { distr: 3, log: 10 } : {} },
      axes: [
        { ...axis },
        { ...axis, size: yLabelSize, values: (u, vals) => vals.map(yFmt) },
      ],
      cursor: { points: { size: 8, width: 2 }, drag: { x: true, y: false } },
      legend: { live: true },
      series: [{ label: "Date", value: xFmtMonth ? "{MMM} {YYYY}" : "{D} {MMM} {YYYY}" }],
    };
  }

  function lineSeries(m, fmt, extra = {}) {
    return {
      label: m.name, stroke: colorOf(m), width: isBound(m) ? 1.5 : 2, dash: m.dash,
      show: !state.hidden.has(m.id), value: (u, v) => (v == null ? "–" : fmt(v)), ...extra,
    };
  }

  function draw(key, opts, data) {
    const el = $(key);
    if (charts[key]) charts[key].destroy();
    el.innerHTML = "";
    charts[key] = new uPlot(opts, data, el);
  }

  function renderCharts(res) {
    const m = market();
    const d = m.data;
    const xs = [];
    for (let i = res.i0; i <= res.i1; i++) xs.push(ts(d.d[i]));
    const meths = res.methods;

    // 1. Portfolio value
    {
      const el = $("chart-value");
      const o = baseOpts(el, { yFmt: moneyShort });
      o.series.push({
        label: "Money put in", stroke: css("--ref"), width: 1.5, dash: [3, 3],
        paths: uPlot.paths.stepped({ align: 1 }), value: (u, v) => (v == null ? "–" : money(v)),
      });
      meths.forEach((x) => o.series.push(lineSeries(x, money)));
      draw("chart-value", o, [xs, meths[0].invested, ...meths.map((x) => x.value)]);
    }

    // 2. Difference vs Monthly DCA
    {
      const el = $("chart-diff");
      const pp = (v, dd) => (v == null ? "" : (v > 0 ? "+" : "") + (v * 100).toFixed(dd) + " pts");
      const o = baseOpts(el, { yFmt: (v) => pp(v, Math.abs(v) < 0.1 ? 1 : 0), yLabelSize: 72 });
      const p0 = meths[0].value.map((v, i) => v / meths[0].invested[i] - 1);
      meths.forEach((x) => o.series.push(lineSeries(x, (v) => pp(v, 2))));
      const series = meths.map((x) => x.value.map((v, i) => (x.invested[i] > 0 ? v / x.invested[i] - 1 - p0[i] : null)));
      draw("chart-diff", o, [xs, ...series]);
    }

    // 3. Profit over time
    {
      const el = $("chart-profit");
      const o = baseOpts(el, { yFmt: (v) => pct(v, 0) });
      meths.forEach((x) => o.series.push(lineSeries(x, (v) => pct(v, 1))));
      const series = meths.map((x) => x.value.map((v, i) => (x.invested[i] > 0 ? v / x.invested[i] - 1 : null)));
      draw("chart-profit", o, [xs, ...series]);
    }

    // 4. Price and buys
    {
      const el = $("chart-price");
      const o = baseOpts(el, { yFmt: moneyShort, logY: state.log });
      const mm = meths.find((x) => x.id === state.buysMethod) || meths[0];
      const trend = mm.id === "trend";
      const lines = trend ? [state.trendN] : [state.smaFast, state.smaSlow];
      $("price-sub").textContent = `Daily close (dividend-adjusted) with ${trend ? `the ${state.trendN}-day SMA used by the Trend filter`
        : "the two moving averages of SMA cross"}, and a dot for every buy${trend ? " (hollow dot = sell)" : ""} of the chosen method.`;
      o.series.push({ label: `${m.ticker} close`, stroke: css("--text-secondary"), width: 1.5,
        value: (u, v) => (v == null ? "–" : money(v)) });
      lines.forEach((n, j) => o.series.push({ label: `SMA ${n}`, stroke: j ? css("--text-primary") : css("--ref"),
        width: j ? 1 : 1.5, dash: j ? [10, 4] : [4, 3], value: (u, v) => (v == null ? "–" : money(v)) }));
      const dot = (label, filled) => ({
        label, stroke: colorOf(mm), fill: colorOf(mm), width: 0, paths: () => null,
        points: filled ? { show: true, size: 8, width: 2, stroke: css("--surface-1"), fill: colorOf(mm) }
          : { show: true, size: 9, width: 2, stroke: colorOf(mm), fill: css("--surface-1") },
        value: (u, v) => (v == null ? "–" : money(v)),
      });
      o.series.push(dot(`${mm.name} buy`, true));
      if (mm.sells.length) o.series.push(dot(`${mm.name} sell`, false));
      const close = [], ls = lines.map(() => []);
      const L = lines.map((n) => Sim.indicator(d, "sma", n));
      for (let i = res.i0; i <= res.i1; i++) {
        close.push(d.c[i]);
        L.forEach((arr, j) => ls[j].push(isFinite(arr[i]) ? arr[i] : null));
      }
      const marks = (list) => { const a = new Array(xs.length).fill(null); for (const b of list) a[b.i - res.i0] = b.price; return a; };
      const data = [xs, close, ...ls, marks(mm.buys)];
      if (mm.sells.length) data.push(marks(mm.sells));
      draw("chart-price", o, data);
    }

    // 4b. RSI
    {
      const el = $("chart-rsi");
      $("rsi-sub").textContent = `Daily RSI(${state.rsiPeriod}) on closing prices. The RSI dip method buys the weekday after ` +
        `it closes below ${state.rsiLevel} (dashed line), or on the last weekday of the month.`;
      const o = baseOpts(el, { yFmt: (v) => (v == null ? "" : v.toFixed(0)), yLabelSize: 44 });
      o.height = 220;
      o.scales.y = { range: [0, 100] };
      const rm = Sim.METHODS.find((x) => x.id === "rsi");
      o.series.push({ label: `RSI ${state.rsiPeriod}`, stroke: css("--text-secondary"), width: 1.25,
        value: (u, v) => (v == null ? "–" : v.toFixed(1)) });
      o.series.push({ label: `Level ${state.rsiLevel}`, stroke: colorOf(rm), width: 1.5, dash: [6, 4],
        value: () => String(state.rsiLevel) });
      const R = Sim.indicator(d, "rsi", state.rsiPeriod);
      const rv = [], lv = [];
      for (let i = res.i0; i <= res.i1; i++) { rv.push(isFinite(R[i]) ? R[i] : null); lv.push(state.rsiLevel); }
      draw("chart-rsi", o, [xs, rv, lv]);
    }

    // 5. Start-date scan
    {
      const rows = Sim.scanStarts(d, state.end, { ...simOpts(), minStart: MIN_START }, 12);
      const el = $("chart-scan");
      $("scan-sub").textContent =
        `For every start month (with at least 12 months to go), the final value on ${ymLabel(state.end)} ` +
        `compared with Monthly DCA started the same month. The end month stays fixed.`;
      if (rows.length < 2) {
        if (charts["chart-scan"]) { charts["chart-scan"].destroy(); delete charts["chart-scan"]; }
        el.innerHTML = `<p class="sub">Pick an end month at least 13 months after the first month of data.</p>`;
        return;
      }
      const o = baseOpts(el, { yFmt: (v) => pct(v, 0), xFmtMonth: true });
      o.series[0].label = "Start month";
      Sim.METHODS.forEach((x) => o.series.push(
        lineSeries(x, (v) => pct(v, 2), { points: { show: true, size: 4 } })));
      const sx = rows.map((r) => ts(r.start + "-01"));
      const sy = Sim.METHODS.map((x, k) => rows.map((r) => r.methods[k].value / r.methods[0].value - 1));
      draw("chart-scan", o, [sx, ...sy]);
    }
  }

  // ------------------------------------------------------------- lump sum vs spread

  function renderLump() {
    const m = market(), d = m.data;
    const amount = state.lumpAmount, months = state.lumpMonths;
    const lumpM = { id: "lump", slot: 1, name: "All at once" };
    let r;
    try {
      r = Sim.lumpVsSpread(d, { ...simOpts(), start: state.start, end: state.end, amount, months });
    } catch (e) { $("lump-headline").textContent = "Cannot run: " + e.message; return; }
    const spreadM = { id: "spread", slot: 2, name: `Spread over ${r.n} months` };
    const L = r.lump.summary, S = r.spread.summary;
    $("lump-headline").innerHTML =
      `<b>${money(amount)}</b> in <b>${m.name}</b> on ${dateLabel(r.lump.buys[0].date)}, valued at the end of ${ymLabel(state.end)}: ` +
      `all at once <b>${money(L.value)}</b>, spread over ${r.n} months <b>${money(S.value)}</b>. ` +
      `All at once is <b class="${cls(L.value - S.value)}">${pct(L.value / S.value - 1, 2)}</b> vs spreading.`;
    const xs = [];
    for (let i = r.i0; i <= r.i1; i++) xs.push(ts(d.d[i]));
    {
      const o = baseOpts($("chart-lump"), { yFmt: moneyShort });
      o.series.push(lineSeries(lumpM, money), lineSeries(spreadM, money));
      draw("chart-lump", o, [xs, r.lump.value, r.spread.value]);
    }
    const rows = Sim.scanLump(d, state.end, { ...simOpts(), amount, months, minStart: MIN_START });
    const el = $("chart-lump-scan");
    if (rows.length < 2) {
      if (charts["chart-lump-scan"]) { charts["chart-lump-scan"].destroy(); delete charts["chart-lump-scan"]; }
      $("lump-scan-sub").textContent = "";
      el.innerHTML = `<p class="sub">Pick an end month at least ${months + 1} months after the first month of data.</p>`;
      return;
    }
    const wins = rows.filter((x) => x.lump > x.spread).length;
    $("lump-scan-sub").textContent =
      `For every start month (with at least ${months} months to go), the final value on ${ymLabel(state.end)} of all at once ` +
      `compared with spreading over ${months} months. All at once was ahead in ${wins} of ${rows.length} start months.`;
    const o = baseOpts(el, { yFmt: (v) => pct(v, 0), xFmtMonth: true });
    o.series[0].label = "Start month";
    o.series.push(lineSeries({ id: "lumpdiff", slot: 1, name: "All at once vs spread" }, (v) => pct(v, 2),
      { points: { show: true, size: 4 } }));
    draw("chart-lump-scan", o, [rows.map((x) => ts(x.start + "-01")), rows.map((x) => x.lump / x.spread - 1)]);
  }

  // ------------------------------------------------------------- table + text

  function renderSummary(res) {
    const m = market();
    const tb = $("summary").querySelector("tbody");
    tb.innerHTML = res.methods.map((x, k) => {
      const s = x.summary;
      const sw = `<span class="sw${isBound(x) ? " dash" : ""}" style="${isBound(x) ? "color" : "background"}:${colorOf(x)}"></span>`;
      return `<tr class="${[k === 0 ? "ref" : "", state.hidden.has(x.id) ? "hidden-method" : ""].join(" ").trim()}" title="${descOf(x)}">
        <td>${sw}${x.name}<small>${shortOf(x)}</small></td>
        <td class="num">${s.buyCount}${s.sellCount ? `<br><small>+ ${s.sellCount} sells</small>` : ""}</td>
        <td class="num">${money(s.invested)}</td>
        <td class="num"><b>${money(s.value)}</b>${s.cashLeft > 0.005 ? `<br><small>incl. ${money(s.cashLeft)} cash</small>` : ""}</td>
        <td class="num ${cls(s.profit)}">${money(s.profit)} <small>${pct(s.profitPct)}</small></td>
        <td class="num">${pct(s.xirr, 2, false)}</td>
        <td class="num ${cls(s.vsDca)}">${k === 0 ? "reference" : pct(s.vsDca, 2)}</td>
        <td class="num">${money(s.avgPrice)}</td>
        <td class="num">${s.fees > 0.005 ? money(s.fees) : "–"}</td>
        <td class="num ${cls(s.worst.pct)}">${s.worst.pct < 0 ? `${pct(s.worst.pct)} <small>${dateLabel(s.worst.date)}</small>` : "never below"}</td>
      </tr>`;
    }).join("");

    const by = (id) => res.methods.find((x) => x.id === id).summary;
    const real = res.methods.filter((x) => !["low", "high"].includes(x.id));
    const best = real.reduce((a, b) => (b.summary.value > a.summary.value ? b : a));
    const range = by("low").value / by("high").value - 1;
    const kpi = (label, value, sub, hero) =>
      `<div class="kpi${hero ? " hero" : ""}"><div class="k-label">${label}</div><div class="k-value">${value}</div><div class="k-sub">${sub}</div></div>`;
    $("kpis").innerHTML = [
      kpi("Money put in", money(by("dca").invested), `${usd0.format(state.budget)} × ${res.months} months`),
      kpi("Monthly DCA ends at", money(by("dca").value), `${pct(by("dca").profitPct, 1)} profit · ${pct(by("dca").xirr, 2, false)} a year`, true),
      kpi("Best realistic method", best.name, best.id === "dca" ? "nothing beat plain DCA" : `${pct(best.summary.vsDca, 2)} vs Monthly DCA`),
      kpi("Perfect vs worst timing", pct(range, 1), "Perfect low vs Perfect high (hindsight)"),
    ].join("");
    $("headline").innerHTML =
      `<b>${usd0.format(state.budget)}/month</b> into <b>${m.name}</b> (${m.ticker}) from <b>${ymLabel(res.start)}</b> to ` +
      `<b>${ymLabel(res.end)}</b>. Final values and differences against Monthly DCA:`;
  }

  function renderNotes() {
    const rules = [
      ...Sim.METHODS.map((m) => `<b>${m.name}</b>: ${descOf(m)}`),
      "Every method gets the same money: the budget on the first weekday of each month (the next trading day if the market is closed). The yearly return (XIRR) uses those dates for every method, so money that waits is counted fairly.",
      "Trades only happen on weekdays, also for Bitcoin (weekend days are skipped). Signals use the previous trading day's close and trade at the next open, so no method sees the future (except Perfect low / high, on purpose).",
      "Money that waits (Twice a year, Dip reserve, Value averaging) earns nothing and is bought on the last weekday of the period, so these methods end fully invested. RSI dip and SMA cross never wait past the end of the month.",
      "The Trend filter can end the period in cash; its result depends a lot on whether the end month is just after a sell. Taxes on its sales are not counted.",
      "RSI uses Wilder's method on daily dividend-adjusted closes; SMA is the simple average of the last N closes; the 1-year high is the highest close of the last 365 calendar days. Data from 2015 is used to warm up the indicators.",
      "Prices are dividend-adjusted, so dividends are reinvested. Fractional units are allowed. Fees (if set) are a fixed amount plus a % of each trade, taken out of the money spent (or the money received for a sale).",
      "Final value uses the close of the last trading day of the end month. Only full months can be chosen.",
    ];
    $("rules").innerHTML = rules.map((r) => `<li>${r}</li>`).join("");
    const src = markets.map((m) =>
      `<li><b>${m.name}</b> — <code>${m.ticker}</code>, ${m.d[0]} → ${m.d[m.d.length - 1]}. ${m.note.replace(/\.$/, "")}. ` +
      `Source: ${m.source}${m.crosscheck && m.crosscheck.length ? `, cross-checked with ${[].concat(m.crosscheck).join(" and ")}` : ""}.</li>`);
    src.push(`<li>Data downloaded ${MARKET_DATA.generated_utc.replace("T", " ").slice(0, 16)} UTC with <code>scripts/fetch_data.py</code>. Details in the <a href="https://github.com/Th0masL/dca-timing-simulator/blob/main/data/quality-report.md" target="_blank" rel="noopener noreferrer">data quality report</a>.</li>`);
    $("sources").innerHTML = src.join("");
  }

  // ------------------------------------------------------------- main

  function update() {
    for (const b of $("markets").children) b.setAttribute("aria-selected", String(b.dataset.id === state.market));
    for (const [k, lab] of [...$("methods").children].entries()) lab.classList.toggle("off", state.hidden.has(Sim.METHODS[k].id));
    $("budget").value = state.budget;
    $("logscale").checked = state.log;
    $("buys-method").value = state.buysMethod;
    for (const [id, name] of Object.entries(indInputs)) $(id).value = state[name];
    let res;
    try {
      res = Sim.simulate(market().data, { ...simOpts(), start: state.start, end: state.end });
    } catch (e) {
      $("kpis").innerHTML = "";
      $("headline").textContent = "Cannot run this simulation: " + e.message;
      return;
    }
    renderSummary(res);
    renderCharts(res);
    renderLump();
    writeHash();
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const [key, u] of Object.entries(charts)) u.setSize({ width: $(key).clientWidth, height: 320 });
    }, 100);
  });
  themeMedia.addEventListener("change", () => {
    if (!root.dataset.theme) { applyTheme("system", false); buildMethodChips(); update(); }
  });

  window.addEventListener("hashchange", () => {
    readHash();
    syncMonths();
    buildMethodChips();
    update();
  });

  readHash();
  buildMarketButtons();
  buildMethodChips();
  syncMonths();
  renderNotes();
  update();
})();
