// strata.js
// KATMANLAR: sınırsız, katman katman derinleşen alan. Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Yedi koku = yedi yatay katman. Her katman her yöne ufka kadar uzanır (kenarı yok, uzaklaştıkça seyrelir).
// En üstte ilk koku; aşağı indikçe kayıt ilerler (derin = ileri). Katmanlar arası 2,4 m: üstteki katman
// başının üstünde bir tavan, alttaki ayağının altında bir taban gibi görünür.
//
// Kural kaynakları (birbirine karışmaz):
//   [ölçüm]          kokunun zamanı → merkezden dışa doğru halka halka (ringR metrelik bir halkada bir kez, sonra tekrarlanır)
//                    meditasyon (3 sn pencere) → katmanın kabartısı: o anın halkası yükselir ya da çöker
//                    dikkat sıçraması (art arda iki pencere arası ≥ 15 puan) → katmanda dairesel AÇIKLIK
//   [araştırma]      referans bitkiler → katmanın malzemesi (form kuralı; ölçüm değildir):
//                    molekül yapısı → birim:   limonen tek halka → yuvarlak gözenek · linalol açık zincir → çizgisel kaburga
//                                              · himakalen iki kenetli halka → ikiz plaka
//                    molekül ağırlığı → yoğunluk ve kalınlık (136 · 154 · 204 g/mol)
//                    morfoloji → dizilim:      narenciye bezleri yüzeyin altında gizli · lavanta dikey ritim · sedir yatay dal katmanları
//                    coğrafya → yön:           doku, bitkinin doğduğu yere (İstanbul'dan bakınca) doğru yönelir
//                                              narenciye güneybatı (Akdeniz kıyısı) · lavanta batı (İspanya–İtalya) · sedir güney (Toroslar)
//                    uçuculuk → hangi katmanda: hafif notalar üstte, ağır notalar derinde birikir
//   [beden]          yelpazelemek → bulunduğun yerde katmanı aralar, kalıcı bir açıklık bırakır
//                    çömelmek → yalnızca bir açıklığın (veri ya da yelpaze) üstündeysen bir alt katmana iner
//   [tasarım kararı] ölçüler ve eşikler (STRATA_RULES)
// Meditasyon ve dikkat duygu olarak okunmaz; cihazın iki sinyalinin zamandaki davranışıdır.

export const STRATA_RULES = Object.freeze({
  gap: 2.4,           // katmanlar arası (m)
  ringR: 48,          // bir kokunun zamanının merkezden dışa yayıldığı halka genişliği (m); sonra tekrarlanır
  reliefAmp: 0.45,    // meditasyon kabartısının en büyük yüksekliği (m)
  extent: 220,        // noktaların seyrelerek kaybolduğu uzaklık (m)
  jump: 15,           // dikkat sıçraması eşiği (puan)
  holeBase: 0.9,      // açıklığın yarıçapı eşikte (m)
  holePer: 0.05,      // eşiğin üstündeki her puan için ek yarıçap (m) → +35 sıçrama ≈ 2,9 m
  crouchToSink: 0.55, // inmek için çömelme oranı
  waftMax: 1.8,       // bir yelpazenin açabileceği en büyük açıklık yarıçapı (m)
});

// Referans bitkiler: ölçülmemiş, araştırmadan gelen form kuralları
export const PLANTS = Object.freeze({
  narenciye: { name: 'Citrus peel', molecule: 'limonene', rings: 1, mw: 136, bearing: 225, pattern: 'pores' },
  lavanta: { name: 'Lavender', molecule: 'linalool', rings: 0, mw: 154, bearing: 270, pattern: 'ribs' },
  sedir: { name: 'Taurus cedar', molecule: 'himachalene', rings: 2, mw: 204, bearing: 180, pattern: 'plates' },
});

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** Hangi katman hangi bitkinin malzemesinden: hafif notalar üstte, ağırlar derinde. */
export function plantOfLayer(s, n) {
  const k = s / Math.max(1, n - 1);
  return k < 0.25 ? 'narenciye' : k < 0.7 ? 'lavanta' : 'sedir';
}

/** Pusula yönü (derece, kuzey = 0, saat yönünde) → sahne yönü (x doğu, -z kuzey). */
export function bearingDir(deg) {
  const a = (deg * Math.PI) / 180;
  return { x: Math.sin(a), z: -Math.cos(a) };
}

/**
 * @param {{A:number[], M:number[]}} map pencere değerleri
 * @param {number[]} laps koku süreleri (sn)
 * @param {number} win pencere süresi (sn)
 */
export function buildStrata(map, laps, win, rules = STRATA_RULES) {
  const n = laps.length;
  const bounds = [0];
  for (const l of laps) bounds.push(bounds[bounds.length - 1] + l);
  const D = bounds[n];
  const mMin = Math.min(...map.M); const mMax = Math.max(...map.M);
  const layers = [];
  for (let s = 0; s < n; s++) {
    const plant = plantOfLayer(s, n);
    layers.push({ s, t0: bounds[s], t1: bounds[s + 1], y: s === 0 ? 0 : -rules.gap * s, plant, P: PLANTS[plant], holes: [] });
  }
  for (let i = 1; i < map.A.length; i++) {
    const d = map.A[i] - map.A[i - 1];
    if (d < rules.jump) continue;
    const t = i * win;
    const s = layers.findIndex((q) => t < q.t1);
    if (s < 0) continue;
    const q = layers[s];
    const frac = (t - q.t0) / (q.t1 - q.t0);
    q.holes.push({ i, t, d, frac, theta: hash(i) * TAU, radius: rules.holeBase + (d - rules.jump) * rules.holePer });
  }
  const mAt = (t) => {
    const i = clamp(Math.floor(t / win), 0, map.M.length - 1);
    return (map.M[i] - mMin) / Math.max(1e-6, mMax - mMin);
  };
  return { rules, n, D, layers, mAt, waft: layers.map(() => []) };
}

/** Merkezden r uzaklığındaki halka, kokunun hangi anı? (halka her ringR metrede tekrarlanır) */
export const fracOfR = (st, r) => (((r % st.rules.ringR) + st.rules.ringR) % st.rules.ringR) / st.rules.ringR;

export function timeAt(st, s, r) {
  const q = st.layers[clamp(s, 0, st.n - 1)];
  return q.t0 + fracOfR(st, r) * (q.t1 - q.t0);
}

/** Meditasyon kabartısı (m): o anın halkası yükselir ya da çöker. */
export function reliefAt(st, s, r) {
  return st.rules.reliefAmp * (st.mAt(timeAt(st, s, r)) - 0.5) * 2;
}

/** Katmanın zemin yüksekliği (m). */
export const layerY = (st, s, r) => st.layers[clamp(s, 0, st.n - 1)].y + reliefAt(st, s, r);

/** Veri açıklığı: dikkat sıçraması, her halka bandında aynı yerde (açı band başına döner). */
export function dataHoleAt(st, s, x, z) {
  const q = st.layers[s];
  if (!q || !q.holes.length) return null;
  const r = Math.hypot(x, z);
  const R = st.rules.ringR;
  const k0 = Math.floor(r / R);
  for (const h of q.holes) {
    for (let k = Math.max(0, k0 - 1); k <= k0 + 1; k++) {
      const hr = (k + h.frac) * R;
      const th = h.theta + k * 2.39996;
      const hx = Math.sin(th) * hr; const hz = Math.cos(th) * hr;
      if (Math.hypot(x - hx, z - hz) < h.radius) return { ...h, x: hx, z: hz, band: k };
    }
  }
  return null;
}

/** Yelpaze açıklığı: ziyaretçinin açtığı kalıcı boşluklar. */
export function waftHoleAt(st, s, x, z) {
  for (const w of st.waft[s] || []) if (Math.hypot(x - w.x, z - w.z) < w.r) return w;
  return null;
}

/** Yelpazelemek: bulunduğun katmanda açıklık açar ya da büyütür (kalıcı). */
export function openByWaft(st, s, x, z, amount) {
  const list = st.waft[s];
  let w = list.find((q) => Math.hypot(x - q.x, z - q.z) < 0.6);
  if (!w) { w = { x, z, r: 0 }; list.push(w); }
  w.r = Math.min(st.rules.waftMax, w.r + amount);
  return w;
}

/** Bir noktadan aşağı inilebilir mi? (veri açıklığı ya da yelpaze açıklığı) */
export function canSink(st, s, x, z) {
  if (s >= st.n - 1) return false;
  return !!(dataHoleAt(st, s, x, z) || waftHoleAt(st, s, x, z));
}

/** Kaydın t saniyesinin alandaki yeri: katman ve o anın halkası (girişe bakan yönde). */
export function placeOfTime(st, t) {
  const tt = clamp(t, 0, st.D - 1e-6);
  const s = Math.max(0, st.layers.findIndex((q) => tt < q.t1));
  const q = st.layers[s];
  const frac = (tt - q.t0) / (q.t1 - q.t0);
  const r = 2 + frac * (st.rules.ringR - 2);
  return { s, r, theta: 0, y: layerY(st, s, r) };
}

/**
 * Malzeme (bitki kuralı): verilen noktada katmanda nokta var mı, hangi yükseklikte, ne parlaklıkta?
 * Döndürür: null (boş) ya da [{dy, g}] (bir ya da birkaç alt tabaka).
 * Doku, bitkinin coğrafi yönüne göre döndürülmüş eksenlerde çizilir: u = o yön, v = ona dik.
 */
export function materialAt(st, s, x, z, rnd) {
  const q = st.layers[s];
  const P = q.P;
  const d = bearingDir(P.bearing);
  const u = x * d.x + z * d.z; const v = -x * d.z + z * d.x;
  if (P.pattern === 'pores') {
    // limonen, tek halka → yuvarlak gözenek; bezler yönelime doğru hafif uzamış
    const cu = 0.55; const cv = 0.42;
    const iu = Math.floor(u / cu); const iv = Math.floor(v / cv);
    const pu = (iu + 0.5) * cu; const pv = (iv + 0.5) * cv;
    const dd = Math.hypot((u - pu) / 1.25, v - pv);
    const rr = 0.13 + 0.05 * hash(iu * 31 + iv);
    if (dd < rr) return null;
    return [{ dy: 0, g: dd < rr + 0.035 ? 0.95 : 0.45 + 0.25 * rnd() }];
  }
  if (P.pattern === 'ribs') {
    // linalol, açık zincir → çizgisel kaburgalar; lavanta başağının ritmi: 0,6 m arayla, yönelime paralel
    const ph = ((v / 0.6) % 1 + 1) % 1;
    const onRib = Math.abs(ph - 0.5) < 0.1;
    if (!onRib && rnd() > 0.35) return null;
    return [{ dy: onRib ? 0.07 : 0, g: onRib ? 0.75 + 0.2 * rnd() : 0.35 + 0.2 * rnd() }];
  }
  // himakalen, iki kenetli halka → ikiz plakalar; sedirin yatay dal katmanları: üst üste üç ince tabaka
  const cu = 1.4; const cv = 0.9;
  const iu = Math.floor(u / cu); const iv = Math.floor(v / cv);
  const lu = u / cu - iu; const lv = v / cv - iv;
  if (lu < 0.06 || lv < 0.08 || Math.abs(lu - 0.5) < 0.03) return null; // plaka araları ve ikizin ortası
  const out = [];
  for (let k = 0; k < 3; k++) if (rnd() < 0.75 - 0.2 * k) out.push({ dy: -0.11 * k, g: 0.55 - 0.12 * k + 0.2 * rnd() });
  return out.length ? out : null;
}

/** Katman başına nokta bütçesi: ağır molekül → yoğun malzeme. */
export const densityOf = (P) => P.mw / 136;
