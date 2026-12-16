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
import { createTerrain, SITES, PLACES, toXZ, groundM } from './terrain.js';
import {
  parseProcessedCsv, buildMapping, sampleAt, segmentize, segmentIndexAt, lapBounds,
  calmStrengthAt, speedFactorAt, MAPPING, LAPS, SCENT_NAMES, SCENT_VOLATILITY, SCENT_OIL, oilDensity,
} from './eeg-data.js';

const R = (m) => m / SCALE_DENOMINATOR; // gerçek metre → maket birimi
const STEP = MAPPING.metersPerWindow;
const WIN = MAPPING.windowSeconds;
const Z_ENTRY = 1;           // başlangıç noktası (0, 0)
const X_FIELD = 24;          // tünel dışındaki zeminin yarı genişliği
const BG = 0x0b1711;   // koyu yeşil sis
const PALETTES = { nokta: { bg: 0x000000, id: 3 }, soyut: { bg: 0x020405, id: 2 }, yesil: { bg: 0x0b1711, id: 0 }, kahve: { bg: 0x1b2026, id: 1 } };
let PAL = (() => { try { const q = new URLSearchParams(location.search).get('palet') || globalThis.KOKU_PALET; return PALETTES[q] ? q : 'nokta'; } catch { return 'nokta'; } })();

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
  scene.background = new THREE.Color(PALETTES[PAL].bg);
  scene.fog = new THREE.FogExp2(PALETTES[PAL].bg, 0.045);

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
  if (PAL === 'soyut' || PAL === 'nokta') TR.setRough(0.3);   // soyut: Blortasia gibi yumuşak, pürüzsüz biçimler (yükseklik kuralları aynı)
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
  // YÜZEY: katı, ışık alan bir arazi (1:50, gerçek Kargı verisi). Üzerine işlenmiş yoğun tarama çizgileri hacmi sarar:
  // her 5 cm (2,5 m rakım) ince çizgi, her 1 m (50 m) parlak çizgi. Çizgiler ışıkta parlar, gölgede kararır; kıvrımlarda ışık birikir.
  const GOLD = [1.0, 0.7, 0.36];
  const lineUniforms = { uScale: { value: R(1) }, uSpacing: { value: 0.02 }, uGlow: { value: 1.0 }, uLine: { value: new THREE.Color(1.0, 0.72, 0.42) } };
  // YOSUN: amorf, yumuşak, gerçekçi yeşil arazi. Yüzeye ince, kumlu bir doku (yosun) ve suda kıpırdayan ışık.
  const mossUniforms = { uScale: { value: R(1) }, uTime: { value: 0 }, uMap: { value: 0 }, uPal: { value: PALETTES[PAL].id }, uRing: { value: new THREE.Vector2(0, 1) }, uA: { value: new Array(96).fill(0) }, uM: { value: new Array(96).fill(0) }, uNW: { value: 0 }, uFog: { value: new THREE.Color(PALETTES[PAL].bg) }, uPart: { value: 0 }, uLift: { value: 0 }, uViewer: { value: new THREE.Vector2() }, uOpen: { value: new Array(32).fill(0) } };
  let gestureState = { open: 0, up: 0 };
  function scanMaterial({ side = THREE.FrontSide } = {}) {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, mossUniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;\nvarying vec2 vXZ;\nattribute float rel;\nattribute float cutA; attribute float cidA; attribute float pthA;\nvarying float vPth;\nuniform float uScale; uniform float uPart; uniform vec2 uViewer; uniform float uOpen[32];')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          if (cidA >= 0.0) objectNormal = normalize(mix(objectNormal, vec3(0.0, 1.0, 0.0), (1.0 - uOpen[int(cidA + 0.5)]) * step(0.02, cutA)));`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float d = distance(position.xz / uScale, uViewer); float f = smoothstep(1.8, 4.0, d) * (1.0 - smoothstep(14.0, 22.0, d));
            transformed.y -= rel * uScale * uPart * 0.85 * f; }      // kollar açık: dağlar alçalır, vadi açılır
          if (cidA >= 0.0) transformed.y += cutA * uScale * (1.0 - uOpen[int(cidA + 0.5)]);   // yarık: dikkat düşünce açılır, meditasyonla kapanır
          vH = transformed.y; vXZ = transformed.xz; vPth = pthA;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying float vH; varying vec2 vXZ; varying float vPth; uniform float uScale; uniform float uTime; uniform float uMap; uniform float uPart; uniform vec2 uViewer; uniform float uPal; uniform vec2 uRing; uniform float uA[96]; uniform float uM[96]; uniform float uNW;
        float thinL(float f){ float w = max(fwidth(f), 1e-4); return 1.0 - min(abs(fract(f - 0.5) - 0.5) / w, 1.0); }
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <fog_fragment>', `
          vec2 xz = vXZ / uScale; float hh = vH / uScale;
          float n1 = vn(xz * 1.7); float n2 = vn(xz * 7.0); float n3 = vn(xz * 31.0);
          float fuzz = 0.62 + 0.5 * n1 + 0.28 * n2 + 0.22 * n3;            // yosun: tümsekli, kumlu doku
          if (uPal > 0.5 && uPal < 1.5) {   // kahve: mısır püskülü gibi lifli doku; açık taşlarda gözenekler
            float ang = vn(xz * 0.35) * 6.283; vec2 dir = vec2(cos(ang), sin(ang));
            float fib = vn(vec2(dot(xz, dir) * 55.0, dot(xz, vec2(-dir.y, dir.x)) * 4.0));
            fuzz = 0.55 + 0.35 * n1 + 0.55 * fib;
            float pale = smoothstep(0.32, 0.45, dot(gl_FragColor.rgb, vec3(0.333)) / max(0.001, dot(vec3(1.0), vec3(0.333))));
            float pit = smoothstep(0.62, 0.72, vn(xz * 9.0)) * 0.55;
            fuzz = mix(fuzz, 0.95 - pit + 0.1 * n2, pale);
          }
          gl_FragColor.rgb *= fuzz;
          float water = 1.0 - smoothstep(0.004, 0.03, hh);                  // deniz ve kıyı suyu: parlak, kıpırdayan
          float shimmer = 0.55 + 0.45 * vn(xz * 3.0 + vec2(uTime * 0.25, uTime * 0.17)) + 0.5 * pow(vn(xz * 14.0 + uTime * 0.6), 6.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, (uPal > 0.5 && uPal < 1.5 ? vec3(0.5, 0.56, 0.6) : vec3(0.62, 0.74, 0.58)) * shimmer, water * 0.85);
          if (uPal > 1.5 && uPal < 2.5) {
            // SOYUT: akış çizgileri (akış fonksiyonu psi'nin eş değer çizgileri = bir akışın akım çizgileri).
            // Çizgiler arazinin yükseltisini sarar; girdap = meditasyonun düşüklüğü; renk = o saniyede hangisi yüksek:
            // dikkat (limon yeşili) ya da meditasyon (camgöbeği). Yüzeyin kendisi karanlık (Gloam).
            float rr = length(xz); float fi = (rr - uRing.x) / uRing.y - 0.5;
            float inRec = step(-0.5, fi) * step(fi, uNW - 0.5);
            int ii = int(clamp(fi, 0.0, uNW - 1.0)); float Av = uA[ii]; float Mv = uM[ii];
            float swirl = mix(0.35, 0.3 + 1.3 * (1.0 - Mv / 100.0), inRec);
            vec2 q = xz * 0.14;
            for (int it = 0; it < 3; it++) {   // alan bükme: akış girdaplanır
              float an = (vn(q * 0.9 + float(it) * 5.3) - 0.5) * 6.283 * swirl;
              q += vec2(cos(an), sin(an)) * (0.55 - 0.12 * float(it)) * swirl;
            }
            float psi = vn(q * 1.2) * 2.0 + vn(q * 2.6 + 1.7) * 0.7 + hh * 0.06;
            float fw1 = fwidth(psi * 7.0); float fw2 = fwidth(psi * 22.0);
            float L1 = thinL(psi * 7.0) * (1.0 - smoothstep(0.45, 1.3, fw1));
            float L2 = thinL(psi * 22.0 + 0.37) * 0.55 * (1.0 - smoothstep(0.35, 1.0, fw2));
            float L3 = thinL(psi * 60.0 + 0.71) * 0.45 * (1.0 - smoothstep(0.3, 0.9, fwidth(psi * 60.0)));   // yakından: ince lifler
            float far = smoothstep(0.4, 1.4, fw1);   // uzaktan: çizgiler tek tek seçilmez, ortalama ışıltıları kalır
            float strand = 0.45 + 0.55 * vn(vec2(psi * 45.0, (xz.x + xz.y) * 0.9));
            vec3 lc = mix(vec3(0.62, 0.95, 0.22), vec3(0.15, 0.78, 0.92), smoothstep(-10.0, 10.0, Mv - Av));
            lc = mix(vec3(0.62, 0.66, 0.68), lc, inRec);
            float body = dot(gl_FragColor.rgb, vec3(0.333));
            vec3 col = vec3(0.010, 0.014, 0.018) + vec3(body) * 0.05;
            col += lc * ((L1 * 1.4 + L2 * 1.3 + L3) * strand + far * 0.22) * mix(0.35, 1.0, inRec);
            col += vec3(0.85, 0.9, 0.95) * vPth * (0.015 + 0.6 * thinL(psi * 18.0) * (1.0 - smoothstep(0.35, 1.0, fwidth(psi * 18.0))));   // patika: beyaz lif demeti
            float rip = thinL(xz.y * 1.4 + 2.0 * vn(xz * 0.3 + uTime * 0.05)) * (1.0 - smoothstep(0.3, 1.0, fwidth(xz.y * 1.4)));
            col = mix(col, vec3(0.008, 0.012, 0.016) + vec3(0.15, 0.6, 0.75) * rip * 0.25, water);
            gl_FragColor.rgb = col;
          }
          if (uPal > 2.5) gl_FragColor.rgb = vec3(0.0);   // NOKTA BULUTU: yüzey görünmez (yalnız arkadaki noktaları örter); arazi noktalardan okunur
          if (uMap > 0.5) {   // perspektif / plan: haritadaki gibi eş yükselti çizgileri (her 10 m ince, her 50 m altın)
            float c1 = thinL(hh / 0.2) * (1.0 - water); float c2 = thinL(hh) * (1.0 - water);
            gl_FragColor.rgb = gl_FragColor.rgb * 1.6 + vec3(0.75, 0.85, 0.7) * c1 * 0.35 + vec3(1.0, 0.78, 0.42) * c2 * 0.9;
          }
          #include <fog_fragment>`);
    };
    return m;
  }
  // nokta malzemesi: altın veri ağı ve ışık nehri (kıpırdayan, toplamalı)
  const sparkFog = { value: 0.045 };
  // BİTKİ SOYUTLAMASI (tasarım kararı): her koku alanının partikülleri o bitkinin rengini ve biçimini taşır.
  //   0 adaçayı gümüşi yeşil, tüylü yuvarlak yaprak · 1 kekik lila, dört taçlı küçük çiçek · 2 defne yeşil, sivri yaprak
  //   3 gül pembe, beş yaprak · 4 kızılçam reçine amberi, iğne çifti · 5 zeytin sarı-yeşil, ince yaprak · 6 badem beyaz-pembe çiçek
  const PLANT_RGB = [[0.72, 0.88, 0.78], [0.76, 0.56, 1.0], [0.36, 0.88, 0.46], [1.0, 0.42, 0.64], [1.0, 0.6, 0.22], [0.82, 0.86, 0.4], [1.0, 0.9, 0.95]];
  const GLYPH = `float glyph(vec2 pc, float pl, float ph){
      vec2 c = pc * 2.0 - 1.0; float an = ph * 6.2832; c = mat2(cos(an), -sin(an), sin(an), cos(an)) * c;
      float r = length(c); float a = atan(c.y, c.x); int p = int(pl + 0.5);
      if (p == 0) return smoothstep(1.0, 0.55, length(vec2(c.x * 1.5, c.y)));
      if (p == 1) return step(r, 0.45 + 0.45 * abs(cos(2.0 * a))) * step(0.12, r) + step(r, 0.12) * 0.6;
      if (p == 2) return step(abs(c.x), 0.42 * (1.0 - c.y * c.y));
      if (p == 3) return step(r, 0.5 + 0.48 * abs(cos(2.5 * a))) * (0.55 + 0.45 * smoothstep(0.1, 0.6, r));
      if (p == 4) { vec2 n1 = vec2(cos(1.45), sin(1.45)); vec2 n2 = vec2(cos(1.69), sin(1.69)); return step(min(abs(dot(c, n1)), abs(dot(c, n2))), 0.07) * step(r, 1.0) * step(-0.9, c.y); }
      if (p == 5) return step(abs(c.x), 0.2 * (1.0 - c.y * c.y));
      return step(r, 0.62 + 0.3 * cos(5.0 * a)) * (0.7 + 0.3 * step(0.18, r));
    }`;
  const plantOf = (sg, siteK = -1) => (siteK >= 0 ? [6, 3, 0][siteK] : Math.max(0, sg));   // SITES: 0 badem, 1 gül, 2 adaçayı
  function sparkMaterial(sizePx, { lift = 0, drift = 0 } = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { uPlant: { value: PLANT_RGB.map((c) => new THREE.Vector3(...c)) }, uTime: mossUniforms.uTime, uSize: { value: sizePx }, uLiftOn: { value: lift }, uLift: mossUniforms.uLift, uViewer: mossUniforms.uViewer, uScale: mossUniforms.uScale, uDrift: { value: drift }, fogColor: mossUniforms.uFog, fogDensity: sparkFog },
      vertexShader: `attribute vec3 color; attribute float phase; varying vec3 vC; varying float vF; varying float vPl; varying float vPh; uniform vec3 uPlant[7]; uniform float uTime; uniform float uSize; uniform float fogDensity;
        uniform float uLiftOn; uniform float uLift; uniform vec2 uViewer; uniform float uScale; uniform float uDrift;
        void main(){ vec3 p = position;
          if (uLiftOn > 0.5) { float d = distance(p.xz / uScale, uViewer); p.y += uLift * uScale * (2.6 + 0.4 * sin(p.x / uScale * 0.8 + uTime * 0.6)) * (1.0 - smoothstep(4.0, 13.0, d)); }   // kollar yukarı: ağ başının üstüne kalkar
          if (uDrift > 0.5) { float vol = color.r; float hgt = 0.4 + 2.6 * vol; p.y += mod(uTime * (0.06 + 0.5 * vol) + phase * hgt, hgt) * uScale; }   // koku molekülleri uçuculuklarıyla yükselir
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          float tw = 0.55 + 0.45 * sin(uTime * (1.3 + phase) + phase * 40.0);
          vPl = uDrift > 0.5 ? color.b * 10.0 - 1.0 : -1.0; vPh = phase;
          vC = uDrift > 0.5 ? (vPl >= 0.0 ? uPlant[int(vPl + 0.5)] * (0.6 + 0.6 * color.g) : mix(vec3(0.95, 0.75, 0.45), vec3(0.85, 1.0, 0.8), color.r) * color.g) * tw : color * tw; float d = -mv.z; vF = exp(-fogDensity * fogDensity * d * d);
          gl_PointSize = uSize * (0.6 + 0.6 * phase) * (1.0 / max(0.4, d)) * 3.0 * (vPl >= 0.0 ? 2.2 : 1.0); }`,
      fragmentShader: `varying vec3 vC; varying float vF; varying float vPl; varying float vPh; ${GLYPH}
        void main(){ vec2 c = gl_PointCoord - 0.5; float a = vPl >= 0.0 ? glyph(gl_PointCoord, vPl, vPh) : smoothstep(0.5, 0.0, length(c)); if (a < 0.01) discard; gl_FragColor = vec4(vC * a * vF, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
  }
  // NOKTA BULUTU: arazi, bir tarama (point cloud) gibi çok sık, küçük kare noktalardan oluşur. Yakından tek tek noktalar,
  // uzaktan yamaçlar ve patika okunur. Noktalar yüzeyle birlikte hareket eder: yarık açılınca içine düşer, kollar açılınca alçalır.
  // Parlaklık = yamacın ışığa dönüklüğü (biçim); renk = o saniyede hangisi yüksek: dikkat (sıcak) ya da meditasyon (soğuk). Tasarım kararı.
  function cloudMaterial(thin = 0) {
    return new THREE.ShaderMaterial({
      uniforms: { uTime: mossUniforms.uTime, uScale: mossUniforms.uScale, uPart: mossUniforms.uPart, uViewer: mossUniforms.uViewer, uOpen: mossUniforms.uOpen, fogColor: mossUniforms.uFog, fogDensity: sparkFog, uSize: { value: 0.028 }, uThin: { value: thin }, uMap: mossUniforms.uMap },
      vertexShader: `attribute vec3 color; attribute float cutA; attribute float cidA; attribute float rel; attribute float phase;
        varying vec3 vC; varying float vF; uniform float uTime; uniform float uScale; uniform float uPart; uniform vec2 uViewer; uniform float uOpen[32]; uniform float fogDensity; uniform float uSize; uniform float uThin; uniform float uMap;
        void main(){ vec3 p = position;
          { float d0 = distance(p.xz / uScale, uViewer); float f = smoothstep(1.8, 4.0, d0) * (1.0 - smoothstep(14.0, 22.0, d0)); p.y -= rel * uScale * uPart * 0.85 * f; }
          if (cidA >= 0.0) p.y += cutA * uScale * (1.0 - uOpen[int(cidA + 0.5)]);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = max(-mv.z, 0.001);
          float dm = d / max(1e-6, length(modelViewMatrix[0].xyz) * uScale);   // metre cinsinden uzaklık
          if (uThin > 0.5 && phase > (uMap > 0.5 ? 0.2 : 1.0) * max(0.22, (7.0 / max(dm, 7.0)) * (7.0 / max(dm, 7.0)))) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // uzakta seyrelir: yakın ve uzak alan aynı sıklıkta görünür
          float tw = 0.82 + 0.18 * sin(uTime * (0.6 + phase * 2.0) + phase * 60.0);
          vC = color * tw * (1.0 + min(dm, 20.0) * 0.03); vF = exp(-fogDensity * fogDensity * d * d);
          gl_PointSize = clamp(uSize * uScale * length(modelViewMatrix[0].xyz) * projectionMatrix[1][1] * 450.0 / d, 1.0, 4.0); }`,
      fragmentShader: `varying vec3 vC; varying float vF; uniform vec3 fogColor; void main(){ gl_FragColor = vec4(mix(fogColor, vC, vF), 1.0); }`,
    });
  }
  function sparkCloud(max, sizePx, opts = {}) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3); const col = new Float32Array(max * 3); const ph = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(geo, sparkMaterial(sizePx, opts)); pts.frustumCulled = false; demoRoot.add(pts);
    let n = 0;
    return {
      pts,
      reset() { n = 0; },
      add(x, y, z, r, g, b, p) { if (n >= max) return; pos[n * 3] = R(x); pos[n * 3 + 1] = R(y); pos[n * 3 + 2] = R(z); col[n * 3] = r; col[n * 3 + 1] = g; col[n * 3 + 2] = b; ph[n] = p; n++; },
      flush() { geo.setDrawRange(0, n); geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.phase.needsUpdate = true; },
    };
  }
  function makeSurface(size, step, yOff, K = 1) {
    const n = Math.round(size / step) + 1;
    const PK = (n - 1) * (n - 1) * K + 120000; const pg = new THREE.BufferGeometry();
    const pP = new Float32Array(PK * 3); const pC = new Float32Array(PK * 3); const pCut = new Float32Array(PK); const pCid = new Float32Array(PK); const pRel = new Float32Array(PK); const pPh = new Float32Array(PK);
    pg.setAttribute('position', new THREE.BufferAttribute(pP, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pC, 3)); pg.setAttribute('cutA', new THREE.BufferAttribute(pCut, 1)); pg.setAttribute('cidA', new THREE.BufferAttribute(pCid, 1)); pg.setAttribute('rel', new THREE.BufferAttribute(pRel, 1)); pg.setAttribute('phase', new THREE.BufferAttribute(pPh, 1));
    const cloud = new THREE.Points(pg, cloudMaterial(K > 6 ? 1 : 0)); cloud.frustumCulled = false; cloud.visible = false; demoRoot.add(cloud);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * n * 3); const col = new Float32Array(n * n * 3); const H = new Float32Array(n * n); const tmp = new Float32Array(n * n); const rel = new Float32Array(n * n); const cutA = new Float32Array(n * n); const cidA = new Float32Array(n * n).fill(-1); const pthA = new Float32Array(n * n);
    const idx = new Uint32Array((n - 1) * (n - 1) * 6); let k = 0;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx[k++] = a; idx[k++] = a + n; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = a + n; idx[k++] = a + n + 1; }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('rel', new THREE.BufferAttribute(rel, 1)); geo.setAttribute('cutA', new THREE.BufferAttribute(cutA, 1)); geo.setAttribute('cidA', new THREE.BufferAttribute(cidA, 1)); geo.setAttribute('pthA', new THREE.BufferAttribute(pthA, 1));
    const mesh = new THREE.Mesh(geo, scanMaterial()); mesh.frustumCulled = false; demoRoot.add(mesh);
    function rebuild(cx, cz, hole = null) {
      cx = Math.round(cx / step) * step; cz = Math.round(cz / step) * step;   // ızgara dünyaya sabit: noktalar yeniden kurulunca kaymaz
      const x0 = cx - size / 2; const z0 = cz - size / 2; const o = step * 0.3;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i * step; const z = z0 + j * step; tmp[j * n + i] = (TR.H(x, z) + TR.H(x + o, z + o) + TR.H(x - o, z + o) + TR.H(x + o, z - o) + TR.H(x - o, z - o)) / 5; }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { H[j * n + i] = tmp[j * n + i]; }
      const rad = Math.max(1, Math.round(1.6 / step));
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const kk = j * n + i; const h = H[kk]; let sm = 0; let c = 0;
        for (let b = -rad; b <= rad; b += Math.max(1, rad >> 1)) for (let a = -rad; a <= rad; a += Math.max(1, rad >> 1)) { const ii = i + a; const jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; sm += H[jj * n + ii]; c++; }
        const fold = Math.max(0, Math.min(1, (sm / c - h) * 1.4)); const ridge = Math.max(0, Math.min(1, (h - sm / c) * 1.4));
        const x = x0 + i * step; const z = z0 + j * step;
        let y = h + yOff;
        if (hole && Math.abs(x - hole.x) < hole.r && Math.abs(z - hole.z) < hole.r) y -= 0.25;   // yakın yüzeyin altına in
        { let cs = 0; let kq = -1; for (const [ax, az] of [[0, 0], [o, o], [-o, o], [o, -o], [-o, -o]]) { const f = TR.fissureAt(x + ax, z + az); cs += f.cut; if (f.k >= 0) kq = f.k; } cutA[kk] = cs / 5; cidA[kk] = cs > 0 ? kq : -1; }
        pos[kk * 3] = R(x); pos[kk * 3 + 1] = R(y); pos[kk * 3 + 2] = R(z); rel[kk] = Math.max(0, TR.relief(x, z) - (TR.relief(x, z) > 0 ? 0 : 0)) * (TR.inChasm(x, z) ? 0 : 1);
        // yosun yeşili: vadiler koyu, yamaçlar yosun, sırtlar zeytin; deniz kenarı soluk
        const sea = h < 0.004 ? 1 : 0; const v = 0.75 + 0.5 * ((Math.sin(x * 0.37 + z * 0.21) + Math.sin(x * 0.11 - z * 0.29)) * 0.25 + 0.5);
        const pth = TR.pathness(x, z); pthA[kk] = pth;                   // patika: sıkışmış toprak, kenarları yumuşak
        let cr; let cg; let cb;
        if (PAL === 'soyut') { cr = cg = cb = sea ? 0.2 : 0.5; }
        else if (sea) { cr = 0.3; cg = 0.36; cb = 0.3; if (PAL === 'kahve') { cr = 0.3; cg = 0.33; cb = 0.36; } }
        else if (PAL === 'kahve') {   // mısır püskülü kahvesi vadiler, açık gözenekli taş sırtlar
          const stone = Math.min(1, ridge * 1.6 + Math.max(0, TR.relief(x, z) - 3) * 0.12);
          cr = (0.32 - 0.08 * fold) * v * (1 - stone) + 0.56 * stone; cg = (0.14 - 0.04 * fold) * v * (1 - stone) + 0.53 * stone; cb = (0.06 - 0.02 * fold) * v * (1 - stone) + 0.48 * stone;
        } else { cr = (0.07 + 0.1 * ridge - 0.03 * fold) * v; cg = (0.13 + 0.12 * ridge - 0.04 * fold) * v; cb = (0.06 + 0.05 * ridge - 0.02 * fold) * v; }
        const pc = PAL === 'kahve' ? [0.46, 0.36, 0.26] : PAL === 'soyut' ? [cr, cg, cb] : [0.26, 0.25, 0.17];
        col[kk * 3] = cr + (pc[0] - cr) * pth * 0.85; col[kk * 3 + 1] = cg + (pc[1] - cg) * pth * 0.85; col[kk * 3 + 2] = cb + (pc[2] - cb) * pth * 0.85;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.rel.needsUpdate = true; geo.attributes.cutA.needsUpdate = true; geo.attributes.cidA.needsUpdate = true; geo.attributes.pthA.needsUpdate = true; geo.computeVertexNormals();
      cloud.visible = PAL === 'nokta'; if (cloud.visible) fillCloud(x0, z0, hole);
    }
    const hsh = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    function fillCloud(x0, z0, hole) {
      const nor = geo.attributes.normal.array; const gx0 = Math.round(x0 / step); const gz0 = Math.round(z0 / step);
      const Lx = -0.45; const Ly = 0.72; const Lz = -0.53; let m = 0;
      const rs = TR.R.ringStart; const rst = TR.R.ringStep; const NW = Math.min(N, map.A.length);
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
        const a = j * n + i; const b = a + 1; const c = a + n; const d = c + 1;
        const cmax = Math.max(cutA[a], cutA[b], cutA[c], cutA[d]); const wall = cmax - Math.min(cutA[a], cutA[b], cutA[c], cutA[d]) > 0.15;   // yarık duvarı: daha çok nokta
        const SK = wall ? K * 4 : K;
        for (let s = 0; s < SK && m < PK; s++) {
          const u = hsh(gx0 + i, gz0 + j, s * 3 + 1); const v = hsh(gx0 + i, gz0 + j, s * 3 + 2); const r3 = hsh(gx0 + i, gz0 + j, s * 3 + 3);
          const xr = x0 + (i + u) * step; const zr = z0 + (j + v) * step;
          if (hole && Math.abs(xr - hole.x) < hole.r - step && Math.abs(zr - hole.z) < hole.r - step) continue;
          let wa; let wb; let wc; let wd; if (u + v < 1) { wa = 1 - u - v; wb = u; wc = v; wd = 0; } else { wa = 0; wb = 1 - v; wc = 1 - u; wd = u + v - 1; }   // ağın kendi üçgenleri üzerinde: noktalar yüzeyin tam üstünde
          const L = (arr, k, st = 1, o = 0) => wa * arr[a * st + o] + wb * arr[b * st + o] + wc * arr[c * st + o] + wd * arr[d * st + o];
          const y = L(pos, 0, 3, 1) + R(0.03);
          const nx = L(nor, 0, 3, 0); const ny = L(nor, 0, 3, 1); const nz = L(nor, 0, 3, 2); const nl = Math.hypot(nx, ny, nz) || 1;
          const lit = Math.max(0, (nx * Lx + ny * Ly + nz * Lz) / nl);
          const pth = L(pthA, 0); const hh = L(H, 0); const sea = hh < 0.004;
          // yoğunluk = biçim: ışığa dönük yamaçlar ve patika sık ve parlak, gölgedekiler seyrek
          const area = nl / Math.max(0.12, Math.abs(ny));   // dik yamaçta yüzey alanı büyük: nokta yüzeyde eşit sıklıkta kalsın
          const keep = sea ? 0.12 : Math.min(1, 0.22 * area + 0.1 * lit + 0.35 * pth); if (r3 > keep && !wall) continue;
          let br = (0.58 + 0.55 * lit) * (0.5 + 0.5 * hsh(gx0 + i, gz0 + j, s + 91)) + 0.45 * pth;
          let cr = 0.88; let cg = 0.9; let cb = 0.95;
          const rr = Math.hypot(xr, zr); const fi = Math.floor((rr - rs) / rst);
          const tint = hsh(gx0 + i, gz0 + j, s + 57);
          if (sea) { cr = 0.25; cg = 0.45; cb = 0.85; br = 0.25 + 0.3 * r3; }
          else if (fi >= 0 && fi < NW && tint < 0.22) {   // kaydın içinde: bazı noktalar o saniyenin baskın değerinin rengini alır
            const dm = map.M[fi] - map.A[fi]; const alt = hsh(gx0 + i, gz0 + j, s + 77) < 0.5;
            if (dm >= 0) { if (alt) { cr = 0.2; cg = 0.75; cb = 0.85; } else { cr = 0.3; cg = 0.42; cb = 1.0; } }
            else { if (alt) { cr = 1.0; cg = 0.62; cb = 0.35; } else { cr = 0.95; cg = 0.6; cb = 0.82; } }
            br = Math.max(br, 0.55);
          } else if (tint < 0.03) { cr = 0.45; cg = 0.55; cb = 1.0; }
          br = Math.min(1.25, br);
          pP[m * 3] = L(pos, 0, 3, 0); pP[m * 3 + 1] = y; pP[m * 3 + 2] = L(pos, 0, 3, 2);
          pC[m * 3] = cr * br; pC[m * 3 + 1] = cg * br; pC[m * 3 + 2] = cb * br;
          pCut[m] = L(cutA, 0); const ci = Math.max(cidA[a], cidA[b], cidA[c], cidA[d]); pCid[m] = pCut[m] > 0 ? ci : -1; pRel[m] = L(rel, 0); pPh[m] = hsh(gx0 + i, gz0 + j, s + 123);
          m++;
        }
      }
      pg.setDrawRange(0, m); for (const k of ['position', 'color', 'cutA', 'cidA', 'rel', 'phase']) pg.attributes[k].needsUpdate = true;
    }
    return { rebuild, mesh, cloud };
  }
  // yakın yüzey ince (yarıklar, halkalar, taç yapraklar görünür), uzak yüzey geniş (tepeler ufukta)
  const NEAR = makeSurface(30, 0.12, 0, 10); const FAR = makeSurface(220, 0.6, -0.02, 4);
  let farC = { x: 1e9, z: 1e9 };
  // ALTIN VERİ AĞI: kaydın üstüne serilmiş düzenli nokta ağı (yükseklikleri = dikkatin dağları). Yarıkta ağ yırtılır.
  const VEIL = sparkCloud(90000, 2.6, { lift: 1 });
  // IŞIK NEHRİ: kaydın zaman yolu, vadilerden akar (oynatınca bu nehir boyunca yürürsün)
  const RIVER = sparkCloud(14000, 3.4);
  function rebuildVeil(cx, cz) {
    VEIL.reset(); const S = 0.16; const half = 15;
    for (let x = cx - half; x < cx + half; x += S) for (let z = cz - half; z < cz + half; z += S) {
      const r = Math.hypot(x, z); if (r > TR.ringEnd + 2) continue;
      if (TR.inChasm(x, z)) continue;
      const rel = TR.relief(x, z); const y = TR.H(x, z) + 0.06 + 0.05 * rel;
      const fade = 1 - Math.min(1, Math.max(0, (r - TR.ringEnd) / 2));
      const b = (0.75 + 0.12 * rel) * fade;
      VEIL.add(x, y, z, 1.0 * b, 0.78 * b, 0.42 * b, ((x * 7.13 + z * 3.71) % 1 + 1) % 1);
    }
    VEIL.flush();
  }
  // KOKU MOLEKÜLLERİ: her koku bölümünde o bitkinin molekülleri rotanın üstünde kendi uçuculuğuyla yükselir
  //   adaçayı (hafif) hızlı ve yükseğe, badem (ağır) yavaş ve yere yakın — yürürken bedeninin etrafında
  const SCENTP = sparkCloud(4000, 1.8, { drift: 1 });   // seyrek: asıl tepki yelpazeleyince gelir
  function buildScentParticles() {
    SCENTP.reset(); let seed = 23; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 4000; k++) {
      const t = rnd() * (duration - 0.1); const sg = segmentIndexAt(t); const vol = SCENT_VOLATILITY[Math.max(0, sg)] ?? 0.5;
      const q = pathXZ(t); const a = rnd() * Math.PI * 2; const rr = 0.3 + rnd() * 1.8;
      const x = q.x + Math.cos(a) * rr; const z = q.z + Math.sin(a) * rr;
      SCENTP.add(x, TR.H(x, z) + 0.1, z, vol, 0.25 + 0.3 * rnd(), 0, rnd());   // b = 0: havadaki sade noktalar; bitkinin rengi ve biçimi yalnız durup yelpazeleyince gelir
    }
    SCENTP.flush();
  }
  function buildRiver() {
    RIVER.reset(); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 14000; k++) {
      const t = rnd() * (duration - 0.1); const q = pathXZ(t); const a = rnd() * Math.PI * 2; const rr = Math.pow(rnd(), 2) * 0.9;
      const x = q.x + Math.cos(a) * rr; const z = q.z + Math.sin(a) * rr; const b = 0.55 + 0.45 * (1 - rr / 0.9);
      RIVER.add(x, TR.H(x, z) + 0.04 + rnd() * 0.05, z, 0.78 * b, 0.92 * b, 0.74 * b, rnd());
    }
    RIVER.flush();
  }
  function rebuildSurface(cx, cz) {
    NEAR.rebuild(cx, cz); rebuildVeil(cx, cz);
    if (Math.hypot(cx - farC.x, cz - farC.z) > 28) { FAR.rebuild(cx, cz, { x: cx, z: cz, r: 14.4 }); farC = { x: cx, z: cz }; }
  }
  // ışık: kaydın süresi boyunca bir gün döngüsü (tasarım kararı; EEG değeri değil). Kayıt başı şafak, ortası öğle, sonu gece → şafak.
  const hemi = new THREE.HemisphereLight(0x9a8cc0, 0x120a10, 0.6); scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffd9b0, 1.2); scene.add(sunLight); scene.add(sunLight.target);
  function setDaylight(f) {
    const a = f * Math.PI * 2;
    const el = Math.sin(a);
    const day = Math.max(0, el); const tw = Math.max(0, 1 - Math.abs(el) * 3);
    sunLight.position.set(R(Math.cos(a) * -30), R(Math.max(0.6, el * 30)), R(-12));
    sunLight.intensity = 0.35 + 1.4 * day + 0.6 * tw;
    sunLight.color.setRGB(1, 0.62 + 0.33 * day, 0.45 + 0.45 * day);
    hemi.intensity = 0.3 + 0.6 * day + 0.25 * tw;
    hemi.color.setRGB(0.5 + 0.3 * day, 0.62 + 0.3 * day, 0.48 + 0.2 * day); hemi.groundColor.setRGB(0.05, 0.08, 0.05);
  }
  setDaylight(0);
  function rebuildTerrain(cx, cz) {
    rebuildSurface(cx, cz);
    const c = TR.contourPoints(cx, cz, 48);
    TER.n = 0;
    const n = Math.min(c.n, 339000);
    // yüzey artık şekli taşıyor: ara konturlar düşer, 100 m çizgileri kalır; havadaki koku ve duvarlar seyrelir
    const KEEP = [0, 0, 0, 0, 1, 0.6, 0.3, 0, 0, 0.18, 0.15, 0, 0];   // konturlar artık çizgi; noktalar: tavan, halkalar, duvarlar, havadaki koku
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // tür: 0 kontur, 1 her 100 m, 2 tavan (meditasyon), 3 kesişme halkası, 4 lavanta sırası, 5 bez halkası, 6 nehir, 7 deniz seviyesi, 8 koku sınırı
    const KC = [[0.6, 0.57, 0.52], [1.0, 0.95, 0.86], [0.62, 0.7, 0.8], [0.85, 0.92, 1.0], [0.9, 0.86, 0.78], [0.9, 0.86, 0.78], [0.55, 0.66, 0.8], [0.22, 0.21, 0.2], [1.0, 0.95, 0.86], [0.75, 0.72, 0.66], [0.85, 0.81, 0.74], [0.82, 0.6, 0.5], [1.0, 0.8, 0.66]];
    for (let i = 0; i < n; i++) { const kd = c.kind[i]; if (rnd() > KEEP[kd]) continue; vert(TER, c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2], KC[kd]); }
    TER.geo.setDrawRange(0, TER.n);
    TER.dirty = true;
    terC = { x: cx, z: cz };
  }
  rebuildTerrain(0, 0);
  // BEDENİN EKLEDİKLERİ: yelpazeyle havaya kalkan katman ve yürüyüş izi (ikisi de kalıcı).
  const LAYER = makeBuf(120000, 'points'); LAYER.ni = 1; LAYER.y0 = new Float32Array(120000); LAYER.y1 = new Float32Array(120000); LAYER.t0 = new Float32Array(120000);
  const layerMat = new THREE.ShaderMaterial({   // yelpazelenen koku: bitkinin soyut biçimi ve rengi
    uniforms: { uScale: mossUniforms.uScale, fogColor: mossUniforms.uFog, fogDensity: sparkFog },
    vertexShader: `attribute vec3 color; attribute float plant; attribute float phase; varying vec3 vC; varying float vPl; varying float vPh; varying float vF; uniform float uScale; uniform float fogDensity;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float d = max(-mv.z, 0.001);
        vC = color; vPl = plant; vPh = phase; vF = exp(-fogDensity * fogDensity * d * d);
        gl_PointSize = clamp(0.032 * uScale * length(modelViewMatrix[0].xyz) * projectionMatrix[1][1] * 450.0 / d, 2.0, 20.0); }`,
    fragmentShader: `varying vec3 vC; varying float vPl; varying float vPh; varying float vF; ${GLYPH}
      void main(){ float a = glyph(gl_PointCoord, vPl, vPh); if (a < 0.01) discard; gl_FragColor = vec4(vC * a * vF, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  finishFull(LAYER, layerMat);
  LAYER.plant = new Float32Array(120000); LAYER.phs = new Float32Array(120000);
  LAYER.geo.setAttribute('plant', new THREE.BufferAttribute(LAYER.plant, 1)); LAYER.geo.setAttribute('phase', new THREE.BufferAttribute(LAYER.phs, 1)); LAYER.geo.setDrawRange(0, 0);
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
  // Başlangıç: kaydın kendisi, Kargı Koyu'nun dere vadisinde. Üç Datça bitkisi yetiştikleri yamaçlarda.
  const tagAt = (lines, w, h, x, z, up) => placeTag(lines, w, h, x, TR.H(x, z) + up, z);
  tagAt([{ text: 'STUDENT_A · 4:44 · 7 KOKU', size: 64, bold: true }, { text: 'BAŞLANGIÇ 0:00 · patikayı izle', size: 34 }, { text: 'DAĞ YÜKSEKLİĞİ = DİKKAT · VADİ AÇIKLIĞI = MEDİTASYON', size: 32 }, { text: 'YARIK = DİKKAT DÜŞÜŞÜ · MEDİTASYON TOPARLANINCA KAPANIR', size: 32, color: 'rgba(200,196,188,0.9)' }], 1.5, 0.42, -3.2, 1.2, 1.2);
  SITES.forEach((st, k) => {
    const q = TR.sites[k]; const d = Math.hypot(q.x, q.z);
    const ox = q.x - (q.x / d) * 3.4; const oz = q.z - (q.z / d) * 3.4; // eteğinde, başlangıca bakan yüzde
    tagAt([{ text: st.name, size: 120, bold: true }, { text: `${st.place} · ${Math.round(groundM(q.x, q.z) / 10) * 10} m`, size: 42 },
      ...st.lines.map((t) => ({ text: t, size: 30, color: 'rgba(200,196,188,0.85)' })),
      { text: `fed by 7 flows: the ${['base', 'middle', 'top'][k]} note of every scent`, size: 30 }], 3.0, 1.2, ox, oz, 2.4);
  });
  // akışların anahtarı
  // ölçeğin anahtarı: kayıt diskinin kenarında
  tagAt([{ text: 'ölçek 1:50, yatayda ve dikeyde · kuşbakışında her 2,5 m yükseltide ince, her 50 m’de parlak çizgi', size: 34 }, { text: 'gerçek yükselti verisi · koyu düzlük = deniz', size: 30, color: 'rgba(200,196,188,0.85)' }], 2.2, 0.22, -0.5, TR.ringEnd + 1.2, 1.2);
  // pusula ve deniz: haritada yön bulmak için
  tagAt([{ text: 'K ↑ KUZEY', size: 90, bold: true }], 3.2, 0.5, 0, -30, 4);
  { const q = toXZ(36.703, 27.69); placeTag([{ text: 'EGE DENİZİ · KARGI KOYU', size: 90, bold: true }, { text: 'Datça Yarımadası', size: 46 }], 6, 1.1, q.x, 3, q.z); }
  // yer adları: koy ve eski köy (şehir adı yok)
  PLACES.forEach((p) => {
    const q = toXZ(p.lat, p.lon);
    tagAt([{ text: p.name, size: 54, bold: true }, { text: p.note, size: 34, color: 'rgba(200,196,188,0.85)' }], 1.6, 0.36, q.x, q.z, 1.2);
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
    g.fillText(`STUDENT_A · TÜM KAYIT · 4:44 · ${N} pencere × 3 sn`, L0, 22);
    g.font = font(400, 30); g.fillStyle = 'rgba(200,196,188,0.85)';
    g.fillText('dikkat (beyaz) · meditasyon (mavi) · cihazın 0–100 puanları · K1–K7 = kokular', L0, 84);
    g.strokeStyle = 'rgba(200,196,188,0.25)'; g.lineWidth = 2;
    for (const v of [0, 50, 100]) { g.beginPath(); g.moveTo(L0, Y(v)); g.lineTo(R0, Y(v)); g.stroke(); g.fillText(String(v), 30, Y(v) - 16); }
    for (let s2 = 0; s2 < 7; s2++) {
      const i0 = TR.bounds[s2] / WIN; const x = L0 + ((R0 - L0) * i0) / N;
      g.strokeStyle = 'rgba(235,232,225,0.5)'; g.beginPath(); g.moveTo(x, T0 - 10); g.lineTo(x, B0); g.stroke();
      g.fillStyle = 'rgba(235,232,225,0.9)'; g.font = font(600, 30); g.fillText(`K${s2 + 1}`, x + 8, T0 - 4);
    }
    g.strokeStyle = 'rgba(160,200,255,0.25)';
    for (const c of TR.crossings) { const x = X(c.i - 0.5); g.beginPath(); g.moveTo(x, T0); g.lineTo(x, B0); g.stroke(); }
    const curve = (arr, col) => { g.strokeStyle = col; g.lineWidth = 5; g.beginPath(); arr.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.stroke(); };
    curve(map.M, 'rgba(150,190,255,0.95)'); curve(map.A, 'rgba(245,242,235,0.95)');
    g.font = font(600, 34); g.textBaseline = 'middle';
    for (const d of TR.drops) { g.fillStyle = 'rgba(245,242,235,1)'; g.fillText('▼', X(d.i) - 12, Y(map.A[d.i]) + 30); }
    // sinyal kalitesi şeridi
    g.textBaseline = 'top'; g.font = font(400, 28); g.fillStyle = 'rgba(200,196,188,0.85)';
    g.fillText('sinyal kalitesi', L0, B0 + 24);
    for (let i = 0; i < N; i++) { const v = TR.V[i]; g.fillStyle = `rgba(235,232,225,${0.15 + 0.75 * v})`; const w = (R0 - L0) / N; g.fillRect(L0 + i * w + 1, B0 + 64, w - 2, 34 * v + 4); }
    g.fillText(`▼ yarık açılan anlar (${TR.drops.length}) · ince mavi çizgiler: dikkat = meditasyon (${TR.crossings.length}) · soluk pencereler: sinyal temiz değil (${TR.V.filter((v) => v < 0.9).length})`, L0, B0 + 116, R0 - L0);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(R(4.0), R(4.0 * Hh / W)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const wx = 0; const wz = TR.ringEnd + 1.6;
    wall.position.set(R(wx), R(TR.H(wx, wz) + 1.45), R(wz)); wall.rotation.y = Math.atan2(-wx, -wz);
    demoRoot.add(wall);
  }
  // VERİ İŞARETLERİ (referanslardaki gibi: yerden yükselen ince bir çizgi + sayılar).
  //   7 koku: başlangıç halkasında, başlangıçtaki bakış yönüne (batı) dizili; yanında o kokunun her 3 saniyesi (dikkat · meditasyon)
  //   17 yarık: açıldığı saniye (dikkat düşüşü) ve kapandığı saniye (meditasyon)
  const PIN_MAX = 400; const pinPos = new Float32Array(PIN_MAX * 6); let pinN = 0;
  const pinGeo = new THREE.BufferGeometry(); pinGeo.setAttribute('position', new THREE.BufferAttribute(pinPos, 3));
  const pins = new THREE.LineSegments(pinGeo, new THREE.LineBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.55 }));
  const pinLabels = []; pins.frustumCulled = false; demoRoot.add(pins);
  function pinAt(x, z, top, lines, w, h) {
    const g = TR.H(x, z);
    if (pinN < PIN_MAX) { pinPos.set([R(x), R(g), R(z), R(x), R(g + top), R(z)], pinN * 6); pinN++; pinGeo.setDrawRange(0, pinN * 2); pinGeo.attributes.position.needsUpdate = true; }
    const m = placeTag(lines, w, h, x, g + top + h / 2, z); pinLabels.push({ m, x, z }); return m;
  }
  const fmt0 = (v) => String(Math.round(v)).padStart(3, ' ');
  for (let s = 0; s < 7; s++) {
    const t0 = TR.bounds[s]; const t1 = TR.bounds[s + 1] ?? duration; const r = TR.radiusAt(t0) + 0.4;
    const q0 = TR.routeXZ(t0 + 0.6); const q1 = TR.routeXZ(t0 + 2.5); const dl = Math.hypot(q1.x - q0.x, q1.z - q0.z) || 1;
    const x = q0.x - ((q1.z - q0.z) / dl) * 1.5; const z = q0.z + ((q1.x - q0.x) / dl) * 1.5;   // rotanın kenarında, koku başlarken
    const i0 = Math.floor(t0 / WIN); const i1 = Math.min(N - 1, Math.ceil(t1 / WIN) - 1);
    const st = (arr) => { let a = 0; let lo = 1e9; let hi = -1e9; for (let i = i0; i <= i1; i++) { a += arr[i]; lo = Math.min(lo, arr[i]); hi = Math.max(hi, arr[i]); } return `ort. ${Math.round(a / (i1 - i0 + 1))} · en düşük ${Math.round(lo)} · en yüksek ${Math.round(hi)}`; };
    pinAt(x, z, 2.6, [{ text: `KOKU ${s + 1} · ${SCENT_NAMES[s].toLocaleUpperCase('tr')}`, size: 84, bold: true }, { text: `${mmss(t0)} – ${mmss(t1)}`, size: 40 }, { text: `dikkat · ${st(map.A)}`, size: 34, color: 'rgba(255,214,150,0.95)' }, { text: `meditasyon · ${st(map.M)}`, size: 34, color: 'rgba(190,220,255,0.95)' }, { text: `DUR VE KOKLA · uçucu yağ ${SCENT_OIL[s].txt}`, size: 40, bold: true, color: 'rgba(200,255,190,0.98)' }], 0.9, 0.56);
  }
  // direk alt satırları: hangi koku, kaçıncı saniye, o pencerenin değerleri
  const momentLine = (i) => { const t = i * WIN; const sg = Math.max(0, segmentIndexAt(Math.min(t, duration - 0.01))); return `Koku ${sg + 1} · ${SCENT_NAMES[sg]} · ${Math.round(t)}. saniye`; };
  const valuesLine = (i) => `Meditasyon ${Math.round(map.M[i])} · Dikkat ${Math.round(map.A[i])}`;
  for (const dp of TR.drops) {
    const side = (r, off) => { const a = TR.routeAngleAt(r) + off / Math.max(1, r); return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };   // patikanın kenarı
    const pa = side(dp.r0 + 0.3, dp.side * 2.6); const k = TR.drops.indexOf(dp);
    const third = dp.closeI <= dp.i + 1 ? '3 sn içinde kapanır' : `kapanış ${mmss(dp.tClose)}`;
    pinAt(pa.x, pa.z, 1.9, [{ text: `▼ YARIK ${k + 1}/${TR.drops.length} AÇILIR`, size: 58, bold: true }, { text: momentLine(dp.i), size: 36 }, { text: valuesLine(dp.i), size: 36 }, { text: `derinlik ${dp.depthM.toFixed(1).replace('.', ',')} m · ${third}`, size: 30, color: 'rgba(255,200,140,0.95)' }], 0.85, 0.36);
  }
  // kapanış direkleri kaldırıldı: yarık artık anlık (1 m); kapanış zamanı yarık direğinde ve panelde yazar
  if (false) {
    const groups = new Map();
    TR.drops.forEach((dp, k) => { if (!dp.closes || dp.closeI <= dp.i + 1) return; if (!groups.has(dp.closeI)) groups.set(dp.closeI, []); groups.get(dp.closeI).push({ dp, k }); });
    const side = (r, off) => { const a = TR.routeAngleAt(r) + off / Math.max(1, r); return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
    for (const [ci, list] of groups) {
      const dp = list[0].dp; const pb = side(dp.r1, dp.side * 2.6);
      const names = list.map((q) => q.k + 1).join(' + ');
      pinAt(pb.x, pb.z, 1.5, [{ text: `YARIK ${names} KAPANIR`, size: 52, bold: true, color: 'rgba(190,220,255,0.98)' }, { text: momentLine(ci), size: 34 }, { text: valuesLine(ci), size: 34 }], 0.7, 0.3);
    }
  }
  let focusTick = 0;
  function setFocus() {}
  /** Oynatma sırasında açıklanacak olaylar (main.js gösterir). */
  const events = [];
  for (let s = 0; s < 7; s++) events.push({ t: TR.bounds[s] + 0.2, text: `KOKU ${s + 1} · ${SCENT_NAMES[s].toLocaleUpperCase('tr')} başlıyor` });
  for (const c of TR.crossings) events.push({ t: c.t, text: 'Dikkat = meditasyon' });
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
    { text: 'You stand inside the valley of Kargı Koyu at 1:50, true proportions. The hills rise around you; the highest is 14 m here (713 m).', size: 25 },
    { text: 'Kargı Koyu, Datça: real elevation data from the bay to Eski Datça, 8 × 7.4 km, highest point 713 m', size: 22 },
    { text: 'Three Datça plants as the three notes: sage (top), rose (middle), almond (base, the carrier oil)', size: 22 },
    { text: 'Their form follows their morphology, molecule, weight and climate: read the plates at each one', size: 22 },
    { text: 'Here the recording spreads in rings: the floor is attention, the ceiling is meditation', size: 22 },
    { text: 'From the rings, 21 flows walled with dots lead each scent\'s notes to the three plants', size: 22 },
    { text: 'On a plant\'s land: wave to your face and the ground lifts as its scent would · crouch and a pit fills with it', size: 22, color: 'rgba(200,196,188,0.85)' },
  ], 3.2, 1.55);
  intro.position.set(R(-2.4), R(TR.H(-2.4, 1.6) + 1.7), R(1.6));
  intro.rotation.y = Math.PI / 2 + 0.6;
  intro.visible = false; demoRoot.add(intro);   // eski açıklama levhası: veri işaretleri ve kokular artık arazide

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
      scene.fog.density = 0.045;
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
  function canStepWorld(from, to) {   // yarığa bakılır, içine düşülmez; dik kaya yüzüne tırmanılmaz, aralarından yürünür
    if (!to) return true; const p = toReal(to);   // yarığa düşülebilir; dışarı yalnızca yarığın kapanan ucundan çıkılır
    if (!from) return true; const q = toReal(from); const d = Math.hypot(p.x - q.x, p.z - q.z) || 1e-3;
    if (TR.fissureAt(q.x, q.z).cut > 0.05 || TR.pathness(p.x, p.z) > 0.3) return true;   // yarıktan ve patikadan her zaman çıkılır
    const fl = (x, z) => { const f = TR.fissureAt(x, z); return TR.H(x, z) + (f.k >= 0 ? f.cut * (1 - crackOpen[f.k]) : 0); };
    return (fl(p.x, p.z) - fl(q.x, q.z)) / d < 1.2;
  }

  /** Zemin düz (y = 0): mekânı elemanlar kurar, zemin değil. */
  const _f = new THREE.Vector3(); const _o = new THREE.Vector3();
  function floorAtWorld(worldPos) {
    const { x, z } = toReal(worldPos);
    worldRoot.updateMatrixWorld(true);
    const fz = TR.fissureAt(x, z); const closedUp = fz.k >= 0 ? fz.cut * (1 - crackOpen[fz.k]) : 0;   // kapalı yarığın üstünden yürünür, açıkken düşülür
    _f.set(0, R(TR.H(x, z) + closedUp), 0); modelRoot.localToWorld(_f);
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
  // ZAMAN PENCERESİ (kolları açmak): bulunduğun saniyenin çevresindeki ±W saniyenin dikkat (altın) ve meditasyon (mavi)
  // eğrisi patikanın üstünde belirir. W = 10 sn (kollar az açık) … 60 sn (tam açık). Yükseklik: 0 puan = 0,4 m, 100 puan = 2,4 m.
  // Bu bir okuma aracıdır (arayüz kararı): veri değişmez, görünen zaman aralığı genişler.
  let lookMap = 0;
  const TW_MAX = 260; const twPos = new Float32Array(TW_MAX * 2 * 2 * 3 + 40 * 2 * 3); const twCol = new Float32Array(twPos.length);
  const twGeo = new THREE.BufferGeometry(); twGeo.setAttribute('position', new THREE.BufferAttribute(twPos, 3)); twGeo.setAttribute('color', new THREE.BufferAttribute(twCol, 3));
  const twMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const twLines = new THREE.LineSegments(twGeo, twMat); twLines.frustumCulled = false; twLines.renderOrder = 6; demoRoot.add(twLines);
  let twStats = null;
  const valAt = (arr, t) => { const f = Math.max(0, Math.min(N - 1.001, t / WIN - 0.5)); const i = Math.floor(f); return arr[i] + (arr[Math.min(N - 1, i + 1)] - arr[i]) * (f - i); };
  function updateTimeWindow(open) {
    if (open < 0.05) { twGeo.setDrawRange(0, 0); twStats = null; return; }
    const W = Math.round(10 + 50 * Math.min(1, open)); const t0 = Math.max(0, playT - W); const t1 = Math.min(duration - 0.01, playT + W);
    const step = Math.max(0.5, (t1 - t0) / TW_MAX); let n = 0; let prev = null;
    let sa = 0; let sm = 0; let c = 0; let aMin = 1e9; let aMax = -1e9; let mMin = 1e9; let mMax = -1e9;
    const put = (x0, y0, z0, x1, y1, z1, col, b) => { const v = n * 6; twPos[v] = R(x0); twPos[v + 1] = R(y0); twPos[v + 2] = R(z0); twPos[v + 3] = R(x1); twPos[v + 4] = R(y1); twPos[v + 5] = R(z1); for (let e = 0; e < 2; e++) { twCol[v + e * 3] = col[0] * b; twCol[v + e * 3 + 1] = col[1] * b; twCol[v + e * 3 + 2] = col[2] * b; } n++; };
    for (let t = t0; t <= t1 + 1e-6; t += step) {
      const q = TR.routeXZ(t); const g = TR.H(q.x, q.z); const A = valAt(map.A, t); const M = valAt(map.M, t);
      sa += A; sm += M; c++; aMin = Math.min(aMin, A); aMax = Math.max(aMax, A); mMin = Math.min(mMin, M); mMax = Math.max(mMax, M);
      const cur = { x: q.x, z: q.z, ya: g + 0.4 + A * 0.02, ym: g + 0.4 + M * 0.02 };
      const fade = open * (1 - 0.6 * Math.abs(t - playT) / Math.max(1, W));
      if (prev) { put(prev.x, prev.ya, prev.z, cur.x, cur.ya, cur.z, GOLD, 1.1 * fade); put(prev.x, prev.ym, prev.z, cur.x, cur.ym, cur.z, [0.55, 0.78, 1.0], 0.9 * fade); }
      prev = cur;
    }
    const inWin = TR.drops.filter((d) => d.t >= t0 && d.t <= t1);
    for (const d of inWin) { const q = TR.routeXZ(d.t); const g = TR.H(q.x, q.z); put(q.x, g - d.depthM, q.z, q.x, g + 2.6, q.z, [1.0, 0.45, 0.3], open); }   // yarık: kırmızı direk, derinliği kadar aşağı
    { const q = TR.routeXZ(playT); const g = TR.H(q.x, q.z); put(q.x, g, q.z, q.x, g + 2.6, q.z, [1, 1, 1], 0.8 * open); }   // şimdi
    twGeo.setDrawRange(0, n * 2); twGeo.attributes.position.needsUpdate = true; twGeo.attributes.color.needsUpdate = true;
    twStats = { W, t0, t1, aAvg: sa / c, mAvg: sm / c, aMin, aMax, mMin, mMax, cracks: inWin.length };
  }
  function update(dt, viewerWorldPos, t = playT) {
    clock += dt; mossUniforms.uTime.value = clock;
    mossUniforms.uPart.value = 0; mossUniforms.uLift.value = 0;   // kol hareketleri artık araziyi değil okumayı değiştirir
    updateTimeWindow(gestureState.open);
    { const f = gestureState.up; mossUniforms.uMap.value = Math.max(lookMap, f); if (mode === ViewMode.HUMAN) { const d = lookMap ? 0.004 : 0.045 + (0.004 - 0.045) * Math.min(1, f * 1.3); scene.fog.density = d; sparkFog.value = d; } }
    if (viewerWorldPos) { const pv = toReal(viewerWorldPos); mossUniforms.uViewer.value.set(pv.x, pv.z); for (const L of pinLabels) L.m.rotation.y = Math.atan2(pv.x - L.x, pv.z - L.z); }   // veri yazıları hep sana döner
    playT = Math.max(0, Math.min(duration, t));
    setDaylight(playT / duration);
    { const r = TR.radiusAt(playT); setScan(-r, 0); }
    if (viewerWorldPos && mode === ViewMode.HUMAN) {
      const p = toReal(viewerWorldPos);
      if (Math.hypot(p.x - terC.x, p.z - terC.z) > 7) rebuildTerrain(p.x, p.z);
      updatePool(dt);
      waftLift(dt, p.x, p.z);
    }
    updateLayer();
    updateChasms();
    updateCrackOpen(dt);
    updateScent(dt, viewerWorldPos);
    updateRecall(dt, viewerWorldPos);
    for (const B of POOLS) { if (B.geo) B.geo.setDrawRange(0, B.n); flushBuf(B); }
  }

  // YARIK: dikkatin ≥ 15 puan düştüğü 17 anın her biri kayıtta bir yere düşer. Ziyaretçi o yere 1,8 m yaklaşınca yarık açılır,
  // dudakları boyunca altın çizgiler aşağı akar; açılan yarık kalır (beden kaydı okudu).
  const chasmFx = []; let chasmsOpen = 0;
  function chasmCheck(x, z) {
    for (let k = 0; k < TR.drops.length; k++) {
      const dp = TR.drops[k]; if (dp.heard) continue;
      const c0 = TR.crackXZ(dp, dp.r0 + 0.2);
      if (Math.hypot(x - c0.x, z - c0.z) > 3.0) continue;
      dp.heard = true; chasmsOpen++; chasmFx.push({ k, born: clock });
      if (onChasm) onChasm(dp);
    }
  }
  let onChasm = null;
  // Yarığın açıklığı zamana bağlı: dikkat düştüğü saniyede (dp.t) açılır, meditasyon toparlandığı saniyede (dp.tClose) kapanır.
  // Yürürken zaman = rotadaki yerin; kayıt oynarken zaman = oynatma. Açılma 0,7 sn, kapanma 1,5 sn sürer.
  const crackOpen = mossUniforms.uOpen.value;
  function updateCrackOpen(dt) {
    for (let k = 0; k < TR.drops.length && k < 32; k++) {
      const dp = TR.drops[k]; const target = playT >= dp.t - 0.5 && playT <= dp.tClose + 1.5 ? 1 : 0;
      const rate = target ? dt / 0.7 : dt / 1.5;
      crackOpen[k] = target ? Math.min(1, crackOpen[k] + rate) : Math.max(0, crackOpen[k] - rate);
      if (target && !dp.heard) { dp.heard = true; chasmsOpen++; chasmFx.push({ k, born: clock }); if (onChasm) onChasm(dp); }
      if (!target && playT < dp.t - 0.5) dp.heard = false;
    }
  }
  // yarık dudaklarında aşağı akan çizgiler
  const CHASM_N = 1600; const chPos = new Float32Array(CHASM_N * 2 * 3); const chCol = new Float32Array(CHASM_N * 2 * 3);
  const chGeo = new THREE.BufferGeometry(); chGeo.setAttribute('position', new THREE.BufferAttribute(chPos, 3)); chGeo.setAttribute('color', new THREE.BufferAttribute(chCol, 3));
  const chMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const chLines = new THREE.LineSegments(chGeo, chMat); chLines.frustumCulled = false; demoRoot.add(chLines);
  function updateChasms() {
    let n = 0; if (true) { chGeo.setDrawRange(0, 0); return; }
    for (const f of chasmFx) {
      const dp = TR.drops[f.k]; const age = clock - f.born; const grow = Math.min(1, age / 2.2); const glow = 0.35 + 0.65 * Math.exp(-age / 4);
      const m = 90; const half = dp.len / 2;
      for (let q = 0; q < m && n < CHASM_N; q++) {
        const sArc = -half + 0.2 + ((half - 0.2) * 2 * q) / (m - 1); const side = q % 2 ? 1 : -1;
        const a = dp.th + sArc / dp.r; const rr = dp.r + side * TR.R.chasmWidth * 0.6;
        const x = Math.cos(a) * rr; const z = Math.sin(a) * rr; const top = TR.floorEEG(x, z) + 0.01;
        const len = TR.R.chasmDepth * grow * (0.6 + 0.4 * Math.abs(Math.sin(q * 1.7)));
        const v = n * 6; chPos[v] = R(x); chPos[v + 1] = R(top); chPos[v + 2] = R(z);
        const ri = Math.cos(a) * dp.r; const rz = Math.sin(a) * dp.r;
        chPos[v + 3] = R(x + (ri - x) * 0.5); chPos[v + 4] = R(top - len); chPos[v + 5] = R(z + (rz - z) * 0.5);
        for (let e = 0; e < 2; e++) { const b = glow * (e ? 0.15 : 1); chCol[v + e * 3] = GOLD[0] * b; chCol[v + e * 3 + 1] = GOLD[1] * b; chCol[v + e * 3 + 2] = GOLD[2] * b; }
        n++;
      }
    }
    chGeo.setDrawRange(0, n * 2); chGeo.attributes.position.needsUpdate = true; chGeo.attributes.color.needsUpdate = true;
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
  // YELPAZELEMEK = KOKLAMAK. Laboratuvarda ve parfümcülükte koku buruna elle yelpazelenir. Bir bitkinin toprağında
  // yelpazelersen o notanın kokusu zeminden kopar ve SANA doğru gelir — ama molekülü ne kadar izin verirse:
  //   adaçayı (üst, hafif, uçucu)  1 sn'de burnuna ulaşır, geniş ve seyrek
  //   gül     (orta)               2 sn'de göğüs–yüz hizasına gelir
  //   badem   (alt, ağır taşıyıcı) ~3,5 sn'de ancak bel hizasına çıkar → bademi koklamak için eğilmen gerekir
  // Yeterince koklanan bitkinin etrafında, koklandığı yerde kalıcı bir altın halka kalır: beden mekâna iz ekler.
  let liftAcc = 0;
  const smellAcc = [0, 0, 0]; const smelled = []; let onSmell = null; let onStroke = null;
  function waftLift(dt, x, z) {
    if (waftLevel <= 0.3) return;
    let k = TR.siteAt(x, z); let v; let st = null;
    if (k >= 0) { st = SITES[k]; v = st.volatility; }
    else {   // rotada: bulunduğun kokunun bitkisi
      const sg = segmentIndexAt(Math.min(duration - 0.01, TR.timeAt(x, z).t)); if (sg < 0) return;
      v = SCENT_VOLATILITY[sg]; k = v >= 0.9 ? 2 : v >= 0.5 ? 1 : 0;
    }
    smellAcc[k] += dt * waftLevel;
    if (smellAcc[k] > 2.5 && !smelled.some((q) => Math.hypot(q.x - x, q.z - z) < 1.5)) {
      smelled.push({ x, z, k, y: TR.H(x, z), born: clock }); smellAcc[k] = 0; if (onSmell) onSmell(k);
    }
    liftAcc += dt * waftLevel * (0.6 + v) * 2.5;
    if (liftAcc < 0.3) return;
    liftAcc = 0;
    if (onStroke) onStroke(k);
    const reach = v >= 0.9 ? 1 : v >= 0.5 ? 0.75 : 0.4;    // burna ne kadar yaklaşır
    const sgN = segmentIndexAt(Math.min(duration - 0.01, TR.timeAt(x, z).t));
    const keep = sgN >= 0 ? 0.55 * oilDensity(sgN) : 0.35 + 0.65 * (1 - v);   // partikül sayısı = bitkinin uçucu yağ verimi (literatür, log ölçek): adaçayı yoğun, gül ve badem seyrek
    const rise = 1.0 + 3.0 * (1 - v);                       // adaçayı 1 sn, badem ~3,3 sn
    const h0 = TR.H(x, z); let added = 0;
    for (let gx = -1.3; gx <= 1.3; gx += 0.12) {
      for (let gz = -1.3; gz <= 1.3; gz += 0.12) {
        if (gx * gx + gz * gz > 1.69 || LAYER.n >= 119000 || Math.random() > keep) continue;
        const px = x + gx + (Math.random() - 0.5) * 0.12; const pz = z + gz + (Math.random() - 0.5) * 0.12; const py = TR.H(px, pz);   // ızgara görünmesin
        const pl = plantOf(sgN, TR.siteAt(x, z)); const pc = PLANT_RGB[pl]; const pb = 0.45 + 0.3 * Math.random();
        const j = vert(LAYER, px, py, pz, [pc[0] * pb, pc[1] * pb, pc[2] * pb]); LAYER.plant[j] = pl; LAYER.phs[j] = Math.random();
        const ty = py + (nose.y - py) * reach;
        const jit = 0.12 + 0.9 * (1 - reach) * (1 - v) + 0.5 * v;  // adaçayı burnun etrafında geniş bir bulut
        LAYER.y0[j] = py; LAYER.y1[j] = ty; LAYER.t0[j] = clock;
        LAYER.x0 = LAYER.x0 || new Float32Array(120000); LAYER.z0 = LAYER.z0 || new Float32Array(120000); LAYER.sp = LAYER.sp || new Float32Array(120000); LAYER.rt = LAYER.rt || new Float32Array(120000);
        LAYER.tx = LAYER.tx || new Float32Array(120000); LAYER.tz = LAYER.tz || new Float32Array(120000);
        LAYER.x0[j] = px; LAYER.z0[j] = pz; LAYER.rt[j] = rise;
        LAYER.tx[j] = px + (nose.x - px) * reach * 0.7 + gx * jit * 0.5; LAYER.tz[j] = pz + (nose.z - pz) * reach * 0.7 + gz * jit * 0.5;   // yüzün önünde durur, gözü örtmez
        added++;
      }
    }
    if (added) { changes.folded += added; LAYER.geo.attributes.plant.needsUpdate = true; LAYER.geo.attributes.phase.needsUpdate = true; }
  }
  function updateLayer() {
    for (let j = LAYER.n - 1; j >= 0; j--) {
      const rt = LAYER.rt ? LAYER.rt[j] : 2.5;
      const age = clock - LAYER.t0[j]; if (age > rt + 0.5) { if (LAYER.n - j > 3000) break; continue; }
      const u = Math.min(1, age / rt); const e = u * u * (3 - 2 * u);
      if (u < 1 && LAYER.tx) setV(LAYER, j, LAYER.x0[j] + (LAYER.tx[j] - LAYER.x0[j]) * e, LAYER.y0[j] + (LAYER.y1[j] - LAYER.y0[j]) * e, LAYER.z0[j] + (LAYER.tz[j] - LAYER.z0[j]) * e);
    }
    updateSmellRings();
  }
  // koklanan yerlerin halkaları
  const SR_N = 64 * 24; const srPos = new Float32Array(SR_N * 2 * 3); const srCol = new Float32Array(SR_N * 2 * 3);
  const srGeo = new THREE.BufferGeometry(); srGeo.setAttribute('position', new THREE.BufferAttribute(srPos, 3)); srGeo.setAttribute('color', new THREE.BufferAttribute(srCol, 3));
  const srMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const srLines = new THREE.LineSegments(srGeo, srMat); srLines.frustumCulled = false; demoRoot.add(srLines);
  function updateSmellRings() {
    let n = 0;
    for (const q of smelled.slice(-24)) {
      const age = clock - q.born; const rr = 0.4 + 0.8 * Math.min(1, age / 1.5); const b = 0.5 + 0.5 * Math.exp(-age / 3);
      for (let m = 0; m < 64; m++) {
        const a0 = (m / 64) * Math.PI * 2; const a1 = ((m + 1) / 64) * Math.PI * 2; const v = n * 6;
        const x0 = q.x + Math.cos(a0) * rr; const z0 = q.z + Math.sin(a0) * rr; const x1 = q.x + Math.cos(a1) * rr; const z1 = q.z + Math.sin(a1) * rr;
        srPos[v] = R(x0); srPos[v + 1] = R(TR.H(x0, z0) + 0.03); srPos[v + 2] = R(z0); srPos[v + 3] = R(x1); srPos[v + 4] = R(TR.H(x1, z1) + 0.03); srPos[v + 5] = R(z1);
        for (let e = 0; e < 2; e++) { srCol[v + e * 3] = 1.0 * b; srCol[v + e * 3 + 1] = 0.82 * b; srCol[v + e * 3 + 2] = 0.55 * b; }
        n++;
      }
    }
    srGeo.setDrawRange(0, n * 2); srGeo.attributes.position.needsUpdate = true; srGeo.attributes.color.needsUpdate = true;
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

  /** Şu an içinde bulunulan yarık (zaman dp.t ile dp.tClose arasında) ve o saniyenin verisi. */
  function crackDepthAt(worldPos) { const { x, z } = toReal(worldPos); const f = TR.fissureAt(x, z); return f.k >= 0 ? f.cut * crackOpen[f.k] : 0; }   // açık yarığın buradaki derinliği (m)
  function crackNow() {
    for (let k = TR.drops.length - 1; k >= 0; k--) {
      const dp = TR.drops[k]; if (playT < dp.t - 0.5 || playT > dp.t + 8) continue;   // anlık: yalnız yarığın çevresinde
      const i = Math.min(N - 1, Math.floor(playT / WIN));
      return { k, n: TR.drops.length, t: dp.t, tClose: dp.tClose, aBefore: dp.aBefore, aAt: dp.aAt, drop: -dp.d, depth: dp.depthM, mAt: dp.mAt, mTarget: dp.mTarget, closes: dp.closes, A: map.A[i], M: map.M[i], now: playT, open: crackOpen[k] };
    }
    return null;
  }
  function playback() {
    const i = Math.min(N - 1, Math.floor(playT / WIN));
    const segIndex = segmentIndexAt(playT);
    return { t: playT, duration, seg: segIndex >= 0 ? segs[segIndex] : null, row: map.rows[i] };
  }

  /** Kayıttaki bir saniyenin tünel eksenindeki dünya konumu (kamera bu noktaya gider). */
  const _w = new THREE.Vector3();
  // Oynatma yolu: kayalara çarpmadan vadilerden geçen bir hat (her halkada en alçak açıyı seçer, ±0,3 rad içinde)
  // ROTA (terrain.js): saniye saniye, koku sırasıyla; dikkatte tepeye, meditasyonda vadiye. Yürüme hareketi seni bu rota boyunca taşır.
  function pathXZ(t) { return TR.routeXZ(t); }
  const ROUTE = (() => {
    const pts = []; let L = 0; const n = 1400;
    for (let k = 0; k <= n; k++) { const t = (k / n) * (duration - 0.01); const q = TR.routeXZ(t); if (pts.length) L += Math.hypot(q.x - pts[pts.length - 1].x, q.z - pts[pts.length - 1].z); pts.push({ x: q.x, z: q.z, L, t }); }
    // başlangıç: 0:00 noktasından önceki kısa düz yol (merkezden ilk halkaya)
    return { pts, L };
  })();
  const _rw = new THREE.Vector3(); const _rw2 = new THREE.Vector3();
  function routeReal(u) {
    const P = ROUTE.pts; let lo = 0; let hi = P.length - 1; u = Math.max(0, Math.min(ROUTE.L, u));
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].L < u) lo = m; else hi = m; }
    const A = P[lo]; const B = P[hi]; const f = B.L > A.L ? (u - A.L) / (B.L - A.L) : 0;
    return { x: A.x + (B.x - A.x) * f, z: A.z + (B.z - A.z) * f, dx: B.x - A.x, dz: B.z - A.z, t: A.t + (B.t - A.t) * f };
  }
  function routePoint(u) {
    worldRoot.updateMatrixWorld(true);
    const q = routeReal(u); const l = Math.hypot(q.dx, q.dz) || 1;
    _rw.set(R(q.x), R(TR.H(q.x, q.z)), R(q.z)); modelRoot.localToWorld(_rw);
    _rw2.set(R(q.x + q.dx / l), 0, R(q.z + q.dz / l)); modelRoot.localToWorld(_rw2);
    const dx = _rw2.x - _rw.x; const dz = _rw2.z - _rw.z; const dl = Math.hypot(dx, dz) || 1;
    return { x: _rw.x, y: _rw.y, z: _rw.z, dx: dx / dl, dz: dz / dl, t: q.t };
  }
  function nearestRouteU(worldPos) {
    const p = toReal(worldPos); let best = 0; let bd = 1e9;
    for (const q of ROUTE.pts) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q.L; } }
    return best;
  }
  buildRiver(); buildScentParticles();
  function applyStyle() {
    mossUniforms.uRing.value.set(TR.R.ringStart, TR.R.ringStep); mossUniforms.uNW.value = Math.min(96, N);
    for (let i = 0; i < Math.min(96, N); i++) { mossUniforms.uA.value[i] = map.A[i]; mossUniforms.uM.value[i] = map.M[i]; }
    VEIL.pts.visible = PAL !== 'soyut' && PAL !== 'nokta';
    if (TER.obj) TER.obj.visible = PAL !== 'nokta';   // nokta bulutunda eski hava noktaları (iri kareler) kapalı: arazi tek dilde okunur   // soyut: altın nokta ağı yerine akış çizgileri
    const c = PALETTES[PAL].bg; scene.background = new THREE.Color(c); scene.fog.color.set(c); mossUniforms.uFog.value.set(c);
  }
  applyStyle();
  // ROTA ÇİZGİSİ: zeminde parlak, kesintisiz bir hat + her 2 m'de ileriyi gösteren ok (›); her kokunun başında hat parlar
  {
    const segs = []; const cols = []; const n = 1200; let prev = null;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * (duration - 0.01); const q = TR.routeXZ(t); const y = TR.H(q.x, q.z) + 0.05;
      const sg = segmentIndexAt(t); const b = sg % 2 ? 0.85 : 1.0;
      if (prev) { segs.push(prev.x, prev.y, prev.z, q.x, y, q.z); cols.push(1.0 * b, 0.86 * b, 0.55 * b, 1.0 * b, 0.86 * b, 0.55 * b); }
      prev = { x: q.x, y, z: q.z };
    }
    // başlangıç: merkezden 0:00 halkasına
    { const q = TR.routeXZ(0); for (let k = 0; k < 20; k++) { const a = k / 20; const b2 = (k + 1) / 20; segs.push(q.x * a, TR.H(q.x * a, q.z * a) + 0.05, q.z * a, q.x * b2, TR.H(q.x * b2, q.z * b2) + 0.05, q.z * b2); cols.push(1, 0.86, 0.55, 1, 0.86, 0.55); } }
    let acc = 0; let last = TR.routeXZ(0);
    for (let k = 1; k <= n; k++) {
      const t = (k / n) * (duration - 0.01); const q = TR.routeXZ(t); acc += Math.hypot(q.x - last.x, q.z - last.z);
      if (acc >= 2.0) {
        acc = 0; const dx = q.x - last.x; const dz = q.z - last.z; const l = Math.hypot(dx, dz) || 1; const ux = dx / l; const uz = dz / l;
        const y = TR.H(q.x, q.z) + 0.06; const tip = { x: q.x + ux * 0.35, z: q.z + uz * 0.35 };
        for (const sd of [-1, 1]) { const bx = q.x - uz * sd * 0.3; const bz = q.z + ux * sd * 0.3; segs.push(bx, y, bz, tip.x, y, tip.z); cols.push(1, 0.92, 0.7, 1, 0.92, 0.7); }
      }
      last = q;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs.map((v) => R(v))), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
    const routeLine = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, fog: false }));
    routeLine.frustumCulled = false; routeLine.visible = false; demoRoot.add(routeLine);   // köşeli çizgi yerine zemindeki patika
    // şerit: 40 cm genişliğinde parlayan bir yol — tek ve belirgin
    const P = []; const C = []; const m = 900; let pq = null;
    for (let k = 0; k <= m; k++) {
      const t = (k / m) * (duration - 0.01); const q = TR.routeXZ(t); if (!pq) { pq = q; continue; }
      const dx = q.x - pq.x; const dz = q.z - pq.z; const l = Math.hypot(dx, dz) || 1; const nx = -dz / l * 0.2; const nz = dx / l * 0.2;
      const y0 = TR.H(pq.x, pq.z) + 0.035; const y1 = TR.H(q.x, q.z) + 0.035;
      const a = [pq.x + nx, y0, pq.z + nz]; const b = [pq.x - nx, y0, pq.z - nz]; const c = [q.x + nx, y1, q.z + nz]; const d = [q.x - nx, y1, q.z - nz];
      for (const v of [a, b, c, b, d, c]) { P.push(R(v[0]), R(v[1]), R(v[2])); const sg = segmentIndexAt(t); const bb = sg % 2 ? 0.75 : 0.95; C.push(1.0 * bb, 0.82 * bb, 0.5 * bb); }
      pq = q;
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); rg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3));
    const ribbon = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    ribbon.frustumCulled = false; ribbon.visible = false; demoRoot.add(ribbon);
  }
  function worldPointAtTime(t) {
    worldRoot.updateMatrixWorld(true);
    const q = pathXZ(Math.min(Math.max(0, t), duration - 0.01));
    _w.set(R(q.x), R(TR.H(q.x, q.z)), R(q.z));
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
    setOnChasm: (f) => { onChasm = f; }, chasmCount: () => chasmsOpen, crackNow, mmss, timeWindow: () => twStats, crackDepthAt, crackOpenness: () => crackOpen.slice(0, TR.drops.length),
    routePoint, nearestRouteU, get routeLength() { return ROUTE.L; }, setGesture: (g) => { gestureState = g; },
    get palette() { return PAL; },
    setPalette: (p) => {   // yeşil ↔ kahve
      PAL = PALETTES[p] ? p : 'nokta'; mossUniforms.uPal.value = PALETTES[PAL].id; applyStyle();
      const c = PALETTES[PAL].bg; scene.background = new THREE.Color(c); scene.fog.color.set(c); mossUniforms.uFog.value.set(c);
      farC = { x: 1e9, z: 1e9 }; rebuildTerrain(terC.x, terC.z);
    },
    setLook: (v) => {   // göz: sisli, içinde · perspektif / plan / kesit: net harita
      const map = v !== 'eye'; lookMap = map ? 1 : 0; mossUniforms.uMap.value = map ? 1 : 0;
      if (mode === ViewMode.HUMAN) scene.fog.density = map ? 0.004 : 0.045; sparkFog.value = map ? 0.004 : 0.045;
    },
    setOnSmell: (f) => { onSmell = f; }, setOnStroke: (f) => { onStroke = f; }, smelledCount: () => smelled.length,
    siteHere: (worldPos) => { const p = toReal(worldPos); return TR.siteAt(p.x, p.z); },
    sectionAt: sectionInfo, trace: tr, floorAt: floorAtWorld, canStep: canStepWorld, terrain: TR,
    setTime, clearTrace, events,
    get changes() { return changes; },
    get mode() { return mode; },
  };
}
