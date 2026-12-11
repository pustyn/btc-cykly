// BTC Cykly v2 – společná logika pro PWA i Windows (Tauri). Vanilla JS, bez knihoven.
'use strict';

// ========================= TAURI MOST =========================
const IS_TAURI = typeof window.__TAURI__ !== 'undefined' || typeof window.__TAURI_INTERNALS__ !== 'undefined';
const invoke = (IS_TAURI && window.__TAURI__ && window.__TAURI__.core) ? window.__TAURI__.core.invoke
             : (IS_TAURI && window.__TAURI_INTERNALS__) ? window.__TAURI_INTERNALS__.invoke : null;
async function tauri(cmd, args) {
  if (!invoke) return null;
  try { return await invoke(cmd, args || {}); } catch (e) { console.warn('tauri', cmd, e); return null; }
}

{
// ========================= KONSTANTY MODELŮ =========================
// Power Law (Santostasi, live fit dle charts.bitbo.io) – NEMĚNIT bez rekalibrace
const PL_A = Math.pow(10, -16.92), PL_N = 5.82, PL_SUP_MUL = 0.355, PL_RES_MUL = 3.54;
const GEN = Date.UTC(2009, 0, 3, 18, 15, 5) / 864e5;            // genesis blok jako číslo dne
const HALVING_BLOCKS = 210000;
const HV_PAST = [['2012-11-28', 210000], ['2016-07-09', 420000], ['2020-05-11', 630000], ['2024-04-20', 840000]];
// Skutečné vrcholy a dna (denní závěr). Poslední vrchol se navíc hledá v datech automaticky.
const TOPS = ['2013-12-04', '2017-12-16', '2021-11-08'];
const LOWS = ['2015-01-14', '2018-12-15', '2022-11-09'];
const SELL_FROM = 500, SELL_TO = 560;          // prodejní okno: dní po halvingu
const BUY_PROJ = [-560, -380];                 // odhad budoucího nákupního okna: dní před halvingem
const MERGE_DAYS = 21;


// ========================= NASTAVENÍ =========================
const DEFAULTS = {
  ath: '2025-10-06', cycleCount: 6, bull: 1064, bear: 364,
  theme: 'dark', size: 'normal',
  notif: true, notifZone: true, dnd: true, tray: true, autostart: false,
  range: 'c3', custom: null, lastPreset: 'c3', layers: { pl: true, rp: true, w200: false, zones: true, halv: true, scen: true },
};
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
let S = { ...DEFAULTS, ...LS.get('btcCykly', {}) };
S.layers = { ...DEFAULTS.layers, ...(S.layers || {}) };
const save = () => LS.set('btcCykly', S);

// ========================= POMOCNÉ FUNKCE =========================
const $ = id => document.getElementById(id);
const dn = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const todayDn = () => { const t = new Date(); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5; };
const dObj = n => new Date(Math.round(n) * 864e5);
const ds = n => { const t = dObj(n); return t.getUTCDate() + '. ' + (t.getUTCMonth() + 1) + '. ' + t.getUTCFullYear(); };
const my = n => dObj(n).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const nf = (v, d = 0) => v == null || !isFinite(v) ? '—' : v.toLocaleString('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = v => v == null || !isFinite(v) ? '—' : '$' + (v >= 100 ? nf(v) : v >= 1 ? nf(v, 2) : nf(v, 4));
const czk = v => v == null || !isFinite(v) ? '—' : nf(v) + ' Kč';
const pct = (v, d = 0) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), d) + ' %';
const ratio = v => nf(v, 2);
const days = n => { n = Math.round(n); const a = Math.abs(n); return nf(n) + ' ' + (a === 1 ? 'den' : a >= 2 && a <= 4 ? 'dny' : 'dní'); };
const axis = v => v >= 1e6 ? '$' + nf(v / 1e6, v < 1e7 && v % 1e6 ? 1 : 0) + 'M' : v >= 1e3 ? '$' + nf(v / 1e3) + 'k' : v >= 1 ? '$' + nf(v) : '$' + String(v).replace('.', ',');
const pl = d => PL_A * Math.pow(Math.max(1, d - GEN), PL_N);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// ========================= ŽIVÁ DATA =========================
let L = LS.get('btcCyklyLive', null);                   // {price, czk, ch24, ath, athDate, ts, src}
let RECENT = LS.get('btcCyklyDaily2', { ts: 0, rows: [] }); // [[den, cena, realizovaná]] po BTC_DATA.last
let HB = LS.get('btcCyklyBlocks', { height: 979664, ts: Date.parse('2026-12-11T08:00:00Z'), avg: 642 }); // výška bloku + skutečná průměrná doba bloku (s)
const TARGET = 600;   // cílová doba bloku – podle ní se počítá hlavní odhad data halvingu

const CG_URL = 'https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false';
const KRAKEN_URL = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD';
const CM_URL = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur&frequency=1d&page_size=1000&start_time=';
async function getJson(url, ms = 10000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

async function fetchPrice() {
  try {
    const j = await getJson(CG_URL);
    const m = j.market_data;
    L = { price: m.current_price.usd, czk: m.current_price.czk, ch24: m.price_change_percentage_24h,
          ath: m.ath.usd, athDate: m.ath_date.usd, ts: Date.now(), src: 'CoinGecko' };
  } catch (e) {
    console.warn('[cena] CoinGecko selhalo, zkouším Kraken', e);
    try {
      const j = await getJson(KRAKEN_URL);
      const t = j.result[Object.keys(j.result)[0]];
      const price = +t.c[0], open = +t.o;
      const rate = L && L.price ? L.czk / L.price : null;
      L = { ...(L || {}), price, czk: rate ? price * rate : null, ch24: (price / open - 1) * 100, ts: Date.now(), src: 'Kraken' };
    } catch (e2) { console.warn('[cena] i Kraken selhal', e2); return false; }
  }
  LS.set('btcCyklyLive', L);
  return true;
}

// Denní cena a realizovaná cena po konci vestavěných dat (Coin Metrics, nejvýš jednou za hodinu)
async function fetchDaily(force) {
  if (!force && Date.now() - RECENT.ts < 3600e3) return false;
  const from = dObj(dn(BTC_DATA.last) + 1).toISOString().slice(0, 10);
  try {
    const j = await getJson(CM_URL + from, 15000);
    const map = new Map(RECENT.rows.map(r => [r[0], r]));
    for (const r of j.data || []) {
      const d = dn(r.time.slice(0, 10)), p = +r.PriceUSD, mv = +r.CapMVRVCur;
      if (p > 0) map.set(d, [d, p, mv > 0 ? p / mv : null]);
    }
    RECENT = { ts: Date.now(), rows: [...map.values()].sort((a, b) => a[0] - b[0]) };
    LS.set('btcCyklyDaily2', RECENT);
    return true;
  } catch (e) { console.warn('[denní data] Coin Metrics selhalo', e); return false; }
}

async function fetchBlocks() {
  try {
    const [h, adj] = await Promise.all([getJson('https://mempool.space/api/blocks/tip/height'), getJson('https://mempool.space/api/v1/difficulty-adjustment')]);
    const avg = adj && adj.timeAvg ? adj.timeAvg / 1000 : 600;
    HB = { height: +h, ts: Date.now(), avg: Math.min(720, Math.max(480, avg)) };
    LS.set('btcCyklyBlocks', HB);
    return true;
  } catch (e) { console.warn('[bloky] mempool.space selhalo', e); return false; }
}

// ========================= MODEL (počítá se z denních dat) =========================
let M = null;
function sma(a, k) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= k) s -= a[i - k]; if (i >= k - 1) o[i] = s / k; } return o; }
function ema(a, k) { const o = new Array(a.length).fill(null), al = 2 / (k + 1); let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? a[i] * al + e * (1 - al) : a[0]; if (i >= k - 1) o[i] = e; } return o; }

function halvings() {
  const height = HB.height + (Date.now() - HB.ts) / (HB.avg * 1000);
  const nowD = Date.now() / 864e5;
  const nextN = Math.floor(height / HALVING_BLOCKS) + 1;
  const nextD = nowD + (nextN * HALVING_BLOCKS - height) * TARGET / 86400;
  const nextDcur = nowD + (nextN * HALVING_BLOCKS - height) * HB.avg / 86400;
  const out = [];
  for (let n = 1; n <= 33; n++) {
    const past = HV_PAST[n - 1];
    const d = past ? dn(past[0]) : n < nextN ? nowD - (height - n * HALVING_BLOCKS) * HB.avg / 86400 : nextD + (n - nextN) * HALVING_BLOCKS * TARGET / 86400;
    out.push({ n, d: Math.floor(d), est: !past, block: n * HALVING_BLOCKS, reward: n === 33 ? 0 : 50 / Math.pow(2, n), mined: 100 * (1 - Math.pow(2, -n)) });
  }
  return { list: out, height, nextN, nextD, nextDcur };
}

function compute() {
  const s0 = dn(BTC_DATA.start);
  const p = BTC_DATA.p.slice(), rp = BTC_DATA.rp.slice();
  const put = (d, price, r) => {
    const i = d - s0; if (i < 0) return;
    while (p.length < i) { p.push(p[p.length - 1]); rp.push(rp[rp.length - 1]); }
    p[i] = price; rp[i] = r != null ? r : (rp[i] != null ? rp[i] : rp[i - 1]);
  };
  for (const r of RECENT.rows) put(r[0], r[1], r[2]);
  const dataLast = s0 + p.length - 1;
  const td = todayDn();
  const live = L && L.price && Date.now() - L.ts < 3 * 864e5;
  if (live && td >= dataLast) put(td, L.price, null);
  const n = p.length, last = s0 + n - 1;
  const ma200 = sma(p, 200), ma1400 = sma(p, 1400), e150 = ema(p, 150), s471 = sma(p, 471);
  const pi = p.map((_, i) => e150[i] && s471[i] ? e150[i] / (0.745 * s471[i]) : null);
  let topI = 0; for (let i = 1; i < n; i++) if (p[i] >= p[topI]) topI = i;
  let lowI = topI; for (let i = topI; i < n; i++) if (p[i] < p[lowI]) lowI = i;
  const H = halvings();
  const at = i => ({ d: s0 + i, p: p[i], rp: rp[i], mvrv: rp[i] ? p[i] / rp[i] : null, mayer: ma200[i] ? p[i] / ma200[i] : null, w200: ma1400[i] ? p[i] / ma1400[i] : null, pi: pi[i], fair: pl(s0 + i) });
  const idx = d => Math.max(0, Math.min(n - 1, Math.round(d) - s0));
  // Nákupní zóny = souvislé úseky s cenou pod realizovanou cenou
  const buyZ = []; let z = null;
  for (let i = 0; i < n; i++) {
    if (rp[i] && p[i] < rp[i] && s0 + i > dn('2011-06-01')) { if (z && i - z[1] <= 3) z[1] = i; else buyZ.push(z = [i, i]); }
  }
  const buyZones = buyZ.map(([a, b]) => [s0 + a, s0 + b]);
  const tops = TOPS.map(dn).concat(s0 + topI), lows = LOWS.map(dn);
  M = { s0, p, rp, n, last, dataLast, live, ma200, ma1400, pi, topI, lowI, H, at, idx, buyZones, tops, lows, now: at(n - 1) };
  M.zone = zoneAt(n - 1);
  M.ind = indicators();
  updateForecast(false);
}

function lastHalvingBefore(d) { let h = null; for (const x of M.H.list) if (x.d <= d) h = x; return h; }
function zoneAt(i) {
  const a = M.at(i), h = lastHalvingBefore(a.d), since = h ? a.d - h.d : null;
  if (a.mvrv != null && a.mvrv < 1) return { z: 'buy', a, since, h };
  if (since != null && since >= SELL_FROM && since <= SELL_TO) return { z: 'sell', a, since, h, why: 'time' };
  if (a.mvrv >= 2.2 && a.w200 >= 2) return { z: 'sell', a, since, h, why: 'hot' };
  return { z: 'hold', a, since, h };
}
function piCross(low) { for (let d = low - 420; d <= low + 45; d++) { const i = d - M.s0; if (i > 0 && M.pi[i] != null && M.pi[i] < 1 && M.pi[i - 1] >= 1) return d; } return null; }

function indicators() {
  const { at, idx, tops, lows, H, now } = M;
  const top = tops[3], td = now.d, cyc = idx(top);
  const minSince = key => { let m = Infinity; for (let i = cyc; i < M.n; i++) { const v = at(i)[key]; if (v != null && v < m) m = v; } return m; };
  const hv = k => H.list[k].d; // k = 0.. (H1 = 0)
  const past = (f) => [0, 1, 2].map(f);
  const nextHv = H.list.find(h => h.d > td);
  const st = (s) => s;
  const rows = [];
  const dTop = past(k => lows[k] - tops[k]), tDays = td - top;
  rows.push({ n: 'Dní od vrcholu', past: dTop.map(v => nf(v)).join(' / '), now: nf(tDays),
    s: tDays >= Math.min(...dTop) - 10 ? 'ok' : tDays >= Math.min(...dTop) - 90 ? 'half' : 'no', note: 'Dna přišla 364–406 dní po vrcholu' });
  const dHv = past(k => hv(k + 1) - lows[k]), tHv = nextHv.d - td;
  rows.push({ n: 'Dní do dalšího halvingu', past: dHv.map(v => nf(v)).join(' / '), now: nf(tHv),
    s: tHv <= Math.max(...dHv) + 30 ? 'ok' : tHv <= Math.max(...dHv) + 150 ? 'half' : 'no', note: 'Dna bývala 513–542 dní před halvingem' });
  const dd = past(k => (at(idx(lows[k])).p / at(idx(tops[k])).p - 1) * 100), tDd = (now.p / at(cyc).p - 1) * 100, mDd = (M.p[M.lowI] / at(cyc).p - 1) * 100;
  rows.push({ n: 'Propad od vrcholu', past: dd.map(v => pct(v)).join(' / '), now: pct(tDd) + ' (min ' + pct(mDd) + ')',
    s: tDd <= Math.max(...dd) + 2 ? 'ok' : tDd <= -55 ? 'half' : 'no', note: 'Propady se každým cyklem zmenšují' });
  const mk = (name, key, okMax, halfMax, note) => {
    const v = past(k => at(idx(lows[k]))[key]), t = now[key], mn = minSince(key);
    rows.push({ n: name, past: v.map(ratio).join(' / '), now: ratio(t) + (isFinite(mn) ? ' (min ' + ratio(mn) + ')' : ''),
      s: t <= Math.max(...v) + okMax ? 'ok' : t <= halfMax ? 'half' : 'no', note });
  };
  mk('MVRV (cena / realizovaná cena)', 'mvrv', .03, 1, 'Pod 1 = nákupní zóna');
  mk('Cena / 200týdenní průměr', 'w200', .05, 1.2, 'Dna byla kolem 0,66–1,00');
  mk('Mayer (cena / 200denní průměr)', 'mayer', .05, .9, 'Dna byla kolem 0,40–0,67');
  const crosses = lows.map(piCross), tPi = now.pi;
  let recentCross = null; for (let d = td - 120; d <= td; d++) { const i = d - M.s0; if (i > 0 && M.pi[i] < 1 && M.pi[i - 1] >= 1) recentCross = d; }
  rows.push({ n: 'Pi Cycle Bottom (150EMA / 0,745×471SMA)', past: crosses.map(d => d ? ds(d) : '—').join(', '),
    now: recentCross ? 'protnul ' + ds(recentCross) : ratio(tPi) + ' (signál pod 1)', s: tPi < 1 || recentCross ? 'ok' : tPi < 1.1 ? 'half' : 'no',
    note: 'V letech 2015 a 2018 trefil dno téměř na den' });
  const score = rows.reduce((s, r) => s + (r.s === 'ok' ? 1 : r.s === 'half' ? .5 : 0), 0);
  return { rows, score, ok: rows.filter(r => r.s === 'ok').length, half: rows.filter(r => r.s === 'half').length, no: rows.filter(r => r.s === 'no').length };
}

// Lukyho cyklus (1064 + 364 dní od zadaného vrcholu)
function getCycles() {
  const ath = dn(S.ath), T = S.bull + S.bear;
  const out = [{ label: 'Aktuální', bs: ath - S.bull, ath, be: ath + S.bear, i: 0 }];
  for (let k = 1; k <= S.cycleCount; k++) { const bs = ath + S.bear + (k - 1) * T; out.push({ label: '#' + k, bs, ath: bs + S.bull, be: bs + T, i: k }); }
  return out;
}
function getPhase() {
  const now = Date.now() / 864e5;
  for (const c of getCycles()) if (now >= c.bs && now < c.be) {
    const bull = now < c.ath, start = bull ? c.bs : c.ath, end = bull ? c.ath : c.be;
    return { c, bull, start, end, prog: (now - start) / (end - start), el: Math.floor(now - start), rem: Math.ceil(end - now), tot: end - start };
  }
  return null;
}

// ========================= ODHAD Z DAT (forecast.js) =========================
let FC = null, fcCal = null, fcPending = false;
// Dnešní odhad se počítá hned; zpětný test (kalibrace pásem, ~0,7 s) jednou za den na pozadí.
function updateForecast(heavy) {
  const inp = { s0: M.s0, p: M.p, rp: M.rp, halv: M.H.list.map(h => h.d), gen: GEN, key: M.dataLast };
  const fresh = !!fcCal && fcCal.key === inp.key;
  if (fresh || heavy || fcCal) {
    try { FC = BTCForecast.run(inp, fresh || !heavy ? fcCal : null); } catch (e) { console.warn('[odhad]', e); FC = null; }
    if (FC && heavy) fcCal = FC.cal;
  }
  if (!fresh && !heavy && !fcPending) {
    fcPending = true;
    setTimeout(() => { fcPending = false; updateForecast(true); renderOverview(); renderSignals(); drawCharts(); }, 80);
  }
}
const usdK = v => v == null || !isFinite(v) ? '—' : v >= 10000 ? '$' + nf(v / 1000) + 'k' : usd(v);
const fcRow = h => FC ? FC.rows.find(r => r.h === h) : null;
const fcP = (r, k) => FC.price * Math.exp(r[k]);
const usdF = v => v == null || !isFinite(v) ? '—' : v >= 10000 ? '$' + nf(Math.round(v / 100) * 100) : usd(v);   // odhady na stovky

// ========================= GRAF =========================
const charts = new Map();
const RANGES = {
  all: () => [dn('2010-07-18'), dn('2034-12-31')], c3: () => [dn('2014-01-01'), todayDn() + 240],
  now: () => [dn('2022-01-01'), dn('2030-12-31')], fut: () => [dn('2024-01-01'), todayDn() + 600],
  pl: () => [dn('2010-07-18'), dn('2040-12-31')], mini: () => [todayDn() - 640, todayDn() + 380],
};
if (S.range !== 'custom' && !RANGES[S.range]) S.range = 'c3';
if (S.range === 'custom' && !(Array.isArray(S.custom) && S.custom.length === 2)) S.range = S.lastPreset && RANGES[S.lastPreset] ? S.lastPreset : 'c3';

// Pohled grafu = přednastavený rozsah, nebo vlastní (přiblížení, posun, pole Od / Do)
const V_MIN = dn('2010-07-18'), V_MAX = dn('2045-12-31'), SPAN_MIN = 14;
const isoDay = n => dObj(n).toISOString().slice(0, 10);
function clampView(a, b) {
  const span = Math.round(Math.max(SPAN_MIN, Math.min(V_MAX - V_MIN, b - a)));
  a = Math.round(a); if (a < V_MIN) a = V_MIN; if (a + span > V_MAX) a = V_MAX - span;
  return [a, a + span];
}
let miniView = null, saveTimer = null, rafPending = false;
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };
const redraw = () => { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; drawCharts(); }); } };
const VIEWS = {
  bigChart: {
    get: () => S.range === 'custom' ? clampView(dn(S.custom[0]), dn(S.custom[1])) : RANGES[S.range](),
    set: (a, b) => { [a, b] = clampView(a, b); if (S.range !== 'custom') S.lastPreset = S.range; S.range = 'custom'; S.custom = [isoDay(a), isoDay(b)]; saveSoon(); syncRange(); },
    reset: () => { S.range = S.lastPreset && RANGES[S.lastPreset] ? S.lastPreset : 'c3'; save(); syncRange(); },
  },
  miniChart: {
    get: () => miniView || RANGES.mini(),
    set: (a, b) => { miniView = clampView(a, b); syncRange(); },
    reset: () => { miniView = null; syncRange(); },
  },
};
function syncRange() {
  $('rangeBtns').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === S.range));
  const [a, b] = VIEWS.bigChart.get(), f = $('viewFrom'), t = $('viewTo');
  if (document.activeElement !== f) f.value = isoDay(a);
  if (document.activeElement !== t) t.value = isoDay(b);
  $('zoomReset').hidden = S.range !== 'custom';
  $('miniReset').hidden = !miniView;
  redraw();
}
// k < 1 přiblíží, k > 1 oddálí; f = místo v grafu (0 vlevo, 1 vpravo), které zůstane na místě
function zoomView(id, k, f = 0.5) {
  const V = VIEWS[id], [a, b] = V.get(), span = b - a, ns = Math.max(SPAN_MIN, Math.min(V_MAX - V_MIN, span * k));
  const na = a + f * span - f * ns; V.set(na, na + ns);
}

function drawChart(svg, o) {
  const W = svg.clientWidth, Hh = svg.clientHeight; if (!W || !Hh || !M) return;
  const narrow = W < 520, m = { l: narrow ? 46 : 58, r: 10, t: 24, b: 24 }, pw = W - m.l - m.r, ph = Hh - m.t - m.b;
  const [a, b] = o.range, Ly = o.layers, { s0, p, rp, last } = M;
  let lo = Infinity, hi = -Infinity; const take = v => { if (v > 0 && isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  for (let d = Math.max(a, s0); d <= Math.min(b, last); d++) take(p[d - s0]);
  if (Ly.rp) for (let d = Math.max(a, s0); d <= Math.min(b, last); d += 7) take(rp[d - s0]);
  const fcOn = Ly.scen && FC && FC.rows.length && FC.asof <= b;
  if (fcOn) for (const r of FC.rows) if (r.d >= a && r.d <= b) { take(fcP(r, 'q10')); take(fcP(r, 'q90')); }
  if (Ly.pl) { take(pl(Math.max(a, s0)) * PL_SUP_MUL); take(pl(b) * PL_RES_MUL); }
  if (!isFinite(lo)) return;
  const y0 = Math.log10(lo) - .1, y1 = Math.log10(hi) + .1;
  const X = d => m.l + (d - a) / (b - a) * pw, Y = v => m.t + (y1 - Math.log10(v)) / (y1 - y0) * ph;
  const pts = (fn, step) => { const q = []; for (let d = a; d <= b; d += step) { const v = fn(d); if (v > 0) q.push(X(d).toFixed(1) + ',' + Y(v).toFixed(1)); } return q; };
  let s = `<defs><clipPath id="cp-${svg.id}"><rect x="${m.l}" y="${m.t - 2}" width="${pw}" height="${ph + 4}"/></clipPath></defs>`;
  // mřížka
  const span = y1 - y0;
  for (let e = Math.floor(y0); e <= Math.ceil(y1); e++) for (const k of (span < 2.2 ? [1, 2, 5] : [1])) {
    const v = k * 10 ** e, yy = Y(v); if (yy < m.t - 1 || yy > m.t + ph + 1) continue;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" stroke="var(--line)" ${k > 1 ? 'stroke-dasharray="2 4"' : ''}/><text x="${m.l - 7}" y="${yy + 4}" text-anchor="end" font-size="11" fill="var(--mut)">${axis(v)}</text>`;
  }
  const spanD = b - a, minPx = narrow ? 44 : 60;
  const vline = (d, lab) => { s += `<line x1="${X(d)}" x2="${X(d)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${X(d)}" y="${Hh - 6}" text-anchor="middle" font-size="11" fill="var(--mut)">${lab}</text>`; };
  if (spanD > 800) {                                   // roky
    const yrs = spanD / 365.25, step = [1, 2, 5, 10].find(st => pw / (yrs / st) >= minPx - 4) || 10;
    for (let y = Math.ceil(dObj(a).getUTCFullYear() / step) * step; ; y += step) {
      const d = Date.UTC(y, 0, 1) / 864e5; if (d > b) break; if (d < a) continue;
      vline(d, narrow && step === 1 ? '’' + String(y).slice(2) : y);
    }
  } else if (spanD > 75) {                             // měsíce
    const stepM = [1, 2, 3, 6].find(st => pw / (spanD / 30.44 / st) >= minPx) || 6, y0 = dObj(a).getUTCFullYear();
    for (let mo = 0; ; mo += stepM) {
      const d = Date.UTC(y0, mo, 1) / 864e5; if (d > b) break; if (d < a) continue;
      const t = dObj(d); vline(d, t.getUTCMonth() === 0 ? t.getUTCFullYear() : (t.getUTCMonth() + 1) + '/' + String(t.getUTCFullYear()).slice(2));
    }
  } else {                                             // dny
    const stepD = [1, 2, 7, 14].find(st => pw / (spanD / st) >= minPx) || 14;
    for (let d = Math.ceil(a / stepD) * stepD; d <= b; d += stepD) { const t = dObj(d); vline(d, t.getUTCDate() + '. ' + (t.getUTCMonth() + 1) + '.'); }
  }
  s += `<g clip-path="url(#cp-${svg.id})">`;
  const rect = (x0, x1, col, op) => x1 < a || x0 > b ? '' : `<rect x="${X(Math.max(x0, a))}" y="${m.t}" width="${Math.max(2, X(Math.min(x1, b)) - X(Math.max(x0, a)))}" height="${ph}" fill="var(${col})" opacity="${op}"/>`;
  const hv = M.H.list.slice(0, 10), td = todayDn();
  if (Ly.zones) {
    for (const [x0, x1] of M.buyZones) s += rect(x0, x1, '--buy', .2);
    for (const h of hv) { const x0 = h.d + SELL_FROM, x1 = h.d + SELL_TO; s += rect(Math.max(x0, x1 < td ? x0 : td), x1, '--sell', x1 < td ? .2 : .1); if (x0 < td && x1 >= td) s += rect(x0, td, '--sell', .2); }
    for (const h of hv) if (h.est) { const x0 = Math.max(h.d + BUY_PROJ[0], td), x1 = h.d + BUY_PROJ[1]; if (x1 > td) s += rect(x0, x1, '--buy', .1); }
  }
  if (Ly.halv) for (const h of hv) {
    if (h.d + 500 < a || h.d - 500 > b) continue;
    s += `<line x1="${X(h.d - 500)}" x2="${X(h.d - 500)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--mut)" stroke-dasharray="3 5" opacity=".55"/><line x1="${X(h.d + 500)}" x2="${X(h.d + 500)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--mut)" stroke-dasharray="3 5" opacity=".55"/><line x1="${X(h.d)}" x2="${X(h.d)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--orange)" stroke-width="2.2" ${h.est ? 'stroke-dasharray="6 4"' : ''}/>`;
  }
  if (Ly.pl) {
    const st = Math.max(1, Math.round((b - a) / 300));
    const up = pts(d => pl(d) * PL_RES_MUL, st), dw = pts(d => pl(d) * PL_SUP_MUL, st).reverse();
    s += `<polygon points="${up.join(' ')} ${dw.join(' ')}" fill="var(--pl)" opacity=".07"/>`;
    s += `<polyline points="${pts(d => pl(d) * PL_SUP_MUL, st).join(' ')}" fill="none" stroke="var(--buy-t)" stroke-width="1.3" stroke-dasharray="5 4"/>`;
    s += `<polyline points="${up.join(' ')}" fill="none" stroke="var(--sell-t)" stroke-width="1.3" stroke-dasharray="5 4"/>`;
    s += `<polyline points="${pts(pl, st).join(' ')}" fill="none" stroke="var(--pl)" stroke-width="1.8" opacity=".9"/>`;
  }
  const series = (arr, col, w) => { const q = [], st = Math.max(1, Math.floor((b - a) / (pw * 1.5))); for (let d = Math.max(a, s0); d <= Math.min(b, last); d += st) { const v = arr[d - s0]; if (v > 0) q.push(X(d).toFixed(1) + ',' + Y(v).toFixed(1)); } if (last >= a && last <= b && arr[last - s0] > 0) q.push(X(last).toFixed(1) + ',' + Y(arr[last - s0]).toFixed(1)); return q.length > 1 ? `<polyline points="${q.join(' ')}" fill="none" stroke="var(${col})" stroke-width="${w}" stroke-linejoin="round"/>` : ''; };
  if (Ly.w200) s += series(M.ma1400, '--w2', 1.5);
  if (Ly.rp) s += series(rp, '--rp', 1.6);
  if (fcOn) {   // vějíř odhadu z dat: 80 % a 50 % pásmo + medián
    const nodes = [{ d: FC.asof, med: 0, q10: 0, q25: 0, q75: 0, q90: 0 }].concat(FC.rows);
    const line = k => nodes.map(r => X(r.d).toFixed(1) + ',' + Y(fcP(r, k)).toFixed(1));
    s += `<polygon points="${line('q90').join(' ')} ${line('q10').reverse().join(' ')}" fill="var(--scen)" opacity=".13"/><polygon points="${line('q75').join(' ')} ${line('q25').reverse().join(' ')}" fill="var(--scen)" opacity=".2"/><polyline points="${line('med').join(' ')}" fill="none" stroke="var(--scen)" stroke-width="2.2" stroke-dasharray="7 5"/>`;
  }
  s += series(p, '--price', 1.7);
  if (last >= a && last <= b) s += `<line x1="${X(last)}" x2="${X(last)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--mut)" stroke-dasharray="1 3"/><circle cx="${X(last)}" cy="${Y(p[last - s0])}" r="5" fill="var(--orange)" stroke="var(--bg)" stroke-width="2"/>`;
  const ev = M.tops.map(d => [d, 'T']).concat(M.lows.map(d => [d, 'L']));
  for (const [d, t] of ev) { if (d < a || d > b) continue; const x = X(d), y = Y(p[d - s0]); s += t === 'T' ? `<path d="M${x - 5},${y - 6}h10l-5,-9z" fill="var(--sell-t)"/>` : `<path d="M${x - 5},${y + 6}h10l-5,9z" fill="var(--buy-t)"/>`; }
  s += '</g>';
  if (Ly.halv) for (const h of hv) if (h.d >= a && h.d <= b) s += `<text x="${X(h.d)}" y="${m.t - 8}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--orange)">H${h.n}</text>`;
  if (last >= a && last <= b && !o.compact) s += `<text x="${X(last)}" y="${m.t - 8}" text-anchor="${X(last) > W - 60 ? 'end' : 'middle'}" font-size="11" font-weight="700" fill="var(--ink)" dx="${X(last) > W - 60 ? -4 : 0}">${Ly.halv ? '' : 'DNES'}</text>`;
  s += `<g class="hov" style="display:none"><line y1="${m.t}" y2="${m.t + ph}" stroke="var(--mut)"/><circle r="4.5" fill="var(--orange)" stroke="var(--bg)" stroke-width="2"/></g>`;
  svg.innerHTML = s;
  charts.set(svg, { X, Y, a, b, m, pw, W, o });
}

function hover(svg, tip, ev) {
  const g = charts.get(svg); if (!g || !M) return;
  const r = svg.getBoundingClientRect(), px = ev.clientX - r.left;
  if (px < g.m.l || px > g.W - g.m.r) return unhover(svg, tip);
  const d = Math.round(g.a + (px - g.m.l) / g.pw * (g.b - g.a));
  const { s0, p, rp, last } = M;
  let h = '<b>' + ds(d) + '</b><br>', v;
  if (d >= s0 && d <= last) {
    const i = d - s0; v = p[i];
    h += 'Cena: <b>' + usd(v) + '</b>';
    if (rp[i]) h += '<br><span style="color:var(--rp)">Realizovaná ' + usd(rp[i]) + ' · MVRV ' + ratio(v / rp[i]) + '</span>';
    h += '<br><span style="color:var(--orange)">Power Law: ' + pct((v / pl(d) - 1) * 100) + ' vůči fair</span>';
    if (v < pl(d) * PL_SUP_MUL) h += '<br><b style="color:var(--buy-t)">pod supportem Power Law</b>';
  } else if (d > last && g.o.layers.scen && FC && BTCForecast.at(FC, d)) {
    const fa = BTCForecast.at(FC, d); v = fa.med;
    h += 'Odhad z dat (střed): <b>' + usdF(v) + '</b><br><span class="mut">polovina případů ' + usdK(fa.q25) + ' – ' + usdK(fa.q75) + '<br>8 z 10 případů ' + usdK(fa.q10) + ' – ' + usdK(fa.q90) + '</span>';
  } else if (d > last) { v = pl(d); h += '<span style="color:var(--orange)">Power Law fair: <b>' + usd(v) + '</b></span><br>support ' + usd(v * PL_SUP_MUL) + ' · strop ' + usd(v * PL_RES_MUL); }
  else return unhover(svg, tip);
  const hv = M.H.list.reduce((q, c) => Math.abs(c.d - d) < Math.abs(q.d - d) ? c : q);
  const off = d - hv.d;
  if (Math.abs(off) <= 900) h += '<br><span style="color:var(--orange)">' + (off < 0 ? days(-off) + ' před halvingem ' : off > 0 ? days(off) + ' po halvingu ' : 'den halvingu ') + hv.n + '</span>';
  if (M.buyZones.some(([x0, x1]) => d >= x0 && d <= x1)) h += '<br><b style="color:var(--buy-t)">nákupní zóna</b>';
  const lh = M.H.list.filter(x => x.d <= d).pop();
  if (lh && d - lh.d >= SELL_FROM && d - lh.d <= SELL_TO) h += '<br><b style="color:var(--sell-t)">prodejní zóna' + (d > last ? ' (odhad)' : '') + '</b>';
  tip.innerHTML = h; tip.style.display = 'block';
  const x = g.X(d), y = g.Y(v), tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = Math.min(Math.max(0, x + 14 > g.W - tw ? x - tw - 14 : x + 14), g.W - tw) + 'px';
  tip.style.top = Math.max(0, Math.min(y - th - 12, svg.clientHeight - th)) + 'px';
  const hg = svg.querySelector('.hov'); hg.style.display = '';
  const ln = hg.querySelector('line'); ln.setAttribute('x1', x); ln.setAttribute('x2', x);
  const c = hg.querySelector('circle'); c.setAttribute('cx', x); c.setAttribute('cy', y);
}
function unhover(svg, tip) { tip.style.display = 'none'; const hg = svg.querySelector('.hov'); if (hg) hg.style.display = 'none'; }

// Ovládání grafu: kolečko = přiblížení kolem kurzoru, tažení myší = posun, dva prsty = přiblížení a posun,
// jeden prst nebo pohyb myši = detail (tooltip), dvojklik = původní pohled
// Kolečko nad grafem přibližuje, ale jen když nad ním kurzor stojí. Pokud uživatel právě kolečkem
// posouvá stránku a přejede přes graf, stránka jede dál (jinak by graf posouvání „kradl“).
let lastPageWheel = 0;
window.addEventListener('wheel', e => { if (!e.defaultPrevented) lastPageWheel = performance.now(); }, { passive: true });
function bindChart(svg, tip) {
  const V = VIEWS[svg.id], pts = new Map();
  let drag = null, pinch = null;
  const geo = () => charts.get(svg);
  const frac = x => { const g = geo(), r = svg.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left - g.m.l) / g.pw)); };
  const two = () => { const [p, q] = [...pts.values()]; return { d: Math.max(24, Math.hypot(p.x - q.x, p.y - q.y)), mid: (p.x + q.x) / 2 }; };
  svg.addEventListener('wheel', e => {
    if (!geo() || performance.now() - lastPageWheel < 350) return;
    e.preventDefault(); unhover(svg, tip);
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const [a, b] = V.get(), dd = (e.deltaX || e.deltaY) / geo().pw * (b - a); V.set(a + dd, b + dd);
    } else zoomView(svg.id, e.deltaY > 0 ? 1.25 : 0.8, frac(e.clientX));
  }, { passive: false });
  svg.addEventListener('pointerdown', e => {
    if (!geo()) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      const [a, b] = V.get(); drag = { x: e.clientX, a, b, moved: false };
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
    } else if (pts.size === 2) { const [a, b] = V.get(); pinch = { ...two(), a, b }; unhover(svg, tip); }
    else hover(svg, tip, e);
  });
  svg.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag) {
      const dx = e.clientX - drag.x; if (!drag.moved && Math.abs(dx) < 4) return;
      drag.moved = true; svg.classList.add('grabbing'); unhover(svg, tip);
      const dd = dx / geo().pw * (drag.b - drag.a); V.set(drag.a - dd, drag.b - dd);
    } else if (pinch && pts.size === 2) {
      const t = two(), span = pinch.b - pinch.a, ns = Math.max(SPAN_MIN, Math.min(V_MAX - V_MIN, span * pinch.d / t.d));
      const f = frac(pinch.mid), a = pinch.a + f * span - f * ns - (t.mid - pinch.mid) / geo().pw * ns; V.set(a, a + ns);
    } else if (pts.size < 2 && geo()) hover(svg, tip, e);
  });
  const end = e => { pts.delete(e.pointerId); if (drag) { drag = null; svg.classList.remove('grabbing'); } if (pts.size < 2) pinch = null; };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', () => { if (!drag) unhover(svg, tip); });
  svg.addEventListener('dblclick', () => V.reset());
}

function drawCharts() {
  if (!M) return;
  drawChart($('bigChart'), { range: VIEWS.bigChart.get(), layers: S.layers });
  drawChart($('miniChart'), { range: VIEWS.miniChart.get(), layers: { rp: true, zones: true, scen: true, halv: false, pl: false, w200: false }, compact: true });
}

// ========================= VYKRESLENÍ SEKCÍ =========================
const setText = (id, t) => { const e = $(id); if (e) e.textContent = t; };
const tag = (cls, t) => `<span class="tag ${cls}">${t}</span>`;

function renderTop() {
  const n = M.now, live = L && L.price;
  setText('tpVal', usd(n.p));
  const ch = $('tpCh'); if (live && L.ch24 != null) { ch.textContent = pct(L.ch24, 1); ch.className = 'tp-ch ' + (L.ch24 >= 0 ? 'up' : 'down'); } else ch.textContent = '';
  setText('hPrice', usd(n.p));
  setText('hCzk', live && L.czk ? czk(L.czk) : '—');
  const hc = $('hCh'); if (live && L.ch24 != null) { hc.textContent = pct(L.ch24, 2) + ' za 24 h'; hc.className = L.ch24 >= 0 ? 'up' : 'down'; } else hc.textContent = 'změna za 24 h nedostupná';
  const ath = live && L.ath ? L.ath : M.p[M.topI], athD = live && L.athDate ? new Date(L.athDate) : dObj(M.s0 + M.topI);
  setText('hAth', usd(ath)); setText('hAthDate', '(' + athD.getDate() + '. ' + (athD.getMonth() + 1) + '. ' + athD.getFullYear() + ')');
  setText('hAthDist', n.p >= ath ? 'nic – nový rekord!' : pct((ath / n.p - 1) * 100, 1));
  $('hAthBar').style.width = Math.min(100, n.p / ath * 100).toFixed(1) + '%';
  setText('hUpd', live ? 'Živá cena z ' + L.src + ', ' + new Date(L.ts).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) + ' · obnovuje se každých 5 minut'
                       : 'Živá cena není dostupná – ukazuji poslední denní závěr (' + ds(M.dataLast) + ')');
}

function renderOverview() {
  const { now, zone, ind, H } = M, td = todayDn();
  const v = $('verdict'); v.className = 'verdict card ' + zone.z;
  const nextH = H.list.find(h => h.d > td), sellNext = nextH.d + SELL_FROM;
  if (zone.z === 'buy') {
    setText('vZone', 'Nákupní zóna');
    setText('vWhy', `Cena je pod realizovanou cenou (${usd(now.rp)}), MVRV ${ratio(now.mvrv)}. Model v této zóně nakupuje postupně, třeba každý týden. ` +
      (ind.score >= 6 ? 'Většina ukazatelů dna souhlasí.' : 'Dno ale zatím není potvrzené – historicky zóna trvala měsíce.'));
  } else if (zone.z === 'sell') {
    setText('vZone', 'Prodejní zóna');
    setText('vWhy', zone.why === 'time' ? `Jsme ${days(zone.since)} po halvingu ${zone.h.n} – v okně 500–560 dní, kdy historicky přišel vrchol. Model prodává po částech.`
      : `Trh je přehřátý: MVRV ${ratio(now.mvrv)} a cena ${ratio(now.w200)}× nad 200týdenním průměrem. Model prodává po částech.`);
  } else {
    setText('vZone', 'Držet a čekat');
    setText('vWhy', `Cena je nad realizovanou cenou (${usd(now.rp)}) a mimo prodejní okno. Další prodejní okno podle modelu začíná ${ds(sellNext)}.`);
  }
  // Sedm ukazatelů dna: dílky seřazené ano → napůl → ne, barvy stejné jako v textu vedle
  $('vScore').innerHTML = `<span class="st ok">${ind.ok} ano</span> · <span class="st half">${ind.half} napůl</span> · <span class="st no">${ind.no} ne</span>`;
  const ORD = { ok: 0, half: 1, no: 2 }, LAB = { ok: 'ano', half: 'napůl', no: 'ne' };
  $('vDots').innerHTML = ind.rows.slice().sort((a, b) => ORD[a.s] - ORD[b.s]).map(r => `<i class="${r.s}" title="${r.n}: ${LAB[r.s]}"></i>`).join('');
  // KPI
  const top = M.p[M.topI];
  setText('kDd', pct((now.p / top - 1) * 100)); setText('kDdSub', `vrchol ${usd(top)} · ${ds(M.s0 + M.topI)}, ${days(td - (M.s0 + M.topI))}`);
  setText('kMv', ratio(now.mvrv)); setText('kMvSub', 'realizovaná cena ' + usd(now.rp) + (now.mvrv < 1 ? ' · pod 1 = nákup' : ''));
  const plDiff = (now.p / now.fair - 1) * 100, sup = now.fair * PL_SUP_MUL;
  setText('kPl', now.p < sup ? pct((now.p / sup - 1) * 100) : pct(plDiff));
  $('kPl').className = 'num ' + (now.p < sup ? 'down' : '');
  setText('kPlSub', now.p < sup ? `pod supportem ${usd(sup)} · fair ${usd(now.fair)}` : `vůči fair value ${usd(now.fair)}`);
  setText('kHv', days(nextH.d - td)); setText('kHvSub', `halving ${nextH.n} ~${ds(nextH.d)} · ${nf(Math.max(0, nextH.block - H.height))} bloků`);
  renderCycleCard($('cycleCard'), false);
  // Co přijde dál
  const ev = [];
  if (zone.z === 'buy') ev.push([td, 'teď', tag('buy', 'nákup') + 'Nákupní zóna trvá. V minulých cyklech byla cena pod realizovanou cenou 134–304 dní.']);
  const f6 = fcRow(180), f12 = fcRow(365);
  if (f6) ev.push([f6.d, my(f6.d), tag('buy', 'odhad') + `Odhad z dat za 6 měsíců: ${usdF(fcP(f6, 'med'))}, polovina případů ${usdK(fcP(f6, 'q25'))}–${usdK(fcP(f6, 'q75'))}.`]);
  if (f12) ev.push([f12.d, my(f12.d), tag('buy', 'odhad') + `Odhad z dat za rok: ${usdF(fcP(f12, 'med'))}, polovina případů ${usdK(fcP(f12, 'q25'))}–${usdK(fcP(f12, 'q75'))}.`]);
  const ph = getPhase(); if (ph) ev.push([ph.end, ds(ph.end), (ph.bull ? 'Vrchol' : 'Konec medvěda') + ' podle Lukyho cyklu (' + S.bull + ' / ' + S.bear + ').']);
  ev.push([nextH.d, '~' + ds(nextH.d), tag('halv', 'halving') + `Halving ${nextH.n}: odměna ${nf(nextH.reward * 2, 4).replace(/,?0+$/, '')} → ${nf(nextH.reward, 5).replace(/,?0+$/, '')} BTC za blok.`]);
  ev.push([sellNext, ds(sellNext) + ' – ' + ds(nextH.d + SELL_TO), tag('sell', 'prodej') + 'Prodejní okno modelu (500–560 dní po halvingu). Cenu tak daleko dopředu data neodhadnou.']);
  const h6 = H.list.find(h => h.n === nextH.n + 1);
  ev.push([h6.d + BUY_PROJ[0], my(h6.d + BUY_PROJ[0]) + ' – ' + my(h6.d + BUY_PROJ[1]), tag('buy', 'odhad') + 'Další nákupní okno (6. cyklus).']);
  renderFcCard();
  $('nextList').innerHTML = ev.filter(e => e[0] >= td - 1).sort((a, b) => a[0] - b[0]).map(e => `<li><time>${e[1]}</time><span>${e[2]}</span></li>`).join('');
}

const pctInt = v => nf(Math.round(v * 100)) + ' %';
function renderFcCard() {
  const box = $('fc3'), note = $('fcNote');
  if (!FC) { box.innerHTML = '<p class="mut">Počítám zpětný test na historii od roku 2014…</p>'; note.textContent = ''; return; }
  box.innerHTML = [[180, 'Za 6 měsíců'], [365, 'Za rok'], [545, 'Za rok a půl']].map(([h, lab]) => {
    const r = fcRow(h); if (!r) return '';
    return `<div class="fc-item"><div class="lbl">${lab} · ${my(r.d)}</div><b class="num">${usdF(fcP(r, 'med'))}</b>
      <span>polovina případů ${usdK(fcP(r, 'q25'))}–${usdK(fcP(r, 'q75'))}</span><span>šance, že bude výš než dnes: <b>${pctInt(r.pup)}</b></span></div>`;
  }).join('');
  const r6 = fcRow(180), r18 = fcRow(545);
  note.textContent = `Odhad ze situací, které se v historii nejvíc podobaly dnešku (roky ${FC.rows[0].years.join(', ')}). Počítá se živě z dat. `
    + (r6 && r18 ? `Na 6–18 měsíců metoda ve zpětném testu trefila směr v ${nf(Math.round(Math.min(r6.st.hit, r18.st.hit) * 100))}–${pctInt(Math.max(r6.st.hit, r18.st.hit))} případů (slepý odhad ${nf(Math.round(Math.min(r6.st.hitBlind, r18.st.hitBlind) * 100))}–${pctInt(Math.max(r6.st.hitBlind, r18.st.hitBlind))}). V ceně se ale běžně plete o desítky procent, proto je důležitější rozpětí než jedno číslo. Dál než rok a půl data nic spolehlivého neřeknou.` : '');
}

function renderCycleCard(el, big) {
  const ph = getPhase();
  if (!ph) { el.innerHTML = '<h2>Lukyho cyklus</h2><p class="mut">Dnešní datum je mimo zobrazené cykly. Zkontroluj datum rekordu v nastavení.</p>'; return; }
  const cls = ph.bull ? 'bull' : 'bear';
  const td = todayDn();
  let note = '';
  // Model vs. realita: podle cyklu už mělo být dno, ale cena dál klesá
  const prevBe = ph.bull && ph.c.i > 0 ? ph.c.bs : null;
  if (prevBe && prevBe <= M.last && td - prevBe < 400) {
    const pAt = M.p[prevBe - M.s0], lowSince = Math.min(...M.p.slice(prevBe - M.s0));
    if (M.now.p < pAt * 0.97) note = `<div class="note info">Podle cyklu mělo dno přijít <b>${ds(prevBe)}</b> (cena tehdy ${usd(pAt)}). Od té doby cena klesla až na ${usd(lowSince)} (${pct((lowSince / pAt - 1) * 100)}). Skutečný trh se letos za modelem zpožďuje.</div>`;
  }
  el.innerHTML = `<div class="card-head"><h2>Lukyho cyklus ${S.bull} / ${S.bear}</h2>${big ? '' : '<button class="link-btn" data-goto="cyklus">Detail →</button>'}</div>
    <div class="phase"><span class="dot ${cls}"></span><div><div class="phase-name">${ph.bull ? 'Býčí fáze' : 'Medvědí fáze'}</div><div class="mut small">${ph.bull ? 'do vrcholu (ATH) ' + ds(ph.end) : 'do dna ' + ds(ph.end)}</div></div><div class="phase-pct">${Math.round(ph.prog * 100)} %</div></div>
    <div class="bar ${cls}"><i style="width:${(ph.prog * 100).toFixed(1)}%"></i></div>
    <div class="bar-labels"><span>${days(ph.el)} uplynulo</span><span>zbývá ${days(ph.rem)}</span></div>
    ${big ? '<div class="cd" data-cd="' + ph.end + '"></div>' : ''}${note}`;
  if (big) tickCd();
}

function renderGraf() {
  const n = M.now, sup = n.fair * PL_SUP_MUL;
  setText('plFair', usd(n.fair)); setText('plSup', usd(sup)); setText('plRes', usd(n.fair * PL_RES_MUL));
  setText('plDiff', pct((n.p / n.fair - 1) * 100)); $('plDiff').className = 'num ' + (n.p < n.fair ? 'up' : 'down');
  setText('plDiffSub', n.p < sup ? 'pod supportem o ' + pct((n.p / sup - 1) * 100).replace('−', '') : n.p > n.fair * PL_RES_MUL ? 'nad stropem' : 'uvnitř koridoru');
  // Období pod supportem
  const { s0, p } = M, br = []; let cur = null;
  for (let i = 0; i < M.n; i++) {
    const d = s0 + i, sp = pl(d) * PL_SUP_MUL; if (p[i] >= sp) continue;
    const dep = (p[i] / sp - 1) * 100;
    if (cur && d - cur.e <= MERGE_DAYS) { cur.e = d; if (dep < cur.dep) cur.dep = dep; } else br.push(cur = { s: d, e: d, dep });
  }
  const lastB = br[br.length - 1], nowIn = lastB && lastB.e >= M.last - 1;
  const deep = br.reduce((q, c) => c.dep < q.dep ? c : q, br[0]);
  $('breachBody').innerHTML = !br.length ? '<p>Od roku 2010 denní cena pod support nikdy neklesla.</p>' :
    `<p>Cena byla pod supportem v <b>${br.length} obdobích</b>. ${nowIn ? '<b class="down">Právě teď je pod ním</b> – o ' + pct((n.p / sup - 1) * 100).replace('−', '') + '.' : 'Naposledy ' + ds(lastB.e) + '.'} Nejhlouběji ${pct(deep.dep, 1)} (${ds(deep.s)} – ${ds(deep.e)}).</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Období</th><th class="r">Délka</th><th class="r">Nejhlouběji pod supportem</th></tr></thead><tbody>${br.slice().reverse().map(b => `<tr${b === lastB && nowIn ? ' class="cur"' : ''}><td>${ds(b.s)} – ${b === lastB && nowIn ? 'dosud' : ds(b.e)}</td><td class="r num">${days(b.e - b.s + 1)}</td><td class="r num down">${pct(b.dep, 1)}</td></tr>`).join('')}</tbody></table></div>
    <p class="mut small">Počítáno z denních závěrů od ${ds(s0)}. Průrazy bližší než 3 týdny jsou spojené.${nowIn && deep === lastB ? ' Tak hluboký průraz jako teď model dosud neviděl – Power Law koridor je v tomto cyklu vážně zpochybněný.' : ''}</p>`;
  drawCharts();
}

function renderSignals() {
  const { now, H, ind, at, idx, tops, lows } = M, td = todayDn();
  const nh = H.list.find(h => h.d > td), n6 = H.list[nh.n];
  const f3 = fcRow(90), f6 = fcRow(180);
  const far = 'z dat odhadnout nejde<br><span class="mut">příliš daleko</span>';
  const rows = [
    [`<b class="up">Nákup</b> (5. cyklus)`, 'teď, dokud je cena pod realizovanou cenou', `pod ${usdK(now.rp)}`, 'Cena pod realizovanou cenou, tedy MVRV pod 1. V minulých cyklech to trvalo 134–304 dní', 'střední'],
    ['Odhad na 3–6 měsíců', `${my(td + 90)} – ${my(td + 180)}`, f3 && f6 ? `${usdK(Math.min(fcP(f3, 'med'), fcP(f6, 'med')))}–${usdK(Math.max(fcP(f3, 'med'), fcP(f6, 'med')))}<br><span class="mut">polovina případů ${usdK(fcP(f6, 'q25'))}–${usdK(fcP(f3, 'q75'))}</span>` : '—', 'Odhad z dat (níže). Dno by potvrdil Pi Cycle Bottom a MVRV kolem 0,75–0,80', 'nízká'],
    [`<b class="down">Prodej</b> (5. cyklus)`, `${ds(nh.d + SELL_FROM)} – ${ds(nh.d + SELL_TO)}`, far, '500–560 dní po halvingu, MVRV nad ~2, cena nad 2× 200týdenním průměrem', 'datum střední, cena žádná'],
    [`<b class="up">Nákup</b> (6. cyklus)`, `${my(n6.d + BUY_PROJ[0])} – ${my(n6.d + BUY_PROJ[1])}`, far, 'Opět cena pod realizovanou cenou', 'nízká'],
    [`<b class="down">Prodej</b> (6. cyklus)`, `${ds(n6.d + SELL_FROM)} – ${ds(n6.d + SELL_TO)}`, far, `500–560 dní po halvingu ${n6.n}`, 'velmi nízká'],
  ];
  $('planBody').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td class="num" style="white-space:normal">${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join('');
  setText('planNote', `Data oken se počítají živě z výšky bloku (halving ${nh.n} ~${ds(nh.d)}). Ceny uvádím jen tam, kam odhad z dat dosáhne (18 měsíců).`);
  const ST = { ok: '✔ sedí', half: '◐ napůl', no: '✘ ne' };
  $('indBody').innerHTML = ind.rows.map(r => `<tr><td><b>${r.n}</b><br><span class="mut">${r.note}</span></td><td class="num" style="white-space:normal">${r.past}</td><td class="r num" style="white-space:normal"><b>${r.now}</b></td><td><span class="st ${r.s}">${ST[r.s]}</span></td></tr>`).join('');
  const iNote = $('indNote');
  iNote.className = 'note ' + (ind.score >= 6 ? 'ok' : 'warn');
  iNote.innerHTML = ind.score >= 6 ? `<b>${ind.ok} ze 7 ukazatelů říká „dno“.</b> Takhle silná shoda byla v minulosti jen kolem skutečných den.`
    : `<b>${ind.ok} ze 7 ukazatelů říká „dno“, ${ind.half} napůl a ${ind.no} ne.</b> Dno zatím není potvrzené.${f6 ? ' Odhad z dat na 6 měsíců: střed ' + usdF(fcP(f6, 'med')) + ', šance ' + pctInt(f6.pup) + ', že cena bude výš než dnes.' : ''} V minulých cyklech zůstala cena pod realizovanou cenou 134–304 dní.`;
  // Vzorce časování
  const lastTop = tops[3], k3 = [0, 1, 2];
  const H2 = k => H.list[k + 1].d;
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const tl = k3.map(k => lows[k] - tops[k]), lt = k3.map(k => tops[k + 1] - lows[k]), ht = k3.map(k => tops[k + 1] - H2(k)), tt = k3.map(k => tops[k + 1] - tops[k]), lh = k3.map(k => H2(k) - lows[k]);
  const lowNow = M.s0 + M.lowI;
  const pat = [
    ['Vrchol → dno', tl, `Dno „mělo být“ ${ds(lastTop + Math.min(...tl))} – ${ds(lastTop + Math.max(...tl))}; dnes je ${nf(td - lastTop)}. den`],
    ['Dno → další vrchol', lt, `Dno ${my(lowNow)} → vrchol ~${my(lowNow + mean(lt))}`],
    ['Halving → vrchol', ht, `Vrchol ~${ds(nh.d + Math.min(...ht))} – ${ds(nh.d + Math.max(...ht))}`],
    ['Vrchol → vrchol', tt, `Vrchol ~${ds(lastTop + Math.min(...tt))} – ${ds(lastTop + Math.max(...tt))}`],
    ['Dno → další halving', lh, 'Signál −500 dní je dnu velmi blízko'],
  ];
  $('patBody').innerHTML = pat.map(r => `<tr><td>${r[0]}</td>${r[1].map(v => `<td class="r num">${days(v)}</td>`).join('')}<td>${r[2]}</td></tr>`).join('');
  const P = d => at(idx(d)).p;
  const mag = [
    ['Propad z vrcholu na dno', k3.map(k => pct((P(lows[k]) / P(tops[k]) - 1) * 100))],
    ['Růst ze dna na vrchol', k3.map(k => '×' + nf(P(tops[k + 1]) / P(lows[k]), P(tops[k + 1]) / P(lows[k]) < 10 ? 1 : 0))],
    ['Vrchol proti minulému vrcholu', k3.map(k => '×' + nf(P(tops[k + 1]) / P(tops[k]), 2))],
    ['MVRV na vrcholu cyklu', k3.map(k => ratio(at(idx(tops[k + 1])).mvrv))],
  ];
  $('magBody').innerHTML = mag.map(r => `<tr><td>${r[0]}</td>${r[1].map(v => `<td class="r num">${v}</td>`).join('')}</tr>`).join('');
  // Zpětný test
  const bt = [];
  for (let c = 2; c <= 4; c++) {
    const w0 = tops[c - 2], w1 = H.list[c - 1].d, hd = H.list[c - 1].d;
    const buyDays = []; for (let d = w0; d <= w1; d++) { const i = d - M.s0; if (M.rp[i] && M.p[i] < M.rp[i]) buyDays.push(d); }
    if (!buyDays.length) continue;
    const bavg = mean(buyDays.map(P)), low = Math.min(...buyDays.map(P));
    const sd = []; for (let d = hd + SELL_FROM; d <= hd + SELL_TO; d++) sd.push(P(d));
    const savg = mean(sd), top = P(tops[c - 1]);
    bt.push(`<tr><td><b>${c}</b></td><td>${ds(buyDays[0])} – ${ds(buyDays[buyDays.length - 1])}<br><span class="mut">${days(buyDays.length)} pod realizovanou cenou</span></td><td class="r num">${usd(bavg)}<br><span class="mut">${pct((bavg / low - 1) * 100)} nad dnem</span></td><td>${ds(hd + SELL_FROM)} – ${ds(hd + SELL_TO)}</td><td class="r num">${usd(savg)}<br><span class="mut">${pct((savg / top - 1) * 100)} pod vrcholem</span></td><td class="r num"><b>×${nf(savg / bavg, 1)}</b></td></tr>`);
  }
  $('btBody').innerHTML = bt.join('');
  renderForecast();
  renderBehaviour();
}

const HLAB = { 30: '1 měsíc', 60: '2 měsíce', 90: '3 měsíce', 120: '4 měsíce', 180: '6 měsíců', 270: '9 měsíců', 365: '1 rok', 545: '1,5 roku' };
function renderForecast() {
  if (!FC) { $('fcBody').innerHTML = '<tr><td colspan="5" class="mut">Počítám zpětný test…</td></tr>'; $('fcAccBody').innerHTML = ''; return; }
  $('fcBody').innerHTML = FC.rows.map(r => `<tr><td><b>${HLAB[r.h]}</b><br><span class="mut">${my(r.d)}</span></td><td class="r num"><b>${usdF(fcP(r, 'med'))}</b><br><span class="mut">${pct((Math.exp(r.med) - 1) * 100)}</span></td><td class="r num">${usdK(fcP(r, 'q25'))} – ${usdK(fcP(r, 'q75'))}</td><td class="r num">${usdK(fcP(r, 'q10'))} – ${usdK(fcP(r, 'q90'))}</td><td class="r num">${pctInt(r.pup)}</td></tr>`).join('');
  const VT = { ok: ['ok', '✔ pomáhá'], half: ['half', '◐ mírně pomáhá'], no: ['no', '✘ nepomáhá'] };
  $('fcAccBody').innerHTML = FC.rows.map(r => `<tr><td><b>${HLAB[r.h]}</b></td><td class="r num">${pctInt(r.st.hit)}</td><td class="r num">${pctInt(r.st.hitBlind)}</td><td class="r num">o ${pctInt(Math.exp(r.st.mae) - 1)}<br><span class="mut">slepý o ${pctInt(Math.exp(r.st.maeBlind) - 1)}</span></td><td class="r num">${nf(r.st.n)}</td><td><span class="st ${VT[r.verdict][0]}">${VT[r.verdict][1]}</span></td></tr>`).join('');
  const yrs = FC.rows[0].years.join(', '), t2 = FC.trendAt(FC.asof + 730);
  const good = FC.rows.filter(r => r.verdict !== 'no'), bad = FC.rows.filter(r => r.verdict === 'no');
  const hits = good.map(r => r.st.hit), hitsB = good.map(r => r.st.hitBlind), rng = a => nf(Math.round(Math.min(...a) * 100)) + '–' + pctInt(Math.max(...a));
  $('fcVerdict').innerHTML = `<b>Co z toho plyne:</b> ` + (bad.length ? `na horizontu ${bad.map(r => HLAB[r.h]).join(' a ')} cenu z dat odhadnout nejde – metoda tam není lepší než slepý odhad. ` : '')
    + (good.length ? `Na horizontu ${HLAB[good[0].h]} až ${HLAB[good[good.length - 1].h]} pomáhá, hlavně se směrem: trefila ho v ${rng(hits)} případů, slepý odhad v ${rng(hitsB)}. ` : '')
    + `I tam se ale v ceně běžně spletla o desítky procent, proto ber vážně pásma, ne jedno číslo. Podobné situace pocházejí jen z několika medvědích trhů, takže jde o slabý vzorek. Na 2 roky a víc metoda v testu slepý odhad neporazila, a proto tam žádná čísla nedává.`;
  setText('fcNote2', `Podobné situace metoda našla v letech ${yrs}. Střední odhad je medián; „polovina případů“ a „8 z 10 případů“ jsou pásma podle skutečných chyb metody v minulosti. Aktualizuje se s každou novou cenou.`);
  $('fcTrend').innerHTML = `<b>Dlouhodobý trend.</b> Trend spočítaný z celé historie ceny dnes vychází na ${usdK(FC.trendAt(FC.asof))} a roste zhruba o ${pctInt(FC.trendGrowth1y)} ročně (tempo se s časem zpomaluje). Cena je teď na ${pctInt(Math.exp(FC.plx))} trendu; ještě níž vůči trendu byla jen v ${pctInt(FC.plxPct)} dnů historie. Za dva roky by trend byl kolem ${usdK(t2)}. To není předpověď: cena se od trendu v minulosti odchylovala i na roky a odhad z dat výše s tím počítá.`;
  setText('magNote', `Výkyvy slábnou, protože klesá kolísavost: dnes je roční kolísavost kolem ${pctInt(FC.vol * Math.sqrt(365))}. Odhad z dat proto minulé výkyvy přepočítává podle dnešní kolísavosti, místo aby je opakoval v plné síle.`);
}

// ========================= CHOVÁNÍ TRHU (jen popis, v testu nepředpovídá) =========================
let BEH = LS.get('btcCyklyBeh', null);
const FNG_URL = 'https://api.alternative.me/fng/?limit=40';
const BIN_URL = 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=31';
const CMB_URL = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=AdrActCnt,FlowInExNtv,FlowOutExNtv,SplyExNtv,SplyCur,volume_reported_spot_usd_1d&frequency=1d&page_size=1000&start_time=';
async function fetchBehaviour(force) {
  if (!force && BEH && Date.now() - BEH.ts < 6 * 3600e3) return false;
  const from = dObj(todayDn() - 400).toISOString().slice(0, 10);
  const [fg, bn, cm] = await Promise.allSettled([getJson(FNG_URL), getJson(BIN_URL), getJson(CMB_URL + from, 15000)]);
  const b = { ...(BEH || {}), ts: Date.now() }, avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  let got = false;
  if (fg.status === 'fulfilled' && fg.value && Array.isArray(fg.value.data) && fg.value.data.length) {
    const v = fg.value.data.map(x => +x.value).filter(isFinite); b.fng = v[0]; b.fng30 = avg(v.slice(0, 30)); got = true;
  }
  if (bn.status === 'fulfilled' && Array.isArray(bn.value) && bn.value.length > 10) {
    const k = bn.value.slice(0, -1); let q = 0, t = 0; for (const c of k) { q += +c[7]; t += +c[10]; }
    if (q > 0) { b.taker30 = t / q * 100; got = true; }
  }
  if (cm.status === 'fulfilled' && cm.value && Array.isArray(cm.value.data) && cm.value.data.length > 100) {
    const R = cm.value.data, col = k => R.map(r => r[k] != null && r[k] !== '' ? +r[k] : null).filter(v => v != null);
    const fin = col('FlowInExNtv'), fout = col('FlowOutExNtv'), ex = col('SplyExNtv'), sp = col('SplyCur'), aa = col('AdrActCnt'), vo = col('volume_reported_spot_usd_1d');
    const m = Math.min(fin.length, fout.length);
    if (m >= 30 && sp.length) b.netflow30 = (fin.slice(m - 30, m).reduce((x, y) => x + y, 0) - fout.slice(m - 30, m).reduce((x, y) => x + y, 0)) / sp[sp.length - 1] * 100;
    if (ex.length > 91) b.exch90 = (ex[ex.length - 1] / ex[ex.length - 91] - 1) * 100;
    if (aa.length > 200) b.aa = (avg(aa.slice(-30)) / avg(aa.slice(-365)) - 1) * 100;
    if (vo.length > 200) b.vol = (avg(vo.slice(-30)) / avg(vo.slice(-365)) - 1) * 100;
    got = true;
  }
  if (got) { BEH = b; LS.set('btcCyklyBeh', b); }
  return got;
}
function renderBehaviour() {
  const b = BEH || {}, has = v => v != null && isFinite(v);
  const fgName = v => v <= 24 ? 'extrémní strach' : v <= 44 ? 'strach' : v <= 55 ? 'neutrální' : v <= 75 ? 'chamtivost' : 'extrémní chamtivost';
  setText('behFng', has(b.fng) ? `${nf(b.fng)} ze 100 – ${fgName(b.fng)}` + (has(b.fng30) ? ` (30denní průměr ${nf(b.fng30)})` : '') : '—');
  setText('behTaker', has(b.taker30) ? nf(b.taker30, 1) + ' % ' + (b.taker30 >= 50 ? '– převažují kupci' : '– převažují prodejci') : '—');
  setText('behFlow', has(b.netflow30) ? pct(b.netflow30, 2) + ' zásoby ' + (b.netflow30 < 0 ? '– odliv z burz' : '– příliv na burzy') : '—');
  setText('behExch', has(b.exch90) ? pct(b.exch90, 1) : '—');
  setText('behAa', has(b.aa) ? pct(b.aa) + ' proti ročnímu průměru' : '—');
  setText('behVol', has(b.vol) ? pct(b.vol) + ' proti ročnímu průměru' : '—');
  setText('behUpd', b.ts ? 'Naposledy načteno ' + new Date(b.ts).toLocaleString('cs-CZ') + '. Zdroje: alternative.me (nálada), Binance (objemy nákupů a prodejů), Coin Metrics (burzy, adresy, objem).' : 'Data o chování trhu se zatím nepodařilo načíst.');
}

function renderCycle() {
  renderCycleCard($('phaseBig'), true);
  setText('cycLen', S.bull + ' + ' + S.bear);
  const T = S.bull + S.bear, ath = dn(S.ath), names = ['2013–2015', '2017–2018', '2021–2022'];
  const diff = (m, a) => { const d = Math.round(a - m); return d === 0 ? 'přesně' : (d > 0 ? '+' : '−') + days(Math.abs(d)); };
  let rows = '';
  for (let k = 3; k >= 1; k--) {
    const pt = ath - k * T, plw = pt + S.bear, at = M.tops[3 - k], al = M.lows[3 - k];
    rows += `<tr><td>${names[3 - k]}</td><td>${ds(pt)}</td><td>${ds(at)} <span class="mut">(${diff(pt, at)})</span></td><td>${ds(plw)}</td><td>${ds(al)} <span class="mut">(${diff(plw, al)})</span></td></tr>`;
  }
  const curTop = M.s0 + M.topI, lowNow = M.s0 + M.lowI;
  rows += `<tr class="cur"><td>2025–2026</td><td>${ds(ath)}</td><td>${ds(curTop)} <span class="mut">(${diff(ath, curTop)})</span></td><td>${ds(ath + S.bear)}</td><td>zatím ${ds(lowNow)} (${usd(M.p[M.lowI])})<br><span class="mut">nepotvrzené, ${diff(ath + S.bear, lowNow)}</span></td></tr>`;
  $('backBody').innerHTML = rows;
  setText('countVal', S.cycleCount);
  const cyc = getCycles(), ph = getPhase(), now = Date.now() / 864e5;
  $('timeline').innerHTML = cyc.map(c => {
    const cur = ph && ph.c.i === c.i, pos = cur ? (now - c.bs) / T * 100 : null;
    return `<div class="tl-row${cur ? ' cur' : ''}"><div class="tl-name">${c.label}<small>${dObj(c.bs).getUTCFullYear()}–${dObj(c.be).getUTCFullYear()}</small></div>
      <div class="tl-bar" style="grid-template-columns:${S.bull}fr ${S.bear}fr" title="Býk ${S.bull} dní, medvěd ${S.bear} dní"><div class="b"></div><div class="s"></div>${cur ? `<div class="tl-now" style="left:calc(${pos.toFixed(2)}% - 1px)"></div>` : ''}</div></div>`;
  }).join('');
  $('cycBody').innerHTML = cyc.map(c => {
    const hs = M.H.list.filter(h => h.d >= c.bs && h.d < c.be).map(h => 'H' + h.n + ' ' + (h.est ? '~' : '') + ds(h.d)).join(', ') || '—';
    const cur = ph && ph.c.i === c.i;
    return `<tr class="${cur ? 'cur' : c.be < now ? 'past' : ''}"><td><b>${c.label}</b></td><td>${ds(c.bs)}</td><td>${ds(c.ath)}</td><td>${ds(c.be)}</td><td>${hs}</td></tr>`;
  }).join('');
}

function renderHalving() {
  const H = M.H, nh = H.list[H.nextN - 1], prevBlock = (H.nextN - 1) * HALVING_BLOCKS;
  const prog = (H.height - prevBlock) / HALVING_BLOCKS * 100;
  const alt = Math.abs(H.nextDcur - nh.d) >= 3 ? ` · při dnešním tempu ${nf(HB.avg / 60, 1)} min na blok ~${ds(H.nextDcur)}` : '';
  setText('hvDate', `Odhad ${ds(nh.d)} při cílových 10 minutách na blok${alt}`);
  $('hvBar').style.width = prog.toFixed(2) + '%';
  $('hvFacts').innerHTML = [
    ['Aktuální blok', nf(Math.floor(H.height))], ['Zbývá bloků', nf(Math.max(0, nh.block - Math.floor(H.height)))],
    ['Odměna teď', nf(nh.reward * 2, 3) + ' BTC'], ['Odměna po halvingu', nf(nh.reward, 4) + ' BTC'],
    ['Epocha hotová', nf(prog, 1) + ' %'], ['Vytěženo po halvingu', nf(nh.mined, 3) + ' %'],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  const td = todayDn();
  const row = h => `<tr class="${h.n === H.nextN ? 'cur' : h.d < td ? 'past' : ''}"><td>${h.n}</td><td>${h.est ? '~' : ''}${ds(h.d)}${h.est ? '' : ' ✓'}</td><td>${ds(h.d - 500)}</td><td>${ds(h.d + 500)}</td><td class="r num">${h.reward >= .001 ? nf(h.reward, 8).replace(/,?0+$/, '') + ' BTC' : h.reward > 0 ? nf(Math.round(h.reward * 1e8)) + ' sat' : '0'}</td><td class="r num">${nf(h.mined, h.mined > 99.99 ? 5 : 2)} %</td></tr>`;
  $('hvBody1').innerHTML = H.list.slice(0, 8).map(row).join('');
  $('hvBody2').innerHTML = H.list.slice(8).map(row).join('');
  tickCd();
}

function renderStatus() {
  const li = [];
  li.push(L && L.ts ? `Živá cena: ${L.src}, ${new Date(L.ts).toLocaleString('cs-CZ')}` : 'Živá cena: zatím nenačtena');
  li.push(`Denní cena a realizovaná cena: do ${ds(M.dataLast)} (vestavěná data do ${ds(dn(BTC_DATA.last))}, zbytek Coin Metrics${RECENT.ts ? ', ' + new Date(RECENT.ts).toLocaleString('cs-CZ') : ''})`);
  li.push(BEH && BEH.ts ? `Chování trhu (nálada, objemy, burzy): ${new Date(BEH.ts).toLocaleString('cs-CZ')}` : 'Chování trhu: zatím nenačteno');
  li.push(`Bloky: ${nf(HB.height)} k ${new Date(HB.ts).toLocaleString('cs-CZ')} (mempool.space)`);
  $('dataStatus').innerHTML = li.map(t => `<li>${t}</li>`).join('');
}

// ========================= ODPOČTY =========================
function cdHtml(ms) {
  ms = Math.max(0, ms);
  const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
  return [[nf(d), 'dní'], [String(h).padStart(2, '0'), 'hodin'], [String(m).padStart(2, '0'), 'minut'], [String(s).padStart(2, '0'), 'sekund']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
}
function tickCd() {
  if (!M) return;
  const H = M.H, nh = H.list[H.nextN - 1];
  const hvMs = (nh.block - (HB.height + (Date.now() - HB.ts) / (HB.avg * 1000))) * TARGET * 1000;
  const e = $('hvCd'); if (e && !$('panel-halving').hidden) e.innerHTML = cdHtml(hvMs);
  document.querySelectorAll('[data-cd]').forEach(el => { if (el.offsetParent) el.innerHTML = cdHtml(+el.dataset.cd * 864e5 - Date.now()); });
}

// ========================= UPOZORNĚNÍ =========================
function quiet() { const h = new Date().getHours(); return S.dnd && (h >= 22 || h < 7); }
function notify(title, body) {
  if (quiet()) return;
  if (IS_TAURI) { tauri('notify', { title, body }); return; }
  if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body, icon: 'icons/icon-192.png', tag: title }); } catch (e) {} }
}
let lastPhaseKey = null;
function checkPhase() {
  const ph = getPhase(), key = ph ? (ph.bull ? 'bull' : 'bear') : 'none';
  if (IS_TAURI) tauri('update_tray', { phase: key, progress: ph ? Math.round(ph.prog * 100) : 0, remaining: ph ? ph.rem : 0 });
  if (lastPhaseKey && lastPhaseKey !== key && S.notif) notify('BTC Cykly – změna fáze', 'Nová fáze Lukyho cyklu: ' + (key === 'bull' ? 'býčí' : 'medvědí'));
  lastPhaseKey = key;
}
function checkZone() {
  const prev = LS.get('btcCyklyZone', null), z = M.zone.z;
  const names = { buy: 'nákupní zóna', hold: 'držet a čekat', sell: 'prodejní zóna' };
  if (prev && prev !== z && S.notifZone && M.live) notify('BTC Cykly – změna zóny modelu', 'Model teď ukazuje: ' + names[z] + ' (MVRV ' + ratio(M.now.mvrv) + ')');
  LS.set('btcCyklyZone', z);
}
function checkAth() {
  if (!L || !L.price || !L.ath) return;
  const st = LS.get('btc_ath_data_v1', {}), known = st.athPrice || 0;
  if (known > 0 && L.ath > known) notify('Bitcoin překonal rekord!', 'Nové ATH: ' + usd(L.ath) + ' · aktuálně ' + usd(L.price));
  else if (known > 0 && L.price > known && !st.notifiedBreakthrough) { notify('Bitcoin překonal rekord!', 'Cena ' + usd(L.price) + ' je nad rekordem ' + usd(known)); st.notifiedBreakthrough = true; }
  if (L.price < known * .95) st.notifiedBreakthrough = false;
  if (L.ath !== known) { st.athPrice = L.ath; st.athDate = L.athDate; st.notifiedBreakthrough = false; }
  st.lastChecked = Date.now(); LS.set('btc_ath_data_v1', st);
}

// ========================= OVLÁDÁNÍ =========================
function applyLook() {
  document.documentElement.dataset.theme = S.theme;
  document.documentElement.dataset.size = S.size;
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = S.theme === 'light' ? '#f4f5f8' : S.theme === 'oled' ? '#000000' : '#0b0d12';
  requestAnimationFrame(drawCharts);
}
function show(panel) {
  if (!$('panel-' + panel)) panel = 'prehled';
  document.querySelectorAll('.panel').forEach(p => { p.hidden = p.id !== 'panel-' + panel; });
  document.querySelectorAll('.tab').forEach(t => { if (t.dataset.panel === panel) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  if (location.hash !== '#' + panel) history.replaceState(null, '', '#' + panel);
  window.scrollTo(0, 0);
  requestAnimationFrame(() => { drawCharts(); tickCd(); });
}
function renderAll() {
  compute();
  renderTop(); renderOverview(); renderGraf(); renderSignals(); renderCycle(); renderHalving(); renderStatus();
  checkPhase();
}
async function refreshAll(force) {
  const r = await Promise.all([fetchPrice(), fetchDaily(force), fetchBlocks(), fetchBehaviour(force)]);
  renderAll();
  if (r[0]) { checkAth(); checkZone(); }
}
window.__refreshAll = () => refreshAll(true);   // volá tray menu „Aktualizovat“ ve Windows

function bindUI() {
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => show(t.dataset.panel)));
  document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) show(g.dataset.goto); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  // Graf
  const rb = $('rangeBtns'), lb = $('layerBtns');
  const syncBtns = () => lb.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', !!S.layers[b.dataset.l]));
  rb.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.range = S.lastPreset = b.dataset.r; save(); setText('viewNote', ''); syncRange(); });
  lb.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.layers[b.dataset.l] = !S.layers[b.dataset.l]; save(); syncBtns(); drawCharts(); });
  syncBtns();
  bindChart($('bigChart'), $('tip'));
  bindChart($('miniChart'), $('miniTip'));
  $('zoomIn').addEventListener('click', () => zoomView('bigChart', 0.6));
  $('zoomOut').addEventListener('click', () => zoomView('bigChart', 1 / 0.6));
  $('zoomReset').addEventListener('click', () => { setText('viewNote', ''); VIEWS.bigChart.reset(); });
  $('miniReset').addEventListener('click', () => VIEWS.miniChart.reset());
  const vf = $('viewFrom'), vt = $('viewTo');
  const applyDates = () => {
    if (!vf.value || !vt.value) return;
    const a = dn(vf.value), b = dn(vt.value);
    if (!isFinite(a) || !isFinite(b)) return;
    if (b - a < SPAN_MIN) { setText('viewNote', 'Datum „Do“ musí být aspoň 14 dní po datu „Od“.'); return; }
    setText('viewNote', a < V_MIN || b > V_MAX ? 'Graf umí období 18. 7. 2010 – 31. 12. 2045, zbytek jsem ořízl.' : '');
    VIEWS.bigChart.set(a, b);
  };
  vf.addEventListener('change', applyDates); vt.addEventListener('change', applyDates);
  vf.addEventListener('blur', syncRange); vt.addEventListener('blur', syncRange);
  syncRange();
  const ro = new ResizeObserver(() => drawCharts());
  ro.observe($('bigFig')); ro.observe($('miniChart').parentElement);
  // Cyklus
  $('decBtn').addEventListener('click', () => { S.cycleCount = Math.max(1, S.cycleCount - 1); save(); renderCycle(); });
  $('incBtn').addEventListener('click', () => { S.cycleCount = Math.min(15, S.cycleCount + 1); save(); renderCycle(); });
  // Nastavení
  const presets = { classic: [1064, 364], conservative: [1200, 460], aggressive: [950, 300], halving: [1260, 200] };
  const ath = $('athInput'), pre = $('presetSel'), bi = $('bullInp'), be = $('bearInp');
  const syncCycle = () => { ath.value = S.ath; bi.value = S.bull; be.value = S.bear; pre.value = Object.keys(presets).find(k => presets[k][0] === S.bull && presets[k][1] === S.bear) || 'custom'; };
  syncCycle();
  ath.addEventListener('change', () => { if (ath.value) { S.ath = ath.value; save(); renderAll(); } });
  pre.addEventListener('change', () => { const v = presets[pre.value]; if (v) { [S.bull, S.bear] = v; save(); syncCycle(); renderAll(); } });
  [bi, be].forEach(inp => inp.addEventListener('change', () => { S.bull = Math.min(2000, Math.max(500, parseInt(bi.value) || 1064)); S.bear = Math.min(1000, Math.max(100, parseInt(be.value) || 364)); save(); syncCycle(); renderAll(); }));
  const th = $('themeSel'), sz = $('sizeSel'); th.value = S.theme; sz.value = S.size;
  th.addEventListener('change', () => { S.theme = th.value; save(); applyLook(); });
  sz.addEventListener('change', () => { S.size = sz.value; save(); applyLook(); });
  const toggles = [['notifToggle', 'notif'], ['zoneToggle', 'notifZone'], ['dndToggle', 'dnd'],
    ['trayToggle', 'tray', v => tauri('set_close_to_tray', { enabled: v })], ['autostartToggle', 'autostart', v => tauri('set_autostart', { enabled: v })]];
  for (const [id, key, fn] of toggles) {
    const el = $(id); el.setAttribute('aria-checked', !!S[key]);
    el.addEventListener('click', () => {
      S[key] = !S[key]; el.setAttribute('aria-checked', S[key]); save(); if (fn) fn(S[key]);
      if (S[key] && !IS_TAURI && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    });
  }
  if (IS_TAURI) $('winSettings').hidden = false;
  $('refreshBtn').addEventListener('click', async e => { e.target.disabled = true; e.target.textContent = 'Načítám…'; await refreshAll(true); e.target.disabled = false; e.target.textContent = 'Obnovit data'; });
  $('exportBtn').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }));
    a.download = 'btc-cykly-nastaveni.json'; a.click();
  });
  $('resetBtn').addEventListener('click', () => { $('resetConfirm').hidden = false; });
  $('resetNo').addEventListener('click', () => { $('resetConfirm').hidden = true; });
  $('resetYes').addEventListener('click', () => { S = { ...DEFAULTS, layers: { ...DEFAULTS.layers } }; save(); location.reload(); });
  // Klávesnice
  const order = ['prehled', 'graf', 'signaly', 'cyklus', 'halving', 'nastaveni'];
  document.addEventListener('keydown', e => {
    if (e.key === 'F5') { e.preventDefault(); refreshAll(true); }
    else if (e.ctrlKey && e.key === ',') { e.preventDefault(); show('nastaveni'); }
    else if (e.ctrlKey && /^[1-6]$/.test(e.key)) { e.preventDefault(); show(order[+e.key - 1]); }
    else if (e.key === 'Escape' && IS_TAURI && S.tray) tauri('minimize_to_tray');
    else if (e.ctrlKey && e.key.toLowerCase() === 'q' && IS_TAURI) tauri('quit_app');
  });
}

// Popisky buněk pro tabulky .stack (na mobilu se řádek skládá pod sebe)
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0, q = c; while ((q = q.previousElementSibling)) i += q.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}).observe(document.body, { childList: true, subtree: true });

// ========================= START =========================
applyLook();
bindUI();
renderAll();                         // hned z vestavěných a uložených dat
show(location.hash.slice(1) || 'prehled');
refreshAll(false);                   // pak živá data
if (IS_TAURI) tauri('set_close_to_tray', { enabled: !!S.tray });
setInterval(tickCd, 1000);
setInterval(() => { renderOverview(); renderCycleCard($('phaseBig'), true); checkPhase(); }, 60e3);
setInterval(async () => { if (await fetchPrice()) { renderAll(); checkAth(); checkZone(); } }, 5 * 60e3);
setInterval(async () => { const r = await Promise.all([fetchDaily(false), fetchBlocks(), fetchBehaviour(false)]); if (r[0] || r[1] || r[2]) renderAll(); }, 30 * 60e3);
if (!IS_TAURI && 'Notification' in window && Notification.permission === 'default') document.addEventListener('click', () => Notification.requestPermission(), { once: true });
if (!IS_TAURI && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch(e => console.warn('[PWA] service worker', e)));
}
}
