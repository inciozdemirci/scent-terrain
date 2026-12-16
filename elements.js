// elements.js
// ÜÇ BİTKİ, ÜÇ YAPI ELEMANI: kaydın rozet yerleşimine (trace.js) referans bitkilerden çıkan elemanları yerleştirir.
// Saf JavaScript (three.js yok), Node ile test edilebilir. Pafta: "Üç bitki, üç yapı elemanı".
//
//   BAŞAK SIRASI · lavanta (orta nota, beden hizası)
//     [araştırma] halka halka başak (verticillaster) → dikey çubuk, üstte sık altta seyrek halkalar
//     [araştırma] linalol açık zincir → çubukları kapanmayan zikzak bir bağ birleştirir
//     [araştırma] tarlada sıra halinde ekim → yaprağın iki yanında sıra
//     [ölçüm]     meditasyon → çubuk aralığı 0,35–1 m (geçirgenlik)
//     [ölçüm]     dikkat sıçraması ≥ 15 → sıra 6 m boyunca ikiye ayrılır, sonra birleşir
//     [tasarım]   yaprakların kesiştiği yerde eski sıra açılır: hacimler birleşir
//   TABLA KATLARI · Toros sediri (baz nota, ayak hizası)
//     [araştırma] yatay dal katları → yere paralel üç ince tabla
//     [araştırma] himakalen 6+7 kenetli halka → her tabla ikiz hücre: altıgen + yedigen
//     [araştırma] Batı Toroslar İstanbul'dan 170° → tablaların uzun ekseni o yöne döner
//     [model]     baz notalar koku ilerledikçe güçlenir (body.js) → tablalar yaprağın sonuna doğru büyür
//   KABUK · narenciye (baş nota, başın üstü)
//     [araştırma] gömülü yağ bezleri → ince kabuk, bazı hücrelerde içe dönük cep
//     [araştırma] limonen tek altıgen halka → kabuk altıgen hücrelerden örülür
//     [araştırma] köken Güneydoğu Asya, İstanbul'dan 85° → hücre ızgarası o yöne döner
//     [model]     baş notalar kokunun başında güçlü (body.js) → kabuk yaprağın başında sık, sonuna doğru seyrek

import { wanderAt, splitAt, segOf, TRACE_RULES } from './trace.js';
import { volatilityAt } from './body.js';

export const EL_RULES = Object.freeze({
  rowD: 1.0,                   // sıranın yoldan uzaklığı (m): 2 m genişliğinde bir geçit
  gapMin: 0.3, gapMax: 0.8,    // meditasyona göre çubuk aralığı (m)
  spikeH: 2.0,                 // çubuk boyu (m)
  whorls: [1.95, 1.82, 1.68, 1.52, 1.3, 1.0], // halkaların yüksekliği: uca doğru sıklaşır
  whorlR: 0.07,
  tie: [0.55, 0.85],           // zikzak bağın iki yüksekliği
  openR: 0.6,                  // başka bir anın yolu sıranın içinden geçiyorsa sıra açılır
  openDt: 8,                   // "başka an": en az bu kadar saniye uzak
  plateEvery: 3.0,             // tabla aralığı yol boyunca (m)
  plateSide: 0.75,             // yoldan yana kayma (m)
  plateTiers: [0.12, 0.34, 0.56],
  plateR: [0.55, 1.05],        // baz nota zayıf → güçlü
  cedarBearing: 170,
  shellY: 2.9, shellSag: 0.3, shellW: 1.6, shellR: 0.32,
  citrusBearing: 85,
  lavenderBearing: 288,
});

const bearingVec = (deg) => { const a = (deg * Math.PI) / 180; return { x: Math.sin(a), z: -Math.cos(a) }; };
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Meditasyon → çubuk aralığı (m): yüksekken sıra seyrekleşir, sınır geçirgenleşir. */
export const gapAt = (tr, t, R = EL_RULES) => R.gapMin + (R.gapMax - R.gapMin) * tr.mNorm(t);

/** Yol örnekleri (her 0,5 sn) */
function samples(D) { const out = []; for (let t = 0; t <= D; t += 0.5) { const w = wanderAt(Math.min(t, D - 0.01)); out.push({ t, x: w.x, z: w.z }); } return out; }

/** Bir noktadan, kendi anından uzak bir anın yolu geçiyor mu? (kesişim → açıklık) */
function crossedBy(S, x, z, t, R = EL_RULES) {
  for (const p of S) if (Math.abs(p.t - t) > R.openDt && (p.x - x) ** 2 + (p.z - z) ** 2 < R.openR ** 2) return true;
  return false;
}

/**
 * @param tr createTrace(...) çıktısı (mNorm, jumps, bounds, D)
 * @returns {{spikes, ties, plates, shells, opened}}
 */
export function buildElements(tr, R = EL_RULES, seed = 11) {
  const rnd = rng(seed);
  const D = tr.D;
  const S = samples(D);

  // --- BAŞAK SIRALARI ---
  const spikes = []; const ties = [];
  const rows = new Map(); // satır anahtarı → { acc, last spike index }
  let prev = wanderAt(0); let opened = 0;
  for (let t = 0.1; t < D; t += 0.1) {
    const w = wanderAt(t);
    const dx = w.x - prev.x; const dz = w.z - prev.z; const L = Math.hypot(dx, dz);
    prev = w;
    if (L < 1e-6) continue;
    const nx = -dz / L; const nz = dx / L;
    const gap = gapAt(tr, t, R);
    const sp = splitAt(tr, t);
    for (const side of [-1, 1]) {
      const offs = sp.k > 0.02 ? [['a', R.rowD - sp.gap * sp.k], ['b', R.rowD + sp.gap * sp.k]] : [['a', R.rowD]];
      for (const [rk, off] of offs) {
        const key = `${side}${rk}`;
        if (!rows.has(key)) rows.set(key, { acc: gap, last: -1 });
        const row = rows.get(key);
        row.acc += L;
        if (row.acc < gap) continue;
        row.acc = 0;
        const x = w.x + nx * off * side; const z = w.z + nz * off * side;
        if (crossedBy(S, x, z, t, R)) { opened++; row.last = -1; continue; }
        const i = spikes.length;
        spikes.push({ x, z, t, side, row: rk, h: R.spikeH, split: sp.k > 0.02 });
        if (row.last >= 0) {
          const a = spikes[row.last];
          if (Math.hypot(a.x - x, a.z - z) < 1.3) ties.push([row.last, i]);
        }
        row.last = i;
      }
      if (sp.k <= 0.02) rows.delete(`${side}b`);
    }
  }

  // --- TABLA KATLARI (sedir) ---
  const plates = [];
  const cedar = bearingVec(R.cedarBearing);
  let acc = 0; prev = wanderAt(0); let flip = 1;
  for (let t = 0.1; t < D; t += 0.1) {
    const w = wanderAt(t); const L = Math.hypot(w.x - prev.x, w.z - prev.z);
    const dx = (w.x - prev.x) / (L || 1); const dz = (w.z - prev.z) / (L || 1); prev = w;
    acc += L; if (acc < R.plateEvery) continue; acc = 0;
    flip = -flip;
    const { f } = segOf(tr, t);
    const base = volatilityAt(f).base;
    const r = R.plateR[0] + (R.plateR[1] - R.plateR[0]) * base;
    const x = w.x - dz * R.plateSide * flip; const z = w.z + dx * R.plateSide * flip;
    plates.push({ x, z, t, r, angle: Math.atan2(cedar.z, cedar.x), tiers: R.plateTiers.map((y, k) => ({ y, r: r * (1 - 0.2 * k), rot: 0.35 * k })) });
  }

  // --- KABUK (narenciye) ---
  const shells = [];
  const cit = bearingVec(R.citrusBearing);
  const ux = cit; const vx = { x: -cit.z, z: cit.x };           // ızgara eksenleri, narenciyenin yönüne dönük
  const seen = new Set();
  prev = wanderAt(0);
  for (let t = 0.25; t < D; t += 0.25) {
    const w = wanderAt(t); const L = Math.hypot(w.x - prev.x, w.z - prev.z);
    const dx = (w.x - prev.x) / (L || 1); const dz = (w.z - prev.z) / (L || 1); prev = w;
    const { f } = segOf(tr, t);
    const top = volatilityAt(f).top;
    for (let l = -R.shellW; l <= R.shellW + 1e-9; l += 0.25) {
      const px = w.x - dz * l; const pz = w.z + dx * l;
      // altıgen ızgara: eksenel koordinatlar (sivri uçlu), narenciye yönünde
      const u = px * ux.x + pz * ux.z; const v = px * vx.x + pz * vx.z;
      const qf = (Math.sqrt(3) / 3 * u - v / 3) / R.shellR; const rf = (2 / 3 * v) / R.shellR;
      let q = Math.round(qf); let r = Math.round(rf); const s = Math.round(-qf - rf);
      const dq = Math.abs(q - qf); const dr = Math.abs(r - rf); const ds = Math.abs(s + qf + rf);
      if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
      const key = `${q},${r}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cu = R.shellR * Math.sqrt(3) * (q + r / 2); const cv = R.shellR * 1.5 * r;
      const cx = cu * ux.x + cv * vx.x; const cz = cu * ux.z + cv * vx.z;
      if (rnd() > 0.2 + 0.8 * top) continue;          // baş notalar zayıfsa kabuk seyrek
      const lat = Math.min(1, Math.abs(l) / R.shellW);
      shells.push({ x: cx, z: cz, t, y: R.shellY - R.shellSag * lat * lat, open: rnd() < 0.18, pocket: rnd() < 0.25, rot: Math.atan2(ux.z, ux.x) });
    }
  }
  return { spikes, ties, plates, shells, opened };
}

/** Yürümek: başak bedenin geçtiği yerden yana eğilir (kalıcı). Döndürür: yeni eğilme vektörü. */
export function bendSpike(sp, bx, bz, reach = 0.6, max = 0.9) {
  const dx = sp.x - bx; const dz = sp.z - bz; const d = Math.hypot(dx, dz);
  if (d >= reach) return null;
  const k = (reach - d) / reach;
  const cur = sp.bend || { x: 0, z: 0 };
  const nx = cur.x + (dx / Math.max(d, 1e-3)) * k * 0.12; const nz = cur.z + (dz / Math.max(d, 1e-3)) * k * 0.12;
  const m = Math.hypot(nx, nz);
  return m > max ? { x: (nx / m) * max, z: (nz / m) * max } : { x: nx, z: nz };
}
/** Eğilmiş başakta y yüksekliğindeki noktanın yana kayması. */
export const bendAt = (bend, y, h = EL_RULES.spikeH) => { const k = (y / h) ** 2; return { x: bend.x * k, z: bend.z * k }; };

/** Çömelmek: tablalar bastırılır (kar yükü gibi), her basışta alçalır, sınır: yere yakın. */
export function pressTier(y, k, floor) { return Math.max(floor, y - 0.015 * k); }
