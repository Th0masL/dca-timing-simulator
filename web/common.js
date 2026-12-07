/* global uPlot */
/* Shared page helpers for index.html and markets.html: formatting, theme control, chart setup.
 * Classic script (no modules) so the pages keep working from file://. Exposes window.UI. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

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
  const isYm = (s) => /^\d{4}-\d{2}$/.test(s || "");

  function css(name) { return getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim(); }

  function fillMonths(sel, months, value) {
    sel.innerHTML = months.map((m) => `<option value="${m}">${ymLabel(m)}</option>`).join("");
    sel.value = value;
  }

  // ------------------------------------------------------------- theme

  // Light / System / Dark (same control as the other Nordic Utility sites). onChange redraws the page.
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
  function initTheme(onChange) {
    let saved = "system";
    try { saved = localStorage.getItem("dts-theme") || "system"; } catch (e) { /* storage unavailable */ }
    applyTheme(saved, false);
    document.querySelectorAll("[data-theme-choice]").forEach((b) => {
      b.onclick = () => { applyTheme(b.dataset.themeChoice, true); onChange(); };
    });
    themeMedia.addEventListener("change", () => {
      if (!root.dataset.theme) { applyTheme("system", false); onChange(); }
    });
  }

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

  function draw(key, opts, data) {
    const el = $(key);
    if (charts[key]) charts[key].destroy();
    el.innerHTML = "";
    charts[key] = new uPlot(opts, data, el);
  }
  function clearChart(key) {
    if (charts[key]) { charts[key].destroy(); delete charts[key]; }
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const [key, u] of Object.entries(charts)) u.setSize({ width: $(key).clientWidth, height: 320 });
    }, 100);
  });

  function renderSources(markets, generatedUtc) {
    const src = markets.map((m) =>
      `<li><b>${m.name}</b> — <code>${m.ticker}</code>, ${m.d[0]} → ${m.d[m.d.length - 1]}. ${m.note.replace(/\.$/, "")}. ` +
      `Source: ${m.source}${m.crosscheck && m.crosscheck.length ? `, cross-checked with ${[].concat(m.crosscheck).join(" and ")}` : ""}.</li>`);
    src.push(`<li>Data downloaded ${generatedUtc.replace("T", " ").slice(0, 16)} UTC with <code>scripts/fetch_data.py</code>. Details in the <a href="https://github.com/Th0masL/dca-timing-simulator/blob/main/data/quality-report.md" target="_blank" rel="noopener noreferrer">data quality report</a>.</li>`);
    $("sources").innerHTML = src.join("");
  }

  window.UI = { $, usd0, money, moneyShort, pct, cls, ymLabel, dateLabel, ts, isYm, css, fillMonths,
    initTheme, charts, baseOpts, draw, clearChart, renderSources };
})();
