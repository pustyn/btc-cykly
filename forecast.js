// BTC Cykly – odhad z historických analogií (počítá se celý v prohlížeči z denních dat).
//
// Myšlenka: výnos za h dní = růst dlouhodobého trendu + cyklická odchylka.
//  1) Trend je mocninný zákon (log ceny ~ log dní od genesis) odhadnutý pro každý den JEN z dat,
//     která byla v ten den známá (žádné nahlížení do budoucna). Trend s časem zpomaluje.
//  2) Stav trhu popisují čtyři ukazatele: poloha v cyklu mezi halvingy, odchylka ceny od trendu,
//     MVRV a Mayerův násobek. K dnešku se najde K nejpodobnějších dnů v minulosti (týdenní vzorky).
//  3) Z toho, o kolik cena v analogiích předběhla nebo zaostala za trendem, se vezme vážený medián.
//     Odchylka se přepočítá poměrem dnešní a tehdejší kolísavosti (dřívější výkyvy byly větší).
//     Střed odhadu je posunutý o medián chyby ze zpětného testu a vyhlazený mezi sousedními horizonty.
//  4) Pásma nejistoty nejsou z analogií (ty pocházejí z pár epizod a byla by falešně úzká),
//     ale ze skutečných chyb metody ve zpětném testu: pro každý týden od 2014 se udělá odhad jen
//     z tehdy známých dat a porovná se se skutečností. Stejný test měří i přesnost metody.
//
// Výzkum (prosinec 2026): objem nákupů a prodejů, Fear & Greed, toky na burzy, aktivní adresy,
// hashrate ani stablecoiny odhad nezlepšily – jejich vztah k budoucí ceně se mezi cykly obracel.
'use strict';

const BTCForecast = (() => {
  // Delší horizonty záměrně chybí: na 2 roky a víc metoda ve zpětném testu slepý odhad neporazila.
  const HORIZONS = [30, 60, 90, 120, 180, 270, 365, 545];
  const K = 30, STEP = 7, MIN_TRAIN = 150;
  const SCALE = [0.29, 0.55, 0.45, 0.40];        // měřítka: fáze, odchylka od trendu, ln MVRV, ln Mayer
  const VOL_CLIP = [0.25, 2.0];
  const TEST_FROM = Date.UTC(2014, 5, 1) / 864e5;
  // Trend se bere jako známý až po 3 letech dat. Z kratší historie vychází nesmyslně strmý
  // (začátkem 2012 sklon 8,6 místo ~5,7) a analogie z let 2011–2012 by odhad uměle stahovaly dolů.
  const TREND_MIN_DAYS = 1095;

  // Připraví denní ukazatele. inp: { s0, p[], rp[], halv[] (dny halvingů vzestupně), gen }
  function prepare(inp) {
    const { s0, p, rp, halv, gen } = inp, n = p.length;
    const lp = new Float64Array(n), x = new Float64Array(n);
    for (let i = 0; i < n; i++) { lp[i] = Math.log(p[i]); x[i] = Math.log(s0 + i - gen); }
    // průběžná regrese log ceny na log času
    const slope = new Float64Array(n).fill(NaN), icpt = new Float64Array(n).fill(NaN), plx = new Float64Array(n).fill(NaN);
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += x[i]; sy += lp[i]; sxx += x[i] * x[i]; sxy += x[i] * lp[i];
      const m = i + 1;
      if (m > TREND_MIN_DAYS) {
        slope[i] = (m * sxy - sx * sy) / (m * sxx - sx * sx); icpt[i] = (sy - slope[i] * sx) / m;
        plx[i] = lp[i] - (icpt[i] + slope[i] * x[i]);
      }
    }
    // roční kolísavost denních výnosů
    const vol = new Float64Array(n).fill(NaN), c1 = new Float64Array(n), c2 = new Float64Array(n);
    for (let i = 1; i < n; i++) { const r = lp[i] - lp[i - 1]; c1[i] = c1[i - 1] + r; c2[i] = c2[i - 1] + r * r; }
    for (let i = 365; i < n; i++) { const a = (c1[i] - c1[i - 365]) / 365; vol[i] = Math.sqrt(Math.max(0, (c2[i] - c2[i - 365]) / 365 - a * a)); }
    // ukazatele
    const F = new Float64Array(n * 4), valid = new Uint8Array(n);
    let s200 = 0, hi = 0;
    for (let i = 0; i < n; i++) {
      s200 += p[i]; if (i >= 200) s200 -= p[i - 200];
      const d = s0 + i;
      while (hi < halv.length && halv[hi] <= d) hi++;
      const prev = hi > 0 ? halv[hi - 1] : halv[0] - 1400, next = hi < halv.length ? halv[hi] : prev + 1460;
      const phase = (d - prev) / (next - prev);
      const mayer = i >= 199 ? p[i] / (s200 / 200) : NaN, mvrv = rp[i] > 0 ? p[i] / rp[i] : NaN;
      F[i * 4] = phase / SCALE[0]; F[i * 4 + 1] = plx[i] / SCALE[1]; F[i * 4 + 2] = Math.log(mvrv) / SCALE[2]; F[i * 4 + 3] = Math.log(mayer) / SCALE[3];
      valid[i] = isFinite(F[i * 4]) && isFinite(F[i * 4 + 1]) && isFinite(F[i * 4 + 2]) && isFinite(F[i * 4 + 3]) && isFinite(vol[i]) ? 1 : 0;
    }
    const g = (i, h) => slope[i] * (Math.log(s0 + i + h - gen) - x[i]);   // růst trendu z dne i za h dní
    return { s0, n, p, lp, slope, icpt, plx, vol, F, valid, g, gen };
  }

  // Odhad log-výnosu z dne t za h dní. Používá jen dny s, jejichž výsledek byl v t známý (s + h <= t).
  const kd = new Float64Array(K), ki = new Int32Array(K), buf = new Float64Array(4096);
  function predict(S, t, h) {
    const { F, valid, vol, lp, g } = S;
    const f0 = F[t * 4], f1 = F[t * 4 + 1], f2 = F[t * 4 + 2], f3 = F[t * 4 + 3], vt = vol[t];
    let cnt = 0, k = 0;
    for (let s = 0; s + h <= t; s += STEP) {
      if (!valid[s]) continue;
      const a = F[s * 4] - f0, b = F[s * 4 + 1] - f1, c = F[s * 4 + 2] - f2, e = F[s * 4 + 3] - f3;
      const dist = Math.sqrt((a * a + b * b + c * c + e * e) / 4);
      const sc = Math.min(VOL_CLIP[1], Math.max(VOL_CLIP[0], vt / vol[s]));
      buf[cnt++] = (lp[s + h] - lp[s] - g(s, h)) * sc;
      if (k < K || dist < kd[k - 1]) {                      // udržuj K nejbližších, seřazené
        let j = k < K ? k++ : K - 1;
        while (j > 0 && kd[j - 1] > dist) { kd[j] = kd[j - 1]; ki[j] = ki[j - 1]; j--; }
        kd[j] = dist; ki[j] = s;
      }
    }
    if (cnt < MIN_TRAIN) return null;
    const dmax = kd[k - 1] + 1e-9, items = [];
    let wsum = 0;
    for (let j = 0; j < k; j++) {
      const s = ki[j], sc = Math.min(VOL_CLIP[1], Math.max(VOL_CLIP[0], vt / vol[s]));
      const w = Math.max(1e-3, 1 - (kd[j] / dmax) ** 2);
      items.push([(lp[s + h] - lp[s] - g(s, h)) * sc, w]); wsum += w;
    }
    items.sort((a, b) => a[0] - b[0]);
    let cum = 0, wm = items[items.length - 1][0], prevC = null, prevV = null;
    for (const [v, w] of items) {                            // vážený medián s lineární interpolací
      const c = (cum + w / 2) / wsum; cum += w;
      if (c >= 0.5) { wm = prevC === null ? v : prevV + (v - prevV) * (0.5 - prevC) / (c - prevC); break; }
      prevC = c; prevV = v;
    }
    const all = buf.subarray(0, cnt).slice().sort();
    const blind = cnt % 2 ? all[(cnt - 1) / 2] : (all[cnt / 2 - 1] + all[cnt / 2]) / 2;
    const gt = g(t, h);
    return { med: gt + wm, blind: gt + blind, trend: gt, idx: Array.from(ki.subarray(0, k)) };
  }

  const quant = (sorted, q) => { const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos); return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo); };

  // Zpětný test jednoho horizontu: týdně od TEST_FROM, vždy jen z tehdy známých dat
  function backtest(S, h) {
    const { n, s0, lp, valid } = S, errs = [];
    let hit = 0, hitB = 0, mae = 0, maeB = 0, up = 0;
    for (let t = Math.max(0, TEST_FROM - s0); t < n - h; t += STEP) {
      if (!valid[t]) continue;
      const pr = predict(S, t, h); if (!pr) continue;
      const y = lp[t + h] - lp[t], e = y - pr.med;
      errs.push(e); mae += Math.abs(e); maeB += Math.abs(y - pr.blind);
      if (Math.sign(pr.med) === Math.sign(y)) hit++;
      if (Math.sign(pr.blind) === Math.sign(y)) hitB++;
      if (y > 0) up++;
    }
    const m = errs.length; if (m < 50) return null;
    const sorted = Float64Array.from(errs).sort();
    return { n: m, errs: sorted, hit: hit / m, hitBlind: hitB / m, mae: mae / m, maeBlind: maeB / m, up: up / m,
             q: [.1, .25, .5, .75, .9].map(q => quant(sorted, q)) };
  }

  function verdict(st) {
    const dh = st.hit - st.hitBlind;
    if (dh >= 0.05 && st.mae <= st.maeBlind) return 'ok';
    if (dh >= 0.05 || (st.mae <= 0.95 * st.maeBlind && dh >= 0)) return 'half';
    return 'no';
  }

  // Celý výpočet: dnešní odhad pro všechny horizonty + přesnost ze zpětného testu
  // cal = { key, stats } z dřívějšího běhu: zpětný test (~0,7 s) se pak přeskočí a počítá se jen dnešek
  function run(inp, cal) {
    const S = prepare(inp), t = S.n - 1;
    if (!S.valid[t]) return null;
    const rows = [], stats = cal && cal.stats ? cal.stats : {};
    for (const h of HORIZONS) {
      const st = stats[h] || (stats[h] = backtest(S, h)), pr = predict(S, t, h);
      if (!st || !pr) continue;
      let pup = 0; for (const e of st.errs) if (pr.med + e > 0) pup++;
      const years = [...new Set(pr.idx.map(i => new Date((S.s0 + i) * 864e5).getUTCFullYear()))].sort();
      rows.push({ h, d: S.s0 + t + h, med: pr.med + st.q[2], q10: pr.med + st.q[0], q25: pr.med + st.q[1], q75: pr.med + st.q[3], q90: pr.med + st.q[4],
                  raw: pr.med, trend: pr.trend, pup: pup / st.n, years, st, verdict: verdict(st) });
    }
    if (!rows.length) return null;
    // Sousední horizonty by se neměly lišit skokem: lehké vyhlazení (váhy 1-2-1) středu, pásem i šance růstu
    const KEYS = ['med', 'q10', 'q25', 'q75', 'q90', 'pup'];
    const sm = rows.map((r, i) => {
      const a = rows[i - 1], b = rows[i + 1], o = {};
      for (const k of KEYS) o[k] = a && b ? (a[k] + 2 * r[k] + b[k]) / 4 : a ? (a[k] + 2 * r[k]) / 3 : b ? (2 * r[k] + b[k]) / 3 : r[k];
      return o;
    });
    rows.forEach((r, i) => Object.assign(r, sm[i]));
    const trendAt = d => Math.exp(S.icpt[t] + S.slope[t] * Math.log(d - S.gen));
    // podíl dnů v historii, kdy byla cena vůči trendu ještě níž než dnes
    let below = 0, tot = 0; for (let i = 0; i < t; i++) if (isFinite(S.plx[i])) { tot++; if (S.plx[i] < S.plx[t]) below++; }
    return { asof: S.s0 + t, price: S.p[t], rows, trendAt, slope: S.slope[t], plx: S.plx[t], plxPct: below / tot,
             trendGrowth1y: Math.exp(S.g(t, 365)) - 1, vol: S.vol[t], cal: { key: inp.key, stats } };
  }

  // Interpolace pásma pro libovolný den mezi dneškem a posledním horizontem (v log-výnosech)
  function at(fc, d) {
    const h = d - fc.asof; if (h < 0) return null;
    const pts = [{ h: 0, med: 0, q10: 0, q25: 0, q75: 0, q90: 0 }].concat(fc.rows);
    if (h > pts[pts.length - 1].h) return null;
    for (let i = 1; i < pts.length; i++) if (h <= pts[i].h) {
      const a = pts[i - 1], b = pts[i], w = (h - a.h) / (b.h - a.h), o = {};
      for (const k of ['med', 'q10', 'q25', 'q75', 'q90']) o[k] = fc.price * Math.exp(a[k] + (b[k] - a[k]) * w);
      return o;
    }
    return null;
  }

  return { run, at, HORIZONS };
})();
