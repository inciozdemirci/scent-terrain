// main.js
// Uygulamayı kurar ve TEK render döngüsünü (renderer.setAnimationLoop) yönetir.
// Döngü her karede: el verisi → ortak jest motoru → hareket / zaman çubuğu → sahne → panel → render.
//
// Zaman ile mekân birbirine bağlı: tünelde 3 sn = 1 m.
//  - Zaman çubuğu oynatılınca (masaüstü, insan görünümü) kamera tünelde kayıtla birlikte ilerler.
//  - Kullanıcı kendisi yürüyünce zaman çubuğu bulunduğu ana gelir.
//  - Tepki testi / koku düğmeleri o ana ışınlar (VR'da da).

import * as THREE from 'three';
import { XRManager } from './xr-manager.js';
import { XRHandTracker } from './hand-tracking.js';
import { GestureEngine, GESTURE_LABEL, Gesture } from './gestures.js';
import { stepLocomotion, LOCOMOTION_DEFAULTS } from './locomotion.js';
import { DesktopHands } from './desktop-hands.js';
import { ViewMode, scaleLabel, trackingToModel, REF_EYE_HEIGHT, SCALE_DENOMINATOR } from './scale.js';
import { sampleAt, halfWidthFor, roofGapFor, calmStrengthAt, speedFactorAt, segmentIndexAt, MAPPING, SCENT_OIL, oilDensity } from './eeg-data.js';
import { buildWorld } from './scene.js';
import { Hud } from './hud.js';
import { Waft, BodySense, segmentChange } from './body.js';
import { SoundScape } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const viewport = $('viewport');

function showMessage(text, kind = 'info') {
  const box = $('msg');
  box.textContent = text;
  box.dataset.kind = kind;
  box.hidden = !text;
}

// --- renderer, sahne, kamera, rig ---------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.xr.enabled = true;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.02, 400);
camera.rotation.order = 'YXZ';
// rig: kullanıcının sanal konumu. VR'da XR referans uzayı = rig'in yerel uzayı;
// Quest'in gerçek baş pozu kameraya rig içinde, ÖLÇEKLENMEDEN uygulanır.
const rig = new THREE.Group();
rig.name = 'rig';
rig.add(camera);
scene.add(rig);

const hud = new Hud(camera);
const xr = new XRManager(renderer);
const xrHands = new XRHandTracker(rig);
// Sağ el yürür (ileri / dön), sol el kokuyu yüze yelpazeler (body.js → Waft).
const engine = new GestureEngine({ ...readGestureParams(), walkHand: 'right' });
// Webcam derinliği gürültülü: parmaklar değdiğinde oran Quest'teki kadar düşmüyor ve orta parmak
// da başparmağa yaklaşıyor. Masaüstünde eşikleri gevşetiyoruz (URL ?pinch= / ?release= yine geçerli).
const WEBCAM_GESTURE = { pressRatio: 0.45, releaseRatio: 0.6, ambiguityMargin: 0.03, ...readGestureParams() };
const XR_GESTURE = { pressRatio: 0.30, releaseRatio: 0.45, ambiguityMargin: 0.08, ...readGestureParams() };
let gestureProfile = '';
function useGestureProfile(name) {
  if (gestureProfile === name) return;
  gestureProfile = name;
  engine.setOptions(name === 'xr' ? XR_GESTURE : WEBCAM_GESTURE);
}
const waft = new Waft();
// dijital ses: ilk dokunuşta / VR'a girişte başlar (tarayıcı kuralı)
const snd = new SoundScape();
for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => snd.start(), { passive: true });
let sndPinch = false;
const bodySense = new BodySense();
let wasPresentingBody = false;
const desktopHands = new DesktopHands({ video: $('cam-video'), overlay: $('cam-overlay') });

function readGestureParams() {
  const o = {};
  const p = parseFloat(params.get('pinch'));
  const r = parseFloat(params.get('release'));
  if (Number.isFinite(p)) o.pressRatio = p;
  if (Number.isFinite(r)) o.releaseRatio = r;
  return o;
}

function onResize() {
  if (xr.presenting) return;
  const w = Math.max(1, viewport.clientWidth);
  const h = Math.max(1, viewport.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (chartReady) drawChartBase();
}
let chartReady = false;
new ResizeObserver(onResize).observe(viewport);

showMessage('Loading scene…');
const world = await buildWorld(scene, { csvUrl: './eeg_processed.csv' });
document.getElementById('btn-palette')?.addEventListener('click', () => world.setPalette({ nokta: 'soyut', soyut: 'yesil', yesil: 'kahve', kahve: 'nokta' }[world.palette] || 'nokta'));
world.setOnChasm((d) => { snd.chasm(d); showMessage(`CRACK OPENS · attention ${Math.round(d.aBefore)} → ${Math.round(d.aAt)} · depth ${d.depthM.toFixed(1)} m · ${d.closes ? `closes when meditation reaches ${Math.round(d.mTarget)}` : 'stays open until the end of the recording'}`); });
world.setOnStroke((k) => snd.stroke(k));
world.setOnSmell((k) => snd.smelled(k));
window.__sceneReady = true;
if (world.dataError) showMessage(world.dataError, 'error');
else showMessage('');
const map = world.map;
const WIN = MAPPING.windowSeconds;

const modelParam = params.get('model');
if (modelParam) {
  world.loadModel(modelParam, {
    units: params.get('units') === 'model' ? 'model' : 'real',
    hideDemo: params.get('demo') === '0',
  }).then(() => showMessage(`Model loaded: ${modelParam}`))
    .catch((e) => showMessage(`Could not load model: ${e.message}`, 'error'));
}

// --- zaman çubuğu durumu --------------------------------------------------------
const DURATION = Math.min(world.duration, world.bounds[world.bounds.length - 1]);
let playT = 0;
let playing = false;
let speed = 1;

// --- görünüm ve konum ------------------------------------------------------------
let mode = params.get('view') === 'maket' ? ViewMode.MAQUETTE : ViewMode.HUMAN;
let viewMode = 'eye'; // eye | persp | plan | section (yalnızca masaüstü, insan ölçeği)
let pitch = 0;
let orbitYaw = 0;

function rigBaseY() {
  // 'local' referans uzayında orijin başın kendisidir → zemin için göz yüksekliği kadar yukarı.
  return xr.presenting && xr.refType === 'local' ? REF_EYE_HEIGHT : 0;
}

function resetDesktopCamera() {
  camera.position.set(0, REF_EYE_HEIGHT, 0);
  pitch = 0;
  camera.rotation.set(0, 0, 0);
}

function resetPosition() {
  const s = world.spawn(mode);
  rig.position.set(s.x, rigBaseY(), s.z);
  rig.rotation.set(0, s.yaw, 0);
  if (!xr.presenting) {
    resetDesktopCamera();
    pitch = s.pitch ?? 0;
    camera.rotation.x = pitch;
  }
  playT = 0;
  playing = false;
  engine.reset();
}

/** Kaydın bir anına git: zamanı ayarla, insan ölçeğinde kullanıcıyı tünelde o noktaya taşı. */
function jumpTo(t, { lookUp = 0 } = {}) {
  playT = Math.max(0, Math.min(DURATION, t));
  world.setTime(playT);
  lift = null; crackStay = 0; fallV = 0;
  if (mode === ViewMode.HUMAN) {
    const p = world.worldPointAtTime(playT);
    rig.position.x = p.x;
    rig.position.z = p.z;
    rig.rotation.y = 0;
    if (!xr.presenting && viewMode === 'eye') {
      pitch = lookUp;
      camera.rotation.x = pitch;
    }
  }
  stillTime = 0;
}

function setView(v) {
  if (mode !== ViewMode.HUMAN) v = 'eye';
  const was = viewMode;
  viewMode = v;
  orbitYaw = 0;
  world.setLook(v);
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'eye' && was !== 'eye') {
    resetDesktopCamera();
    jumpTo(playT);
  }
}

function applyMode(next) {
  mode = next;
  world.setMode(mode);
  $('btn-view').textContent = mode === ViewMode.HUMAN ? 'Human 1:1 → Model 1:70' : 'Model 1:70 → Human 1:1';
  $('scale-chip').textContent = mode === ViewMode.HUMAN ? 'HUMAN 1:1' : 'MODEL 1:70';
  document.querySelectorAll('[data-view]').forEach((b) => { b.disabled = mode !== ViewMode.HUMAN; });
  setView('eye');
  resetPosition();
}
applyMode(mode);

// --- XR oturumu -------------------------------------------------------------------
let xrStartTime = 0;

xr.addEventListener('start', (e) => {
  desktopHands.pause(); // VR'da webcam işleyicisi çalışmaz
  setView('eye');
  rig.position.y = rigBaseY();
  engine.reset();
  xrStartTime = performance.now();
  $('btn-vr').textContent = 'Exit VR';
  if (e.detail.handTrackingEnabled === false) {
    showMessage('Hand tracking did not start. Turn on hand tracking in the Quest settings and put the controllers down.', 'error');
  }
});

xr.addEventListener('end', () => {
  xrHands.hide();
  engine.reset();
  rig.position.y = 0;
  resetDesktopCamera();
  desktopHands.resume();
  $('btn-vr').textContent = 'Enter VR';
  onResize();
});

const vrBtn = $('btn-vr');
xr.checkSupport().then(({ supported, reason }) => {
  vrBtn.disabled = !supported;
  vrBtn.title = supported ? '' : reason;
  if (!supported) {
    vrBtn.textContent = 'VR not supported';
    $('vr-note').textContent = reason;
  }
});
vrBtn.addEventListener('click', async () => {
  try {
    if (xr.presenting) await xr.exit();
    else await xr.enter();
  } catch (e) {
    showMessage('Could not start VR: ' + e.message, 'error');
  }
});

// --- masaüstü kamera ----------------------------------------------------------------
const dialog = $('cam-consent');
// Claude'un sayfa çerçevesi kamerayı her zaman reddeder; el tanıma modeli de oradan indirilemez.
// Böyle bir çerçevedeysek düğme kamerayı çalıştırabilen adrese (GitHub Pages) yönlendirir.
const PAGES_URL = 'https://inciozdemirci.github.io/scent-terrain/';
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();
const camBlocked = inFrame && !/github\.io$/.test(location.hostname);
// Düğme her yerde kamerayı dener (önceki sürümler gibi); açılamazsa nedenini ve çalışan adresi yazar.
$('btn-cam-start')?.addEventListener('click', () => {
  if (desktopHands.running) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else startCamera();
});
$('cam-accept').addEventListener('click', () => { dialog.close(); startCamera(); });
$('cam-cancel').addEventListener('click', () => dialog.close());

async function startCamera() {
  $('cam-box').hidden = false;
  try {
    await desktopHands.start((m) => showMessage(m));
    if (xr.presenting) desktopHands.pause();
  } catch (e) {
    desktopHands.stop();
    $('cam-box').hidden = true;
    showMessage(camBlocked ? `Camera blocked by this viewer (${e.message}). Open the page on its own to use it: ${PAGES_URL}` : e.message, 'error');
  }
}
$('btn-cam-stop').addEventListener('click', () => {
  desktopHands.stop();
  $('cam-box').hidden = true;
  showMessage('Kamera durdu.');
});
$('btn-reset').addEventListener('click', resetPosition);
$('btn-view').addEventListener('click', () => {
  applyMode(mode === ViewMode.HUMAN ? ViewMode.MAQUETTE : ViewMode.HUMAN);
});
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

// --- zaman paneli ------------------------------------------------------------------
const playBtn = $('btn-play');
const scrub = $('scrub');
scrub.max = String(DURATION);
function setPlaying(p) {
  playing = p;
  if (playing && playT >= DURATION - 0.1) jumpTo(0);
  playBtn.textContent = playing ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
}
playBtn.addEventListener('click', () => setPlaying(!playing));
scrub.addEventListener('input', () => { setPlaying(false); jumpTo(parseFloat(scrub.value)); });
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  speed = parseFloat(b.dataset.speed);
  document.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
  setPlaying(false);
  jumpTo(world.moments[b.dataset.jump] + 1, { lookUp: 0.3 });
}));
const scentBox = $('scent-buttons');
world.segs.forEach((s) => {
  const b = document.createElement('button');
  b.textContent = `Scent ${s.index + 1}`;
  b.title = `${s.name} · ${Math.round(s.start)}–${Math.round(s.end)} s`;
  b.addEventListener('click', () => { setPlaying(false); jumpTo(s.start + 0.5); });
  scentBox.appendChild(b);
});

// --- grafik ----------------------------------------------------------------------
const chart = $('chart');
const chartCtx = chart.getContext('2d');
const chartBase = document.createElement('canvas');
const CH = { l: 26, r: 6, t: 14, b: 16 };
function chartX(t) { return CH.l + (t / DURATION) * (chart.width - CH.l - CH.r); }
function chartY(v) { return CH.t + (1 - v / 100) * (chart.height - CH.t - CH.b); }
function drawChartBase() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.round(chart.clientWidth * dpr));
  const h = Math.round(150 * dpr);
  chart.width = w; chart.height = h;
  chartBase.width = w; chartBase.height = h;
  const c = chartBase.getContext('2d');
  c.clearRect(0, 0, w, h);
  c.font = `${10 * dpr}px -apple-system, Segoe UI, sans-serif`;
  // koku bantları
  world.segs.forEach((s, i) => {
    const x0 = chartX(s.start);
    const x1 = chartX(Math.min(s.end, DURATION));
    c.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.06)';
    c.fillRect(x0, CH.t, x1 - x0, h - CH.t - CH.b);
    c.fillStyle = '#7d828a';
    c.textAlign = 'center';
    c.fillText(String(i + 1), (x0 + x1) / 2, h - 4 * dpr);
  });
  // eksen ve 60 eşiği
  c.strokeStyle = '#3a3f47';
  c.lineWidth = dpr;
  c.setLineDash([4 * dpr, 4 * dpr]);
  c.beginPath(); c.moveTo(CH.l, chartY(60)); c.lineTo(w - CH.r, chartY(60)); c.stroke();
  c.setLineDash([]);
  c.fillStyle = '#7d828a';
  c.textAlign = 'right';
  for (const v of [0, 60, 100]) c.fillText(String(v), CH.l - 4 * dpr, chartY(v) + 3 * dpr);
  // seriler
  const line = (arr, color) => {
    c.strokeStyle = color; c.lineWidth = 1.6 * dpr; c.beginPath();
    arr.forEach((v, i) => { const x = chartX(i * WIN + WIN / 2); const y = chartY(v); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
  };
  line(map.A, '#ff4a3d');
  line(map.M, '#6fd6e8');
  // zirveler
  c.fillStyle = '#ff4a3d';
  for (const i of map.attentionPeaks) { c.beginPath(); c.arc(chartX(i * WIN + WIN / 2), chartY(map.A[i]), 2.6 * dpr, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = '#dff4ff';
  for (const i of map.calmPeaks) { c.beginPath(); c.arc(chartX(i * WIN + WIN / 2), chartY(map.M[i]), 2.6 * dpr, 0, Math.PI * 2); c.fill(); }
}
function drawChart() {
  chartCtx.clearRect(0, 0, chart.width, chart.height);
  chartCtx.drawImage(chartBase, 0, 0);
  const x = chartX(playT);
  chartCtx.strokeStyle = '#ffffff';
  chartCtx.lineWidth = 1.5;
  chartCtx.beginPath(); chartCtx.moveTo(x, CH.t - 6); chartCtx.lineTo(x, chart.height - CH.b); chartCtx.stroke();
}
let chartDrag = false;
const chartJump = (e) => {
  const r = chart.getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width) * chart.width;
  const t = ((px - CH.l) / (chart.width - CH.l - CH.r)) * DURATION;
  setPlaying(false);
  jumpTo(t);
};
chart.addEventListener('pointerdown', (e) => { chartDrag = true; chart.setPointerCapture(e.pointerId); chartJump(e); });
chart.addEventListener('pointermove', (e) => { if (chartDrag) chartJump(e); });
chart.addEventListener('pointerup', () => { chartDrag = false; });
// --- beden ve sol el paneli --------------------------------------------------------
$('btn-waft').addEventListener('click', () => waft.pulse());

/** Bir koku bölümünde KAYDEDİLMİŞ tepki (bölüm başı → sonu). Canlı ölçüm değildir. */
const recorded = world.segs.map((sg) => ({
  med: segmentChange(map.M, sg.start / WIN, sg.end / WIN - 1),
  att: segmentChange(map.A, sg.start / WIN, sg.end / WIN - 1),
}));
const arrow = (c) => (c ? `${Math.round(c.start)} → ${Math.round(c.end)}` : '—');

chartReady = true;
drawChartBase();
onResize();

// --- klavye + fare (masaüstü) --------------------------------------------------------
const keys = new Set();

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); return; }
  if (e.code === 'KeyS' && !e.repeat) waft.pulse();
  keys.add(e.code);
  if (e.code === 'KeyR') resetPosition();
  if (e.code === 'KeyX' && !e.repeat) world.clearTrace();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let dragging = false;
let lastX = 0;
let lastY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true; lastX = e.clientX; lastY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => { dragging = false; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging || xr.presenting) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (viewMode === 'eye') {
    rig.rotation.y -= dx * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.3, 1.3);
    camera.rotation.x = pitch;
  } else {
    orbitYaw -= dx * 0.005; // diğer görünümlerde sürüklemek etrafında döndürür
  }
});

function keyboardCommand() {
  const fwd = keys.has('KeyW') || keys.has('ArrowUp');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  return { forward: fwd, turn: right && !left ? 1 : left && !right ? -1 : 0 };
}

// Masaüstü görünüm noktaları (gerçek metre, tünel ekseninde oynatılan ana göre)
const VIEW_OFFSETS = {
  persp: new THREE.Vector3(42, 38, 48),   // geniş: kaydın dağları, kıyı ve deniz birlikte
  plan: new THREE.Vector3(0, 120, 0.01),  // kuşbakışı: kaydın tamamı ve Kargı Koyu
  section: new THREE.Vector3(45, 6, 0),
};
const _target = new THREE.Vector3();
const _off = new THREE.Vector3();

// --- ana döngü ----------------------------------------------------------------------
const headLocal = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const headQuat = new THREE.Quaternion();
const lookDir = new THREE.Vector3();
const lookLocal = new THREE.Vector3();
let waftWasHigh = false;
const _to = new THREE.Vector3();
let wallMsgAt = 0;
let routeU = 0;          // yol üzerindeki konum (m)
let armOpen = 0; let armUp = 0; let webcamCrouch = false; let gOpenWas = false; let gUpWas = false; let gCrWas = false;
let fallV = 0; let groundY = null;           // düşüş hızı (yarık)
let lift = null; let crackStay = 0; let syncT = false;   // yarıktan çıkış: dibe değince kısa bir süre sonra patikaya geri taşınırsın
let smellPrompt = null; let lastSegSeen = -1;            // her kokunun başında: DUR VE KOKLA
const _lp = new THREE.Vector3();
let routeOn = true;      // rota: kayıt saniye saniye, koku sırasıyla (dikkatte tepe, meditasyonda vadi)
let layerWas = 0;
const _hw = new THREE.Vector3();
const headWorldNow = () => { camera.getWorldPosition(_hw); return _hw; };
const _mid = new THREE.Vector3();
let middleWas = false;
let rideZ = null;
let lastNow = performance.now();
let stillTime = 0;
let fps = 0;
let fpsFrames = 0;
let fpsStart = lastNow;

const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const fmtTR = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const ratioText = (r) => (r ? `i ${fmt(r.index)} · o ${fmt(r.middle)} · y ${fmt(r.ring)} · s ${fmt(r.pinky)}` : '—');
const setText = (id, v) => { const n = $(id); if (n.textContent !== v) n.textContent = v; };
let uiLast = 0;

renderer.setAnimationLoop((time, frame) => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastNow) / 1000); // frame-rate bağımsız
  lastNow = now;
  fpsFrames++;
  if (now - fpsStart >= 500) { fps = (fpsFrames * 1000) / (now - fpsStart); fpsFrames = 0; fpsStart = now; }

  const presenting = renderer.xr.isPresenting && !!frame;
  rig.updateMatrixWorld(true);

  // 1) El verisi + baş pozu
  let hands = { left: null, right: null };
  let handCount = 0;
  let source = 'yok';
  let headOk = true;
  if (presenting) {
    const ref = renderer.xr.getReferenceSpace();
    const read = xrHands.read(frame, ref, frame.session);
    hands = read;
    handCount = read.count;
    source = 'WebXR hand tracking';
    const vp = frame.getViewerPose(ref);
    if (vp) {
      const { position: p, orientation: o } = vp.transform;
      headLocal.set(p.x, p.y, p.z);
      headWorld.copy(headLocal);
      rig.localToWorld(headWorld);
      lookLocal.set(0, 0, -1).applyQuaternion(headQuat.set(o.x, o.y, o.z, o.w));
      headQuat.premultiply(rig.quaternion);
      lookDir.set(0, 0, -1).applyQuaternion(headQuat);
    } else {
      headOk = false;
    }
  } else {
    xrHands.hide();
    if (desktopHands.active) {
      desktopHands.process(now);
      hands = desktopHands.hands(now);
      handCount = desktopHands.handCount;
      source = 'Webcam (MediaPipe)';
    }
    // C basılıyken eğil (göz yüksekliği yavaşça iner)
    if (viewMode === 'eye' && mode === ViewMode.HUMAN) {
      const want = REF_EYE_HEIGHT;
      camera.position.y += (want - camera.position.y) * (1 - Math.exp(-dt * 6));
    }
    camera.getWorldPosition(headWorld);
    camera.getWorldDirection(lookDir);
  }

  // 2) Ortak jest motoru
  useGestureProfile(presenting ? 'xr' : 'webcam');
  const g = engine.update(hands, dt);
  xrHands.highlight(g);
  if (!presenting) desktopHands.draw(g);

  // 2b) Sol el: kokuyu yüze yelpazele
  let waftIn = {};
  if (presenting) {
    // iki elin de avuç ortası (bilek ile orta parmak kökü arası) ile baş arasındaki uzaklık
    const ds = [hands.left, hands.right].map((lm) => {
      if (!lm || !lm.wrist || !lm.middleMCP) return null;
      _mid.set((lm.wrist[0] + lm.middleMCP[0]) / 2, (lm.wrist[1] + lm.middleMCP[1]) / 2, (lm.wrist[2] + lm.middleMCP[2]) / 2);
      return _mid.distanceTo(headLocal);
    });
    waftIn = { dists: ds };
  } else if (hands.left) waftIn = { anchor: hands.left.anchor ?? null };
  if (armOpen > 0.3 || armUp > 0.3) waftIn = {};   // kol hareketleri yelpazeleme sanılmasın
  const wf = waft.update(waftIn, dt);
  desktopHands.waftLevel = wf.level;
  world.setWaft(wf.level, headWorld, lookDir);
  // Yeterince yelpazelenince bulunduğun kokunun kaydı geri çağrılır (VR koku veremez; kayıtlı tepki geri gelir).
  if (wf.level > 0.45 && !waftWasHigh) {
    const segNow = segmentIndexAt(playT);
    if (segNow >= 0) world.startRecall(segNow);
  }
  waftWasHigh = wf.level > 0.3 ? (waftWasHigh || wf.level > 0.45) : false;
  const rc = world.recallState();

  // 2b') Kol hareketleri: kolları iki yana açmak → dağlar alçalır, vadi açılır · kolları kaldırmak → veri ağı başının üstüne yükselir
  {
    let open = keys.has('KeyO') ? 1 : 0; let up = keys.has('KeyU') ? 1 : 0;
    if (presenting && hands.left && hands.right && hands.left.wrist && hands.right.wrist) {
      const L = hands.left.wrist; const Rw = hands.right.wrist; const hy = headLocal.y;
      const span = Math.hypot(L[0] - Rw[0], L[2] - Rw[2]);
      if (span > 1.05 && L[1] > hy - 0.6 && Rw[1] > hy - 0.6 && L[1] < hy + 0.2 && Rw[1] < hy + 0.2) open = 1;
      if (L[1] > hy + 0.08 && Rw[1] > hy + 0.08) up = 1;
    } else if (!presenting) {
      // KAMERA (webcam): ellerin görüntüdeki yeri. x 0…0,6 (aynalı), y 0…0,45 (yukarı +)
      const a = hands.left && hands.left.anchor; const b = hands.right && hands.right.anchor;
      const edge = (p) => p && (p[0] < 0.07 || p[0] > 0.53);
      if (a && b && Math.abs(a[0] - b[0]) > 0.38 && a[1] > 0.08 && b[1] > 0.08 && a[1] < 0.4 && b[1] < 0.4) open = 1;   // kollar iki yana
      else if ((a && edge(a) && (!b || edge(b))) || (b && edge(b) && (!a || edge(a)))) { if ((a || b)[1] > 0.08) open = 1; }  // eller kadrajın iki ucunda
      if (a && b && a[1] > 0.33 && b[1] > 0.33) up = 1;                       // iki el kadrajın üstünde
    }
    armOpen += (open - armOpen) * (1 - Math.exp(-dt * (open ? 1.4 : 0.6)));
    armUp += (up - armUp) * (1 - Math.exp(-dt * (up ? 1.6 : 0.5)));
    world.setGesture({ open: armOpen, up: armUp });
    if (open && !gOpenWas) showMessage('Arms open · the time window widens: ±10 → ±60 s · gold = attention, blue = meditation');
    if (up && !gUpWas) showMessage('Arms up · you see the whole recording from above');
    gOpenWas = !!open; gUpWas = !!up;
  }
  // 2c) Beden: eğilmek
  const wrists = presenting && hands.left && hands.right ? [hands.left.wrist[1] + rigBaseY(), hands.right.wrist[1] + rigBaseY()] : null;
  const bd = bodySense.update({ head: presenting ? [headLocal.x, headLocal.y + rigBaseY(), headLocal.z] : [0, camera.position.y, 0], wrists }, dt);
  if (presenting && !wasPresentingBody) bodySense.recalibrate();
  wasPresentingBody = presenting;
  world.setBody({ crouch: 0, active: false, held: 0 });   // çömelme kaldırıldı

  // 2d) VR'da sağ el başparmak + orta parmak: kaydı oynat / durdur (yürümeden ilerlemek için)
  const middleNow = g.right.finger === 'middle';
  if (presenting && middleNow && !middleWas) setPlaying(!playing);
  middleWas = middleNow;

  // 3) Hareket: elle/klavyeyle yürüme. Rahat anlarda (meditasyon zirveleri) yürüme yavaşlar.
  const kb = presenting ? { forward: false, turn: 0 } : keyboardCommand();
  // Elle hareket başlarsa ve masaüstünde EYE dışındaysak, otomatik olarak EYE görünümüne geç.
  if (!presenting && viewMode !== 'eye' && mode === ViewMode.HUMAN && (g.forward || g.turn)) {
    setView('eye');
    showMessage('Switched to eye view so you can walk with your hands.');
  }
  const canWalk = headOk && (presenting || viewMode === 'eye');
  const cmd = canWalk ? { forward: g.forward || kb.forward, turn: g.turn || kb.turn } : { forward: false, turn: 0 };
  const slowHere = world.speedFactorAt(headWorld);
  const baseWalk = mode === ViewMode.HUMAN ? LOCOMOTION_DEFAULTS.walkSpeed : 0.5;
  const step = stepLocomotion(
    { x: rig.position.x, z: rig.position.z, yaw: rig.rotation.y },
    { x: headWorld.x, z: headWorld.z, dir: [lookDir.x, lookDir.y, lookDir.z] },
    cmd, dt, { walkSpeed: baseWalk * slowHere, turnSpeed: LOCOMOTION_DEFAULTS.turnSpeed },
  );
  // Dolaşım: alan sınırsız, duvar yok (canStep hep true).
  let nx = step.rig.x; let nz = step.rig.z;
  const onRoute = routeOn && mode === ViewMode.HUMAN && (presenting || viewMode === 'eye');
  if (onRoute) {
    // YOL: yürüme hareketi seni basamağın ortasındaki rota boyunca taşır. Yola bakarak ileri (dibe doğru),
    // arkana dönerek geri (kenara doğru) yürürsün. Kayıttan atlama ya da oynatma sonrası en yakın noktaya oturur.
    const m2w = world.metersToWorld();
    const here = world.routePoint(routeU);
    if (Math.hypot(here.x - headWorld.x, here.z - headWorld.z) > 1.5 * m2w) routeU = world.nearestRouteU(headWorld);
    const mx = step.rig.x - rig.position.x; const mz = step.rig.z - rig.position.z;
    const dist = Math.hypot(mx, mz);
    nx = rig.position.x; nz = rig.position.z;
    if (dist > 1e-7) {
      const cur = world.routePoint(routeU);
      const sign = mx * cur.dx + mz * cur.dz >= 0 ? 1 : -1;
      routeU = Math.min(world.routeLength, Math.max(0, routeU + (sign * dist) / m2w));
      const to = world.routePoint(routeU);
      nx = rig.position.x + (to.x - headWorld.x);
      nz = rig.position.z + (to.z - headWorld.z);
    }
  } else if (mode === ViewMode.HUMAN && (nx !== rig.position.x || nz !== rig.position.z)) {
    const tryStep = (x, z) => world.canStep(headWorld, _to.set(headWorld.x + x - rig.position.x, headWorld.y, headWorld.z + z - rig.position.z));
    if (!tryStep(nx, nz)) {
      if (tryStep(nx, rig.position.z)) nz = rig.position.z;          // duvar boyunca kay
      else if (tryStep(rig.position.x, nz)) nx = rig.position.x;
      else { nx = rig.position.x; nz = rig.position.z; }
      if (now - wallMsgAt > 4000) { wallMsgAt = now; showMessage('You cannot pass here.'); }
    }
  }
  rig.position.x = nx;
  rig.position.z = nz;
  rig.rotation.y = step.rig.yaw;
  // İz: zemin kendi bıraktığın tortu; üstünden geçerken yükselirsin.
  if (mode === ViewMode.HUMAN && (presenting || viewMode === 'eye')) {
    const targetY = rigBaseY() + world.floorAt(headWorld);
    const m2w = world.metersToWorld(); const g = 9.8 * m2w;
    if (groundY === null) groundY = rig.position.y;
    if (lift) {   // yarıktan çıkış: yay çizerek patikaya, yarığın ilerisine
      lift.t += dt; const f = Math.min(1, lift.t / lift.dur); const e = f * f * (3 - 2 * f);
      rig.position.x = lift.x0 + (lift.x1 - lift.x0) * e; rig.position.z = lift.z0 + (lift.z1 - lift.z0) * e;
      groundY = lift.y0 + (lift.y1 - lift.y0) * e + Math.sin(Math.PI * f) * 0.9 * m2w; fallV = 0;
      if (f >= 1) { if (lift.u1 != null) routeU = lift.u1; lift = null; crackStay = 0; syncT = true; }
    } else {
      if (targetY < groundY - 0.25 * m2w || fallV < 0) {   // yarığa düşüş: yerçekimiyle
        fallV -= g * dt; groundY += fallV * dt;
        if (groundY <= targetY) { groundY = targetY; if (fallV < -2) showMessage('Crack: attention fell here. In a moment you are lifted back to the path.'); fallV = 0; }
      } else groundY += (targetY - groundY) * (1 - Math.exp(-dt * 7));
      // dibe değdin: ~1 sn sonra yarığın ilerisine çıkarılırsın (yön aramak, tırmanmak gerekmez)
      const cd = world.crackDepthAt ? world.crackDepthAt(headWorld) : 0;
      crackStay = cd > 0.35 && fallV === 0 && groundY - targetY < 0.1 * m2w ? crackStay + dt : 0;
      if (crackStay > 0.7) {
        const u0 = world.nearestRouteU(headWorld); let found = null; let dir = 1;
        for (const sg of [1, -1]) {   // önce ileri (yarığın ötesi); kaydın sonundaysa geri
          let u = u0; for (let k = 0; k < 60; k++) { u = Math.max(0, Math.min(world.routeLength, u + sg * 0.15)); const q = world.routePoint(u); _lp.set(q.x, headWorld.y, q.z); if (world.crackDepthAt(_lp) < 0.25) { found = u; dir = sg; break; } }
          if (found != null) break;
        }
        if (found != null) {
          const u1 = Math.max(0, Math.min(world.routeLength, found + dir * 0.2)); const q = world.routePoint(u1); _lp.set(q.x, headWorld.y, q.z);
          lift = { t: 0, dur: 1.3, x0: rig.position.x, z0: rig.position.z, x1: rig.position.x + (q.x - headWorld.x), z1: rig.position.z + (q.z - headWorld.z), y0: groundY, y1: rigBaseY() + world.floorAt(_lp), u1: routeOn ? u1 : null };
          showMessage('Climbing out of the crack');
        }
        crackStay = 0;
      }
    }
    rig.position.y = groundY + armUp * 45 * m2w;   // kollar yukarı: 45 m yükselip kaydın tamamını görürsün
  }
  const walked = step.speed > 0;
  stillTime = !walked && step.turnRate === 0 ? stillTime + dt : 0;

  // 4) Zaman ↔ mekân senkronu
  const mom = world.momentAt(headWorld);
  if (walked || syncT) {
    if (playing && walked) setPlaying(false);
    if (mom && mode === ViewMode.HUMAN) playT = Math.min(DURATION, mom.t);
    syncT = false;
  } else if (playing) {
    // Kayıt oynuyor: her pencere aynı hızda (eski 'rahat anda yavaşla' kuralı kaldırıldı).
    const prevT = playT;
    playT += dt * speed;
    // oynatma sırasında olayları yazıyla açıkla (en fazla birini)
    const ev = world.events.find((e) => e.t > prevT && e.t <= playT);
    if (ev) showMessage(ev.text);
    if (playT >= DURATION) { playT = DURATION; setPlaying(false); }
    if (!presenting && mode === ViewMode.HUMAN && viewMode === 'eye') {
      const p = world.worldPointAtTime(playT);
      rig.position.x = p.x;
      rig.position.z = p.z;
    }
  }
  // VR'da kayıt oynarken kullanıcıyı yürütmeden taşı: yerinde durup eğilebilir, koklayabilir, dans edebilir.
  // VR'da kayıt oynarken kullanıcı taşınmaz: hayalet yürüyüş etrafında iz bırakır, sen yerinde durup izlersin.
  rideZ = null;

  // Masaüstü görünüm noktaları
  if (!presenting && viewMode !== 'eye') {
    const p = world.worldPointAtTime(playT, 0);
    _target.set(p.x, p.y + 1.6 * world.metersToWorld(), p.z);
    _off.copy(VIEW_OFFSETS[viewMode]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, orbitYaw);
    rig.position.set(_target.x, 0, _target.z);
    rig.rotation.set(0, 0, 0);
    camera.position.copy(_off).add(new THREE.Vector3(0, _target.y, 0));
    camera.lookAt(_target);
  }

  // 5) Sahne
  world.update(dt, headWorld, playT);
  {
    const wi = Math.min(map.N - 1, Math.max(0, Math.floor(playT / WIN)));
    const site = world.siteHere ? world.siteHere(headWorld) : -1;
    snd.update(dt, { i: wi, A: map.A[wi], M: map.M[wi], V: world.terrain.V[wi], site });
    const pin = world.sectionAt(playT).pinch; if (pin && !sndPinch) snd.crossing(); sndPinch = pin;
  }

  // 6) Panel ve bantlar
  const fi = playT / WIN;
  const i = Math.min(map.N - 1, Math.floor(fi));
  const o = sampleAt(map.O, fi);
  const calm = calmStrengthAt(fi, map);
  const segI = segmentIndexAt(playT);
  if (now - uiLast > 60) {
    uiLast = now;
    if (document.activeElement !== scrub) scrub.value = String(playT);
    setText('time-label', clock(playT));
    setText('v-seg', segI >= 0 ? world.segs[segI].name : '—');
    setText('v-sec', `${Math.floor(playT)} s`);
    setText('v-med', fmt(map.M[i], 0));
    setText('v-att', fmt(map.A[i], 0));
    const sx = world.sectionAt(playT);
    const ch = world.changes;
    setText('v-width', `lifted ${ch.folded} dots · ${ch.piled} pits dug`);
    setText('v-roof', `mountains ${fmtTR(map.A[i] * 0.14, 1)} m (attention) · valleys open with meditation`);
    setText('v-state', sx.split ? `Crack in the floor · attention rose +${Math.round(sx.split.jump)}` : sx.drop ? `Tear in the floor · attention fell by ${Math.round(-sx.drop.d)}` : sx.pinch ? 'Attention = meditation · crouch'
      : 'Floor: attention · ceiling: meditation');
    $('v-meter').style.left = `${Math.min(100, (sx.gap / 2) * 100).toFixed(1)}%`;
    const sst = world.scentState();
    const dom = sst.seg >= 0 ? (sst.top >= sst.middle && sst.top >= sst.base ? 'top' : sst.middle >= sst.base ? 'middle' : 'base') : null;
    setText('v-layer', ({ top: 'Top notes · light, rising', middle: 'Middle notes · hovering', base: 'Base notes · heavy, sinking' })[sst.layer]);
    setText('v-phase', dom ? `${dom} notes strongest · nose at ${Math.round(sst.adapt * 100)}%` : 'between scents');
    $('m-crouch').style.width = `${(bd.crouch * 100).toFixed(0)}%`;
    $('m-waft').style.width = `${(wf.level * 100).toFixed(0)}%`;
    const rec = sst.seg >= 0 ? recorded[sst.seg] : null;
    setText('v-recorded', rec ? `meditation ${arrow(rec.med)} · attention ${arrow(rec.att)}` : '—');
    drawChart();
  }

  const eyeReal = presenting ? headLocal.y + rigBaseY() : camera.position.y;
  const handsText = presenting
    ? (handCount ? `${handCount} hand(s) detected` : 'no hands')
    : (desktopHands.active ? (handCount ? `${handCount} hand(s) detected` : 'no hands (show them to the camera)') : 'camera off');
  const roomText = !mom ? 'outside' : mom.entrance ? 'entrance' : (mom.seg ? `Scent ${mom.segIndex + 1} · ${mom.seg.name}` : 'end of recording');

  const moving = g.forward || kb.forward;
  const turning = g.turn || kb.turn;
  const handsMissing = presenting && !g.anyTracked;
  let main = 'READY';
  let kind = 'idle';
  if (handsMissing) main = 'SHOW YOUR HANDS';
  if (moving) { main = 'WALKING'; kind = 'go'; }
  else if (turning === 1) { main = 'TURN RIGHT'; kind = 'go'; }
  else if (turning === -1) { main = 'TURN LEFT'; kind = 'go'; }
  else if (playing) { main = 'PLAYING THE RECORDING'; kind = 'go'; }
  const wafting = wf.level > 0.12;
  // DUR VE KOKLA: yeni bir kokunun bölümüne girince (tabelalar), yelpazeleyene ya da 15 sn geçene kadar
  if (segI >= 0 && segI !== lastSegSeen) { if (segI > lastSegSeen && mode === ViewMode.HUMAN) smellPrompt = { s: segI, at: now, waft: 0 }; lastSegSeen = segI; }
  if (smellPrompt) { if (wafting) smellPrompt.waft += dt; if (smellPrompt.waft > 2.5 || now - smellPrompt.at > 15000 || smellPrompt.s !== segI) smellPrompt = null; }
  const askSmell = smellPrompt && !wafting && !rc;
  if (askSmell && !moving && !turning) { main = `STOP AND SMELL · ${world.segs[smellPrompt.s].name.toUpperCase()}`; kind = 'calm'; }
  if (!moving && !turning) {
    if (rc) { main = `RECALLING ${world.segs[rc.seg].name.toUpperCase()} · ${Math.floor(rc.t)} S`; kind = 'calm'; }
    else if (wafting) { main = 'WAFTING · KEEP GOING'; kind = 'calm'; }
    else if (bd.calibrating && presenting) { main = 'STAND UP STRAIGHT · MEASURING YOUR HEIGHT'; kind = 'calm'; }

  }
  const sub = `SCENT EEG · ${mode === ViewMode.HUMAN ? 'HUMAN 1:1' : 'MODEL 1:70'}${segI >= 0 ? ` · ${world.segs[segI].name.toUpperCase()} · ${Math.floor(playT)} S` : ''}`;
  const noHandsLong = handsMissing && now - xrStartTime > 4000;

  const crackHere = world.crackNow ? world.crackNow() : null;
  const showMoment = stillTime > 1.2 && viewMode === 'eye' && mom && !mom.entrance && !playing;

  hud.update(now, {
    presenting,
    dom: {
      xr: presenting ? `active (${xr.refType})` : (xr.supported ? 'ready (Enter VR)' : 'not supported'),
      hands: `${source} · ${handsText}`,
      hand: g.activeHand,
      pinch: g.activeGesture === Gesture.NONE ? 'none' : g.activeGesture.split(' + ').map((k) => GESTURE_LABEL[k]).join(' + '),
      ratios: `left: ${ratioText(g.left.ratios)} | right: ${ratioText(g.right.ratios)}`,
      speed: `${fmt(step.speed, 2)} m/s${slowHere < 0.99 ? ` (×${fmt(slowHere, 2)})` : ''}`,
      rot: `${fmt(THREE.MathUtils.radToDeg(step.turnRate), 0)} °/s`,
      scale: scaleLabel(mode),
      eye: `${fmt(eyeReal, 2)} m real → ${fmt(trackingToModel(eyeReal, mode), 5)} model units (1/${SCALE_DENOMINATOR})`,
      room: mom && !mom.entrance ? `${roomText} · ${Math.floor(mom.t)} s` : roomText,
      space: mom ? `${fmtTR(mom.off, 1)} m from the moment's axis · ${fmtTR(mom.gap, 2)} m between the two curves` : '—',
      fps: fmt(fps, 0),
    },
    band: { sub, main, kind, warn: noHandsLong ? 'Put the controllers down and raise your hands into view' : '' },
    moment: rc && armUp <= 0.5 && armOpen <= 0.3 ? {
      title: `Recording of ${world.segs[rc.seg].name} · second ${Math.floor(rc.t)}`,
      lines: [
        `Meditation ${fmt(rc.meditation, 0)} · Attention ${fmt(rc.attention, 0)}`,
        `During this scent: meditation ${arrow(recorded[rc.seg].med)} · attention ${arrow(recorded[rc.seg].att)}`,
        'VR cannot carry the scent. This is the trace it left in the recording.',
        `Particles: essential oil ${SCENT_OIL[rc.seg].txt} · ${SCENT_OIL[rc.seg].latin} (literature)`,
      ],
    } : askSmell && armUp <= 0.5 && armOpen <= 0.3 ? {
      title: `Scent ${smellPrompt.s + 1} · ${world.segs[smellPrompt.s].name} · STOP AND SMELL`,
      lines: [
        'Stop and wave your left hand toward your face (waft)',
        `Particles = the scent this plant carries: essential oil ${SCENT_OIL[smellPrompt.s].txt} (${SCENT_OIL[smellPrompt.s].latin})`,
        'Waft and see how dense it comes to you',
      ],
    } : crackHere && armUp <= 0.5 && armOpen <= 0.3 ? {
      title: `CRACK ${crackHere.k + 1}/${crackHere.n} · ${world.mmss(crackHere.t)}`,
      lines: [
        `Attention ${Math.round(crackHere.aBefore)} → ${Math.round(crackHere.aAt)} · depth ${fmtTR(crackHere.depth, 1)} m`,
        `Now ${world.mmss(crackHere.now)} · attention ${Math.round(crackHere.A)} · meditation ${Math.round(crackHere.M)}`,
        crackHere.closes ? `Closes when meditation goes ${Math.round(crackHere.mAt)} → ${Math.round(crackHere.mTarget)} (${world.mmss(crackHere.tClose)})` : 'Meditation does not recover before the end: the crack stays open',
      ],
    } : armUp > 0.5 ? {
      title: `The whole recording · 4:44 · 7 scents · ${world.terrain.drops.length} cracks`,
      lines: [
        `You are here: ${world.mmss(playT)}${segI >= 0 ? ` · ${world.segs[segI].name}` : ''}`,
        'Path: the time of the recording · hills: attention · how open the valleys are: meditation',
        'Lower your arms to return to where you were',
      ],
    } : armOpen > 0.3 && world.timeWindow() ? (() => {
      const w = world.timeWindow();
      return {
        title: `Time window ±${w.W} s · ${world.mmss(w.t0)} – ${world.mmss(w.t1)}`,
        lines: [
          `Attention (gold) avg ${Math.round(w.aAvg)} · ${Math.round(w.aMin)}–${Math.round(w.aMax)}`,
          `Meditation (blue) avg ${Math.round(w.mAvg)} · ${Math.round(w.mMin)}–${Math.round(w.mMax)}`,
          `${w.cracks} cracks in this window (red) · white = now`,
        ],
      };
    })() : wafting ? (() => {
      const st = world.scentState();
      if (st.seg < 0) return { title: 'Wafting', lines: ['Within a scent section, wave your hand toward your face', '', ''] };
      const rec = recorded[st.seg];
      const notes = st.top >= st.middle && st.top >= st.base ? 'top notes · small, fast molecules'
        : st.middle >= st.base ? 'middle notes · molecules hanging in the air' : 'base notes · heavy, slow molecules';
      return {
        title: `Wafting · ${world.segs[st.seg].name}`,
        lines: [
          `Recorded here: meditation ${arrow(rec.med)} · attention ${arrow(rec.att)}`,
          `Particles: essential oil ${SCENT_OIL[st.seg].txt} · ${SCENT_OIL[st.seg].latin} · density ${Math.round(oilDensity(st.seg) * 100)}%`,
          `Reaching you now: ${notes}`,
          `Your nose is ${Math.round(st.adapt * 100)}% adapted · recorded response, not live`,
        ],
      };
    })() : showMoment ? {
      title: `${roomText} · second ${Math.floor(mom.t)}`,
      lines: [
        `Meditation ${fmt(mom.meditation, 0)} · Attention ${fmt(mom.attention, 0)}`,
        `Mountains here: ${fmtTR(mom.yA * 0.14, 1)} m (attention ${Math.round(mom.yA)}) · valleys open with meditation (${Math.round(mom.yM)})`,
        mom.drop ? 'A crack opens here: attention fell'
          : mom.valid < 0.9 ? `Signal not clean here: ${Math.round(mom.valid * 100)}% of samples valid` : '',
      ],
    } : null,
  });

  // XR kamerasını render'dan önce güncelle: kameraya bağlı bant bir kare geride kalmasın.
  if (presenting) renderer.xr.updateCamera(camera);
  renderer.render(scene, camera);
});

// Konsoldan deneme için
window.app = { renderer, scene, camera, rig, world, engine, xr, desktopHands, resetPosition, applyMode, jumpTo, setView };
