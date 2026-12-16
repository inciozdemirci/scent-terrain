// plume.js
// KOKU BULUTU: kayıt bittiği anda havanın fotoğrafı. Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Neden bulut? Havadaki koku düzgün bir akış değildir: rüzgâr kokuyu taşır ve temiz havayla karıştırır; yoğun bölgeler
// kaynaktan uzaklaştıkça küçük parçalara bölünür, yoğunluk iplikçikli ve kesintilidir (koku bulutu / plume araştırmaları,
// pafta kaynakları). Bu yüzden yüzeyler parçalanır ve yeniden birleşir.
//
// [ölçüm]   7 kokunun sırası ve süresi · dikkat ve meditasyon (3 sn pencere)
// [araştırma] uçuculuk (buharlaşma sırası, buhar basıncı), molekül ağırlığı, doğal yayılışa uzaklık, morfoloji
// [model]   bir koku boyunca baş / orta / baz notaların payı (body.js → volatilityAt)
// [tasarım] sürüklenme hızı, yönler, ölçekler, eşikler (PLUME_RULES)
//
// YERLEŞİM   tek kaynak (merkez). Her an, salındığı andaki rüzgârın yönünde sürüklenir; rüzgâr kayıt boyunca yavaşça döner.
//            Merkezden uzaklık = o anın "yaşı" × sürüklenme hızı: ilk koku en dışta, son koku kaynağa en yakın.
//            Sonuç kaynağın çevresine sarılan kesintisiz bir şerit; dış turlar genişleyip iç turlarla örtüşür. [tasarım: hız, dönüş]
//            Bulutun eni yaşla √zaman oranında büyür (difüzyon). [araştırma → kural]
// EEG        iki ölçülmüş eğri bulutun alt ve üst sınırını verir (değer → yükseklik, yorum yok). [ölçüm]
//            eğrilerin kesiştiği anlarda sınırlar buluşur: bulut boğumlanır, yüzeyler birleşir (kayıtta 27 kez).
//            iki eğri arasındaki fark, katmanların arasındaki hacmi verir.
//            dikkat sıçraması (≥ 15 puan, 14 an) bulutu ortadan yırtar: iki kola ayrılır, sonra yeniden birleşir.
// KATMANLAR  (araştırma; EEG'den bağımsız)
//            katmanlaşma ← buharlaşma sırası: baz altta, orta ortada, baş üstte (zaman sırası yüksekliğe çevrildi: tasarım)
//            geçirgenlik ← buhar basıncı (log): limonen 1,44 → %60 boşluk · linalol 0,17 → %30 · himakalen (en düşük) → %8
//            yoğunluk ← molekül ağırlığı: 136 : 154 : 204 → sedir katmanı çift tabla
//            parçalanma ← doğal yayılışa uzaklık (log) ve bulutun yaşı: sedir (~490 km) en sürekli, narenciye (~5.900 km) en parçalı
//            morfoloji: narenciye boş (bez) hücreler · lavanta 0,6 m ritimli sıralar (başak halkaları) · sedir yatay çift tablalar
//            coğrafya → yön: parçaların uzun kenarı bitkinin İstanbul'dan yönüne döner (85° · 288° · 170°)

import { volatilityAt } from './body.js';
import { lapBounds, sampleAt } from './eeg-data.js';

export const PLUME_RULES = Object.freeze({
  drift: 0.06,          // sürüklenme hızı (m/sn) [tasarım]
  turns: 1.5,           // kayıt boyunca rüzgârın dönüşü (tur) [tasarım]: tek kaynak, yönü yavaşça dönen rüzgâr
  start: 2.0,           // merkezdeki hol yarıçapı (m)
  w0: 0.9, wk: 0.32,    // yarı en = w0 + wk·√yaş (m) [difüzyon: √zaman]
  hBase: 0.3, hSpan: 3.2, // değer 0–100 → 0,3–3,5 m
  jump: 15,             // dikkat sıçraması eşiği (puan)
  tearLen: 10,          // yırtığın sürdüğü kayıt süresi (sn)
  tearBase: 0.5, tearPer: 0.04, // yırtık aralığı (m): eşikte 0,5 + her fazla puan için 0,04
  tile: 0.5,            // parça ızgarası (m)
  meander: 1.4,         // türbülanslı salınım genliği (m) [tasarım]
});

/** Referans bitkiler (pafta "Üç bitki, üç yapı elemanı"; kaynaklar orada). vp: 25 °C buhar basıncı (mmHg). */
export const NOTES = Object.freeze({
  base: { key: 'base', plant: 'Toros sediri', latin: 'Cedrus libani', molecule: 'himakalen', vp: null, vpRank: 0, mw: 204, km: 486, bearing: 170, morph: 'tabla' },
  middle: { key: 'middle', plant: 'Lavanta', latin: 'Lavandula angustifolia', molecule: 'linalol', vp: 0.17, vpRank: 1, mw: 154, km: 1922, bearing: 288, morph: 'sıra' },
  top: { key: 'top', plant: 'Narenciye kabuğu', latin: 'Citrus spp.', molecule: 'limonen', vp: 1.44, vpRank: 2, mw: 136, km: 5907, bearing: 85, morph: 'bez' },
});
export const ORDER = ['base', 'middle', 'top']; // aşağıdan yukarı: buharlaşma sırası

/** GEÇİRGENLİK ← buhar basıncı (log ölçek). Himakalen için 25 °C ölçümü bulunamadı: sıralamadan en düşük değer. */
export function openness(note) {
  const n = NOTES[note];
  if (n.vp == null) return 0.08;
  const lo = Math.log10(0.17); const hi = Math.log10(1.44);
  return 0.3 + ((Math.log10(n.vp) - lo) / (hi - lo)) * 0.3;
}
/** YOĞUNLUK ← molekül ağırlığı (limonene göre). */
export const density = (note) => NOTES[note].mw / 136;
/** Katman başına üst üste tabla sayısı: yoğunluk 1,5'e ulaşınca çift. */
export const sheets = (note) => (density(note) >= 1.4 ? 2 : 1);
/** COĞRAFYA ← doğal yayılışa uzaklık (log, 0 = en yakın, 1 = en uzak). */
export function remoteness(note) {
  const lo = Math.log10(486); const hi = Math.log10(5907);
  return (Math.log10(NOTES[note].km) - lo) / (hi - lo);
}
/** PARÇALANMA: uzaklık + bulutun yaşı (kaynaktan uzaklaştıkça parçalanır). 0 = sürekli, 1 = en parçalı. */
export const fragmentation = (note, age, D = 284) => Math.min(1, 0.12 + 0.5 * remoteness(note) + 0.35 * Math.min(1, age / D));

export function createPlume(map, laps, win, rules = PLUME_RULES) {
  const bounds = lapBounds(laps);
  const D = bounds[laps.length];
  const N = map.A.length;
  const jumps = [];
  for (let i = 1; i < N; i++) { const d = map.A[i] - map.A[i - 1]; if (d >= rules.jump) jumps.push({ t: i * win, d, gap: rules.tearBase + (d - rules.jump) * rules.tearPer }); }
  const crossings = [];
  for (let i = 1; i < N; i++) {
    const a = map.A[i - 1] - map.M[i - 1]; const b = map.A[i] - map.M[i];
    if (a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b)) crossings.push({ t: (i - 1 + a / (a - b) + 0.5) * win }); // pencere merkezleri
  }
  const segOf = (t) => { let s = 0; while (s < laps.length - 1 && t >= bounds[s + 1]) s++; return { s, f: (t - bounds[s]) / (bounds[s + 1] - bounds[s]) }; };
  const fi = (t) => t / win - 0.5; // pencere merkezleri arasında ara değer
  const A = (t) => sampleAt(map.A, Math.max(0, fi(t)));
  const M = (t) => sampleAt(map.M, Math.max(0, fi(t)));
  return { rules, laps, bounds, D, N, win, map, jumps, crossings, segOf, A, M };
}

export const heightOf = (pl, v) => pl.rules.hBase + (v / 100) * pl.rules.hSpan;
export const ageOf = (pl, t) => pl.D - t;
export const dirOf = (pl, s) => { const a = (s / pl.laps.length) * Math.PI * 2; return { x: Math.sin(a), z: -Math.cos(a) }; };
export const halfWidth = (pl, t) => pl.rules.w0 + pl.rules.wk * Math.sqrt(Math.max(0, ageOf(pl, t)));

/** Kaydın t anının bulutun ekseni üzerindeki yeri (gerçek metre) ve eksenin yönü. */
export function axisAt(pl, t) {
  const { s } = pl.segOf(t);
  const a = (t / pl.D) * pl.rules.turns * Math.PI * 2;        // o an salınan kokuyu taşıyan rüzgârın yönü
  const d = { x: Math.sin(a), z: -Math.cos(a) };
  const dist = pl.rules.start + ageOf(pl, t) * pl.rules.drift;
  const age = ageOf(pl, t);
  const wob = pl.rules.meander * Math.sin(dist * 0.55 + s * 1.7) * Math.min(1, age / 60);
  return { x: d.x * dist - d.z * wob, z: d.z * dist + d.x * wob, dx: d.x, dz: d.z, dist, s };
}

/** Yırtık: dikkat sıçramasından sonra bulut ortadan ayrılır. k 0…1, gap (m). */
export function tearAt(pl, t) {
  for (const j of pl.jumps) { const u = (t - j.t) / pl.rules.tearLen; if (u >= 0 && u <= 1) return { k: Math.sin(Math.PI * u), gap: j.gap, jump: j }; }
  return { k: 0, gap: 0, jump: null };
}

/** Kesit: iki sınır (EEG) ve aralarındaki üç katmanın yükseklikleri (araştırma + model). */
export function sectionAt(pl, t) {
  const a = heightOf(pl, pl.A(t)); const m = heightOf(pl, pl.M(t));
  const lo = Math.min(a, m); const hi = Math.max(a, m);
  const { f } = pl.segOf(t);
  const v = volatilityAt(f);
  const w = { base: 0.15 + v.base, middle: 0.15 + v.middle, top: 0.15 + v.top };
  const sum = w.base + w.middle + w.top;
  const layers = {}; let acc = lo;
  for (const k of ORDER) { const h = ((hi - lo) * w[k]) / sum; layers[k] = { y0: acc, y1: acc + h, y: acc + h / 2 }; acc += h; }
  return { yA: a, yM: m, lo, hi, gap: hi - lo, layers };
}

function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/**
 * Parçalar: her katman için yatay küçük yüzeyler.
 * parça: dikey ince yüzey { note, s, t, x, y (orta), z, l (en), h (boy), rot (yüzeyin yönü), hollow, home:{x,y,z}, sheet }
 */
export function buildFragments(pl, seed = 7) {
  const rnd = rng(seed); const R = pl.rules; const out = [];
  for (let s = 0; s < pl.laps.length; s++) {
    const t0 = pl.bounds[s]; const t1 = pl.bounds[s + 1];
    let dt = 1;
    for (let t = t0 + 0.2; t < t1; t += dt) {
      const ax = axisAt(pl, t); const hw = halfWidth(pl, t); const sec = sectionAt(pl, t); const tear = tearAt(pl, t);
      const nx2 = axisAt(pl, Math.min(pl.D - 0.01, t + 0.5));
      dt = Math.max(0.2, R.tile / Math.max(1e-3, Math.hypot(nx2.x - ax.x, nx2.z - ax.z) / 0.5)); // şerit boyunca bir parça adımı
      const age = ageOf(pl, t);
      for (let l = -hw + R.tile / 2; l < hw; l += R.tile) {
        if (tear.k > 0.02 && Math.abs(l) < (tear.gap * tear.k) / 2) continue; // yırtık
        const edge = Math.abs(l) / hw + 0.25 * Math.sin(t * 1.3 + l * 2.1);      // kenarlar düzensiz seyrelir
        for (const note of ORDER) {
          if (rnd() < openness(note)) continue;                                // geçirgenlik
          if (rnd() < Math.max(0, edge) ** 2 * 0.8) continue;
          if (note === 'middle' && ((ax.dist % 0.6) + 0.6) % 0.6 > 0.42) continue; // lavanta: 0,6 m ritimli sıralar
          const frag = fragmentation(note, age, pl.D);
          const size = R.tile * (1 - 0.55 * frag);
          const jit = 0.3 * frag;
          const hx = ax.x + ax.dx * l; const hz = ax.z + ax.dz * l; const hy = sec.layers[note].y; // en: rüzgâr yönünde (şeride dik)
          const x = hx + (rnd() - 0.5) * jit; const z = hz + (rnd() - 0.5) * jit;
          const y = hy + (rnd() - 0.5) * 0.25 * frag * sec.gap;
          const b = (NOTES[note].bearing * Math.PI) / 180;
          const long = note === 'top' ? 1 + 1.4 * frag : 1;                   // narenciye: uzayan iplikçikler
          for (let k = 0; k < sheets(note); k++) {
            const th = sec.layers[note].y1 - sec.layers[note].y0;
            const h = Math.max(0.12, th * (0.9 - 0.4 * frag));               // dikey parça: katmanın kalınlığı kadar, parçalandıkça kısalır
            const off = sheets(note) > 1 ? (k - 0.5) * 0.09 : 0;              // sedir: yan yana iki ince tabla
            out.push({ note, s, t, x: x + Math.cos(b) * off, y, z: z + Math.sin(b) * off, w: size, l: size * long, h, rot: Math.atan2(-Math.cos(b), Math.sin(b)), hollow: note === 'top', home: { x: hx + Math.cos(b) * off, y: hy, z: hz + Math.sin(b) * off }, sheet: k });
          }
        }
      }
    }
  }
  return out;
}

/** Veri çizgileri: her kokunun ekseni boyunca iki eğri ve her 3 sn'lik pencere için bir nokta (ölçüm). */
export function dataLines(pl, step = 0.5) {
  const lines = []; const dots = [];
  for (let s = 0; s < pl.laps.length; s++) {
    const A = []; const M = [];
    for (let t = pl.bounds[s]; t <= pl.bounds[s + 1] + 1e-6; t += step) {
      const tt = Math.min(t, pl.D - 0.01); const ax = axisAt(pl, tt); const sec = sectionAt(pl, tt);
      A.push([ax.x, sec.yA, ax.z]); M.push([ax.x, sec.yM, ax.z]);
    }
    lines.push({ s, A, M });
  }
  for (let i = 0; i < pl.N; i++) {
    const t = (i + 0.5) * pl.win; if (t >= pl.D) break;
    const ax = axisAt(pl, t);
    dots.push({ i, t, x: ax.x, z: ax.z, yA: heightOf(pl, pl.map.A[i]), yM: heightOf(pl, pl.map.M[i]) });
  }
  return { lines, dots };
}

/** Kaydın bir anına en yakın yer: (x, z) noktasına en yakın eksen noktası. */
let nearCache = null;
export function timeNearPlume(pl, x, z) {
  if (!nearCache || nearCache.pl !== pl) { const pts = []; for (let t = 0; t < pl.D; t += 0.5) { const a = axisAt(pl, t); pts.push({ t, x: a.x, z: a.z }); } nearCache = { pl, pts }; }
  let best = 0; let bd = Infinity;
  for (const p of nearCache.pts) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p.t; } }
  return { t: best, dist: Math.sqrt(bd) };
}

/**
 * NOKTA KEMER: bulutun kesiti, binlerce noktadan bir kemer. Kemerin iç yüzü alt eğri, dış yüzü üst eğri
 * (tepe noktasında); kenarları zemine iner. İki eğri yaklaşınca kemer incelir ve alçalır (dar), uzaklaşınca açılır.
 * Katmanlar kemerin kalınlığında: içte sedir, ortada lavanta, dışta narenciye (buharlaşma sırası).
 * Geçirgenlik ← buhar basıncı: kemerdeki boşluk lekelerinin payı · parçalanma ← uzaklık ve yaş: boşluklar küçülüp
 * çoğalır, noktalar iplikçiklere dağılır · yoğunluk ← molekül ağırlığı: nokta sayısı · yırtık: kemer tepeden ayrılır.
 * Döndürür: { n, pos (Float32 xyz), note (Uint8: 0 baz, 1 orta, 2 baş), s (Uint8 koku), g (Float32 parlaklık) }
 */
export function buildPoints(pl, { perM2 = 85, step = 0.2, seed = 3 } = {}) {
  const rnd = rng(seed);
  const xs = []; const notes = []; const ss = []; const gs = [];
  const cellHash = (a, b, k) => { const v = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
  let dist = 0;
  for (let s = 0; s < pl.laps.length; s++) {
    const t0 = pl.bounds[s]; const t1 = pl.bounds[s + 1];
    let dt = 0.5;
    for (let t = t0 + 0.05; t < t1; t += dt) {
      const ax = axisAt(pl, t); const nx2 = axisAt(pl, Math.min(pl.D - 0.01, t + 0.25));
      const sp = Math.hypot(nx2.x - ax.x, nx2.z - ax.z) / 0.25; dt = Math.max(0.08, step / Math.max(1e-3, sp));
      const tx = (nx2.x - ax.x) / (Math.hypot(nx2.x - ax.x, nx2.z - ax.z) || 1); const tz = (nx2.z - ax.z) / (Math.hypot(nx2.x - ax.x, nx2.z - ax.z) || 1);
      dist += step;
      const hw = halfWidth(pl, t); const sec = sectionAt(pl, t); const tear = tearAt(pl, t); const age = ageOf(pl, t);
      ORDER.forEach((note, ni) => {
        const L = sec.layers[note]; const open = openness(note); const frag = fragmentation(note, age, pl.D);
        const H = (L.y0 + L.y1) / 2; const hwL = hw * (H / Math.max(0.3, sec.hi));
        const arc = (Math.PI / 2) * (hwL + H); // yarım elips çevresinin kabası
        const share = (L.y1 - L.y0) / Math.max(0.05, sec.hi - sec.lo);
        const count = Math.round(perM2 * step * arc * density(note) * (0.35 + share));
        const cell = 0.9 - 0.55 * frag; // boşluk lekelerinin boyu (m): parçalandıkça küçülür
        for (let k = 0; k < count; k++) {
          const phi = (rnd() * 2 - 1) * (Math.PI / 2);
          const hh = L.y0 + rnd() * (L.y1 - L.y0);
          const sc = hh / Math.max(0.3, H);
          let l = hwL * sc * Math.sin(phi); let y = hh * Math.cos(phi);
          if (tear.k > 0.02 && Math.abs(l) < (tear.gap * tear.k) / 2 && y > hh * 0.6) continue; // tepeden yırtık
          const arcPos = phi * (hwL + H) * 0.64;
          if (cellHash(Math.floor((dist) / cell), Math.floor(arcPos / cell), ni) < open) continue; // geçirgenlik: boşluk lekeleri
          const j = 0.25 * frag; // iplikçiklere dağılma
          const a = (rnd() - 0.5) * step;
          l += (rnd() - 0.5) * j; y = Math.max(0.01, y + (rnd() - 0.5) * j * 0.6);
          xs.push(ax.x + ax.dx * l + tx * a, y, ax.z + ax.dz * l + tz * a);
          notes.push(ni); ss.push(s); gs.push(0.55 + 0.45 * rnd());
        }
      });
    }
  }
  return { n: notes.length, pos: new Float32Array(xs), note: Uint8Array.from(notes), s: Uint8Array.from(ss), g: Float32Array.from(gs) };
}
