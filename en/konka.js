// konka.js
// KONKA: tek tünel yerine dallanan, katmanlı kanallar. Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Neden tünel? Burun boşluğu bir tünel, ama tek bir boru değil: konka denen kıvrımlar havayı
// üst üste kanallara ayırır. Bu dosya o fikri bir FORM KURALINA çevirir.
//
// Kural kaynakları (birbirine karışmaz):
//   [ölçüm]          EEG → yolun TOPOLOJİSİ
//                    bir kokuda dikkat ≥ 15 puan artarsa kanal ikiye, ≥ 25 artarsa üçe ayrılır (çatallanma)
//                    bir kokuda meditasyon ≥ 10 puan artarsa kokunun sonunda kanallar tek bir odada birleşir
//                    (artış = kokunun ilk ve son 3 penceresinin ortalama farkı, body.js → segmentChange)
//   [araştırma]      uçuculuk (body.js → volatilityAt) → kesitteki ÜÇ KATMAN
//                    üst: narenciye kabuğu gibi ince kabuk; koku bölümü ilerledikçe gözenekleri büyür, delikli ağa döner
//                    orta: lavanta başağı gibi halka halka membranlar; bölümün ortasında en dolu
//                    alt: günlük reçinesi gibi tortu; bölüm ilerledikçe ve kayıt boyunca birikir
//   [tasarım kararı] eşikler, ölçüler (aşağıdaki KONKA_RULES)
//
// Meditasyon ve dikkat duygu olarak okunmaz: yalnızca cihazın iki sinyalinin zamandaki davranışıdır.

import { segmentChange, volatilityAt } from './body.js';

export const KONKA_RULES = Object.freeze({
  splitTwo: 15,          // dikkat artışı ≥ 15 → 2 kanal
  splitThree: 25,        // dikkat artışı ≥ 25 → 3 kanal
  chamberRise: 10,       // meditasyon artışı ≥ 10 → birleşme odası
  laneOffset: 2.8,       // kanal eksenleri arası (m)
  laneHalfWidth: 1.0,    // bir kanalın yarı genişliği (m) → 2 m
  chamberExtra: 2.4,     // odada yarı genişliğe eklenen (m) → ~6,8 m
  chamberHeight: 0.45,   // odada yükseklik çarpanı artışı
  openPart: 0.25,        // çatal kokunun ilk %25'inde açılır
  chamberFrom: 0.55,     // oda kokunun %55'inde toplanmaya başlar
  chamberTo: 0.88,       // %88'inde tamamen tek oda
  chamberFade: 0.15,     // sonraki kokunun ilk %15'inde oda kapanır
  baseTop: 0.9,          // alt katman (tortu bölgesi) üst sınırı (m)
  middleTop: 2.3,        // orta katman (membran halkaları) üst sınırı (m)
  shellTop: 3.3,         // üst katman (kabuk) tepe noktası (m)
  ringSpacing: 1.4,      // membran halkaları arası (m)
  poreCell: 0.55,        // kabuk gözenek ızgarası (m)
  poreMax: 0.27,         // en büyük gözenek yarıçapı (m)
});

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Her koku için kanal sayısı ve oda kararı.
 * @param {{A:number[], M:number[]}} map pencere değerleri (ham attention / meditation)
 * @param {Array<[number, number]>} ranges koku başlangıç-bitiş saniyeleri
 * @param {number} win pencere süresi (sn)
 */
export function buildTopology(map, ranges, win, rules = KONKA_RULES) {
  return ranges.map(([t0, t1], index) => {
    const i0 = t0 / win;
    const i1 = Math.max(i0, t1 / win - 1); // main.js → recorded ile aynı pencereler
    const a = segmentChange(map.A, i0, i1);
    const m = segmentChange(map.M, i0, i1);
    const dA = a ? a.delta : 0;
    const dM = m ? m.delta : 0;
    const n = dA >= rules.splitThree ? 3 : dA >= rules.splitTwo ? 2 : 1;
    return { index, t0, t1, dA, dM, n, chamber: dM >= rules.chamberRise };
  });
}

/**
 * Kaydın t saniyesindeki kesit: hangi kanallar var, nerede, ne genişlikte; oda ne kadar toplandı.
 * x = kanal ekseninin yana kayması (m), w = yarı genişlik (m), hs = yükseklik çarpanı.
 */
export function sectionAt(t, topo, rules = KONKA_RULES) {
  let s = topo.findIndex((g) => t < g.t1);
  if (s < 0) s = topo.length - 1;
  const g = topo[s];
  const prev = s > 0 ? topo[s - 1] : null;
  const f = clamp((t - g.t0) / Math.max(1e-6, g.t1 - g.t0), 0, 1);
  const spreadOf = (seg) => (seg && seg.n > 1 ? 1 : 0);
  const endSpread = (seg) => (seg && !seg.chamber ? spreadOf(seg) : 0);
  const midOf = (seg) => (seg && seg.n === 2 && !seg.chamber ? 0 : 1);
  const o = smooth(0, rules.openPart, f);
  let spread = lerp(endSpread(prev), spreadOf(g), o);
  let midW = lerp(prev ? midOf(prev) : 1, g.n === 2 ? 0 : 1, o);
  let c = 0;
  if (g.chamber) {
    const k = smooth(rules.chamberFrom, rules.chamberTo, f);
    spread *= 1 - k;
    c = k;
  }
  if (prev && prev.chamber) c = Math.max(c, 1 - smooth(0, rules.chamberFade, f));
  midW = Math.max(midW, c, spread < 0.02 ? 1 : 0);
  const outerW = smooth(0.02, 0.2, spread);
  const w = rules.laneHalfWidth + rules.chamberExtra * c;
  const hs = 1 + rules.chamberHeight * c;
  const lanes = [-1, 0, 1]
    .map((slot) => ({ slot, x: slot * rules.laneOffset * spread, w, weight: slot === 0 ? midW : outerW }))
    .filter((l) => l.weight > 0.01);
  return { seg: s, f, spread, chamber: c, hs, w, lanes, n: g.n, vol: volatilityAt(f) };
}

/** Kabuk gözenek yarıçapı: baş notalar uçtukça büyür (narenciye kabuğundaki yağ bezleri gibi). */
export const poreRadius = (top, rules = KONKA_RULES) => rules.poreMax * Math.pow(clamp(1 - top, 0, 1), 0.8);

/** Membran doluluğu: orta notaların ağırlığı (lavanta). 0.25–1 */
export const membraneFill = (middle) => 0.25 + 0.75 * clamp(middle, 0, 1);

/** Tortu kalınlığı (m): bölüm içinde baz notalar + kayıt boyunca birikim (günlük reçinesi). */
export const sedimentDepth = (base, tNorm) => 0.06 + 0.45 * clamp(base, 0, 1) + 0.35 * clamp(tNorm, 0, 1);

/** Yara noktaları: kanalın çatallandığı ve odada birleştiği anlar (reçine damlaları burada birikir). */
export function woundTimes(topo, rules = KONKA_RULES) {
  const out = [];
  for (const g of topo) {
    const len = g.t1 - g.t0;
    if (g.n > 1) out.push({ t: g.t0 + rules.openPart * 0.5 * len, kind: 'split' });
    if (g.chamber) out.push({ t: g.t0 + ((rules.chamberFrom + rules.chamberTo) / 2) * len, kind: 'merge' });
  }
  return out;
}

/** Bir noktanın, kendisi dışındaki bir kanalın içinde kalıp kalmadığı (birleşen yüzeyler birbirini keser). */
export function insideOtherLane(x, lanes, self, margin = 0.94) {
  for (const l of lanes) {
    if (l === self) continue;
    if (Math.abs(x - l.x) < l.w * margin) return true;
  }
  return false;
}
