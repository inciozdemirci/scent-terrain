// scene.js
// PARÇALANAN YÜZEYLER: Student_A koku deneyi EEG kaydından yedi asılı zar. Tünel yok, yol yok.
// Kurallar membrane.js içinde.
//   [ölçüm]     her koku bir zar; yeri = o kokunun ortalama dikkat/meditasyonu (benzer okumalar yakın);
//               uzun ekseni = kokunun ilk yarısından ikinci yarısına sinyalin kayışı; boyu = süresi;
//               bir kenarı dikkat, öbürü meditasyon yüksekliğinde → zar ikisi arasında eğilir, kesişimde burulur;
//               dikkat sıçramasında (≥15) yırtılır ve iki dala ayrılır; iki zar kesişirse birleşme çizgisi
//   [araştırma] üç tabaka ← üç bitki: sedir (alt, en yoğun, boyuna dar aralık) · lavanta (0,6 m ritimli yarık) ·
//               narenciye kabuğu (üst, yuvarlak delik); delik oranı ← buhar basıncı (geçirgenlik)
//   [tasarım]   ölçekler, çizgi aralıkları
// Görsel dil: ilk tünel gibi ışıklı noktalar (atmosfer) + ince ışık çizgileri (geometri). Beden: yelpazelemek
// noktaları yüze çeker · çömelmek yeniden birleştirir · yürümek aralar. Hiçbir değer bir duyguya bağlanmaz.
//
// Tüm geometri gerçek metre ile hesaplanır, sonra MAKET birimine (÷70) çevrilip modelRoot'a konur.
// worldRoot.scale (scale.js) maketi insan gözü ya da masa üstü görünüme taşır.

import * as THREE from 'three';
import { SCALE_DENOMINATOR, ViewMode, worldScaleFor } from './scale.js';
import { volatilityAt } from './body.js';
import { createTerrain, SITES, PEAKS, axisZ } from './terrain.js';
import {
  parseProcessedCsv, buildMapping, sampleAt, segmentize, segmentIndexAt, lapBounds,
  calmStrengthAt, speedFactorAt, MAPPING, LAPS, SCENT_NAMES,
} from './eeg-data.js';

const R = (m) => m / SCALE_DENOMINATOR; // gerçek metre → maket birimi
const STEP = MAPPING.metersPerWindow;
const WIN = MAPPING.windowSeconds;
const Z_ENTRY = 1;           // başlangıç noktası (0, 0)
const X_FIELD = 24;          // tünel dışındaki zeminin yarı genişliği
const BG = 0x050505;

// Nokta boyutları (sizeAttenuation açık; nesne ölçeği etkilemez, bu yüzden görünüme göre ayarlanır)
const SIZE = {
  [ViewMode.HUMAN]: { cloud: 0.025, dust: 0.06, sun: 0.07, rise: 0.05, mol: [0.04, 0.06, 0.09], layer: 0.032 },
  [ViewMode.MAQUETTE]: { cloud: 0.0022, dust: 0.003, sun: 0.004, rise: 0.003, mol: [0.0025, 0.0035, 0.005], layer: 0.0022 },
};

function makeLabel(lines, widthM, heightM, { align = 'left' } = {}) {
  const W = 1024;
  const H = Math.round((W * heightM) / widthM);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  let y = 40;
  for (const l of lines) {
    const size = l.size ?? 36;
    ctx.font = `${l.bold ? 600 : 400} ${size}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
    ctx.fillStyle = l.color ?? 'rgba(235,232,225,0.92)';
    ctx.textBaseline = 'top';
    ctx.textAlign = align;
    ctx.fillText(l.text, align === 'center' ? W / 2 : 40, y, W - 80);
    y += size * 1.4;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.Mesh(new THREE.PlaneGeometry(R(widthM), R(heightM)), mat);
}

export async function buildWorld(scene, { csvUrl = './eeg_processed.csv' } = {}) {
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.FogExp2(BG, 0.035);

  const worldRoot = new THREE.Group();
  worldRoot.name = 'worldRoot';
  scene.add(worldRoot);
  const modelRoot = new THREE.Group(); // maket uzayı
  modelRoot.name = 'modelRoot';
  worldRoot.add(modelRoot);
  const demoRoot = new THREE.Group();
  demoRoot.name = 'eegTunnel';
  modelRoot.add(demoRoot);

  // Maket görünümü için gerçek ölçekli koyu masa (worldRoot dışında)
  const env = new THREE.Group();
  const TABLE_TOP = 0.75;
  const table = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, TABLE_TOP, 2.0),
    new THREE.MeshBasicMaterial({ color: 0x161616 }),
  );
  table.position.set(0, TABLE_TOP / 2, -1.4);
  env.add(table);
  const envGrid = new THREE.GridHelper(20, 40, 0x2a2a2a, 0x1a1a1a);
  env.add(envGrid);
  scene.add(env);

  // --- veri ---
  let rows = [];
  let dataError = null;
  try {
    const res = await fetch(csvUrl);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    rows = parseProcessedCsv(await res.text());
    if (!rows.length) throw new Error('empty file');
  } catch (e) {
    dataError = `Could not load EEG data (${csvUrl}): ${e.message}`;
    console.warn(dataError);
    rows = [{ t: 0, attention: 50, meditation: 50, valid: 1 }, { t: 3, attention: 50, meditation: 50, valid: 1 }];
  }
  const map = buildMapping(rows);
  const segs = segmentize(rows, LAPS, SCENT_NAMES);
  const N = map.N;
  const Z_END = -1; // maket görünümünde rozetin merkezi masanın ortasına gelir
  const duration = rows[rows.length - 1].t + WIN;

  const fiOfZ = (z) => -z / STEP;                 // gerçek z → kesirli pencere indeksi
  const zOfFi = (fi) => -fi * STEP;
  const openAt = (z) => sampleAt(map.O, fiOfZ(z));

  const segBounds = lapBounds(LAPS);
  const segRange = segs.map((sg, si) => [segBounds[si], segBounds[si + 1] ?? duration]);
  // KOKU ARAZİSİ (kurallar: terrain.js): sonsuz topografya; üç bitkinin coğrafyası + EEG halkaları + bedenin izleri.
  const TR = createTerrain(map, LAPS, WIN);
  const SPAWN_Z = 0.4;
  const tr = { D: TR.D, jumps: TR.jumps };
  let clock = 0;
  let body = { crouch: 0 };
  const changes = { parted: 0, folded: 0, scattered: 0, piled: 0 };

  /** Çizgi ya da üçgen tamponu: gerçek metre konumları tutulur, beden değiştirdikçe güncellenir. */
  function makeBuf(maxVerts, kind) {
    return { kind, real: new Float32Array(maxVerts * 3), pos: new Float32Array(maxVerts * 3), col: new Float32Array(maxVerts * 3), base: new Float32Array(maxVerts * 3), n: 0, dirty: false };
  }
  function vert(B, x, y, z, c) {
    const i = B.n++;
    B.real[i * 3] = x; B.real[i * 3 + 1] = y; B.real[i * 3 + 2] = z;
    B.pos[i * 3] = R(x); B.pos[i * 3 + 1] = R(y); B.pos[i * 3 + 2] = R(z);
    for (let k = 0; k < 3; k++) { B.col[i * 3 + k] = c[k]; B.base[i * 3 + k] = c[k]; }
    return i;
  }
  const setV = (B, i, x, y, z) => {
    B.real[i * 3] = x; B.real[i * 3 + 1] = y; B.real[i * 3 + 2] = z;
    B.pos[i * 3] = R(x); B.pos[i * 3 + 1] = R(y); B.pos[i * 3 + 2] = R(z); B.dirty = true;
  };
  function finish(B, material, kind = B.kind) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(B.pos.subarray(0, B.n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(B.col.subarray(0, B.n * 3), 3));
    const obj = kind === 'lines' ? new THREE.LineSegments(geo, material) : kind === 'points' ? new THREE.Points(geo, material) : new THREE.Mesh(geo, material);
    obj.frustumCulled = false;
    demoRoot.add(obj);
    B.geo = geo; B.obj = obj;
    return B;
  }
  function flushBuf(B) {
    if (!B.dirty || !B.geo) return;
    B.geo.attributes.position.needsUpdate = true;
    B.geo.attributes.color.needsUpdate = true;
    B.dirty = false;
  }
  const lineMat = () => new THREE.LineBasicMaterial({ vertexColors: true });
  const fillMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });

  // EŞ YÜKSELTİ NOKTALARI: arazinin her 0,4 m'lik çizgisi ışıklı noktalardan (ilk tünelin dokusu). Tek ton.
  // Sonsuzluk: çevrendeki 64 m'lik alan hesaplanır; 14 m uzaklaşınca alan yeniden kurulur (arazi her yerde tanımlı).
  const TONE = [1.0, 0.95, 0.86];
  const ptMat = (size) => new THREE.PointsMaterial({ vertexColors: true, size, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  /** Kapasitesi dolu tampon: nokta eklendikçe çizim aralığı büyür. */
  function finishFull(B, material) {
    finish(B, material);
    B.geo.setAttribute('position', new THREE.BufferAttribute(B.pos, 3));
    B.geo.setAttribute('color', new THREE.BufferAttribute(B.col, 3));
    return B;
  }
  const TER = makeBuf(340000, 'points'); TER.ni = 0;
  finishFull(TER, ptMat(SIZE.human.layer));
  let terC = { x: 1e9, z: 1e9 };
  function rebuildTerrain(cx, cz) {
    const c = TR.contourPoints(cx, cz, 64);
    TER.n = 0;
    const n = Math.min(c.n, 339000);
    // tür: 0 kontur, 1 her 200 m, 2 tavan (meditasyon), 3 kesişme halkası, 4 lavanta sırası, 5 bez halkası, 6 nehir, 7 deniz seviyesi, 8 koku sınırı
    const KC = [[0.6, 0.57, 0.52], [1.0, 0.95, 0.86], [0.62, 0.7, 0.8], [0.85, 0.92, 1.0], [0.9, 0.86, 0.78], [0.9, 0.86, 0.78], [0.55, 0.66, 0.8], [0.22, 0.21, 0.2], [1.0, 0.95, 0.86], [0.75, 0.72, 0.66], [0.85, 0.81, 0.74], [0.82, 0.6, 0.5], [1.0, 0.8, 0.66]];
    for (let i = 0; i < n; i++) vert(TER, c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2], KC[c.kind[i]]);
    TER.geo.setDrawRange(0, TER.n);
    TER.dirty = true;
    terC = { x: cx, z: cz };
  }
  rebuildTerrain(0, 0);
  // BEDENİN EKLEDİKLERİ: yelpazeyle havaya kalkan katman ve yürüyüş izi (ikisi de kalıcı).
  const LAYER = makeBuf(120000, 'points'); LAYER.ni = 1; LAYER.y0 = new Float32Array(120000); LAYER.y1 = new Float32Array(120000); LAYER.t0 = new Float32Array(120000);
  finishFull(LAYER, ptMat(SIZE.human.layer * 1.1)); LAYER.geo.setDrawRange(0, 0);
  // ÇUKURDA BİRİKEN KOKU: havadan ağır buhar çukura akar (kalıcı değil: uçucu olan buharlaşıp çıkar)
  const POOL = makeBuf(60000, 'points'); POOL.ni = 2; POOL.t0 = new Float32Array(60000); POOL.life = new Float32Array(60000); POOL.home = new Float32Array(60000 * 3);
  finishFull(POOL, ptMat(SIZE.human.layer * 1.1)); POOL.geo.setDrawRange(0, 0);
  const POOLS = [TER, LAYER, POOL];
  // --- OKUNURLUK: mekânın içinde etiketler ---
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  /** Kaynağa (merkeze) dönük dik bir etiket. */
  function placeTag(lines, w, h, x, y, z) {
    const m = makeLabel(lines, w, h, { align: 'center' });
    m.position.set(R(x), R(y), R(z));
    m.rotation.y = Math.atan2(-x, -z);
    demoRoot.add(m);
    return m;
  }
  // Başlangıç: kaydın kendisi, Datça Yarımadası'nın ortasında. Üç Datça bitkisi yetiştikleri yamaçlarda.
  const tagAt = (lines, w, h, x, z, up) => placeTag(lines, w, h, x, TR.H(x, z) + up, z);
  tagAt([{ text: 'STUDENT_A · 4 min 44 s · 7 scents', size: 60, bold: true }, { text: 'the recording, in rings · 3 s = 5 cm', size: 34 }, { text: 'floor: attention · ceiling: meditation', size: 32, color: 'rgba(200,196,188,0.85)' }], 1.9, 0.42, 0.35, -0.6, 0.7);
  SITES.forEach((st, k) => {
    const q = TR.sites[k]; const d = Math.hypot(q.x, q.z);
    const ox = q.x - (q.x / d) * 3.4; const oz = q.z - (q.z / d) * 3.4; // eteğinde, başlangıca bakan yüzde
    tagAt([{ text: st.name, size: 66, bold: true }, { text: `${st.place} · ${st.altText}`, size: 40 },
      ...st.lines.map((t) => ({ text: t, size: 30, color: 'rgba(200,196,188,0.85)' })),
      { text: `fed by 7 flows: the ${['base', 'middle', 'top'][k]} note of every scent`, size: 30 }], 2.4, 0.8, ox, oz, 1.9);
  });
  // akışların anahtarı
  tagAt([{ text: '21 SCENT FLOWS · each scent splits into its top, middle and base note', size: 40, bold: true },
    { text: 'note phases: a model (top first, base last), not measured · flow width = attention in that phase', size: 30 },
    { text: 'walls from the molecule: sage tall and see-through · thyme middle · almond low and closed', size: 30, color: 'rgba(200,196,188,0.85)' },
    { text: 'scent in the air: sage high and sparse · thyme in the middle · almond, the carrier, on the ground', size: 30, color: 'rgba(200,196,188,0.85)' }], 2.6, 0.42, 0.9, -(TR.ringEnd + 1.3), 1.5);
  // ölçeğin anahtarı: kayıt diskinin kenarında
  tagAt([{ text: 'height = real altitude ÷ 200 · one line = 40 m · bright line = 200 m', size: 34 }, { text: 'plan: 1 m = 1 km · flat dots = sea · Gökova to the north, the Mediterranean to the south', size: 30, color: 'rgba(200,196,188,0.85)' }], 2.2, 0.22, -0.5, TR.ringEnd + 1.2, 1.2);
  // iki dağ: batıda kalker, doğuda volkanik
  PEAKS.forEach((p) => {
    const z = axisZ(p.x) + 3.2;
    tagAt([{ text: `${p.name.toUpperCase()} · ${p.alt} m`, size: 54, bold: true }, { text: `${p.rock} · ${(p.alt / 200).toFixed(1)} m high here`, size: 34, color: 'rgba(200,196,188,0.85)' }], 1.6, 0.36, p.x, z, 1.0);
  });
  // VERİ DUVARI: kaydın bütün verisi tek bir grafikte, diskin kenarında, merkeze bakar.
  // Dikkat (beyaz) ve meditasyon (mavi) eğrileri, sinyal kalitesi (alt şerit), ani yükselişler (▲), ani düşüşler (▼),
  // kesişmeler (ince dikey çizgi) ve koku sınırları. Her pencere 3 sn; değerler cihazın 0–100 skorları.
  {
    const W = 2048; const Hh = 820; const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const g = cv.getContext('2d'); const L0 = 110; const R0 = W - 40; const T0 = 120; const B0 = 640;
    const X = (i) => L0 + ((R0 - L0) * (i + 0.5)) / N; const Y = (v) => B0 - ((B0 - T0) * v) / 100;
    const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
    g.fillStyle = 'rgba(6,6,6,0.72)'; g.fillRect(0, 0, W, Hh);
    g.fillStyle = 'rgba(235,232,225,0.95)'; g.font = font(600, 54); g.textBaseline = 'top';
    g.fillText('STUDENT_A · ALL DATA · 95 windows of 3 s', L0, 22);
    g.font = font(400, 30); g.fillStyle = 'rgba(200,196,188,0.85)';
    g.fillText('attention (white) = floor · meditation (blue) = ceiling · device scores 0–100', L0, 84);
    g.strokeStyle = 'rgba(200,196,188,0.25)'; g.lineWidth = 2;
    for (const v of [0, 50, 100]) { g.beginPath(); g.moveTo(L0, Y(v)); g.lineTo(R0, Y(v)); g.stroke(); g.fillText(String(v), 30, Y(v) - 16); }
    for (let s2 = 0; s2 < 7; s2++) {
      const i0 = TR.bounds[s2] / WIN; const x = L0 + ((R0 - L0) * i0) / N;
      g.strokeStyle = 'rgba(235,232,225,0.5)'; g.beginPath(); g.moveTo(x, T0 - 10); g.lineTo(x, B0); g.stroke();
      g.fillStyle = 'rgba(235,232,225,0.9)'; g.font = font(600, 30); g.fillText(`S${s2 + 1}`, x + 8, T0 - 4);
    }
    g.strokeStyle = 'rgba(160,200,255,0.25)';
    for (const c of TR.crossings) { const x = X(c.i - 0.5); g.beginPath(); g.moveTo(x, T0); g.lineTo(x, B0); g.stroke(); }
    const curve = (arr, col) => { g.strokeStyle = col; g.lineWidth = 5; g.beginPath(); arr.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.stroke(); };
    curve(map.M, 'rgba(150,190,255,0.95)'); curve(map.A, 'rgba(245,242,235,0.95)');
    g.font = font(600, 34); g.textBaseline = 'middle';
    for (const j of TR.jumps) { g.fillStyle = 'rgba(245,242,235,1)'; g.fillText('▲', X(j.i) - 12, Y(map.A[j.i]) - 30); }
    for (const d of TR.drops) { g.fillStyle = 'rgba(245,242,235,1)'; g.fillText('▼', X(d.i) - 12, Y(map.A[d.i]) + 30); }
    // sinyal kalitesi şeridi
    g.textBaseline = 'top'; g.font = font(400, 28); g.fillStyle = 'rgba(200,196,188,0.85)';
    g.fillText('signal quality', L0, B0 + 24);
    for (let i = 0; i < N; i++) { const v = TR.V[i]; g.fillStyle = `rgba(235,232,225,${0.15 + 0.75 * v})`; const w = (R0 - L0) / N; g.fillRect(L0 + i * w + 1, B0 + 64, w - 2, 34 * v + 4); }
    g.fillText(`▲ attention rose ≥15 (${TR.jumps.length}) = crack · ▼ attention fell ≥15 (${TR.drops.length}) = floor splits in two · thin blue lines: attention = meditation (${TR.crossings.length}) · faint windows: signal not clean (${TR.V.filter((v) => v < 0.9).length})`, L0, B0 + 116, R0 - L0);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(R(4.0), R(4.0 * Hh / W)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const wx = 0; const wz = TR.ringEnd + 1.6;
    wall.position.set(R(wx), R(TR.H(wx, wz) + 1.45), R(wz)); wall.rotation.y = Math.atan2(-wx, -wz);
    demoRoot.add(wall);
  }
  // EEG: her kokunun ilk halkasında küçük levha (tavanın altında)
  for (let s = 0; s < 7; s++) {
    const t0 = TR.bounds[s]; const t1 = TR.bounds[s + 1] ?? duration; const r = TR.radiusAt(t0 + 1.5);
    const a = (-60 + s * 20) * Math.PI / 180; const x = Math.sin(a) * r; const z = -Math.cos(a) * r;
    tagAt([{ text: `SCENT ${s + 1}`, size: 70, bold: true }, { text: `${mmss(t0)}–${mmss(t1)}`, size: 38, color: 'rgba(200,196,188,0.85)' }], 0.7, 0.28, x, z, 0.35);
  }
  let focusTick = 0;
  function setFocus() {}
  /** Oynatma sırasında açıklanacak olaylar (main.js gösterir). */
  const events = [];
  for (let s = 0; s < 7; s++) events.push({ t: TR.bounds[s] + 0.2, text: `Scent ${s + 1}: its rings start ${TR.radiusAt(TR.bounds[s]).toFixed(2)} m from the centre` });
  for (const c of TR.crossings) events.push({ t: c.t, text: 'Attention equals meditation: floor and ceiling 1.4 m apart, crouch to pass' });
  for (const j of TR.jumps) events.push({ t: j.t, text: `Attention jumped +${Math.round(j.d)}: a crack opens in the floor` });
  for (const d of TR.drops) events.push({ t: d.t, text: `Attention fell by ${Math.round(-d.d)}: the floor splits in two, then rejoins` });
  events.sort((a, b) => a.t - b.t);

  // (eski nokta katmanı: boyut ayarları için yer tutucu, görünmez)
  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const cloudMat = new THREE.PointsMaterial({ size: SIZE.human.cloud });
  const cloud = new THREE.Points(cloudGeo, cloudMat);
  cloud.visible = false;
  demoRoot.add(cloud);

  // --- toz ve ufuktaki ışık ---
  const DUST = 2500;
  const dust = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dust[i * 3] = R((Math.random() - 0.5) * 50);
    dust[i * 3 + 1] = R(3 + Math.random() * 30);
    dust[i * 3 + 2] = R(Z_ENTRY - Math.random() * (Z_ENTRY - Z_END + 30));
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xcfcfcf, size: SIZE.human.dust, transparent: true, opacity: 0.45 });
  const dustPts = new THREE.Points(dustGeo, dustMat);
  dustPts.frustumCulled = false;
  dustPts.visible = false; // efekt: geometriye odaklanmak için kapalı
  demoRoot.add(dustPts);

  const SUN = 8000;
  const sun = new Float32Array(SUN * 3);
  const SZ = Z_END - 6;
  for (let i = 0; i < SUN; i++) {
    let x; let y; let z;
    if (i < 1300) {
      const ang = (Math.floor(Math.random() * 14) / 14) * Math.PI * 2;
      const r = 1 + Math.pow(Math.random(), 2) * 5;
      x = Math.cos(ang) * r; y = 4 + Math.sin(ang) * r; z = SZ;
    } else {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 2.2) * 2.4;
      x = r * Math.sin(ph) * Math.cos(th); y = 4 + r * Math.cos(ph); z = SZ + r * Math.sin(ph) * Math.sin(th);
    }
    sun[i * 3] = R(x); sun[i * 3 + 1] = R(y); sun[i * 3 + 2] = R(z);
  }
  const sunGeo = new THREE.BufferGeometry();
  sunGeo.setAttribute('position', new THREE.BufferAttribute(sun, 3));
  const sunMat = new THREE.PointsMaterial({ color: 0xffffff, size: SIZE.human.sun, transparent: true, opacity: 0.9, fog: false });
  const sunPts = new THREE.Points(sunGeo, sunMat);
  sunPts.frustumCulled = false;
  sunPts.visible = false; // efekt: geometriye odaklanmak için kapalı
  demoRoot.add(sunPts);

  // --- koku katmanı: molekül bulutları (baş / orta / baz nota) ---
  // KONKA'da uçuculuk artık geometride (kabuk, membran, tortu). Parçacıklar varsayılan olarak kapalı.
  const SHOW_MOLECULES = false;
  const MOL_PER = 500;
  const MOL_COLORS = [[0.75, 0.95, 1.0], [1.0, 0.8, 0.45], [0.85, 0.33, 0.22]];
  const molClasses = MOL_COLORS.map((rgb, cls) => {
    const n = segs.length * MOL_PER;
    const arr = new Float32Array(n * 3);
    const colA = new Float32Array(n * 3);
    const home = new Float32Array(n * 2);
    const ph = new Float32Array(n);
    const sp = new Float32Array(n);
    const hn = new Float32Array(n);
    const segOf = new Uint8Array(n);
    segs.forEach((sg, si) => {
      const z0 = zOfFi(segBounds[si] / WIN), z1 = zOfFi((segBounds[si + 1] ?? duration) / WIN);
      for (let k = 0; k < MOL_PER; k++) {
        const i = si * MOL_PER + k;
        const z = z0 + Math.random() * (z1 - z0);
        const w = 1.0;
        home[i * 2] = (Math.random() * 2 - 1) * Math.max(0.4, w * 0.85);
        home[i * 2 + 1] = z;
        ph[i] = Math.random() * Math.PI * 2;
        sp[i] = cls === 0 ? 0.35 + Math.random() * 0.6 : cls === 1 ? 0.2 + Math.random() * 0.3 : 0.05 + Math.random() * 0.08;
        hn[i] = Math.random();
        segOf[i] = si;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    const mat = new THREE.PointsMaterial({
      size: SIZE.human.mol[cls], vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = SHOW_MOLECULES;
    demoRoot.add(pts);
    return { cls, rgb, n, arr, colA, home, ph, sp, hn, segOf, geo, mat };
  });

  // --- geri çağırma (recall): yelpazeleyince o kokunun kaydı etrafında yeniden oynar ---
  const echoN = 3200;
  const echoPos = new Float32Array(echoN * 3);
  const echoCol = new Float32Array(echoN * 3);
  const echoDir = new Float32Array(echoN * 3); // birim yön (yukarı ağırlıklı)
  const echoR = new Float32Array(echoN);       // 0.25–1 arası uzaklık oranı
  const echoS = new Float32Array(echoN);       // görünme sırası: dikkat arttıkça daha fazla nokta yanar
  const echoPh = new Float32Array(echoN);
  for (let i = 0; i < echoN; i++) {
    let x; let y; let z; let l;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = Math.hypot(x, y, z); } while (l > 1 || l < 0.05);
    echoDir[i * 3] = x / l; echoDir[i * 3 + 1] = (y / l) * 0.7 + 0.15; echoDir[i * 3 + 2] = z / l;
    echoR[i] = 0.45 + 0.55 * Math.cbrt(Math.random());
    echoS[i] = Math.random();
    echoPh[i] = Math.random() * Math.PI * 2;
  }
  const echoGeo = new THREE.BufferGeometry();
  echoGeo.setAttribute('position', new THREE.BufferAttribute(echoPos, 3));
  echoGeo.setAttribute('color', new THREE.BufferAttribute(echoCol, 3));
  const echoMat = new THREE.PointsMaterial({
    size: SIZE.human.rise, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const echo = new THREE.Points(echoGeo, echoMat);
  echo.frustumCulled = false;
  echo.visible = false;
  demoRoot.add(echo);
  const RECALL_SPEED = 5; // kayıt 5 kat hızlı yeniden oynar (~40 sn → ~8 sn)
  let recall = null;      // { seg, t, alpha, done }

  // beden ve sol el durumu (main.js'ten)
  let waftLevel = 0;    // 0…1 sol elle yelpazeleme
  let T = 0;            // molekül saati
  const nose = new THREE.Vector3();
  let scentInfo = { seg: -1, f: 0, top: 0, middle: 0, base: 0, adapt: 1, layer: 'top' };

  // --- şimdiki an: bedenin ayağının altında küçük bir halka (kaydın nerede olduğunu gösterir) ---
  const SCAN_N = 48;
  const scanArr = new Float32Array(SCAN_N * 2 * 3);
  const scanGeo = new THREE.BufferGeometry();
  scanGeo.setAttribute('position', new THREE.BufferAttribute(scanArr, 3));
  const scan = new THREE.LineSegments(scanGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  scan.frustumCulled = false;
  demoRoot.add(scan);
  function setScan(x, z) {
    const y = 0.02;
    for (let i = 0; i < SCAN_N; i++) {
      const a = (i / SCAN_N) * Math.PI * 2; const b = ((i + 1) / SCAN_N) * Math.PI * 2;
      scanArr.set([R(x + Math.sin(a) * 0.35), R(y), R(z + Math.cos(a) * 0.35), R(x + Math.sin(b) * 0.35), R(y), R(z + Math.cos(b) * 0.35)], i * 6);
    }
    scanGeo.attributes.position.needsUpdate = true;
  }

  // --- yazılar ---
  const intro = makeLabel([
    { text: 'SCENT TERRAIN · SCENT EEG', size: 58, bold: true },
    { text: 'Student_A · 4 min 44 s · 7 scents', size: 30, color: 'rgba(200,196,188,0.85)' },
    { text: 'An endless terrain of contour lines. Height = real altitude ÷ 200; the ground is sea level.', size: 25 },
    { text: 'The Datça Peninsula, abstracted: limestone west (Karadağ 786 m), volcanic east (Bozdağ 1,174 m)', size: 22 },
    { text: 'Three Datça plants as the three notes: sage (top), thyme (middle), almond (base, the carrier oil)', size: 22 },
    { text: 'Their form follows their morphology, molecule, weight and climate: read the plates at each one', size: 22 },
    { text: 'Here the recording spreads in rings: the floor is attention, the ceiling is meditation', size: 22 },
    { text: 'From the rings, 21 flows walled with dots lead each scent\'s notes to the three plants', size: 22 },
    { text: 'On a plant\'s land: wave to your face and the ground lifts as its scent would · crouch and a pit fills with it', size: 22, color: 'rgba(200,196,188,0.85)' },
  ], 3.2, 1.55);
  intro.position.set(R(-2.4), R(TR.H(-2.4, 1.6) + 1.7), R(1.6));
  intro.rotation.y = Math.PI / 2 + 0.6;
  demoRoot.add(intro);

  const bounds = segBounds;
  if (dataError) {
    const err = makeLabel([{ text: 'Could not load EEG data', size: 56, bold: true, color: '#ff8a80' }], 3, 0.4);
    err.position.set(0, R(1.6), R(3));
    demoRoot.add(err);
  }

  // --- görünüm ---
  let mode = ViewMode.HUMAN;
  function applySizes() {
    const sz = SIZE[mode];
    cloudMat.size = sz.cloud;
    for (const m of molClasses) m.mat.size = sz.mol[m.cls] * (m.cls === 2 ? 1 + 0.6 * body.crouch : 1);
    echoMat.size = sz.rise * 1.1;
  }
  function setMode(next) {
    mode = next;
    const s = worldScaleFor(mode);
    worldRoot.scale.setScalar(s);
    const sz = SIZE[mode];
    cloudMat.size = sz.cloud; dustMat.size = sz.dust; sunMat.size = sz.sun;
    applySizes();
    if (mode === ViewMode.HUMAN) {
      worldRoot.position.set(0, 0, 0);
      worldRoot.rotation.set(0, 0, 0);
      scene.fog.density = 0.035;
      env.visible = false;
    } else {
      // Maket masanın üstünde, uzun ekseni ileri doğru (-Z) uzanır.
      worldRoot.rotation.set(0, 0, 0);
      const centerZ = R((Z_ENTRY + Z_END) / 2);
      worldRoot.position.set(0, TABLE_TOP + 0.002, table.position.z - centerZ);
      scene.fog.density = 0.0;
      env.visible = true;
    }
    worldRoot.updateMatrixWorld(true);
  }

  function spawn(m = mode) {
    if (m === ViewMode.HUMAN) {
      const p = new THREE.Vector3(0, 0, R(SPAWN_Z));
      worldRoot.updateMatrixWorld(true);
      modelRoot.localToWorld(p);
      return { x: p.x, z: p.z, yaw: Math.PI / 2, pitch: 0 }; // batıya, sedir ve lavantaya bakarak
    }
    return { x: 0, z: 0.4, yaw: 0, pitch: -0.5 };
  }

  const _p = new THREE.Vector3();
  /** Dünya konumunu gerçek tünel koordinatına çevirir. */
  function toReal(worldPos) {
    _p.copy(worldPos);
    modelRoot.worldToLocal(_p);
    return { x: _p.x * SCALE_DENOMINATOR, z: _p.z * SCALE_DENOMINATOR };
  }

  /** Bulunduğun yerin anı: kayıt mekâna yayıldığı için en yakın yol noktası. */
  let near_ = { t: 0, dist: 0 };
  function momentAt(worldPos) {
    if (worldPos) { const { x, z } = toReal(worldPos); near_ = TR.timeAt(x, z); }
    const t = near_.t;
    const fi = t / WIN;
    const i = Math.min(N - 1, Math.floor(fi));
    const segIndex = segmentIndexAt(Math.min(t, duration - 0.01));
    return {
      entrance: false, fi, t, segIndex, off: near_.dist,
      seg: segIndex >= 0 ? segs[segIndex] : null,
      attention: map.A[i], meditation: map.M[i],
      openness: 0, calm: calmStrengthAt(fi, map),
      ...sectionInfo(t),
    };
  }

  /** Panel özeti: bulutun sınırları, katmanlar, boğum ve yırtık, bedenin değişiklikleri. */
  function sectionInfo(t) {
    const tt = Math.min(Math.max(0, t), duration - 0.01);
    const i = Math.min(N - 1, Math.floor(tt / WIN));
    const near = TR.crossings.some((c) => Math.abs(c.t - tt) < 1.5);
    const j = TR.jumps.find((q) => Math.abs(q.t - tt) < 1.6);
    const dp = TR.drops.find((q) => tt >= q.t - 0.5 && tt < q.t + TR.R.splitSpan * WIN);
    return {
      gap: (TR.R.ceilBase + TR.Ms[i] * TR.R.ceilPer) - TR.As[i] * TR.R.floorPer, yA: map.A[i], yM: map.M[i], pinch: near,
      split: j ? { jump: j.d, gap: TR.R.crackDepth } : null, fault: j ? { jump: j.d } : null, drop: dp ? { d: dp.d } : null, valid: TR.V[i],
      splits: TR.jumps.length, joins: TR.crossings.length, permeable: 0,
      parted: changes.parted, folded: changes.folded, scattered: changes.scattered, piled: changes.piled,
      pile: 0,
    };
  }

  /** Duvar yok: her yöne yürünür (duvarlar bedenin arkasında oluşur). */
  function canStepWorld() { return true; }

  /** Zemin düz (y = 0): mekânı elemanlar kurar, zemin değil. */
  const _f = new THREE.Vector3(); const _o = new THREE.Vector3();
  function floorAtWorld(worldPos) {
    const { x, z } = toReal(worldPos);
    worldRoot.updateMatrixWorld(true);
    _f.set(0, R(TR.H(x, z)), 0); modelRoot.localToWorld(_f);
    _o.set(0, 0, 0); modelRoot.localToWorld(_o);
    return _f.y - _o.y;
  }

  /** main.js uyumu: bulunduğun yerin kokusu. */
  function roomAt(worldPos) {
    const m = momentAt(worldPos);
    return m.segIndex;
  }
  /** Rahat anlarda yürüme yavaşlar (1 = normal). */
  function speedFactorAtPos() {
    return 1; // eski tünel kuralı (meditasyon ≥ 60 → yavaşlama) kaldırıldı: gerekçesizdi
  }

  /** main.js uyumu: zaman atlaması bir şey kurmaz (mekân hazır). */
  function setTime() {}
  /** Bedenin değişikliklerini geri al: sahneyi yeniden yükle. */
  function clearTrace() { location.reload(); }
  let playT = 0;
  function update(dt, viewerWorldPos, t = playT) {
    clock += dt;
    playT = Math.max(0, Math.min(duration, t));
    { const r = TR.radiusAt(playT); setScan(-r, 0); }
    if (viewerWorldPos && mode === ViewMode.HUMAN) {
      const p = toReal(viewerWorldPos);
      if (Math.hypot(p.x - terC.x, p.z - terC.z) > 14) rebuildTerrain(p.x, p.z);
      crouchDig(p.x, p.z);
      updatePool(dt);
      waftLift(dt, p.x, p.z);
    }
    updateLayer();
    updateScent(dt, viewerWorldPos);
    updateRecall(dt, viewerWorldPos);
    for (const B of POOLS) { if (B.geo) B.geo.setDrawRange(0, B.n); flushBuf(B); }
  }

  // ÇÖMELMEK: 0,6 sn çömelince (ya da iki el aşağıda) zemin çöker ve bir çukur açılır. Koku buharları havadan ağırdır
  // (buhar yoğunluğu havanın ~4,7–7 katı): çukura akar ve birikir. Ne kadar ve ne kadar süre: bitkinin kimyası.
  //   sedir   en ağır (204 g/mol) → çukur yavaş ve yoğun dolar, kalır
  //   lavanta orta (154 g/mol)    → orta
  //   narenciye en hafif ve en uçucu (136 g/mol) → biraz birikir, hızla buharlaşıp çıkar
  // Bitki arazisinin dışında açılan çukur boş kalır (koku bitkiden gelir).
  let dugThisCrouch = false;
  const pits = [];
  function crouchDig(x, z) {
    if (!body.active) { dugThisCrouch = false; return; }
    if (dugThisCrouch || (body.held || 0) < 0.6) return;
    dugThisCrouch = true;
    const c = TR.addCrater(x, z);
    if (!c) return;
    changes.piled++;
    rebuildTerrain(terC.x, terC.z);
    if (c.site >= 0) { const st = SITES[c.site]; pits.push({ ...c, st, acc: 0, born: clock }); }
  }
  function updatePool(dt) {
    for (const p of pits) {
      const age = clock - p.born; if (age > 40) continue;
      p.acc += dt * (p.st.vapor / 7) * 160;                  // birikme hızı ∝ buhar yoğunluğu
      while (p.acc >= 1 && POOL.n < 59000) {
        p.acc -= 1;
        const a = Math.random() * Math.PI * 2; const r = Math.sqrt(Math.random()) * p.r * 0.8;
        const px = p.x + Math.cos(a) * r; const pz = p.z + Math.sin(a) * r;
        const fill = 0.15 + 0.55 * (p.st.vapor / 7) * Math.random();     // ağır olan dibe yakın, katman katman
        const py = TR.H(px, pz) + fill * p.depth * Math.random();
        const j = vert(POOL, px, py, pz, [0.95, 0.9, 0.8]);
        POOL.home[j * 3] = px; POOL.home[j * 3 + 1] = py; POOL.home[j * 3 + 2] = pz;
        POOL.t0[j] = clock; POOL.life[j] = 4 + 60 * (1 - p.st.volatility);  // uçucu olan kısa yaşar (narenciye ~4 sn, sedir ~49 sn)
      }
    }
    for (let j = 0; j < POOL.n; j++) {
      const age = clock - POOL.t0[j]; const L = POOL.life[j];
      if (age > L) { if (POOL.col[j * 3] > 0) { POOL.col[j * 3] = POOL.col[j * 3 + 1] = POOL.col[j * 3 + 2] = 0; POOL.dirty = true; } continue; }
      const f = age > L - 2 ? (L - age) / 2 : 1;            // buharlaşırken yükselip söner
      setV(POOL, j, POOL.home[j * 3], POOL.home[j * 3 + 1] + Math.max(0, age - (L - 2)) * 0.25, POOL.home[j * 3 + 2]);
      POOL.col[j * 3] = 0.95 * f; POOL.col[j * 3 + 1] = 0.9 * f; POOL.col[j * 3 + 2] = 0.8 * f;
    }
  }
  // YELPAZELEMEK: yalnızca bir bitkinin arazisinde. Altındaki zeminin parçası kopar ve havaya kalkar; nasıl kalktığını
  // uçuculuk belirler (buhar basıncı sırası): narenciye hızlı, yükseğe, geniş ve seyrek · lavanta orta · sedir yavaş, alçak, sık.
  let liftAcc = 0;
  function waftLift(dt, x, z) {
    if (waftLevel <= 0.3) return;
    const k = TR.siteAt(x, z); if (k < 0) return;
    const st = SITES[k]; const v = st.volatility;
    liftAcc += dt * waftLevel * (0.6 + v) * 2.5;
    if (liftAcc < 0.3) return;
    liftAcc = 0;
    const yTop = nose.y - 0.5 + 1.2 * v;                     // narenciye burnun 0,7 m üstüne, sedir 0,2 m altına
    const spread = 0.7 + 1.1 * v;                           // narenciye geniş, sedir dar
    const keep = 0.35 + 0.65 * (1 - v);                     // narenciye seyrek, sedir sık
    const rise = 1.0 + 3.0 * (1 - v);                       // yükselme süresi: narenciye 1 sn, sedir ~3,3 sn
    const h0 = TR.H(x, z); let added = 0;
    for (let gx = -1.1; gx <= 1.1; gx += 0.12) {
      for (let gz = -1.1; gz <= 1.1; gz += 0.12) {
        if (gx * gx + gz * gz > 1.21 || LAYER.n >= 119000 || Math.random() > keep) continue;
        const px = x + gx; const pz = z + gz; const py = TR.H(px, pz);
        const j = vert(LAYER, px, py, pz, [0.9, 0.86, 0.78]);
        LAYER.y0[j] = py; LAYER.y1[j] = yTop + (py - h0); LAYER.t0[j] = clock;
        LAYER.x0 = LAYER.x0 || new Float32Array(120000); LAYER.z0 = LAYER.z0 || new Float32Array(120000); LAYER.sp = LAYER.sp || new Float32Array(120000); LAYER.rt = LAYER.rt || new Float32Array(120000);
        LAYER.x0[j] = x; LAYER.z0[j] = z; LAYER.sp[j] = spread; LAYER.rt[j] = rise;
        added++;
      }
    }
    if (added) changes.folded += added;
  }
  function updateLayer() {
    for (let j = LAYER.n - 1; j >= 0; j--) {
      const rt = LAYER.rt ? LAYER.rt[j] : 2.5;
      const age = clock - LAYER.t0[j]; if (age > rt + 0.5) { if (LAYER.n - j > 3000) break; continue; }
      const u = Math.min(1, age / rt); const e = u * u * (3 - 2 * u);
      const cx = LAYER.x0[j]; const cz = LAYER.z0[j]; const sp = 1 + (LAYER.sp[j] - 1) * e;
      const hx = LAYER.real[j * 3]; const hz = LAYER.real[j * 3 + 2];
      if (u < 1) {
        const bx = LAYER.bx || (LAYER.bx = new Float32Array(120000)); const bz = LAYER.bz || (LAYER.bz = new Float32Array(120000));
        if (age < 0.05 || (bx[j] === 0 && bz[j] === 0)) { bx[j] = hx - cx; bz[j] = hz - cz; }
        setV(LAYER, j, cx + bx[j] * sp, LAYER.y0[j] + (LAYER.y1[j] - LAYER.y0[j]) * e, cz + bz[j] * sp);
      }
    }
  }

  /** Beden: { crouch } (main.js her karede verir). */
  function setBody(v) { body = v; }
  /** Yelpazeleme: düzey 0…1; yakındaki moleküller yüze (burun noktasına) akar. head/look dünya uzayında. */
  function setWaft(level, headWorld, look) {
    waftLevel = level;
    if (level <= 0 || !headWorld) return;
    nose.set(headWorld.x + look.x * 0.15, headWorld.y - 0.05, headWorld.z + look.z * 0.15);
    modelRoot.worldToLocal(nose);
    nose.multiplyScalar(SCALE_DENOMINATOR); // gerçek metre
  }
  const _v = new THREE.Vector3();
  function updateScent(dt, viewerWorldPos) {
    const e = 0;
    const crouch = body.crouch || 0;
    T += dt;
    let vz = 0;
    if (viewerWorldPos) { _v.copy(viewerWorldPos); modelRoot.worldToLocal(_v); vz = _v.z * SCALE_DENOMINATOR; }
    const sniffAmt = Math.min(0.9, waftLevel * 0.95);
    // her bölümün uçuculuk durumu (oynatılan zamana göre)
    const states = segRange.map(([s0, s1]) => volatilityAt((playT - s0) / Math.max(1, s1 - s0)));
    const cur = segmentIndexAt(playT);
    const layerMul = [1 - 0.65 * crouch, 1 - 0.2 * crouch, 1 + 1.4 * crouch];
    for (const M of (SHOW_MOLECULES ? molClasses : [])) {
      const { arr, colA, home, ph, sp, hn, segOf, rgb, cls, n } = M;
      const key = cls === 0 ? 'top' : cls === 1 ? 'middle' : 'base';
      for (let i = 0; i < n; i++) {
        const si = segOf[i];
        const hx = home[i * 2], hz = home[i * 2 + 1];
        if (Math.abs(hz - vz) > 45) { colA[i * 3] = colA[i * 3 + 1] = colA[i * 3 + 2] = 0; continue; }
        const st = states[si];
        const b = Math.min(1.6, st[key] * st.adapt * layerMul[cls]);
        let x; let y; let z;
        const p = ph[i];
        if (cls === 0) {
          y = (hn[i] * 5 + sp[i] * T) % 5;
          x = hx + Math.sin(T * 0.9 + p) * 0.25 * (1 + 2 * e);
          z = hz + Math.cos(T * 0.7 + p) * 0.25 * (1 + 2 * e);
        } else if (cls === 1) {
          y = 0.9 + 1.2 * hn[i] + 0.35 * Math.sin(T * 0.5 + p);
          x = hx + Math.sin(T * 0.35 + p) * 0.6 * (1 + 2 * e);
          z = hz + Math.cos(T * 0.3 + p) * 0.6 * (1 + 2 * e);
        } else {
          const cyc = (hn[i] + (sp[i] * T) / 1.6) % 1;
          y = Math.max(0.04, 1.5 * (1 - cyc * 1.45));
          x = hx + Math.sin(p + T * 0.1) * 0.08;
          z = hz + Math.cos(p + T * 0.1) * 0.08;
        }
        if (e > 0.02) {
          x += e * 0.6 * Math.sin(T * 3.1 + p * 5);
          y += e * 0.4 * Math.sin(T * 2.3 + p * 3);
        }
        if (sniffAmt > 0) {
          const dx = nose.x - x, dy = nose.y - y, dz = nose.z - z;
          const k = sniffAmt * Math.exp(-(dx * dx + dy * dy + dz * dz) / 6);
          x += dx * k; y += dy * k; z += dz * k;
        }
        arr[i * 3] = R(x); arr[i * 3 + 1] = R(y); arr[i * 3 + 2] = R(z);
        colA[i * 3] = rgb[0] * b; colA[i * 3 + 1] = rgb[1] * b; colA[i * 3 + 2] = rgb[2] * b;
      }
      M.geo.attributes.position.needsUpdate = true;
      M.geo.attributes.color.needsUpdate = true;
    }
    applySizes();
    const st = cur >= 0 ? states[cur] : { top: 0, middle: 0, base: 0, adapt: 1 };
    const f = cur >= 0 ? (playT - segRange[cur][0]) / Math.max(1, segRange[cur][1] - segRange[cur][0]) : 0;
    scentInfo = {
      seg: cur, f, top: st.top, middle: st.middle, base: st.base, adapt: st.adapt,
      layer: crouch > 0.5 ? 'base' : crouch > 0.2 ? 'middle' : 'top',
      wafting: sniffAmt > 0.05,
    };
  }
  const scentState = () => scentInfo;

  /** Bulunulan kokunun kaydını geri çağır (yeniden oynat). */
  function startRecall(segIndex) {
    if (segIndex < 0 || segIndex >= segRange.length) return false;
    if (recall && !recall.done && recall.seg === segIndex) return false;
    recall = { seg: segIndex, t: segRange[segIndex][0], alpha: recall ? recall.alpha : 0, done: false };
    return true;
  }
  function updateRecall(dt, viewerWorldPos) {
    if (!recall) { echo.visible = false; return; }
    const [t0, t1] = segRange[recall.seg];
    if (!recall.done) {
      recall.t += dt * RECALL_SPEED;
      if (recall.t >= t1) { recall.t = t1; recall.done = true; }
    }
    const target = recall.done ? 0 : 1;
    recall.alpha += (target - recall.alpha) * (1 - Math.exp(-dt * (recall.done ? 1.2 : 4)));
    if (recall.done && recall.alpha < 0.02) { recall = null; echo.visible = false; return; }
    echo.visible = true;
    const fi = recall.t / WIN;
    const o = sampleAt(map.O, fi);
    const en = sampleAt(map.E, fi);
    const calm = calmStrengthAt(fi, map);
    // gerçek metre cinsinden baş konumu (bulutun merkezi)
    let cx = 0, cy = 1.4, cz = 0;
    if (viewerWorldPos) { _v.copy(viewerWorldPos); modelRoot.worldToLocal(_v); cx = _v.x * SCALE_DENOMINATOR; cy = Math.max(0.6, _v.y * SCALE_DENOMINATOR - 0.1); cz = _v.z * SCALE_DENOMINATOR; }
    const spread = 1.0 + 4.5 * o;               // meditasyon → yayılma (m)
    const lit = 0.12 + 0.88 * Math.pow(en, 1.2); // dikkat → yanan nokta oranı
    const red = Math.pow(Math.max(0, en - 0.45) / 0.55, 1.2);
    const tsec = recall.t;
    for (let i = 0; i < echoN; i++) {
      const on = echoS[i] < lit ? 1 : Math.max(0, 1 - (echoS[i] - lit) * 12); // yumuşak eşik
      const b = recall.alpha * on * (0.55 + 0.45 * Math.sin(tsec * 2 + echoPh[i]) ** 2) * (0.8 + 0.5 * calm);
      const r = echoR[i] * spread;
      const rise = calm * ((tsec * 0.6 + echoPh[i]) % 2.5); // sakin anda yukarı süzülür
      echoPos[i * 3] = R(cx + echoDir[i * 3] * r);
      echoPos[i * 3 + 1] = R(Math.max(0.05, cy + echoDir[i * 3 + 1] * r + rise));
      echoPos[i * 3 + 2] = R(cz + echoDir[i * 3 + 2] * r);
      const wr = calm; // sakin an: beyaza çek
      echoCol[i * 3] = b * ((0.65 + 0.35 * red) * (1 - wr) + wr);
      echoCol[i * 3 + 1] = b * ((0.9 - 0.65 * red) * (1 - wr) + wr);
      echoCol[i * 3 + 2] = b * ((1.0 - 0.75 * red) * (1 - wr) + wr);
    }
    echoGeo.attributes.position.needsUpdate = true;
    echoGeo.attributes.color.needsUpdate = true;
  }
  /** Geri çağırma durumu: { active, seg, t, t0, t1, meditation, attention } ya da null */
  function recallState() {
    if (!recall || recall.done) return null;
    const i = Math.min(N - 1, Math.floor(recall.t / WIN));
    const [t0, t1] = segRange[recall.seg];
    return { active: true, seg: recall.seg, t: recall.t, t0, t1, meditation: map.M[i], attention: map.A[i], progress: (recall.t - t0) / Math.max(1, t1 - t0) };
  }

  function playback() {
    const i = Math.min(N - 1, Math.floor(playT / WIN));
    const segIndex = segmentIndexAt(playT);
    return { t: playT, duration, seg: segIndex >= 0 ? segs[segIndex] : null, row: map.rows[i] };
  }

  /** Kayıttaki bir saniyenin tünel eksenindeki dünya konumu (kamera bu noktaya gider). */
  const _w = new THREE.Vector3();
  function worldPointAtTime(t) {
    worldRoot.updateMatrixWorld(true);
    const r = TR.radiusAt(Math.min(Math.max(0, t), duration - 0.01));
    _w.set(R(-r), R(TR.H(-r, 0)), 0);
    modelRoot.localToWorld(_w);
    return { x: _w.x, y: _w.y, z: _w.z };
  }


  /** Görünüm noktaları için ölçek: maket uzayındaki 1 gerçek metrenin dünya uzunluğu. */
  const metersToWorld = () => worldScaleFor(mode) / SCALE_DENOMINATOR;

  // Tepki testi anları (pencere indeksleri → saniye)
  const argmax = (arr) => arr.indexOf(Math.max(...arr));
  const moments = {
    branch: tr.jumps[0] ? tr.jumps[0].t : 0,                     // ilk ayrılma
    chamber: segBounds[6] + 1,                                   // son koku
    peak: argmax(map.A) * WIN,
  };

  /** .glb/.gltf modeli maket uzayına yükler. units: 'model' (zaten 1:70) | 'real' (gerçek metre). */
  async function loadModel(url, { units = 'real', hideDemo = false } = {}) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    const obj = gltf.scene;
    if (units === 'real') obj.scale.setScalar(1 / SCALE_DENOMINATOR);
    modelRoot.add(obj);
    if (hideDemo) demoRoot.visible = false;
    return obj;
  }

  setMode(mode);

  return {
    worldRoot, modelRoot, demoRoot, segs, map, dataError, duration, moments, bounds,
    setMode, spawn, roomAt, momentAt, speedFactorAt: speedFactorAtPos, update, playback, loadModel,
    setBody, setWaft, scentState, startRecall, recallState,
    worldPointAtTime, metersToWorld,
    sectionAt: sectionInfo, trace: tr, floorAt: floorAtWorld, canStep: canStepWorld, terrain: TR,
    setTime, clearTrace, events,
    get changes() { return changes; },
    get mode() { return mode; },
  };
}
