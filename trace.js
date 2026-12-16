// trace.js
// İZ: önceden kurulmuş bir mekân yok. Mekânı ziyaretçinin bedeni, kaydı taşıyarak üretir.
// Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Neden tünel değil? Tünelde (ve çukurda, katmanlarda) form önceden verilir, beden yalnızca içinden geçer.
// Burada aynı EEG kaydı her ziyaretçide başka bir mekân üretir: düz yürüyen bir koridor, dönen bir oda,
// kendi yolunu kesen biri birleşen hacimler, çömelen biri yığılmış bir zemin bırakır.
//
// Kural kaynakları (birbirine karışmaz):
//   [beden]          yürümek kaydı ilerletir: 1 m = 3 sn. Yürüdüğün çizgi mekânın omurgası olur
//                    dönmek omurgayı büker · kendi yolunu kesmek eski duvarları açar, iki hacim birleşir
//                    çömelmek baz notaları bastırır: zemin tortusu kalınlaşır ve yığılır
//                    yelpazelemek önündeki yüzeyi yüzüne doğru çeker ve katlar (kalıcı)
//   [ölçüm]          meditasyon (3 sn pencere) → duvarın GEÇİRGENLİĞİ (genişlik değil): yüksekken duvar seyrekleşir
//                    dikkat sıçraması (art arda iki pencere arası ≥ 15 puan) → duvar ikiye ayrılır,
//                    birkaç metre boyunca iki yüzey olarak sürer, sonra yeniden birleşir
//   [araştırma]      uçuculuk (body.js → volatilityAt) → hacimlerin ilişkisi ve kalıcılığı:
//                    baş notalar baş hizasının üstünde geçirgen bir örtü bırakır; yükselir ve ~25 sn'de dağılır
//                    orta notalar beden hizasında duvarlar bırakır; ~90 sn'de yarı yarıya seyrelir
//                    baz notalar ayak hizasında tortu bırakır; kalıcıdır ve üst üste birikir
//                    referans bitkiler → her katmanın malzemesi (strata.js → PLANTS):
//                    örtü narenciye kabuğu (limonen, tek halka → yuvarlak gözenek, 136 g/mol, güneybatı)
//                    duvar lavanta (linalol, açık zincir → dikey kaburga 0,6 m arayla, 154 g/mol, batı)
//                    tortu Toros sediri (himakalen, iki kenetli halka → ikiz plaka, kat kat; 204 g/mol, güney)
//                    molekül ağırlığı → yoğunluk · coğrafya → dokunun yönü
//   [tasarım kararı] ölçüler ve eşikler (TRACE_RULES)
// Meditasyon ve dikkat duygu olarak okunmaz; cihazın iki sinyalinin zamandaki davranışıdır.

import { volatilityAt } from './body.js';
import { PLANTS, bearingDir } from './strata.js';
import { LAPS } from './eeg-data.js';

export const TRACE_RULES = Object.freeze({
  secondsPerMeter: 2,   // yürüyüş → kayıt zamanı (1 m = 2 sn)
  step: 0.25,           // bir kesit bırakma aralığı (m)
  wallD: 1.3,           // duvarın yoldan uzaklığı (m)
  wallH: [0.15, 2.3],   // duvarın alt ve üst ucu (m)
  ribEvery: 0.6,        // lavanta kaburga aralığı (m)
  jump: 15,             // dikkat sıçraması eşiği (puan)
  splitLen: 6,          // ayrılmanın sürdüğü yol (m)
  splitBase: 0.35,      // ayrılma aralığı eşikte (m)
  splitPer: 0.025,      // eşiğin üstündeki her puan için (m)
  maxPermeable: 0.75,   // meditasyon en yüksekken duvardan eksilen nokta oranı
  canopyY: 2.45,        // örtünün yüksekliği (m)
  canopyW: 1.7,         // örtünün yarı genişliği (m)
  canopyLife: 25,       // baş notaların dağılma süresi (sn)
  canopyRise: 0.05,     // örtünün yükselme hızı (m/sn)
  wallHalfLife: 90,     // orta notaların seyrelme süresi (sn)
  sedW: 1.2,            // tortunun yarı genişliği (m)
  sedCell: 0.25,        // tortu yığılma hücresi (m)
  sedGrow: 0.012,       // her geçişte yığılma (m)
  sedMax: 0.6,          // en yüksek yığın (m)
  openR: 1.15,          // yeni yolun eski duvarı açtığı yarıçap (m)
  foldReach: 1.4,       // yelpazenin yüzeye uzandığı mesafe (m)
});

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** Her nota sınıfının malzemesi (araştırma kuralı, ölçüm değil). */
export const NOTE_PLANT = Object.freeze({ top: 'narenciye', middle: 'lavanta', base: 'sedir' });
export const densityOf = (note) => PLANTS[NOTE_PLANT[note]].mw / 136;

/**
 * @param {{A:number[], M:number[]}} map pencere değerleri
 * @param {number[]} laps koku süreleri (sn) · @param {number} win pencere (sn)
 */
export function createTrace(map, laps, win, rules = TRACE_RULES) {
  const bounds = [0];
  for (const l of laps) bounds.push(bounds[bounds.length - 1] + l);
  const D = bounds[laps.length];
  const mMin = Math.min(...map.M); const mMax = Math.max(...map.M);
  const jumps = [];
  for (let i = 1; i < map.A.length; i++) {
    const d = map.A[i] - map.A[i - 1];
    if (d >= rules.jump) jumps.push({ t: i * win, d, gap: rules.splitBase + (d - rules.jump) * rules.splitPer });
  }
  return {
    rules, D, bounds, jumps, win,
    t: 0, dist: 0, last: null, side: 0,
    sed: new Map(),            // tortu yığını: hücre → yükseklik
    mNorm: (t) => {
      const i = clamp(Math.floor(t / win), 0, map.M.length - 1);
      return (map.M[i] - mMin) / Math.max(1e-6, mMax - mMin);
    },
  };
}

/** Kaydın t anındaki koku ve o kokudaki ilerleme (0…1). */
export function segOf(tr, t) {
  let s = 0;
  while (s < tr.bounds.length - 2 && t >= tr.bounds[s + 1]) s++;
  return { s, f: (t - tr.bounds[s]) / (tr.bounds[s + 1] - tr.bounds[s]) };
}

/** Dikkat sıçramasından sonraki ayrılma: 0 (tek yüzey) … 1 (en açık), ve iki yüzey arası aralık. */
export function splitAt(tr, t) {
  const L = tr.rules.splitLen * tr.rules.secondsPerMeter; // sn
  for (const j of tr.jumps) {
    const u = (t - j.t) / L;
    if (u >= 0 && u <= 1) return { k: Math.sin(Math.PI * u), gap: j.gap, jump: j };
  }
  return { k: 0, gap: 0, jump: null };
}

/**
 * Bedenin yeni konumu. Yürünen her `step` metre için bir kesit üretir ve kaydı ilerletir.
 * Döndürür: [{x, z, dx, dz, t, dist}] (kayıt bittiyse boş).
 */
export function advance(tr, x, z) {
  const R = tr.rules;
  if (!tr.last) { tr.last = { x, z, dx: 0, dz: -1 }; return []; }
  const out = [];
  let ax = tr.last.x; let az = tr.last.z;
  let d = Math.hypot(x - ax, z - az);
  if (d > 4) { tr.last = { x, z, dx: tr.last.dx, dz: tr.last.dz }; return []; } // ışınlanma: iz bırakmaz
  while (d >= R.step && tr.t < tr.D) {
    const dx = (x - ax) / d; const dz = (z - az) / d;
    ax += dx * R.step; az += dz * R.step;
    tr.dist += R.step;
    tr.t = Math.min(tr.D, tr.t + R.step * R.secondsPerMeter);
    out.push({ x: ax, z: az, dx, dz, t: tr.t, dist: tr.dist });
    tr.last = { x: ax, z: az, dx, dz };
    d = Math.hypot(x - ax, z - az);
  }
  if (tr.t >= tr.D) tr.last = { x, z, dx: tr.last.dx, dz: tr.last.dz };
  return out;
}

/** Tortu hücresi: yığılır (çömelince daha çok). Yeni üst yüksekliği döndürür. */
export function pileUp(tr, x, z, amount) {
  const c = tr.rules.sedCell;
  const key = `${Math.floor(x / c)},${Math.floor(z / c)}`;
  const h = Math.min(tr.rules.sedMax, (tr.sed.get(key) || 0) + amount);
  tr.sed.set(key, h);
  return h;
}
export function pileAt(tr, x, z) {
  const c = tr.rules.sedCell;
  return tr.sed.get(`${Math.floor(x / c)},${Math.floor(z / c)}`) || 0;
}

/**
 * Bir kesit: o anın kaydı + bedenin durumu + bitki kuralları → üç katmanın noktaları.
 * Nokta: [x, y, z, parlaklık]. body: { crouch 0…1 }.
 */
export function sectionPoints(tr, st, body, rnd) {
  const R = tr.rules;
  const crouch = clamp(body.crouch || 0, 0, 1);
  const { f } = segOf(tr, st.t);
  const vol = volatilityAt(f);
  const m = tr.mNorm(st.t);
  const sp = splitAt(tr, st.t);
  const nx = -st.dz; const nz = st.dx; // yolun soluna dik
  const out = { base: [], middle: [], top: [] };

  // ORTA NOTALAR · duvar (lavanta): dikey kaburgalar; meditasyon geçirgenliği belirler; dikkat sıçraması ikiye ayırır
  const keep = 1 - R.maxPermeable * m;
  const onRib = (st.dist % R.ribEvery) < R.step - 1e-9;
  const nWall = Math.round((onRib ? 60 : 20) * (0.35 + 0.65 * vol.middle) * densityOf('middle'));
  for (const side of [-1, 1]) {
    const offs = sp.k > 0.02 ? [R.wallD - (sp.gap * sp.k) / 2, R.wallD + (sp.gap * sp.k) / 2] : [R.wallD];
    for (const off of offs) {
      for (let i = 0; i < nWall; i++) {
        if (rnd() > keep) continue;
        const y = R.wallH[0] + rnd() * (R.wallH[1] - R.wallH[0]) * (1 - 0.35 * crouch);
        const a = (rnd() - 0.5) * R.step;
        const lean = 0.08 * (y - R.wallH[0]); // hafifçe içe eğilir
        const o = side * (off - lean * crouch);
        out.middle.push([st.x + nx * o + st.dx * a, y, st.z + nz * o + st.dz * a, onRib ? 0.85 : 0.45]);
      }
    }
  }

  // BAZ NOTALAR · tortu (Toros sediri): kat kat ikiz plakalar; yığılır, çömelince bastırılır ve kalınlaşır
  const cedar = bearingDir(PLANTS.sedir.bearing);
  const nSed = Math.round(22 * (0.25 + 0.75 * vol.base) * (1 + 1.5 * crouch) * densityOf('base'));
  for (let i = 0; i < nSed; i++) {
    const l = (rnd() * 2 - 1) * R.sedW; const a = (rnd() - 0.5) * R.step;
    const x = st.x + nx * l + st.dx * a; const z = st.z + nz * l + st.dz * a;
    const u = x * cedar.x + z * cedar.z; const v = -x * cedar.z + z * cedar.x;
    const lu = ((u / 1.4) % 1 + 1) % 1; const lv = ((v / 0.9) % 1 + 1) % 1;
    if (lu < 0.06 || lv < 0.08 || Math.abs(lu - 0.5) < 0.03) continue; // plaka araları ve ikizin ortası
    const h = pileUp(tr, x, z, R.sedGrow * (0.4 + 1.6 * crouch) / Math.max(1, nSed / 6));
    const k = Math.floor(rnd() * 3);
    out.base.push([x, Math.max(0.005, h - 0.04 * k), z, 0.6 - 0.12 * k]);
  }

  // BAŞ NOTALAR · örtü (narenciye kabuğu): baş hizasının üstünde gözenekli, geçirgen yüzey; yükselir ve dağılır
  const citrus = bearingDir(PLANTS.narenciye.bearing);
  const nTop = Math.round(40 * (0.15 + 0.85 * vol.top) * densityOf('top'));
  for (let i = 0; i < nTop; i++) {
    const l = (rnd() * 2 - 1) * R.canopyW; const a = (rnd() - 0.5) * R.step;
    const x = st.x + nx * l + st.dx * a; const z = st.z + nz * l + st.dz * a;
    const u = x * citrus.x + z * citrus.z; const v = -x * citrus.z + z * citrus.x;
    const cu = 0.55; const cv = 0.42;
    const iu = Math.floor(u / cu); const iv = Math.floor(v / cv);
    const dd = Math.hypot((u - (iu + 0.5) * cu) / 1.25, v - (iv + 0.5) * cv);
    const rr = 0.13 + 0.05 * hash(iu * 31 + iv);
    if (dd < rr) continue;
    const y = R.canopyY - 0.25 * crouch - 0.3 * (l / R.canopyW) ** 2; // kenarlara doğru sarkar
    out.top.push([x, y, z, dd < rr + 0.035 ? 0.95 : 0.5]);
  }
  return out;
}

/** Zaman içinde katmanların kalıcılığı: 1 = taze. Uçuculuk kuralı. */
export function fadeOf(note, age, rules = TRACE_RULES) {
  if (note === 'top') return Math.max(0, 1 - age / rules.canopyLife);
  if (note === 'middle') return 0.4 + 0.6 * Math.pow(0.5, age / rules.wallHalfLife);
  return 1;
}
export const riseOf = (note, age, rules = TRACE_RULES) => (note === 'top' ? rules.canopyRise * age : 0);

/** Yeni yol eski bir duvarın içinden geçiyorsa duvar açılır: iki hacim birleşir. */
export function opensWall(px, pz, x, z, rules = TRACE_RULES) {
  return Math.hypot(px - x, pz - z) < rules.openR;
}

/**
 * Yelpaze katlaması: burnun önündeki bir noktayı yüze doğru çeker (kalıcı).
 * d: noktadan buruna vektör ve uzaklık, level 0…1, dt sn. Döndürür: kaydırma oranı (0…0,5).
 */
export function foldPull(dist, level, dt, rules = TRACE_RULES) {
  if (dist >= rules.foldReach || level <= 0) return 0;
  return Math.min(0.5, dt * level * 1.6 * (1 - dist / rules.foldReach));
}

/**
 * KAYDIN YERLEŞİMİ (rozet): her koku ortak bir merkezden çıkıp merkeze dönen bir yaprak çizer.
 * Yaprağın uzunluğu kokunun süresi (1 m = 3 sn): 60 sn'lik ilk koku 20 m, 32 sn'lik son koku ~11 m.
 * Yedi koku 360°'ye eşit açılarla dizilir. Bütün yapraklar merkezden geçtiği için merkezde duvarlar açılır,
 * ortak bir hol oluşur; komşu yapraklar birbirini keser, duvarlar parçalanır ve yeniden birleşir.
 * [ölçüm: süre, sıra] [tasarım kararı: rozet, açılar, yaprak oranı]
 */
const PETAL_B = 0.5;  // yaprağın eni / boyu
const petalUnit = (u) => ({ r: Math.sin(Math.PI * u), w: PETAL_B * Math.sin(2 * Math.PI * u) });
function petalUnitLength() {
  let L = 0; let p = petalUnit(0);
  for (let i = 1; i <= 400; i++) { const q = petalUnit(i / 400); L += Math.hypot(q.r - p.r, q.w - p.w); p = q; }
  return L;
}
let wanderTable = null;
export function wanderAt(t, rules = TRACE_RULES) {
  if (!wanderTable) {
    const L1 = petalUnitLength();
    const pts = []; let L = 0; let prev = { x: 0, z: 0 };
    LAPS.forEach((lap, k) => {
      const A = lap / rules.secondsPerMeter / L1;
      const phi = (k / LAPS.length) * Math.PI * 2;
      const ax = Math.sin(phi); const az = -Math.cos(phi);   // yaprağın ekseni
      for (let i = 1; i <= 600; i++) {
        const q = petalUnit(i / 600);
        const p = { x: (ax * q.r - az * q.w) * A, z: (az * q.r + ax * q.w) * A };
        L += Math.hypot(p.x - prev.x, p.z - prev.z);
        pts.push({ ...p, L }); prev = p;
      }
    });
    pts.unshift({ x: 0, z: 0, L: 0 });
    wanderTable = { pts, L };
  }
  const { pts, L } = wanderTable;
  const want = Math.min(L, Math.max(0, t / rules.secondsPerMeter));
  let lo = 0; let hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].L < want) lo = mid; else hi = mid; }
  const a = pts[lo]; const b = pts[hi]; const k = (want - a.L) / Math.max(1e-9, b.L - a.L);
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, length: L };
}

/** Hayalet yolda (x, z) noktasına en yakın an (sn). Kayıt mekâna yayılmış olduğu için yer = an. */
let nearTable = null;
export function timeNear(x, z, D = 284.03, rules = TRACE_RULES) {
  if (!nearTable || nearTable.D !== D) {
    const pts = []; for (let t = 0; t <= D; t += 0.5) { const w = wanderAt(t, rules); pts.push({ t, x: w.x, z: w.z }); }
    nearTable = { D, pts };
  }
  let best = 0; let bd = Infinity;
  for (const p of nearTable.pts) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p.t; } }
  return { t: best, dist: Math.sqrt(bd) };
}

/** Yürümek: bedenin geçtiği yerde duvar perde gibi yana itilir (kalıcı geçit). Döndürür: yana itme miktarı (m). */
export function partPush(d, rules = TRACE_RULES) {
  const R0 = 0.5;
  return d < R0 ? (R0 - d) * 0.9 : 0;
}
