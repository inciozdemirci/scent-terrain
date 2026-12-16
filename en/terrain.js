// terrain.js
// KOKU ARAZİSİ · DATÇA, KARGI KOYU: içinde yürünen sonsuz bir topografya. Noktalar eş yükselti çizgilerini kurar (her çizgi 0,2 m = 20 m).
//
// [ölçüm · uydu yükseklik verisi]  Kargı Koyu – Datça merkez – Eski Datça, 8,0 × 7,4 km (datca-dem.js, SRTM tabanlı).
//   Plan ve yükseklik aynı ölçek: 1:50 (rakım ÷ 50, gerçek oran), deniz = 0. En yüksek nokta 14,3 m: vadinin içindesin. Kıyı, sırtlar ve vadiler gerçek; en yüksek nokta 713 m.
//   Başlangıç (kayıt halkaları) Kargı Koyu'nun dere vadisinde (36.7025 K, 27.6745 D).
// [araştırma · üç Datça bitkisi]
//   üst nota   Anadolu adaçayı (Salvia fruticosa, syn. S. triloba) · 1,8-sineol (~%55–62) · 154,25 g/mol, kn 176 °C
//   orta nota  gül (Rosa damascena, yağ gülü) · sitronellol (TS 1040: %36,5–54,6) + geraniol (%7,8–23,5) · 156,3 g/mol, kn ~225 °C
//   alt nota   badem (Datça Nurlu Bademi, menşe adı) · kokusu benzaldehit (106 g/mol, kn 178 °C) — uçucu; ama bademin
//              %40–50 uçucu olmayan yağı aromaterapide TAŞIYICI yağ: badem burada kokuların taşındığı zemin (kavramsal rol)
// [araştırma · morfoloji → biçim]
//   adaçayı: üç loblu yaprak (triloba) → üç loblu tepe · gül: ~30 taç yaprak sarmal dizilir → sarmal taç yaprak sırtları
//   badem: 'dağlık, yüksek ve havadar yer ister' → yüksek yamaçta setler ve set boyunca ağaç sıraları
// [tasarım]  bitkiler gerçek araziye oturur: badem Eski Datça'nın güneybatısındaki yamaçta (tescildeki mahallelerden biri),
//   gül Kargı'nın batısındaki yamaçta, adaçayı batıdaki en yüksek sırtta. Gül ve adaçayının yeri yaklaşıktır (tasarım).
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
import { demLatLon, DEM_BOUNDS } from './datca-dem.js';
import { lapBounds } from './eeg-data.js';
import { volatilityAt } from './body.js';

export const TERRAIN_RULES = Object.freeze({
  contour: 0.2,          // eş yükselti aralığı (m) = 20 m gerçek rakım
  altScale: 50,          // yükseklik (m) = rakım (m) / 50: plan ile aynı ölçek, gerçek oran; vadi yamaçları etrafında yükselir
  kmPerM: 0.05,          // plan ölçeği: 1 m = 50 m (1:50)
  cell: 0.25,            // kontur ızgarası (m)
  pointStep: 0.05,       // temel nokta aralığı (m); molekül ağırlığına göre sıklaşır
  ringStart: 2.0, ringStep: 0.24, smooth: 3,   // her 3 sn = 24 cm: kayıt 25 m yarıçaplı, içinde yürünen bir arazi
  floorPer: 0.14,        // dikkat: kaya / dağ yüksekliği = 0,14 m × puan (100 → 14 m)
  openBase: 0.18, openPer: 0.7, // meditasyon: vadi açıklığı; eşik = 0,18 + 0,7 × puan/100 (yüksek meditasyon → geniş geçitler)
  fissW: 1.1, pitLen: 0.5, fissDepth: 3.2, fissPerPoint: 0.1, fissClose: 10, fissCloseAbs: 60, // yarık: genişlik, derinlik; kapanma: meditasyon +10 ya da ≥ 60
  ceilBase: 1.7, ceilPer: 0.02, // meditasyon: tavan = 1,7 m + 0,02 m × puan (katı tavan: baş hizasının üstünde başlar)
  jump: 15, crackDepth: 0.35, crackWidth: 0.3,
  splitSpan: 4,                 // (eski) panel için: düşüşün etkisi 4 pencere sürer
  chasmLen: 2.6, chasmPer: 0.16, chasmWidth: 0.75, chasmDepth: 3.0, chasmTrigger: 2.2, // düşüş: yaklaşınca açılan yarık, 1,6 m + 12 cm/fazla puan uzunluk
  craterR: 1.3, craterDepth: 0.9,
  flowBase: 0.3, flowPer: 0.045, // akış genişliği = 0,3 m + 0,045 m × o nota evresindeki ortalama dikkat
  fanAngle: 0.22,                // 7 akış başlangıçta 0,22 rad aralıkla açılır, bitkide birleşir
});

/** Üç Datça bitkisi; dizin: 0 alt (badem), 1 orta (gül), 2 üst (adaçayı). x doğu, −z kuzey (Gökova). */
export const SITES = Object.freeze([
  {
    key: 'base', name: 'ALMOND · BADEM', place: 'slopes above Eski Datça', lat: 36.730, lon: 27.656,
    lines: ['base as the carrier: 40–50% non-volatile oil', 'terraces with rows of trees: "needs high, airy ground"', 'scent molecule benzaldehyde is light: its role here is conceptual'],
    mw: 106, density: 1.5, volatility: 0.25, vapor: 3.7, wall: 1.2, perm: 0.0, air: [0.05, 0.7],
  },
  {
    key: 'middle', name: 'ROSE · GÜL', place: 'slope west of Kargı', lat: 36.697, lon: 27.655,
    lines: ['Rosa damascena · citronellol 37–55%, geraniol 8–24%', 'about 30 petals in a spiral → a spiral of petal ridges', 'the heart of a scent: the classic middle note'],
    mw: 156, density: 1.0, volatility: 0.6, vapor: 5.4, wall: 1.9, perm: 0.4, air: [0.8, 1.9],
  },
  {
    key: 'top', name: 'SAGE · ADAÇAYI', place: 'the high western ridge', lat: 36.7132, lon: 27.6347,
    lines: ['1,8-cineole ~55–62% · light, boils at 176 °C', 'three-lobed hill: S. triloba, the three-lobed leaf', 'the highest ground here, up to ~700 m'],
    mw: 154, density: 0.9, volatility: 1.0, vapor: 5.3, wall: 2.6, perm: 0.65, air: [1.8, 3.2],
  },
]);

/** Kayıt halkalarının merkezi: Kargı Koyu dere vadisi. */
export const ORIGIN = Object.freeze({ lat: 36.7025, lon: 27.6745 });
const M_LON = 89.3 * 1000 / 50;    // 1° boylam = 89,3 km → 1786 m (1 m = 50 m)
const M_LAT = 111.0 * 1000 / 50;   // 1° enlem = 111 km → 2220 m
export const toXZ = (lat, lon) => ({ x: (lon - ORIGIN.lon) * M_LON, z: -(lat - ORIGIN.lat) * M_LAT });
export const toLatLon = (x, z) => ({ lat: ORIGIN.lat - z / M_LAT, lon: ORIGIN.lon + x / M_LON });
export function siteXZ(site) { const p = toXZ(site.lat, site.lon); return { x: p.x, z: p.z, r: Math.hypot(p.x, p.z) }; }
/** Alan dışında arazi 14 m içinde denize iner: deniz sonsuz sürer. */
export const DEM_BOX = Object.freeze({ ...toXZ(DEM_BOUNDS.lat1, DEM_BOUNDS.lon0), x1: toXZ(0, DEM_BOUNDS.lon1).x, z1: toXZ(DEM_BOUNDS.lat0, 0).z });
export function groundM(x, z) {
  const ll = toLatLon(x, z); const B = DEM_BOUNDS;
  const lat = Math.max(B.lat0, Math.min(B.lat1, ll.lat)); const lon = Math.max(B.lon0, Math.min(B.lon1, ll.lon));
  const out = Math.hypot((ll.lat - lat) * M_LAT, (ll.lon - lon) * M_LON);
  const f = Math.max(0, 1 - out / 28); return demLatLon(lat, lon) * f * f * (3 - 2 * f);
}
/** VR'da yazılan yerler (şehir değil, koy ve mahalle adları). */
export const PLACES = Object.freeze([
  { name: 'KARGI BAY', lat: 36.7008, lon: 27.6796, note: 'bay · sea level' },
  { name: 'ESKİ DATÇA (OLD DATÇA)', lat: 36.7391, lon: 27.6650, note: 'old village · ~60 m' },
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
  for (let i = 1; i < N; i++) { const d = map.A[i] - map.A[i - 1]; if (d <= -R.jump) drops.push({ i, t: i * win, d, r: R.ringStart + (i + 0.5) * R.ringStep, th: (drops.length * 2.39996) % (Math.PI * 2), len: R.chasmLen + R.chasmPer * (-d - R.jump), open: 0 }); }
  const V = (map.rows || []).map((r) => (Number.isFinite(r.valid) ? r.valid : 1));
  while (V.length < N) V.push(1);
  const crossings = [];
  for (let i = 1; i < N; i++) if (Math.sign(map.A[i] - map.M[i]) !== Math.sign(map.A[i - 1] - map.M[i - 1])) crossings.push({ i, t: (i + 0.5) * win, r: R.ringStart + (i + 0.5) * R.ringStep });
  const craters = [];

  // --- KOKU AKIŞLARI ---
  // SITES dizini: 0 badem (alt), 1 gül (orta), 2 adaçayı (üst)
  const flows = [];
  {
    const landR = [5.0, 5.6, 4.3];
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

  // --- DATÇA: gerçek yükseklik verisi ---
  const land = (x, z) => (groundM(x, z) > 1 ? 1 : 0);
  const peninsula = (x, z) => H(groundM(x, z));
  // --- ALT · BADEM: Eski Datça üstündeki gerçek yamaç setlere ayrılır (her set 40 m = 0,4 m), set kenarlarında ağaç sıraları ---
  const almondHill = { x: CED.x, z: CED.z, R: 5.0 };
  const terraceStep = 0.8;   // her set 40 m
  function almond(x, z) {
    const d = Math.hypot(x - almondHill.x, z - almondHill.z); if (d > almondHill.R) return 0;
    const g = peninsula(x, z); if (g < 0.1) return 0;
    const k = g / terraceStep; const f = k - Math.floor(k);
    const t = (Math.floor(k) + ss(0.75, 1, f)) * terraceStep;
    const w = ss(almondHill.R, almondHill.R - 0.6, d);
    return g + (t - g) * w;
  }
  // --- ORTA · GÜL: gerçek yamaçta ~30 taç yaprak, altın açıyla sarmal (gülün yaprak dizilişi); her yaprak uzun, ince bir sırt ---
  const rosePetals = []; for (let g = 0; g < 30; g++) { const a = g * 2.39996; const r = 0.6 + 3.9 * Math.sqrt((g + 0.5) / 30); rosePetals.push({ x: LAV.x + Math.cos(a) * r, z: LAV.z + Math.sin(a) * r, a, len: 0.65 + 0.5 * (g / 30) }); }
  function rose(x, z) {
    const d = Math.hypot(x - LAV.x, z - LAV.z); if (d > 5.6) return 0;
    const g = peninsula(x, z); let h = g;
    for (const p of rosePetals) {
      const dx = x - p.x; const dz = z - p.z; const u = dx * Math.cos(p.a) + dz * Math.sin(p.a); const v = -dx * Math.sin(p.a) + dz * Math.cos(p.a);
      const q = (u / p.len) ** 2 + (v / 0.24) ** 2; if (q < 1) h = Math.max(h, g + 0.5 * Math.sqrt(1 - q));
    }
    return h;
  }
  // --- ÜST · ADAÇAYI: sırtın üstünde üç loblu tepe ---
  const sageLobes = [0, 1, 2].map((k) => { const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3; return { x: CIT.x + Math.cos(a) * 1.8, z: CIT.z + Math.sin(a) * 1.8 }; });
  function sage(x, z) {
    let b = 0;
    for (const l of sageLobes) b = Math.max(b, 1.2 * Math.exp(-((Math.hypot(x - l.x, z - l.z) / 1.9) ** 4)));
    return b > 0.005 ? peninsula(x, z) + b : 0;
  }
  const plants = (x, z) => Math.max(peninsula(x, z), almond(x, z), rose(x, z), sage(x, z));

  // --- EEG: zemin (dikkat) ve tavan (meditasyon) halkaları ---
  const radiusAt = (t) => R.ringStart + Math.min(N, Math.max(0, t / win)) * R.ringStep;
  const ringIdx = (r) => { const f = (r - R.ringStart) / R.ringStep; return Math.min(N - 1, Math.max(0, f)); };
  const lerp = (arr, f) => { const i = Math.floor(f); const j = Math.min(N - 1, i + 1); const u = f - i; return arr[i] * (1 - u) + arr[j] * u; };
  // KAYIT = DAĞLAR. Kaydın içinde yürürsün: merkez başlangıç, dışa doğru zaman (3 sn = 24 cm).
  //   DİKKAT    → o anın kayalarının / dağlarının yüksekliği (puan × 14 cm; 100 → 14 m)
  //   MEDİTASYON → vadilerin açıklığı: meditasyon yükseldikçe dağlar arasındaki geçitler genişler
  //   DİKKAT DÜŞÜŞÜ (≥ 15 puan, 17 kez) → o saniyede zeminde bir YARIK açılır; zamanda (dışa doğru) ilerler ve
  //               meditasyon toparlanınca (+10 puan ya da ≥ 60) kapanır. Yarığın boyu = dağınıklığın süresi.
  // Kayaların biçimi (sırt ve tepe deseni) bir gürültü fonksiyonundan gelir (tasarım); yüksekliği ve açıklığı veriden.
  const ringBase = 0;
  const hash = (i, j) => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
  const vnoise = (x, z) => { const i = Math.floor(x); const j = Math.floor(z); const u = x - i; const v = z - j; const a = hash(i, j); const b = hash(i + 1, j); const c = hash(i, j + 1); const d = hash(i + 1, j + 1); const su = u * u * (3 - 2 * u); const sv = v * v * (3 - 2 * v); return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv; };
  const ridged = (x, z) => { let s = 0; let amp = 0.55; let f = 1; for (let o = 0; o < 4; o++) { const n = 1 - Math.abs(vnoise(x * f, z * f) * 2 - 1); s += n * n * amp; amp *= 0.5; f *= 2.03; } return s / 1.03; };
  // yarıklar: her düşüş için kapanma penceresi (meditasyon toparlanınca)
  for (const dp of drops) {
    let j = dp.i + 1; const m0 = map.M[dp.i];
    while (j < N && !(map.M[j] >= Math.min(100, m0 + R.fissClose) || map.M[j] >= R.fissCloseAbs)) j++;
    dp.closeI = Math.min(N - 1, j); dp.r0 = R.ringStart + (dp.i + 0.5) * R.ringStep; dp.r1 = R.ringStart + (dp.closeI + 0.5) * R.ringStep;
    dp.tClose = dp.closeI * win; dp.mClose = map.M[dp.closeI];
    dp.depthM = -dp.d * R.fissPerPoint;   // derinlik = düşüşün büyüklüğü: 1 puan = 10 cm (16 puan → 1,6 m · 50 puan → 5 m)
    dp.mAt = map.M[dp.i]; dp.mTarget = Math.min(R.fissCloseAbs, dp.mAt + R.fissClose); dp.aBefore = map.A[dp.i - 1]; dp.aAt = map.A[dp.i];
    dp.closes = map.M[dp.closeI] >= dp.mTarget;   // kayıt bitmeden kapanıyor mu dp.side = drops.indexOf(dp) % 2 ? 1 : -1;
  }
  // YARIK: dikkatin ≥ 15 puan düştüğü saniyede PATİKANIN ORTASINDA açılır (yürürken içine düşersin) ve rota boyunca,
  // meditasyon toparlanana kadar sürer; o saniyede taban yükselip yarık kapanır. fissK: en derin yarığın sırası.
  let fissK = -1;
  function fissure(x, z, r) {
    let cut = 0; fissK = -1;
    for (const dp of drops) {
      if (r < dp.r0 - 0.3) continue;
      const a = routeAngleAt(r);   // tam patikanın ortasında: üstünden geçen düşer
      let da = Math.atan2(z, x) - a; da = Math.atan2(Math.sin(da), Math.cos(da));
      const lat = Math.abs(da * r);
      // yarık ANLIKTIR: dikkatin düştüğü saniyede, patikada 1 m boyunca açılır; içine düşülür, ardından dışarı çıkılır.
      // (Ne zaman kapandığı hâlâ meditasyona bağlı: geri dönersen, meditasyon toparlanana kadar açık bulursun.)
      const rE = Math.min(Math.max(dp.r1, dp.r0 + 0.4), dp.r0 + R.pitLen);
      const u = (r - dp.r0) / Math.max(0.3, rE - dp.r0);
      const ramp = 0.6; const endF = 1 - ss(rE - 0.1, rE - 0.1 + ramp, r);
      if (r > rE - 0.1 + ramp + 0.3) continue;
      const w = R.fissW * (0.35 + 0.65 * Math.min(1, -dp.d / 30)) * ss(-0.05, 0.08, u) * (0.45 + 0.55 * endF) * (0.75 + 0.25 * vnoise(r * 2.3, dp.i));
      if (w <= 0.01 || lat > w) continue;
      const prof = ss(w, w * 0.55, lat);
      const c = dp.depthM * ss(-0.05, 0.08, u) * endF * prof;   // derinlik düşüşle orantılı, kapanışa doğru taban yükselir
      if (c > cut) { cut = c; fissK = drops.indexOf(dp); }
    }
    return cut;
  }
  let roughK = 1;
  function relief(x, z) {
    const r = Math.hypot(x, z); if (r > ringEnd + 3) return 0;
    const f = ringIdx(r); const A = lerp(As, f); const M = lerp(Ms, f);
    // alan bükme: tepeler koni değil, aşınmış kaya sırtları gibi
    const wx = x + 2.2 * (vnoise(x * 0.13 + 7.1, z * 0.13) - 0.5); const wz = z + 2.2 * (vnoise(x * 0.13, z * 0.13 + 3.3) - 0.5);
    const n = ridged(wx * 0.19 + 3.7, wz * 0.19 - 1.3);
    const thr = R.openBase + R.openPer * (M / 100);
    const m0 = Math.max(0, (n - thr) / 0.38); const mask = Math.min(1, m0);
    const slope = mask * mask * (3 - 2 * mask);                       // yamaçlar: dik duvar değil, dağ eteği
    const rough = 0.5 * (vnoise(x * 0.9, z * 0.9) - 0.5) + 0.25 * (vnoise(x * 2.1 + 5, z * 2.1) - 0.5) + 0.12 * (vnoise(x * 4.3, z * 4.3 + 9) - 0.5);
    const top = 1 - 0.35 * Math.max(0, n - 0.75) * 4;                // tepeler yuvarlanır, iğne gibi sivrilmez
    let h = (0.3 + A * R.floorPer) * slope * (0.72 + 0.28 * n) * top + (0.5 + 0.6 * slope) * rough * roughK;   // roughK: soyut görünümde yüzey pürüzü azalır (yalnız görsel dil)
    h *= ss(R.ringStart - 1.0, R.ringStart + 1.5, r) * ss(ringEnd + 3, ringEnd, r);   // başlangıç açık, kenarda iner
    return h;
  }
  // ROTA: kayıt saniye saniye, koku sırasıyla tek bir yol. Dikkat ortancanın üstündeyse rota tepeye tırmanır,
  // altındaysa vadiden (dağların arasından) geçer. Rotanın 1,3 m çevresi yürünür bir patika: yarıkların üstünden köprü gibi geçer.
  const medA = [...As].sort((a, b) => a - b)[Math.floor(N / 2)];
  const route = (() => {
    const ang = []; let a = Math.PI;                                  // başlangıçta batıya bakarsın
    for (let i = 0; i < N; i++) {
      const r = R.ringStart + (i + 0.5) * R.ringStep; const climb = As[i] > medA;
      let best = a; let bv = climb ? -1e9 : 1e9;
      for (let da = -0.22; da <= 0.22; da += 0.01) {
        const aa = a + da; const v = relief(Math.cos(aa) * r, Math.sin(aa) * r) - Math.abs(da) * 0.8 * (climb ? 1 : -1);
        if (climb ? v > bv : v < bv) { bv = v; best = aa; }
      }
      a = best; ang.push(a);
    }
    let sm = ang.slice(); for (let pass = 0; pass < 3; pass++) sm = sm.map((_, i) => { let s0 = 0; let c = 0; for (let k = -5; k <= 5; k++) { const j = Math.min(N - 1, Math.max(0, i + k)); const wk = 6 - Math.abs(k); s0 += sm[j] * wk; c += wk; } return s0 / c; });   // kıvrımlı, köşesiz
    const rel = sm.map((aa, i) => { const r = R.ringStart + (i + 0.5) * R.ringStep; return relief(Math.cos(aa) * r, Math.sin(aa) * r); });
    const relS = rel.map((_, i) => { let s0 = 0; let c = 0; for (let k = -4; k <= 4; k++) { const j = Math.min(N - 1, Math.max(0, i + k)); s0 += rel[j]; c++; } return Math.min(3.0, Math.max(0, s0 / c * 0.6)); });   // tırmanış yumuşak: patika en fazla 3 m yükselir
    return { ang: sm, rel: relS };
  })();
  const routeAngleAt = (r) => { const f = Math.min(N - 1, Math.max(0, (r - R.ringStart) / R.ringStep - 0.5)); const i = Math.floor(f); const u = f - i; const g = (k) => route.ang[Math.min(N - 1, Math.max(0, k))]; const p0 = g(i - 1); const p1 = g(i); const p2 = g(i + 1); const p3 = g(i + 2); const u2 = u * u; const u3 = u2 * u; return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3); };   // Catmull-Rom: yumuşak eğri
  const routeRelAt = (r) => { const f = Math.min(N - 1, Math.max(0, (r - R.ringStart) / R.ringStep - 0.5)); const i = Math.floor(f); const j = Math.min(N - 1, i + 1); const u = f - i; const v = route.rel[i] * (1 - u) + route.rel[j] * u; return v * ss(R.ringStart - 1, R.ringStart + 1.5, r); };
  function routeLateral(x, z, r) {
    if (r < 0.5) return 0;
    if (r < R.ringStart) { let da = Math.atan2(z, x) - Math.PI; da = Math.atan2(Math.sin(da), Math.cos(da)); return Math.abs(da) * r; }
    let da = Math.atan2(z, x) - routeAngleAt(r); da = Math.atan2(Math.sin(da), Math.cos(da)); return Math.abs(da * r);
  }
  function floorEEG(x, z) {
    const r = Math.hypot(x, z);
    if (r > ringEnd + 3) return 0;
    const cut = fissure(x, z, r); const base = relief(x, z);
    if (r > ringEnd + 0.5) return base - cut;
    const lat = routeLateral(x, z, r); if (lat > 3.6) return base - cut;
    const w = ss(3.6, 2.0, lat);                                     // 4 m genişliğinde düz patika, sonra yamaç
    return base * (1 - w) + routeRelAt(r) * w - cut;                 // yarık patikanın ortasını yarar
  }
  /** Rota üzerinde t saniyesindeki nokta (gerçek metre). */
  function routeXZ(t) { const r = R.ringStart + Math.min(N, Math.max(0, t / win)) * R.ringStep; const a = r < R.ringStart + 0.01 ? Math.PI : routeAngleAt(r); return { x: Math.cos(a) * r, z: Math.sin(a) * r }; }
  function ceilingAt() { return null; }   // tavan yok: meditasyon artık vadilerin açıklığı
  function bodyEdits(x, z) {
    let h = 0;
    for (const c of craters) { const d = Math.hypot(x - c.x, z - c.z); if (d < c.r) h -= c.depth * 0.5 * (1 + Math.cos((Math.PI * d) / c.r)); }
    return h;
  }
  const Hf = (x, z) => plants(x, z) + floorEEG(x, z) + bodyEdits(x, z); // akış duvarları noktadan, içinden geçilir

  function siteAt(x, z) {
    // bitkinin kendi toprağı önce: yarımada dar, adaçayına giden akışlar bademin yanından geçer
    if (Math.hypot(x - CED.x, z - CED.z) < 5.0) return 0;
    if (Math.hypot(x - LAV.x, z - LAV.z) < 5.6) return 1;
    if (Math.hypot(x - CIT.x, z - CIT.z) < 4.3) return 2;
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
            const major = Math.abs(L / 1.0 - Math.round(L / 1.0)) < 0.01;   // her 1 m (100 m rakım) parlak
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
    if (false) {
      for (let L = Math.ceil((R.ceilBase) / C) * C; L < R.ceilBase + 100 * R.ceilPer; L += C) {
        for (let i = 0; i < N - 1; i++) {
          const h1 = R.ceilBase + Ms[i] * R.ceilPer; const h2 = R.ceilBase + Ms[i + 1] * R.ceilPer;
          if ((h1 < L) === (h2 < L)) continue;
          const r = R.ringStart + (i + 0.5 + (L - h1) / (h2 - h1)) * R.ringStep;
          const k = Math.round((2 * Math.PI * r) / 0.06);
          for (let m = 0; m < k; m++) { if (rnd() > V[i]) continue; const a = ((m + rnd()) / k) * Math.PI * 2; xs.push(Math.cos(a) * r, L + ringBase, Math.sin(a) * r); kd.push(2); }
        }
      }
      for (const c of crossings) {
        const k = Math.round((2 * Math.PI * c.r) / 0.1); const y = ringBase + R.ceilBase + Ms[c.i] * R.ceilPer;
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
        const y = Hf(px, pz) + st.air[0] + (st.air[1] - st.air[0]) * Math.pow(rnd(), 1 + (1 - st.volatility) * 2);
        xs.push(px, y, pz); kd.push(9);
      }
    }
    // badem ağaç sıraları: her setin kenarında, 0,3 m arayla
    if (inBox(almondHill.x, almondHill.z) || Math.hypot(almondHill.x - cx, almondHill.z - cz) < size) {
      const q = 0.3; const lvl = (x, z) => Math.floor(peninsula(x, z) / terraceStep);
      for (let x = almondHill.x - almondHill.R; x < almondHill.x + almondHill.R; x += q) for (let z = almondHill.z - almondHill.R; z < almondHill.z + almondHill.R; z += q) {
        if (Math.hypot(x - almondHill.x, z - almondHill.z) > almondHill.R - 0.4 || !inBox(x, z)) continue;
        const l0 = lvl(x, z); if (l0 === lvl(x + q, z) && l0 === lvl(x, z + q)) continue;
        for (let t = 0; t < 6; t++) { const b2 = (t / 6) * Math.PI * 2; xs.push(x + Math.cos(b2) * 0.06, Hf(x, z) + 0.12, z + Math.sin(b2) * 0.06); kd.push(4); }
      }
    }
    // kıyı çizgisi: gerçek kıyı (yükseklik 1 m'yi geçtiği yer)
    for (let x = cx - size / 2; x < cx + size / 2; x += 0.08) for (let z = cz - size / 2; z < cz + size / 2; z += 0.08) {
      const a0 = groundM(x, z) > 1; if (a0 !== groundM(x + 0.08, z) > 1 || a0 !== groundM(x, z + 0.08) > 1) { xs.push(x, 0.02, z); kd.push(6); }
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
    R, N, D, As, Ms, H: Hf, plants, floorEEG, ceilingAt, peninsula, land, almond, rose, sage, siteAt, timeAt, radiusAt, bounds,
    jumps, drops, crossings, openDrop: (k, v) => { drops[k].open = v; },
    inChasm: (x, z) => fissure(x, z, Math.hypot(x, z)) > 0.8, relief, fissure, routeXZ, routeAngleAt, medA,
    pathness: (x, z) => { const r = Math.hypot(x, z); if (r > ringEnd + 0.5) return 0; return ss(2.3, 0.7, routeLateral(x, z, r)); },
    crackXZ: (dp, r) => { const a = routeAngleAt(r) + (0.3 * Math.sin(r * 1.3 + dp.i)) / Math.max(1, r); return { x: Math.cos(a) * r, z: Math.sin(a) * r }; },
    setRough: (k) => { roughK = k; },
    fissureAt: (x, z) => { const c = fissure(x, z, Math.hypot(x, z)); return { cut: c, k: fissK }; },
    chasmCenter: (k) => ({ x: Math.cos(drops[k].th) * drops[k].r, z: Math.sin(drops[k].th) * drops[k].r }), V, craters, flows, flowNear, addCrater, contourPoints, sites: pos, ringEnd, ringBase, almondHill, rosePetals, sageLobes,
  };
}
