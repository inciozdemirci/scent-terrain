// membrane.js
// PARÇALANAN YÜZEYLER: kayıt havada asılı yedi nokta yüzeyi (zar). Tünel yok, yol yok, sıra yok.
// Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Neden yüzey? Havadaki koku düzgün bir akış değildir: rüzgârla taşınır, gerilir, iplikçiklere ve tabakalara ayrılır,
// parçaları başka tabakalarla birleşir (koku bulutu araştırmaları). Her koku bu yüzden gerilen, yırtılan ve
// başka yüzeylerle kaynaşan bir zar.
//
// YERLEŞİM [ölçüm]   her kokunun zarı, o kokudaki ortalama dikkat (x) ve ortalama meditasyon (z) kadar merkezden
//                    uzakta asılıdır: benzer kokular yan yana düşer ve zarları iç içe geçer. Zaman çizgisi yoktur.
// YÖN [ölçüm]        zarın uzun ekseni, kokunun ilk yarısından ikinci yarısına sinyallerin gittiği yönü izler.
// BOY [ölçüm]        zarın uzunluğu kokunun süresi (1 sn = 0,15 m).
// BİÇİM [ölçüm]      zarın bir kenarı dikkatin, öbür kenarı meditasyonun yüksekliğinde (değer → yükseklik, yorum yok);
//                    aradaki yüzey düz bir çizgiyle gerilir. İki eğri ayrıldıkça zar dikleşir, yaklaştıkça yataylaşır,
//                    kesiştiklerinde döner: kesit kendiliğinden değişir.
// YIRTIK [ölçüm]     dikkat sıçraması (≥ 15 puan) zarı enine yırtar; yırtığın kenarındaki noktalar en yakın başka
//                    zara doğru sürüklenir: parçalanma ve yeniden birleşme.
// KATMANLAR [araştırma] zar üç ince tabakadan: altta sedir, ortada lavanta, üstte narenciye (buharlaşma sırası).
//                    geçirgenlik ← buhar basıncı · yoğunluk ← molekül ağırlığı · parçalanma ← doğal yayılışa uzaklık
// [tasarım] ölçekler, eşikler, tabaka aralığı (MEMBRANE_RULES)

import { lapBounds, sampleAt } from './eeg-data.js';
import { NOTES, ORDER, openness, density, remoteness } from './plume.js';

export const MEMBRANE_RULES = Object.freeze({
  spread: 0.6,          // 1 puan fark = 0,6 m (yerleşim)
  centerA: 40, centerM: 50,
  perSecond: 0.15,      // zar boyu: 1 sn = 0,15 m
  width: 2.6,           // zar eni (m)
  hBase: 0.3, hSpan: 3.2, // değer 0–100 → 0,3–3,5 m
  layerGap: 0.12,       // tabakalar arası (m)
  jump: 15, tearBase: 0.35, tearPer: 0.03,
  drift: 0.35,          // yırtık kenarı noktaları en yakın zara doğru bu oranda sürüklenir
  perM2: 220,           // nokta yoğunluğu (her tabaka, yoğunluk 1 için)
});

const hOf = (R, v) => R.hBase + (v / 100) * R.hSpan;
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function buildMembranes(map, laps, win, R = MEMBRANE_RULES) {
  const b = lapBounds(laps);
  const N = map.A.length;
  const at = (arr, t) => sampleAt(arr, Math.max(0, t / win - 0.5));
  const mems = laps.map((lap, s) => {
    const t0 = b[s]; const t1 = b[s + 1]; const tm = (t0 + t1) / 2;
    const avg = (arr, a, c) => { let sum = 0; let n = 0; for (let t = a; t < c; t += 1) { sum += at(arr, t); n++; } return sum / n; };
    const A = avg(map.A, t0, t1); const M = avg(map.M, t0, t1);
    const dA = avg(map.A, tm, t1) - avg(map.A, t0, tm); const dM = avg(map.M, tm, t1) - avg(map.M, t0, tm);
    const L = Math.hypot(dA, dM) || 1;
    const jumps = [];
    for (let i = Math.max(1, Math.floor(t0 / win)); i < Math.min(N, Math.ceil(t1 / win)); i++) {
      const d = map.A[i] - map.A[i - 1]; const t = i * win;
      if (d >= R.jump && t >= t0 && t < t1) jumps.push({ t, d, gap: R.tearBase + (d - R.jump) * R.tearPer });
    }
    return {
      s, t0, t1, A, M,
      cx: (A - R.centerA) * R.spread, cz: -(M - R.centerM) * R.spread,
      ux: dA / L, uz: -dM / L,               // uzun eksen: sinyallerin kayış yönü
      len: (t1 - t0) * R.perSecond, jumps,
    };
  });
  /** Zar üzerindeki nokta: u ∈ [0,1] kokunun zamanı, v ∈ [-1,1] en (−1 dikkat kenarı, +1 meditasyon kenarı). */
  function surf(m, u, v) {
    const t = m.t0 + u * (m.t1 - m.t0);
    const yA = hOf(R, at(map.A, t)); const yM = hOf(R, at(map.M, t));
    const px = -m.uz; const pz = m.ux;      // ene dik yön
    const along = (u - 0.5) * m.len; const across = v * (R.width / 2);
    const y = yA + ((v + 1) / 2) * (yM - yA);
    // yüzey normali (kabaca): enine eğim
    const slope = (yM - yA) / R.width;
    const nl = Math.hypot(slope, 1);
    return { x: m.cx + m.ux * along + px * across, y, z: m.cz + m.uz * along + pz * across, t, yA, yM, nx: (-slope * px) / nl, ny: 1 / nl, nz: (-slope * pz) / nl };
  }
  return { R, mems, surf, at };
}

// ---------------------------------------------------------------------------------------------------------------
// OKUNUR GEOMETRİ: noktalar atmosferi verir, ince ışık çizgileri biçimi: kenar, kesit, katman, delik, dal, yırtık, birleşme.

export const GEO_RULES = Object.freeze({
  layerGap: 0.35,       // tabakalar arası (m): kesitte üç ayrı çizgi okunur
  ribEvery: 1.5,        // kesit kaburgası aralığı (m)
  branchSpan: 1.6,      // dalın sürdüğü boy (m)
  branchBase: 0.25, branchPer: 0.025, // dalın açılması (m): eşikte 0,25 + her fazla puan için 0,025
  citrusPitch: 0.45,    // narenciye: yuvarlak delik ızgarası (m) · yağ bezi
  lavRow: 0.6, lavSpine: 0.8, // lavanta: 0,6 m ritimli yarıklar (başak halkaları), 0,8 m'de bir omurga
  cedarRow: 0.5,        // sedir: boyuna ince şeritler (yatay dal katları)
  perM2: 60,           // nokta yoğunluğu: atmosfer için az, geometriyi çizgiler okutur
});

/** Tabaka deseni: (along, across) zar üzerindeki metre koordinatı. true → delik. Delik oranı ≈ geçirgenlik. */
export function isHole(note, along, across, G = GEO_RULES) {
  const open = openness(note);
  const mod = (a, b) => ((a % b) + b) % b;
  if (note === 'top') { // yuvarlak delikler: alan oranı = open → r = p·√(open/π)
    const p = G.citrusPitch; const r = p * Math.sqrt(open / Math.PI);
    return Math.hypot(mod(along, p) - p / 2, mod(across, p) - p / 2) < r;
  }
  if (note === 'middle') { // enine yarıklar, omurgalarla kesilir
    return mod(along, G.lavRow) < G.lavRow * open && mod(across, G.lavSpine) > 0.1;
  }
  return mod(across, G.cedarRow) < G.cedarRow * open; // sedir: dar boyuna aralıklar
}

/** Dal: dikkat sıçramasından sonra zar ortadan ikiye açılır; v > 0 yukarı, v < 0 aşağı. Döndürür: dikey sapma (m). */
export function branchOffset(m, t, v, G = GEO_RULES, R = MEMBRANE_RULES) {
  for (const j of m.jumps) {
    const s = (t - j.t) * R.perSecond;                      // sıçramadan sonraki boy (m)
    if (s < 0 || s > G.branchSpan) continue;
    const k = Math.sin((Math.PI * s) / G.branchSpan);
    const amp = G.branchBase + (j.d - R.jump) * G.branchPer;
    return Math.sign(v) * Math.abs(v) * amp * k;
  }
  return 0;
}

/** Tek bir tabakanın noktası (dal ve tabaka kayması dahil). */
function layerPoint(M, m, u, v, ni, G) {
  const p = M.surf(m, u, v);
  const off = (ni - 1) * G.layerGap + branchOffset(m, p.t, v, G, M.R);
  return { x: p.x + p.nx * off, y: p.y + p.ny * off, z: p.z + p.nz * off, t: p.t };
}

/** Yırtık: sıçrama anında zar enine açılır (ortada). */
function tornAt(m, t, v, R) {
  for (const j of m.jumps) { const d = Math.abs(t - j.t) * R.perSecond; if (d < j.gap / 2 && Math.abs(v) < 0.55) return true; }
  return false;
}

export function membraneGeometry(M, G = GEO_RULES, seed = 5) {
  const { R, mems } = M; const rnd = rng(seed);
  const P = { xs: [], home: [], note: [], s: [], g: [] };
  const L = { xs: [], col: [], kind: [] }; // çizgi parçaları
  const seg = (a, b, c, kind) => { L.xs.push(a.x, a.y, a.z, b.x, b.y, b.z); L.col.push(...c, ...c); L.kind.push(kind); };
  const W = [0.95, 0.95, 0.95]; const GR = [0.43, 0.8, 0.7]; const RIB = [0.5, 0.5, 0.48]; const SEAM = [1.0, 0.92, 0.7]; const TEAR = [1.0, 0.85, 0.6];
  const LT = [[0.62, 0.48, 0.3], [0.42, 0.5, 0.72], [0.85, 0.85, 0.72]];
  for (const m of mems) {
    const area = m.len * R.width;
    // noktalar (atmosfer): deliklerin dışı
    ORDER.forEach((nk, ni) => {
      const count = Math.round(G.perM2 * area * density(nk));
      for (let k = 0; k < count; k++) {
        const u = rnd(); const v = rnd() * 2 - 1;
        const along = u * m.len; const across = v * R.width / 2;
        if (isHole(nk, along, across, G)) continue;
        const t = m.t0 + u * (m.t1 - m.t0);
        if (tornAt(m, t, v, R)) continue;
        const q = layerPoint(M, m, u, v, ni, G);
        P.xs.push(q.x, q.y, q.z); P.home.push(q.x, q.y, q.z); P.note.push(ni); P.s.push(m.s); P.g.push(0.5 + 0.5 * rnd());
      }
    });
    // kenarlar: dikkat (v = −1) ve meditasyon (v = +1), orta tabakada; uçlar
    const N = Math.max(12, Math.round(m.len / 0.15));
    for (let i = 0; i < N; i++) {
      const u0 = i / N; const u1 = (i + 1) / N;
      seg(layerPoint(M, m, u0, -1, 1, G), layerPoint(M, m, u1, -1, 1, G), W, 'edgeA');
      seg(layerPoint(M, m, u0, 1, 1, G), layerPoint(M, m, u1, 1, 1, G), GR, 'edgeM');
    }
    // kesit kaburgaları: her 1 m'de enine profil, üç tabakada (katman ve kesit birlikte okunur)
    for (let a = 0; a <= m.len + 1e-6; a += G.ribEvery) {
      const u = a / m.len;
      ORDER.forEach((nk, ni) => {
        for (let k = 0; k < 10; k++) {
          const v0 = -1 + (k / 10) * 2; const v1 = -1 + ((k + 1) / 10) * 2;
          const t = m.t0 + u * (m.t1 - m.t0);
          if (tornAt(m, t, (v0 + v1) / 2, R)) continue;
          seg(layerPoint(M, m, u, v0, ni, G), layerPoint(M, m, u, v1, ni, G), ni === 1 ? RIB : LT[ni].map((c) => c * 0.7), 'rib');
        }
      });
    }
    // delik kenarları çizilmez: delikler noktaların boşluğu olarak okunur
    // yırtık kenarları: parlak
    for (const j of m.jumps) {
      for (const side of [-1, 1]) {
        const tt = j.t + side * (j.gap / 2) / R.perSecond; const u = (tt - m.t0) / (m.t1 - m.t0);
        if (u < 0 || u > 1) continue;
        for (let k = 0; k < 6; k++) { const v0 = -0.55 + (k / 6) * 1.1; const v1 = -0.55 + ((k + 1) / 6) * 1.1; seg(layerPoint(M, m, u, v0, 1, G), layerPoint(M, m, u, v1, 1, G), TEAR, 'tear'); }
      }
    }
  }
  // birleşme çizgileri: iki zarın (orta tabaka) kesiştiği yer
  const seams = [];
  for (const mi of mems) {
    for (const mj of mems) {
      if (mj.s <= mi.s) continue;
      if (Math.hypot(mi.cx - mj.cx, mi.cz - mj.cz) > (mi.len + mj.len) / 2 + R.width) continue;
      const pts = [];
      const step = 0.08;
      for (let a = 0; a <= mi.len; a += step) {
        let prev = null;
        for (let c = -R.width / 2; c <= R.width / 2; c += step) {
          const q = layerPoint(M, mi, a / mi.len, (c / R.width) * 2, 1, G);
          const px = -mj.uz; const pz = mj.ux;
          const along = (q.x - mj.cx) * mj.ux + (q.z - mj.cz) * mj.uz + mj.len / 2;
          const across = (q.x - mj.cx) * px + (q.z - mj.cz) * pz;
          if (along < 0 || along > mj.len || Math.abs(across) > R.width / 2) { prev = null; continue; }
          const r = layerPoint(M, mj, along / mj.len, (across / R.width) * 2, 1, G);
          const d = q.y - r.y;
          if (prev && Math.sign(prev.d) !== Math.sign(d)) pts.push({ x: q.x, y: (q.y + r.y) / 2, z: q.z, a });
          prev = { d };
        }
      }
      pts.sort((p1, p2) => p1.a - p2.a);
      for (let k = 1; k < pts.length; k++) {
        if (Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z) < 0.3) seg(pts[k - 1], pts[k], SEAM, 'seam');
      }
      if (pts.length > 1) seams.push({ a: mi.s, b: mj.s, n: pts.length });
    }
  }
  return {
    points: { n: P.note.length, pos: new Float32Array(P.xs), home: new Float32Array(P.home), note: Uint8Array.from(P.note), s: Uint8Array.from(P.s), g: Float32Array.from(P.g) },
    lines: { n: L.kind.length, pos: new Float32Array(L.xs), col: new Float32Array(L.col), kind: L.kind },
    seams,
  };
}

/** Noktalar: üç tabaka; yırtıklarda boşluk ve en yakın zara doğru sürüklenen kenarlar. */
export function membranePoints(M, seed = 5) {
  const { R, mems, surf } = M; const rnd = rng(seed);
  const xs = []; const note = []; const sIdx = []; const g = []; const home = [];
  const hash = (a, c, k) => { const v = Math.sin(a * 127.1 + c * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
  for (const m of mems) {
    const area = m.len * R.width;
    ORDER.forEach((nk, ni) => {
      const count = Math.round(R.perM2 * area * density(nk));
      const open = openness(nk); const frag = 0.15 + 0.6 * remoteness(nk);
      const cell = 0.8 - 0.45 * frag;
      for (let k = 0; k < count; k++) {
        const u = rnd(); const v = rnd() * 2 - 1;
        const along = u * m.len; const across = v * R.width / 2;
        if (hash(Math.floor(along / cell), Math.floor(across / cell), ni + m.s * 3) < open) continue; // geçirgenlik
        const p = surf(m, u, v);
        const off = (ni - 1) * R.layerGap;    // tabaka: baz altta, baş üstte
        let x = p.x + p.nx * off; let y = p.y + p.ny * off; let z = p.z + p.nz * off;
        const j = 0.2 * frag; x += (rnd() - 0.5) * j; y += (rnd() - 0.5) * j * 0.5; z += (rnd() - 0.5) * j;
        // yırtık
        let torn = false; let edge = 0;
        for (const jm of m.jumps) {
          const dt = Math.abs(p.t - jm.t) * R.perSecond; // metre
          if (dt < jm.gap / 2) { torn = true; break; }
          if (dt < jm.gap / 2 + 0.6) edge = Math.max(edge, 1 - (dt - jm.gap / 2) / 0.6);
        }
        if (torn) continue;
        const hx = x; const hy = y; const hz = z;
        if (edge > 0 && rnd() < edge * 0.6) {   // kenar noktası en yakın başka zara doğru sürüklenir
          let best = null; let bd = Infinity;
          for (const o of mems) { if (o === m) continue; const d = Math.hypot(o.cx - x, o.cz - z); if (d < bd) { bd = d; best = o; } }
          const q = surf(best, 0.5, 0);
          const f = R.drift * edge * rnd();
          x += (q.x - x) * f; y += (q.y - y) * f; z += (q.z - z) * f;
        }
        xs.push(x, y, z); home.push(hx, hy, hz); note.push(ni); sIdx.push(m.s); g.push(0.55 + 0.45 * rnd());
      }
    });
  }
  return { n: note.length, pos: new Float32Array(xs), home: new Float32Array(home), note: Uint8Array.from(note), s: Uint8Array.from(sIdx), g: Float32Array.from(g) };
}

/** Dışarıdan kullanım: bir tabakanın noktası. */
export const layerAt = (M, m, u, v, ni, G = GEO_RULES) => layerPoint(M, m, u, v, ni, G);

/** (x, z) konumunun anı: üzerinde durduğun zarın zamanı; hiçbir zarın altında değilsen en yakın zarın ortası. */
export function timeAtPos(M, x, z) {
  let best = null; let bd = Infinity;
  for (const m of M.mems) {
    const px = -m.uz; const pz = m.ux;
    const along = (x - m.cx) * m.ux + (z - m.cz) * m.uz + m.len / 2;
    const across = (x - m.cx) * px + (z - m.cz) * pz;
    const inside = along >= 0 && along <= m.len && Math.abs(across) <= M.R.width / 2;
    const d = inside ? 0 : Math.hypot(Math.max(0, -along, along - m.len), Math.max(0, Math.abs(across) - M.R.width / 2));
    if (d < bd) { bd = d; best = { m, u: Math.min(1, Math.max(0, along / m.len)) }; }
  }
  return { s: best.m.s, t: best.m.t0 + best.u * (best.m.t1 - best.m.t0), dist: bd };
}

/** Kaydın t anının yeri: o kokunun zarının ortası (zeminde). */
export function pointAtTime(M, t) {
  const m = M.mems.find((q) => t < q.t1) || M.mems[M.mems.length - 1];
  const u = Math.min(1, Math.max(0, (t - m.t0) / (m.t1 - m.t0)));
  const p = M.surf(m, u, 0);
  return { x: p.x, z: p.z, s: m.s, y: p.y };
}
