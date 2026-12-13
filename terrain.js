// terrain.js
// KOKU ARAZİSİ · DATÇA: içinde yürünen sonsuz bir topografya. Noktalar eş yükselti çizgilerini kurar (her çizgi 0,2 m = 40 m).
//
// [araştırma · coğrafya]  Datça Yarımadası, soyutlanmış. Plan 1 m = 1 km, yükseklik = gerçek rakım ÷ 200, zemin = deniz seviyesi.
//   Doğu–batı uzanan dar yarımada; kuzeyde Gökova Körfezi, güneyde Akdeniz. En geniş yeri 15 km (batıda), en dar yeri
//   Balıkaşıran'da 1 km'nin altı (Ege Coğrafya Dergisi 17, 2008). Datça kasabası yarımadanın ortasında.
//   Batı Mesozoik kalker, doğu volkanik. Batı ucunda Karadağ 786 m, doğuda Bozdağ 1.174 m.
//   Yarımadanın biçimi (kıyı çizgisi) yaklaşıktır: yalnızca bu ölçülerden kurulur, harita değildir.
// [araştırma · üç Datça bitkisi]
//   üst nota   Anadolu adaçayı (Salvia fruticosa, syn. S. triloba) · 1,8-sineol (~%55–62) · 154,25 g/mol, kn 176 °C
//   orta nota  kekik (Origanum onites, 'bilyalı kekik') · karvakrol (%71–79) · 150,2 g/mol, kn ~237 °C (en ağır buharlaşan)
//   alt nota   badem (Datça Nurlu Bademi, menşe adı) · kokusu benzaldehit (106 g/mol, kn 178 °C) — uçucu; ama bademin
//              %40–50 uçucu olmayan yağı aromaterapide TAŞIYICI yağ: badem burada kokuların taşındığı zemin (kavramsal rol)
// [araştırma · morfoloji → biçim]
//   adaçayı: üç loblu yaprak (triloba) → üç loblu tepe · kekik: bilye gibi yuvarlak çiçek başları → küçük yuvarlak tümsekler
//   badem: 'dağlık, yüksek ve havadar yer ister' → yüksek yamaçta setler ve set boyunca ağaç sıraları
// [araştırma · jeoloji]  batıdaki kalker konturları açık renk ve köşeli, doğudaki volkanik konturlar sıcak renk ve yuvarlak
// [tasarım]  bitkilerin yarımadadaki konumları ve tepe yükseklikleri yaklaşıktır (kaynakta kesin yer yok)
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
  kmPerM: 1.0,           // plan ölçeği: 1 m = 1 km
  cell: 0.25,            // kontur ızgarası (m)
  pointStep: 0.05,       // temel nokta aralığı (m); molekül ağırlığına göre sıklaşır
  ringStart: 1.0, ringStep: 0.05, smooth: 3,
  floorPer: 0.02,        // dikkat: zemin = 0,02 m × puan
  ceilBase: 1.4, ceilPer: 0.02, // meditasyon: tavan = 1,4 m + 0,02 m × puan
  jump: 15, crackDepth: 0.35, crackWidth: 0.03,
  splitSpan: 4, splitAmp: 0.25, splitPer: 0.02, // düşüş: 4 halka boyunca ayrılma, 0,25 m + 2 cm/fazla puan
  craterR: 1.3, craterDepth: 0.9,
  flowBase: 0.3, flowPer: 0.045, // akış genişliği = 0,3 m + 0,045 m × o nota evresindeki ortalama dikkat
  fanAngle: 0.22,                // 7 akış başlangıçta 0,22 rad aralıkla açılır, bitkide birleşir
});

/** Üç Datça bitkisi; dizin: 0 alt (badem), 1 orta (kekik), 2 üst (adaçayı). x doğu, −z kuzey (Gökova). */
export const SITES = Object.freeze([
  {
    key: 'base', name: 'ALMOND · Datça Nurlu Bademi', place: 'high, airy slopes', altText: 'design height ~600 m',
    lines: ['base as the carrier: 40–50% non-volatile oil', 'terraces with rows of trees: "needs high, airy ground"', 'scent molecule benzaldehyde is light: its role here is conceptual'],
    x: 10.5, z: -2.2, mw: 106, density: 1.5, volatility: 0.25, vapor: 3.7, wall: 1.2, perm: 0.0, air: [0.05, 0.7],
  },
  {
    key: 'middle', name: 'THYME · Origanum onites', place: 'western limestone slopes', altText: 'design height ~320 m',
    lines: ['carvacrol 71–79% · heaviest molecule of the three', 'small round mounds: "bilyalı kekik", ball-like heads', 'dry Mesozoic limestone'],
    x: -15, z: 3.4, mw: 150, density: 1.0, volatility: 0.6, vapor: 5.2, wall: 1.9, perm: 0.4, air: [0.8, 1.9],
  },
  {
    key: 'top', name: 'ANATOLIAN SAGE · Salvia fruticosa', place: 'eastern volcanic slopes', altText: 'design height ~300 m',
    lines: ['1,8-cineole ~55–62% · light, boils at 176 °C', 'three-lobed hill: S. triloba, the three-lobed leaf', 'volcanic rock, east of Bozdağ'],
    x: 26, z: 2.6, mw: 154, density: 0.9, volatility: 1.0, vapor: 5.3, wall: 2.6, perm: 0.65, air: [1.8, 3.2],
  },
]);

export function siteXZ(site) { return { x: site.x, z: site.z, r: Math.hypot(site.x, site.z) }; }

/** Yarımadanın yarı genişliği (m), x boyunca (batı ucu Knidos tarafı −21, −32 batı ucu, Datça 0, doğuda +35 civarında anakaraya bağlanır). */
const HW = [[-32, 0], [-30, 2.2], [-27, 3.9], [-16.5, 7.5], [-7.5, 4.5], [-3.6, 1.0], [-2.4, 0.45], [-1.2, 1.0], [2.2, 3.6], [9, 4.5], [18, 5.1], [27, 4.6], [33, 5.1], [37, 20], [45, 60], [120, 180]];
export function halfWidth(x) {
  if (x <= HW[0][0]) return 0;
  for (let i = 1; i < HW.length; i++) if (x <= HW[i][0]) { const [x0, w0] = HW[i - 1]; const [x1, w1] = HW[i]; const u = (x - x0) / (x1 - x0); return w0 + (w1 - w0) * u; }
  return HW[HW.length - 1][1];
}
export const axisZ = (x) => 0.75 * Math.sin(x * 0.11);
export const PEAKS = Object.freeze([
  { name: 'Karadağ', alt: 786, x: -24.5, rock: 'limestone' },
  { name: 'Bozdağ', alt: 1174, x: 19, rock: 'volcanic' },
]);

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
  // SITES dizini: 0 badem (alt), 1 kekik (orta), 2 adaçayı (üst)
  const flows = [];
  {
    const landR = [2.6, 3.2, 2.4];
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
        const mid = { x: (p0.x + p2.x) / 2 + Math.cos(th) * 1.5, z: (p0.z + p2.z) / 2 + Math.sin(th) * 1.5 };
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

  // --- DATÇA: yarımada maskesi ve iki dağ ---
  const land = (x, z) => { const hw = halfWidth(x); if (hw <= 0) return 0; return ss(hw + 0.3, hw - 0.3, Math.abs(z - axisZ(x))); };
  function peninsula(x, z) {
    const m = land(x, z); if (m <= 0) return 0;
    const hw = halfWidth(x); const inland = hw - Math.abs(z - axisZ(x));
    let h = 0.06 + 0.3 * ss(0, 2.5, inland);
    for (const p of PEAKS) {
      const d = Math.hypot(x - p.x, z - axisZ(p.x)); const a = Math.atan2(z - axisZ(p.x), x - p.x);
      if (p.rock === 'limestone') h = Math.max(h, H(p.alt) * Math.exp(-((d / 2.6) ** 2)) * (0.9 + 0.1 * Math.abs(Math.cos(7 * a))));
      else h = Math.max(h, H(p.alt) * Math.exp(-((d / 3.4) ** 2)));
    }
    return h * m;
  }
  // --- ALT · BADEM: yüksek, havadar yamaçta setler ---
  const almondHill = { x: CED.x, z: CED.z, h: H(600), R: 2.4 };
  function almond(x, z) {
    const d = Math.hypot(x - almondHill.x, z - almondHill.z);
    let h = almondHill.h * Math.exp(-((d / almondHill.R) ** 2));
    if (h < 0.05) return 0;
    const b0 = 1.0; if (h > b0) { const step = 0.4; const k = (h - b0) / step; const f = k - Math.floor(k); h = b0 + (Math.floor(k) + ss(0.7, 1, f)) * step; } // setler
    return h;
  }
  // --- ORTA · KEKİK: kalker yamaçta bilye gibi yuvarlak tümsekler ---
  const thymeMounds = []; for (let g = 0; g < 26; g++) { const a = g * 2.39996; const r = 2.4 * Math.sqrt((g + 0.5) / 26); thymeMounds.push({ x: LAV.x + Math.cos(a) * r, z: LAV.z + Math.sin(a) * r }); }
  function thyme(x, z) {
    const d = Math.hypot(x - LAV.x, z - LAV.z); if (d > 3.2) return 0;
    let h = H(320) * ss(3.2, 1.6, d);
    for (const p of thymeMounds) { const r = Math.hypot(x - p.x, z - p.z); if (r < 0.32) h = Math.max(h, H(320) * ss(3.2, 1.6, d) + 0.2 * Math.sqrt(1 - (r / 0.32) ** 2)); }
    return h;
  }
  // --- ÜST · ADAÇAYI: üç loblu tepe ---
  const sageLobes = [0, 1, 2].map((k) => { const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3; return { x: CIT.x + Math.cos(a) * 1.0, z: CIT.z + Math.sin(a) * 1.0 }; });
  function sage(x, z) {
    let h = 0;
    for (const l of sageLobes) h = Math.max(h, H(300) * Math.exp(-((Math.hypot(x - l.x, z - l.z) / 1.05) ** 4)));
    return h;
  }
  const plants = (x, z) => Math.max(peninsula(x, z), almond(x, z), thyme(x, z), sage(x, z));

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
    // bitkinin kendi toprağı önce: yarımada dar, adaçayına giden akışlar bademin yanından geçer
    if (Math.hypot(x - CED.x, z - CED.z) < 2.6) return 0;
    if (Math.hypot(x - LAV.x, z - LAV.z) < 3.2) return 1;
    if (Math.hypot(x - CIT.x, z - CIT.z) < 2.4) return 2;
    const fn = flowNear(x, z); if (fn && fn.d < fn.f.width / 2 + 0.2 && Math.hypot(x, z) > ringEnd) return fn.f.k; // akışın içindeysen o bitki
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
   *  2 tavan, 3 kesişme halkası (tavan), 4 lavanta sırası, 5 bez halkası, 6 nehir, 7 deniz seviyesi noktası, 8 koku sınırı, 9 havada asılı koku, 10 akış duvarı,
   *  11 doğu volkanik kontur, 12 doğu volkanik her 200 m · 4 badem ağaçları, 6 kıyı çizgisi. */
  function contourPoints(cx, cz, size, seed = 7) {
    let s0 = seed; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
    const cell = R.cell; const C = R.contour;
    const n = Math.ceil(size / cell) + 1; const x0 = cx - size / 2; const z0 = cz - size / 2;
    const G = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) G[j * n + i] = Hf(x0 + i * cell, z0 + j * cell);
    const xs = []; const kd = [];
    const stepAt = (px, pz) => { const k = siteAt(px, pz); return R.pointStep / (k < 0 ? 1 : SITES[k].density); };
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
              xs.push(px, L, pz); kd.push(rr < ringEnd + 0.8 ? (major ? 1 : 0) : px > -1.6 ? (major ? 12 : 11) : (major ? 1 : 0)); // doğu volkanik: sıcak renk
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
    // badem ağaç sıraları: her setin kenarında, 0,3 m arayla
    for (let L = 1.2; L < almondHill.h; L += 0.4) {
      const r = almondHill.R * Math.sqrt(Math.log(almondHill.h / L)); const n = Math.round((2 * Math.PI * r) / 0.3);
      for (let m = 0; m < n; m++) {
        const a = (m / n) * Math.PI * 2; const px = almondHill.x + Math.cos(a) * r; const pz = almondHill.z + Math.sin(a) * r;
        if (!inBox(px, pz)) continue;
        for (let t = 0; t < 6; t++) { const b2 = (t / 6) * Math.PI * 2; xs.push(px + Math.cos(b2) * 0.06, Hf(px, pz) + 0.12, pz + Math.sin(b2) * 0.06); kd.push(4); }
      }
    }
    // kıyı çizgisi: yarımadanın iki kıyısı (Gökova kuzeyde, Akdeniz güneyde)
    for (let x = -32; x < 90; x += 0.06) {
      const hw = halfWidth(x); if (hw <= 0.02) continue;
      for (const sd of [-1, 1]) { const z = axisZ(x) + sd * hw; if (!inBox(x, z)) continue; xs.push(x, 0.02, z); kd.push(6); }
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
    R, N, D, As, Ms, H: Hf, plants, floorEEG, ceilingAt, peninsula, land, almond, thyme, sage, siteAt, timeAt, radiusAt, bounds,
    jumps, drops, crossings, V, craters, flows, flowNear, addCrater, contourPoints, sites: pos, ringEnd, almondHill, thymeMounds, sageLobes,
  };
}
