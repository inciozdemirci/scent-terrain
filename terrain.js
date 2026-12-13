// terrain.js
// KOKU ARAZİSİ: içinde yürünen sonsuz bir topografya. Noktalar eş yükselti çizgilerini kurar (her çizgi 0,2 m = 40 m rakım).
// Mekânda şehir adı yoktur. Üç bitki Türkiye'de yetiştikleri yerde, birbirlerine göre gerçek yön ve uzaklıkta durur.
//
// [araştırma · coğrafya]  konum: enlem/boylamdan, 1 m = 8 km; yükseklik: gerçek rakım ÷ 200; zemin = deniz seviyesi
//   Lavanta    Kuyucak (Keçiborlu, Isparta), Göller Yöresi platosu · 900–1200 m (ort. 1080 m) · sulamasız, kurak
//   Toros sed. Batı Toroslar (Elmalı) · ormanlar 1500–2000 m · kireçtaşı, soğuk ve karlı iklim
//   Narenciye  Çukurova deltası (Mersin–Adana) · 0–143 m · Seyhan, Ceyhan, Berdan'ın alüvyal kıyı ovası
// [araştırma · morfoloji]
//   sedir: yatay katlı dallar → orman bandında (7,5–10 m) yatay düzlükler (katlar)
//   lavanta: başakta uca doğru sıklaşan çiçek halkaları → plato üstünde aralığı 0,9 m'den 0,3 m'ye daralan sıralar
//   narenciye: küre meyve, kabukta yağ bezleri → yarım küre tepecikler, üstlerinde bez halkaları
// [araştırma · molekül yapısı → plan]
//   limonen tek halkalı → narenciye tepecikleri tek bir halka üzerinde (6 tepecik)
//   linalool açık zincirli → lavanta platosu zikzak bir zincir, iki ucu serbest (5 lob)
//   himakalen iki halkalı (kaynaşık) → sedir: birbirine kaynaşmış iki zirve
// [araştırma · molekül ağırlığı → nokta sıklığı]  136 / 154 / 204 g/mol: ağır olan daha sık noktalı çizgi
// [araştırma · iklim → aşınma]  karlı dağda derin kar suyu vadileri · kurak platoda kanal yok · deltada üç nehir yatağı
// [ölçüm · EEG]  başlangıç noktasında halkalar (her 3 sn = 5 cm): dikkat → zemin yüksekliği (0,02 m/puan),
//   meditasyon → tavan yüksekliği (1,4 m + 0,02 m/puan). Kesişmede aralık 1,4 m: çömelerek geçilir.
//   Dikkat ani yükselişi (≥15) zeminde ince bir yarık açar; ani düşüşü (≥15) zemini ikiye ayırır (bir kol yukarı, bir kol
//   aşağı) ve 4 halka sonra yeniden birleştirir. Sinyal kalitesi (geçerli örnek oranı) halkadaki nokta oranını belirler:
//   temiz okunmayan pencereler kesik görünür. Koku sınırları parlak halka.
// [model + ölçüm · KOKU AKIŞLARI]  her koku halkalardan üç bitkiye üç akışa ayrılır (7 × 3 = 21 akış). Nota modeli
//   (kavramsal, ölçülmüş değil): koku verildiğinde önce üst, sonra orta, en son alt nota algılanır (body.js volatilityAt).
//   Her pencere bu modelle üç notaya paylaştırılır; bir akışın genişliği = o nota evresindeki ortalama dikkat
//   (0,3 m + 0,045 m/puan). Akışın duvarı bitkiden: narenciye yüksek ve seyrek (geçirgen) · lavanta orta · sedir alçak
//   ve sık (kapalı). Aynı bitkiye giden 7 akış arazinin eteğinde birleşir; lavanta ve sedir akışları birbirini keser.
//   Havada asılı noktalar: ağır koku yere yakın ve yoğun, hafif koku yüksekte ve seyrek.
// [beden]  çömelmek çukur açar; havadan ağır koku buharı çukurda birikir. Yelpazelemek zemini havaya kaldırır (uçuculuk).
import { lapBounds } from './eeg-data.js';
import { volatilityAt } from './body.js';

export const TERRAIN_RULES = Object.freeze({
  contour: 0.2,          // eş yükselti aralığı (m) = 40 m gerçek rakım
  altScale: 200,         // yükseklik (m) = rakım (m) / 200
  kmPerM: 8,             // plan ölçeği: 1 m = 8 km
  cell: 0.25,            // kontur ızgarası (m)
  pointStep: 0.05,       // temel nokta aralığı (m); molekül ağırlığına göre sıklaşır
  ringStart: 1.0, ringStep: 0.05, smooth: 3,
  floorPer: 0.02,        // dikkat: zemin = 0,02 m × puan
  ceilBase: 1.4, ceilPer: 0.02, // meditasyon: tavan = 1,4 m + 0,02 m × puan
  jump: 15, crackDepth: 0.35, crackWidth: 0.03,
  splitSpan: 4, splitAmp: 0.25, splitPer: 0.02, // düşüş: 4 halka boyunca ayrılma, 0,25 m + 2 cm/fazla puan
  craterR: 1.3, craterDepth: 0.9,
  flowBase: 0.3, flowPer: 0.045, // akış genişliği = 0,3 m + 0,045 m × o nota evresindeki ortalama dikkat
  fanAngle: 0.5,                 // 7 akış başlangıçta 0,5 rad aralıkla açılır, bitkide birleşir
});

const LAT0 = (37.95 + 36.74 + 36.9) / 3; const LON0 = (30.2 + 29.92 + 35.0) / 3;
/** Üç bitki. Kaynaklar: Kuyucak rakımı ve %90 üretim payı (Hürriyet, DergiPark); Batı Toros sedir ormanları 1500–2000 m
 *  kireçtaşı, soğuk ve karlı (EEA EUNIS G3.9C11); Çukurova deltası 0–142,7 m (İÜ tez); limon üretiminin %90'ı Mersin–Adana (AA). */
export const SITES = Object.freeze([
  {
    key: 'base', name: 'TAURUS CEDAR', place: 'Western Taurus', lat: 36.74, lon: 29.92, alt: [1500, 2000],
    lines: ['forests 1500–2000 m · limestone · cold, snowy', 'two fused peaks: himachalene, two rings', 'flat tiers: tiered branches · deep snow-melt valleys'],
    mw: 204, volatility: 0.25, vapor: 7.0, wall: 1.2, perm: 0.0, air: [0.05, 0.7],
  },
  {
    key: 'middle', name: 'LAVENDER (lavandin)', place: 'Kuyucak, Isparta', lat: 37.95, lon: 30.2, alt: [900, 1200],
    lines: ['plateau 900–1200 m · dry, not irrigated', 'zigzag chain, free ends: linalool, open chain', 'rows tighten toward one end: whorls tighten toward the tip'],
    mw: 154, volatility: 0.6, vapor: 5.3, wall: 1.9, perm: 0.4, air: [0.8, 1.9],
  },
  {
    key: 'top', name: 'CITRUS', place: 'Çukurova delta', lat: 36.9, lon: 35.0, alt: [0, 143],
    lines: ['coastal plain 0–143 m · three river beds', 'six hills on one ring: limonene, one ring', 'round hills with gland rings: fruit and oil glands'],
    mw: 136, volatility: 1.0, vapor: 4.7, wall: 2.6, perm: 0.65, air: [1.8, 3.2],
  },
]);

export function siteXZ(site, R = TERRAIN_RULES) {
  const x = ((site.lon - LON0) * 111.32 * Math.cos((LAT0 * Math.PI) / 180)) / R.kmPerM;
  const z = (-(site.lat - LAT0) * 110.57) / R.kmPerM;
  return { x, z, r: Math.hypot(x, z) };
}

const ss = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };

export function createTerrain(map, laps, win, R = TERRAIN_RULES) {
  const N = map.A.length;
  const bounds = lapBounds(laps);
  const D = N * win;
  const ringEnd = R.ringStart + N * R.ringStep;
  const pos = SITES.map((s) => siteXZ(s, R));
  const [CED, LAV, CIT] = pos;
  const H = (m) => m / R.altScale;

  const smoothArr = (arr) => arr.map((_, i) => { let s = 0; let n = 0; for (let k = -R.smooth; k <= R.smooth; k++) { const j = i + k; if (j >= 0 && j < arr.length) { s += arr[j]; n++; } } return s / n; });
  const As = smoothArr(map.A); const Ms = smoothArr(map.M);
  const jumps = [];
  for (let i = 1; i < N; i++) { const d = map.A[i] - map.A[i - 1]; if (d >= R.jump) jumps.push({ i, t: i * win, d, r: R.ringStart + (i + 0.5) * R.ringStep }); }
  const drops = [];
  for (let i = 1; i < N; i++) { const d = map.A[i] - map.A[i - 1]; if (d <= -R.jump) drops.push({ i, t: i * win, d, r: R.ringStart + (i + 0.5) * R.ringStep }); }
  const V = (map.rows || []).map((r) => (Number.isFinite(r.valid) ? r.valid : 1));
  while (V.length < N) V.push(1);
  const crossings = [];
  for (let i = 1; i < N; i++) if (Math.sign(map.A[i] - map.M[i]) !== Math.sign(map.A[i - 1] - map.M[i - 1])) crossings.push({ i, t: (i + 0.5) * win, r: R.ringStart + (i + 0.5) * R.ringStep });
  const craters = [];

  // --- KOKU AKIŞLARI ---
  const NOTE_ORDER = [2, 1, 0]; // SITES dizini: 0 sedir (alt), 1 lavanta (orta), 2 narenciye (üst)
  const flows = [];
  {
    const landR = [3.4, 4.2, 6.0];
    for (let s = 0; s < laps.length; s++) {
      const i0 = Math.round(bounds[s] / win); const i1 = Math.min(N, Math.round((bounds[s + 1] ?? D) / win));
      const acc = [0, 0, 0].map(() => ({ wA: 0, wM: 0, w: 0 }));
      for (let i = i0; i < i1; i++) {
        const f = (i + 0.5 - i0) / Math.max(1, i1 - i0); const v = volatilityAt(f);
        const sh = [v.base, v.middle, v.top]; const tot = sh[0] + sh[1] + sh[2] || 1;
        for (let k = 0; k < 3; k++) { const w = sh[k] / tot; acc[k].wA += w * map.A[i]; acc[k].wM += w * map.M[i]; acc[k].w += w; }
      }
      for (let k = 0; k < 3; k++) {
        const A = acc[k].wA / (acc[k].w || 1); const M = acc[k].wM / (acc[k].w || 1);
        const site = pos[k]; const th = Math.atan2(site.z, site.x) + (s - 3) * R.fanAngle;
        const r0 = R.ringStart + ((i0 + i1) / 2) * R.ringStep;           // kokunun halkasından çıkar
        const p0 = { x: Math.cos(th) * (ringEnd + 0.3), z: Math.sin(th) * (ringEnd + 0.3) };
        const d = Math.hypot(site.x, site.z); const ux = site.x / d; const uz = site.z / d;
        const p2 = { x: site.x - ux * landR[k] * 0.8, z: site.z - uz * landR[k] * 0.8 };
        const mid = { x: (p0.x + p2.x) / 2 + Math.cos(th) * 5, z: (p0.z + p2.z) / 2 + Math.sin(th) * 5 };
        const pts = [];
        for (let u = 0; u <= 1.0001; u += 1 / 28) {
          const a = (1 - u) * (1 - u); const b = 2 * u * (1 - u); const c = u * u;
          pts.push({ x: a * p0.x + b * mid.x + c * p2.x, z: a * p0.z + b * mid.z + c * p2.z });
        }
        let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
        for (const q of pts) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z); }
        const width = R.flowBase + R.flowPer * A;
        flows.push({ s, k, A, M, width, r0, pts, box: [minX - 2, maxX + 2, minZ - 2, maxZ + 2] });
      }
    }
  }
  /** En yakın akış: { f, d (merkez çizgisine uzaklık), u (0 halka → 1 bitki) } */
  function flowNear(x, z) {
    let best = null; let bd = Infinity;
    for (const f of flows) {
      const b = f.box; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      const P = f.pts;
      for (let j = 0; j < P.length - 1; j++) {
        const ax = P[j].x; const az = P[j].z; const bx = P[j + 1].x - ax; const bz = P[j + 1].z - az;
        const L2 = bx * bx + bz * bz; let t = ((x - ax) * bx + (z - az) * bz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - ax - bx * t; const dz = z - az - bz * t; const dd = dx * dx + dz * dz;
        if (dd < bd) { bd = dd; best = { f, d: Math.sqrt(dd), u: (j + t) / (P.length - 1) }; }
      }
    }
    return best;
  }
  /** Akış duvarları: merkezden genişliğin yarısı kadar uzakta, bitkiye göre yükseklikte; uçlarda alçalır. */
  function flowWall(x, z) {
    let h = 0;
    for (const f of flows) {
      const b = f.box; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      const P = f.pts; let bd = Infinity; let bu = 0;
      for (let j = 0; j < P.length - 1; j++) {
        const ax = P[j].x; const az = P[j].z; const bx = P[j + 1].x - ax; const bz = P[j + 1].z - az;
        const L2 = bx * bx + bz * bz; let t = ((x - ax) * bx + (z - az) * bz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - ax - bx * t; const dz = z - az - bz * t; const dd = dx * dx + dz * dz;
        if (dd < bd) { bd = dd; bu = (j + t) / (P.length - 1); }
      }
      const d = Math.sqrt(bd); const half = f.width / 2;
      if (d > half + 0.6) continue;
      const env = ss(0, 0.12, bu) * ss(1, 0.85, bu);
      const wall = SITES[f.k].wall * Math.exp(-(((d - half) / 0.1) ** 2)) * env;
      h = Math.max(h, wall);
    }
    return h;
  }

  // --- SEDİR: iki kaynaşık zirve, orman bandında yatay katlar, üç kar suyu vadisi ---
  const cedPeaks = [{ x: CED.x - 0.9, z: CED.z - 0.5, h: H(2000) }, { x: CED.x + 0.9, z: CED.z + 0.5, h: H(1900) }];
  function cedar(x, z) {
    let h = 0;
    for (const p of cedPeaks) h = Math.max(h, p.h * Math.exp(-((Math.hypot(x - p.x, z - p.z) / 2.6) ** 2)));
    if (h < 0.02) return 0;
    const a = Math.atan2(z - CED.z, x - CED.x);
    h *= 1 - 0.28 * Math.max(0, Math.cos(3 * a)) ** 8 * ss(0.5, 4, Math.hypot(x - CED.x, z - CED.z)); // vadiler
    const b0 = H(1500);
    if (h > b0) { const step = 0.5; const k = (h - b0) / step; const f = k - Math.floor(k); h = b0 + (Math.floor(k) + ss(0.65, 1, f)) * step; } // katlar
    return h;
  }
  // --- LAVANTA: zikzak zincir plato (5 lob), sırt düz ---
  const lavLobes = [-2, -1, 0, 1, 2].map((k) => ({ x: LAV.x + k * 1.5, z: LAV.z + (k % 2 === 0 ? 0.7 : -0.7) }));
  function lavender(x, z) {
    let w = 0;
    for (const l of lavLobes) w = Math.max(w, Math.exp(-((Math.hypot(x - l.x, z - l.z) / 1.6) ** 8)));
    const top = H(900) + (H(1200) - H(900)) * ss(-3, 3, x - LAV.x); // bir uçtan öbürüne 900→1200 m
    return w * top;
  }
  // --- NARENCİYE: alçak ova, tek halka üzerinde 6 yarım küre tepecik, üç nehir yatağı ---
  const citHills = [0, 1, 2, 3, 4, 5].map((k) => { const a = (k / 6) * Math.PI * 2; return { x: CIT.x + Math.cos(a) * 3, z: CIT.z + Math.sin(a) * 3 }; });
  const RIVERS = [-3.5, 0.3, 3.8]; // Berdan, Seyhan, Ceyhan (batıdan doğuya), kuzeyden güneye akar
  const riverX = (k, z) => CIT.x + RIVERS[k] + 0.5 * Math.sin((z - CIT.z) * 1.3 + k);
  function citrus(x, z) {
    const d = Math.hypot(x - CIT.x, z - CIT.z);
    const plain = ss(7.5, 5.5, d);
    if (plain <= 0) return 0;
    let h = H(40) * plain;
    for (const p of citHills) { const r = Math.hypot(x - p.x, z - p.z); if (r < 1.2) h = Math.max(h, H(143) * Math.sqrt(1 - (r / 1.2) ** 2)); }
    for (let k = 0; k < 3; k++) { const dx = x - riverX(k, z); h -= 0.12 * Math.exp(-((dx / 0.15) ** 2)) * plain; }
    return h;
  }
  const plants = (x, z) => Math.max(cedar(x, z), lavender(x, z), citrus(x, z));

  // --- EEG: zemin (dikkat) ve tavan (meditasyon) halkaları ---
  const radiusAt = (t) => R.ringStart + Math.min(N, Math.max(0, t / win)) * R.ringStep;
  const ringIdx = (r) => { const f = (r - R.ringStart) / R.ringStep; return Math.min(N - 1, Math.max(0, f)); };
  const lerp = (arr, f) => { const i = Math.floor(f); const j = Math.min(N - 1, i + 1); const u = f - i; return arr[i] * (1 - u) + arr[j] * u; };
  function floorEEG(x, z) {
    const r = Math.hypot(x, z);
    if (r > ringEnd + 0.8) return 0;
    let h = lerp(As, ringIdx(r)) * R.floorPer;
    if (r > ringEnd) h *= ss(ringEnd + 0.8, ringEnd, r);       // kenarda yumuşak iniş
    for (const jp of jumps) { const dd = r - jp.r; if (Math.abs(dd) < 0.12) h -= R.crackDepth * Math.exp(-((dd / R.crackWidth) ** 2)); }
    // düşüş: zemin ikiye ayrılır — kuzey yarısı yukarı, güney yarısı aşağı — sonra yeniden birleşir
    const span = R.splitSpan * R.ringStep;
    for (const dp of drops) {
      const u = (r - dp.r) / span; if (u < 0 || u > 1) continue;
      const amp = (R.splitAmp + R.splitPer * (-dp.d - R.jump)) * Math.sin(Math.PI * u);
      const side = Math.tanh(-z / 0.08);                 // −z kuzey: +1 yukarı, güney: −1 aşağı
      h += amp * side;
    }
    return h;
  }
  function ceilingAt(x, z) {
    const r = Math.hypot(x, z);
    if (r > ringEnd) return null;
    return R.ceilBase + lerp(Ms, ringIdx(r)) * R.ceilPer;
  }
  function bodyEdits(x, z) {
    let h = 0;
    for (const c of craters) { const d = Math.hypot(x - c.x, z - c.z); if (d < c.r) h -= c.depth * 0.5 * (1 + Math.cos((Math.PI * d) / c.r)); }
    return h;
  }
  const Hf = (x, z) => Math.max(plants(x, z), floorEEG(x, z)) + bodyEdits(x, z); // akış duvarları noktadan, içinden geçilir

  function siteAt(x, z) {
    const fn = flowNear(x, z); if (fn && fn.d < fn.f.width / 2 + 0.2 && Math.hypot(x, z) > ringEnd) return fn.f.k; // akışın içindeysen o bitki
    if (cedar(x, z) > 0.1) return 0;
    if (lavender(x, z) > 0.1) return 1;
    if (Math.hypot(x - CIT.x, z - CIT.z) < 6.5) return 2;
    return -1;
  }
  function timeAt(x, z) {
    const r = Math.hypot(x, z); const f = Math.min(N - 0.001, Math.max(0, (r - R.ringStart) / R.ringStep));
    return { t: (f + 0.5) * win, dist: r < R.ringStart ? 0 : r > ringEnd ? r - ringEnd : 0 };
  }
  function addCrater(x, z, r = R.craterR, depth = R.craterDepth) {
    for (const c of craters) if (Math.hypot(c.x - x, c.z - z) < r * 1.2) return null;
    const c = { x, z, r, depth, site: siteAt(x, z) };
    craters.push(c);
    return c;
  }

  /** Eş yükselti noktaları + çizgi işaretleri. Döndürür { n, pos, kind } · kind: 0 zemin kontur, 1 zemin her 200 m,
   *  2 tavan, 3 kesişme halkası (tavan), 4 lavanta sırası, 5 bez halkası, 6 nehir, 7 deniz seviyesi noktası, 8 koku sınırı, 9 havada asılı koku, 10 akış duvarı. */
  function contourPoints(cx, cz, size, seed = 7) {
    let s0 = seed; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
    const cell = R.cell; const C = R.contour;
    const n = Math.ceil(size / cell) + 1; const x0 = cx - size / 2; const z0 = cz - size / 2;
    const G = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) G[j * n + i] = Hf(x0 + i * cell, z0 + j * cell);
    const xs = []; const kd = [];
    const stepAt = (px, pz) => { const k = siteAt(px, pz); return R.pointStep * (k < 0 ? 1 : 136 / SITES[k].mw); };
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = G[j * n + i]; const b = G[j * n + i + 1]; const c = G[(j + 1) * n + i + 1]; const d = G[(j + 1) * n + i];
        const lo = Math.min(a, b, c, d); const hi = Math.max(a, b, c, d);
        if (hi < C * 0.5) continue;                       // deniz seviyesinde kontur yok
        for (let L = Math.max(C, Math.ceil(lo / C) * C); L < hi; L += C) {
          const E = [];
          const X = x0 + i * cell; const Z = z0 + j * cell;
          const edge = (p, q, px, pz, qx, qz) => { if ((p < L) !== (q < L)) { const u = (L - p) / (q - p); E.push([px + (qx - px) * u, pz + (qz - pz) * u]); } };
          edge(a, b, X, Z, X + cell, Z); edge(b, c, X + cell, Z, X + cell, Z + cell);
          edge(c, d, X + cell, Z + cell, X, Z + cell); edge(d, a, X, Z + cell, X, Z);
          for (let e = 0; e + 1 < E.length; e += 2) {
            const [p1, p2] = [E[e], E[e + 1]]; const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
            const st = stepAt(p1[0], p1[1]); const k = Math.max(1, Math.round(len / st));
            const major = Math.abs(L / 1.0 - Math.round(L / 1.0)) < 0.01;   // her 1 m (200 m rakım) parlak
            for (let m = 0; m < k; m++) {
              const u = (m + rnd()) / k; const px = p1[0] + (p2[0] - p1[0]) * u; const pz = p1[1] + (p2[1] - p1[1]) * u;
              const rr = Math.hypot(px, pz);
              if (rr < ringEnd + 0.8 && rnd() > V[Math.floor(ringIdx(rr))]) continue;   // sinyal kalitesi
              xs.push(px, L, pz); kd.push(major ? 1 : 0);
            }
          }
        }
      }
    }
    const inBox = (x, z) => Math.abs(x - cx) < size / 2 && Math.abs(z - cz) < size / 2;
    // tavan: meditasyon halkaları (tavan yüksekliğinin eş yükselti daireleri) + kesişme halkaları
    if (inBox(0, 0) || Math.hypot(cx, cz) < size) {
      for (let L = Math.ceil((R.ceilBase) / C) * C; L < R.ceilBase + 100 * R.ceilPer; L += C) {
        for (let i = 0; i < N - 1; i++) {
          const h1 = R.ceilBase + Ms[i] * R.ceilPer; const h2 = R.ceilBase + Ms[i + 1] * R.ceilPer;
          if ((h1 < L) === (h2 < L)) continue;
          const r = R.ringStart + (i + 0.5 + (L - h1) / (h2 - h1)) * R.ringStep;
          const k = Math.round((2 * Math.PI * r) / 0.06);
          for (let m = 0; m < k; m++) { if (rnd() > V[i]) continue; const a = ((m + rnd()) / k) * Math.PI * 2; xs.push(Math.cos(a) * r, L, Math.sin(a) * r); kd.push(2); }
        }
      }
      for (const c of crossings) {
        const k = Math.round((2 * Math.PI * c.r) / 0.1); const y = R.ceilBase + Ms[c.i] * R.ceilPer;
        for (let m = 0; m < k; m++) { const a = ((m + rnd()) / k) * Math.PI * 2; xs.push(Math.cos(a) * c.r, y, Math.sin(a) * c.r); kd.push(3); }
      }
    }
    // koku sınırları: her kokunun ilk halkası zeminde parlak
    for (let s = 1; s < bounds.length; s++) {
      const r = radiusAt(bounds[s]); const k = Math.round((2 * Math.PI * r) / 0.04);
      for (let m = 0; m < k; m++) { const a = (m / k) * Math.PI * 2; const px = Math.cos(a) * r; const pz = Math.sin(a) * r; xs.push(px, Hf(px, pz) + 0.02, pz); kd.push(8); }
    }
    // akış duvarları: ilk tüneldeki gibi noktalardan duvar; yüksekliği ve geçirgenliği bitkiden
    for (const f of flows) {
      const st = SITES[f.k]; const P = f.pts;
      for (let j = 0; j < P.length - 1; j++) {
        const q = P[j]; const q2 = P[j + 1]; const tx = q2.x - q.x; const tz = q2.z - q.z; const tl = Math.hypot(tx, tz) || 1;
        const nx = -tz / tl; const nz = tx / tl; const steps = Math.max(1, Math.round(tl / 0.1));
        for (let m = 0; m < steps; m++) {
          const u = (j + m / steps) / (P.length - 1); const env = ss(0, 0.12, u) * ss(1, 0.85, u);
          if (env < 0.05) continue;
          const bx = q.x + (tx * m) / steps; const bz = q.z + (tz * m) / steps;
          for (const side of [-1, 1]) {
            const px = bx + nx * side * f.width / 2; const pz = bz + nz * side * f.width / 2;
            if (!inBox(px, pz) || Math.hypot(px, pz) < ringEnd + 0.2) continue;
            const g0 = Hf(px, pz); const top = st.wall * env;
            for (let y = 0.06; y < top; y += 0.12) { if (rnd() < st.perm) continue; xs.push(px + (rnd() - 0.5) * 0.04, g0 + y, pz + (rnd() - 0.5) * 0.04); kd.push(10); }
          }
        }
      }
    }
    // havada asılı koku: her akışın içinde, bitkinin hava katmanında; sayısı akışın genişliğiyle
    for (const f of flows) {
      const st = SITES[f.k]; const n = Math.round(f.width * 260 * (1.2 - st.perm));
      for (let m = 0; m < n; m++) {
        const u = 0.12 + 0.8 * rnd(); const j = Math.min(f.pts.length - 2, Math.floor(u * (f.pts.length - 1)));
        const q = f.pts[j]; const q2 = f.pts[j + 1]; const tx = q2.x - q.x; const tz = q2.z - q.z; const tl = Math.hypot(tx, tz) || 1;
        const off = (rnd() - 0.5) * f.width * 0.8; const px = q.x - (tz / tl) * off; const pz = q.z + (tx / tl) * off;
        if (!inBox(px, pz)) continue;
        const y = st.air[0] + (st.air[1] - st.air[0]) * Math.pow(rnd(), 1 + (1 - st.volatility) * 2);
        xs.push(px, y, pz); kd.push(9);
      }
    }
    // lavanta sıraları: zincir platonun üstünde, aralık bir uçtan öbürüne 0,9 → 0,3 m
    for (let x = LAV.x - 3.6, sp = 0.9; x < LAV.x + 3.6; x += sp, sp = 0.9 - 0.6 * ss(-3.6, 3.6, x - LAV.x)) {
      for (let z = LAV.z - 2.6; z < LAV.z + 2.6; z += 0.05) {
        if (!inBox(x, z) || lavender(x, z) < H(850)) continue;
        xs.push(x, Hf(x, z) + 0.03, z); kd.push(4);
      }
    }
    // narenciye bez halkaları (her tepecikte yağ bezi izleri) ve nehir yatakları
    for (const p of citHills) {
      if (!inBox(p.x, p.z)) continue;
      for (let g = 0; g < 14; g++) {
        const ga = g * 2.399; const gr = 0.25 + 0.8 * Math.sqrt((g + 0.5) / 14); const gx = p.x + Math.cos(ga) * gr; const gz = p.z + Math.sin(ga) * gr;
        for (let m = 0; m < 12; m++) { const a = (m / 12) * Math.PI * 2; const px = gx + Math.cos(a) * 0.05; const pz = gz + Math.sin(a) * 0.05; xs.push(px, Hf(px, pz) + 0.01, pz); kd.push(5); }
      }
    }
    for (let k = 0; k < 3; k++) {
      for (let z = CIT.z - 7; z < CIT.z + 7; z += 0.05) {
        const x = riverX(k, z);
        if (!inBox(x, z) || Math.hypot(x - CIT.x, z - CIT.z) > 7) continue;
        xs.push(x, Hf(x, z) + 0.01, z); kd.push(6);
      }
    }
    // deniz seviyesi: seyrek, düzenli noktalar (1 m ızgara) — zeminin nerede olduğunu gösterir
    for (let gx = Math.ceil(cx - size / 2); gx < cx + size / 2; gx += 1) {
      for (let gz = Math.ceil(cz - size / 2); gz < cz + size / 2; gz += 1) {
        if (Hf(gx, gz) > 0.05) continue;
        xs.push(gx, 0.005, gz); kd.push(7);
      }
    }
    return { n: kd.length, pos: new Float32Array(xs), kind: Uint8Array.from(kd) };
  }

  return {
    R, N, D, As, Ms, H: Hf, plants, floorEEG, ceilingAt, cedar, lavender, citrus, siteAt, timeAt, radiusAt, bounds,
    jumps, drops, crossings, V, craters, flows, flowNear, addCrater, contourPoints, sites: pos, ringEnd, cedPeaks, lavLobes, citHills,
  };
}
