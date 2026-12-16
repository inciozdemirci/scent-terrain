// obruk.js
// TORTUL OBRUK: tünel yerine basamaklı bir çukur. Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Zaman yatay değil DİKEY okunur: en üst (dış) basamak son koku (7), en dip (orta) ilk koku (1).
// Dışarıdan içeri yürüyüp basamak basamak indikçe kayıtta geriye gidersin. Baz notalar gibi:
// koku çöker, tortu birikir; bir kokuyu hatırlamak katmanları kazıp aşağı inmeye benzer.
//
// Kural kaynakları (birbirine karışmaz):
//   [ölçüm]          kokunun süresi → basamağın genişliği
//                    bir basamağın çevresi = o kokunun zamanı (girişe bakan noktadan başlar, saat yönünde)
//                    meditasyon (pencere) → basamağın iç kenarı çukura doğru taşar: o anda sahanlık genişler
//                    dikkat sıçraması (art arda iki pencere arası ≥ 15 puan) → basamağı kesen radyal FAY; genişlik = sıçrama
//                    DOLAŞIM: basamaklar arasındaki duvar geçilmez; bir alt kokuya yalnızca bir fayın açtığı RAMPADAN inilir.
//                    Bir kokuda hiç sıçrama yoksa geçit kokunun sonunda, dar bir rampa olarak açılır [tasarım kararı].
//   [araştırma]      uçuculuk → basamak duvarındaki üç bant (referans bitkiler):
//                    üst bant gözenekli kabuk (narenciye kabuğu): eski kokularda ve koku ilerledikçe gözenekler büyür
//                    orta bant ritmik kaburgalar (lavanta başağı)
//                    alt bant yoğun tortu (günlük reçinesi); tortu derinlere doğru kalınlaşır
//   [tasarım kararı] ölçüler ve eşikler (OBRUK_RULES)
// Meditasyon ve dikkat duygu olarak okunmaz; cihazın iki sinyalinin zamandaki davranışıdır.

import { volatilityAt } from './body.js';

export const OBRUK_RULES = Object.freeze({
  radius: 22,          // çukurun dış yarıçapı (m)
  rise: 0.85,          // basamak yüksekliği (m) → dip 5,1 m
  ledge: 0.45,         // meditasyonun iç kenarı taşırma oranı (alttaki basamak genişliğinin)
  ledgeMax: 2.2,       // en fazla taşma (m)
  jump: 15,            // dikkat sıçraması eşiği (puan)
  faultBase: 0.5,      // fay genişliği (m) eşikte: içinden geçilebilir bir yarık
  faultPer: 0.05,      // eşiğin üstündeki her puan için ek genişlik (m) → +35 sıçrama ≈ 1,5 m
  bands: [0.3, 0.35, 0.35], // basamak duvarı: üst gözenekli / orta kaburgalı / alt yoğun
  poreMax: 0.2,        // en büyük gözenek yarıçapı (m)
  poreCell: 0.42,      // gözenek ızgarası (m)
  ribSpacing: 0.6,     // kaburga aralığı (m, yay boyunca)
  passageMin: 0.9,     // rampanın en dar genişliği (m)
  endPassageAt: 0.97,  // sıçrama yoksa geçidin yeri (kokunun %97'si)
});

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

/**
 * @param {{A:number[], M:number[]}} map pencere değerleri
 * @param {number[]} laps koku süreleri (sn)
 * @param {number} win pencere süresi (sn)
 */
export function buildObruk(map, laps, win, rules = OBRUK_RULES) {
  const D = laps.reduce((a, b) => a + b, 0);
  const bounds = [0];
  for (const l of laps) bounds.push(bounds[bounds.length - 1] + l);
  const n = laps.length;
  const mMin = Math.min(...map.M); const mMax = Math.max(...map.M);
  // basamaklar: 0 = ilk koku (orta disk, en dip) … n-1 = son koku (dış halka, zemin seviyesi)
  const terraces = [];
  let r = 0;
  for (let s = 0; s < n; s++) {
    const w = (laps[s] / D) * rules.radius;
    terraces.push({ s, t0: bounds[s], t1: bounds[s + 1], rIn: r, rOut: r + w, width: w, y: (n - 1 - s) === 0 ? 0 : -rules.rise * (n - 1 - s) });
    r += w;
  }
  const mAt = (t) => {
    const i = clamp(Math.floor(t / win), 0, map.M.length - 1);
    return (map.M[i] - mMin) / Math.max(1e-6, mMax - mMin);
  };
  const faults = [];
  for (let i = 1; i < map.A.length; i++) {
    const d = map.A[i] - map.A[i - 1];
    if (d < rules.jump) continue;
    const t = i * win;
    const s = terraces.findIndex((q) => t < q.t1);
    if (s < 0) continue;
    const q = terraces[s];
    faults.push({ i, t, s, d, theta: ((t - q.t0) / (q.t1 - q.t0)) * TAU, width: rules.faultBase + (d - rules.jump) * rules.faultPer });
  }
  // Geçitler: her basamağın (1. koku hariç, onun altında basamak yok) duvarında en az bir rampa
  const passages = [];
  for (let s = 1; s < n; s++) {
    const fs = faults.filter((f) => f.s === s);
    if (fs.length) for (const f of fs) passages.push({ s, theta: f.theta, width: Math.max(f.width, rules.passageMin), kind: 'fault', fault: f });
    else passages.push({ s, theta: TAU * rules.endPassageAt, width: rules.passageMin, kind: 'end' });
  }
  return { rules, D, n, terraces, faults, passages, mAt, bounds };
}

/** Açı (0 = girişe bakan nokta, saat yönünde) → o basamaktaki kesirli zaman. */
export const fracOfTheta = (theta) => (((theta % TAU) + TAU) % TAU) / TAU;

/** s basamağının iç kenarının θ açısındaki yarıçapı: meditasyon yüksekken kenar çukura taşar. */
export function edgeR(ob, s, theta) {
  const q = ob.terraces[s];
  if (s === 0) return 0;
  const t = q.t0 + fracOfTheta(theta) * (q.t1 - q.t0);
  const below = ob.terraces[s - 1].width;
  return q.rIn - Math.min(ob.rules.ledgeMax, below * ob.rules.ledge) * ob.mAt(t);
}

/** (r, θ) noktası hangi basamakta? Dışarıdaysa -1. */
export function terraceAt(ob, r, theta) {
  if (r > ob.rules.radius) return -1;
  for (let s = ob.n - 1; s > 0; s--) if (r >= edgeR(ob, s, theta)) return s;
  return 0;
}

const angDist = (a, b) => { let d = Math.abs((((a - b) % TAU) + TAU) % TAU); return Math.min(d, TAU - d); };

/** s basamağının orta çizgisi (yolun geçtiği yer) θ açısında. */
export function midR(ob, s, th) {
  if (s === 0) return 0.5 * edgeR(ob, 1, th);
  const outer = s === ob.n - 1 ? ob.rules.radius : edgeR(ob, s + 1, th);
  return (edgeR(ob, s, th) + outer) / 2;
}

/** s basamağının duvarını θ açısında kesen bir geçit var mı? */
export function passageAt(ob, s, theta, r) {
  for (const p of ob.passages) if (p.s === s && angDist(theta, p.theta) * Math.max(0.5, r) < p.width / 2) return p;
  return null;
}

/** (r, θ) bir rampanın üstünde mi? Rampa üst basamağın orta çizgisinden (y_s) alttakinin orta çizgisine (y_s-1) doğrusal iner. */
export function rampAt(ob, r, theta) {
  for (const p of ob.passages) {
    const r0 = midR(ob, p.s - 1, theta); const r1 = midR(ob, p.s, theta);
    if (r < r0 || r > r1) continue;
    if (angDist(theta, p.theta) * Math.max(0.5, r) >= p.width / 2) continue;
    const k = (r - r0) / (r1 - r0);
    return { p, y: ob.terraces[p.s - 1].y + k * (ob.terraces[p.s].y - ob.terraces[p.s - 1].y) };
  }
  return null;
}

/** Zemin yüksekliği (m): rampada eğimli, çukurun dışında 0. */
export function floorAt(ob, r, theta) {
  const rp = rampAt(ob, r, theta);
  if (rp) return rp.y;
  const s = terraceAt(ob, r, theta);
  return s < 0 ? 0 : ob.terraces[s].y;
}

/** Bulunulan seviye: çukurun dışı = en üst basamakla aynı seviye. */
export const levelAt = (ob, r, theta) => { const s = terraceAt(ob, r, theta); return s < 0 ? ob.n - 1 : s; };

/** Bir adım atılabilir mi? Aynı seviyede serbest; bir seviye aşağı/yukarı yalnızca o duvarın rampasından. */
export function canStep(ob, r0, t0, r1, t1) {
  const l0 = levelAt(ob, r0, t0); const l1 = levelAt(ob, r1, t1);
  if (l0 === l1) return true;
  if (Math.abs(l0 - l1) > 1) return false;
  const upper = Math.max(l0, l1);
  const a = rampAt(ob, r0, t0); const b = rampAt(ob, r1, t1);
  return !!((a && a.p.s === upper) || (b && b.p.s === upper));
}

/** (r, θ) noktasının kayıttaki zamanı. */
export function timeAt(ob, r, theta) {
  const s = terraceAt(ob, r, theta);
  if (s < 0) return null;
  const q = ob.terraces[s];
  return q.t0 + fracOfTheta(theta) * (q.t1 - q.t0);
}

/** Kaydın t saniyesinin çukurdaki yeri: basamağın orta çizgisi, o anın açısı. */
export function placeOfTime(ob, t) {
  const tt = clamp(t, 0, ob.D - 1e-6);
  const s = Math.max(0, ob.terraces.findIndex((q) => tt < q.t1));
  const q = ob.terraces[s];
  const theta = ((tt - q.t0) / (q.t1 - q.t0)) * TAU;
  const r = s === 0 ? q.rOut * 0.55 : (edgeR(ob, s, theta) + q.rOut) / 2;
  return { s, theta, r, y: q.y };
}

/** θ açısında, s basamağının içinden bir fay geçiyor mu? (yay uzunluğu cinsinden yarı genişlik) */
export function faultAt(ob, s, theta, r) {
  for (const f of ob.faults) {
    if (f.s !== s) continue;
    let d = Math.abs(theta - f.theta);
    d = Math.min(d, TAU - d);
    if (d * Math.max(0.5, r) < f.width / 2) return f;
  }
  return null;
}

/** Basamak duvarının gözenek yarıçapı: eski kokularda ve koku ilerledikçe baş notalar uçmuş → daha açık. */
export function porePct(ob, s, theta) {
  const frac = fracOfTheta(theta);
  const recent = (s + 1) / ob.n;              // son koku 1, ilk koku ~0.14
  const top = volatilityAt(frac).top * recent;
  return clamp(1 - top, 0, 1) ** 0.8;
}

/** Tortu kalınlığı (m): derinlere (eski kokulara) ve kokunun sonuna doğru artar. */
export function sedimentAt(ob, s, theta) {
  const frac = fracOfTheta(theta);
  const age = 1 - s / (ob.n - 1);
  return 0.05 + 0.25 * clamp(volatilityAt(frac).base, 0, 1) + 0.4 * age;
}

/**
 * YOL: ziyaretçinin yürüdüğü tek rota, her zaman bir basamağın ortasında.
 * Girişten kenardaki basamağa (7. koku) gelir, basamak boyunca zamanda ileri (saat yönünde) yürür,
 * ilk geçide (fayın rampası) gelince bir alt basamağa iner; bu sarmal dipteki 1. kokunun merkezinde biter.
 * Dönüş: (r, θ, y, s) noktaları (0,25 m arayla) ve her noktanın yol üzerindeki mesafesi (m).
 */
export function buildRoute(ob, { entry = 8, step = 0.25 } = {}) {
  const pts = [];
  const push = (r, th, s) => pts.push({ r, th, s, y: floorAt(ob, r, th) });
  const mid = (s, th) => midR(ob, s, th);
  const line = (r0, r1, th, s) => { const k = Math.max(1, Math.ceil(Math.abs(r1 - r0) / step)); for (let i = 0; i <= k; i++) push(r0 + ((r1 - r0) * i) / k, th, s); };
  const arc = (s, th0, th1) => {
    const len = Math.abs(th1 - th0) * Math.max(0.5, mid(s, th0));
    const k = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i <= k; i++) { const th = th0 + ((th1 - th0) * i) / k; push(mid(s, th), th, s); }
  };
  // giriş: dışarıdan kenardaki basamağın ortasına
  let th = 0;
  line(ob.rules.radius + entry, mid(ob.n - 1, 0), 0, -1);
  for (let s = ob.n - 1; s >= 1; s--) {
    // bu basamağın geçitlerinden, ileride (saat yönünde) ilk gelen
    let best = null; let bestD = Infinity;
    for (const p of ob.passages) {
      if (p.s !== s) continue;
      const d = (((p.theta - th) % TAU) + TAU) % TAU;
      const dd = d < 0.05 ? d + TAU : d;
      if (dd < bestD) { bestD = dd; best = p; }
    }
    arc(s, th, th + bestD);
    th += bestD;
    line(mid(s, th), mid(s - 1, th), th, s); // rampadan in
  }
  // dip: 1. kokunun diskinde yarım tur, sonra merkeze
  arc(0, th, th + Math.PI);
  th += Math.PI;
  line(mid(0, th), 0.01, th, 0);
  // mesafeler
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      const a = pts[i - 1]; const b = pts[i];
      const ax = Math.sin(a.th) * a.r; const az = Math.cos(a.th) * a.r;
      const bx = Math.sin(b.th) * b.r; const bz = Math.cos(b.th) * b.r;
      acc += Math.hypot(bx - ax, bz - az, b.y - a.y);
    }
    pts[i].u = acc;
  }
  return { pts, length: acc };
}

/** Yol üzerinde u metredeki nokta (doğrusal ara değer) ve ilerleme yönü (x, z; çukur merkezine göre). */
export function routeAt(route, u) {
  const P = route.pts;
  const uu = clamp(u, 0, route.length);
  let lo = 0; let hi = P.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].u <= uu) lo = m; else hi = m; }
  const a = P[lo]; const b = P[hi];
  const k = b.u > a.u ? (uu - a.u) / (b.u - a.u) : 0;
  const ax = Math.sin(a.th) * a.r; const az = Math.cos(a.th) * a.r;
  const bx = Math.sin(b.th) * b.r; const bz = Math.cos(b.th) * b.r;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, y: a.y + (b.y - a.y) * k, s: k < 0.5 ? a.s : b.s, dx: (bx - ax) / len, dz: (bz - az) / len, u: uu };
}

/** Bir noktaya (x, z; çukur merkezine göre) en yakın yol mesafesi. */
export function nearestRouteU(route, x, z) {
  let best = 0; let bd = Infinity;
  for (const p of route.pts) {
    const d = (Math.sin(p.th) * p.r - x) ** 2 + (Math.cos(p.th) * p.r - z) ** 2;
    if (d < bd) { bd = d; best = p.u; }
  }
  return best;
}
