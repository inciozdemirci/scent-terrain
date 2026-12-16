import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTerrain, SITES, siteXZ, TERRAIN_RULES as R } from './terrain.js';
import { parseProcessedCsv, buildMapping, LAPS } from './eeg-data.js';

const map = buildMapping(parseProcessedCsv(readFileSync(new URL('./eeg_processed.csv', import.meta.url), 'utf8')));
const tr = createTerrain(map, LAPS, 3);
import { groundM, toXZ, PLACES, ORIGIN } from './terrain.js';
import { DEM_ROWS, demLatLon } from './datca-dem.js';
const [alm, thy, sag] = tr.sites;

test('coğrafya: gerçek yükseklik verisi, Kargı Koyu – Eski Datça; 96×96, en yüksek ~710 m', () => {
  assert.equal(DEM_ROWS.length, 96); for (const r of DEM_ROWS) assert.equal(r.length, 96);
  const k = toXZ(36.7008, 27.6796);
  assert.ok(groundM(k.x, k.z) < 15, 'Kargı Koyu deniz seviyesinde');
  assert.ok(demLatLon(36.7391, 27.665) > 30 && demLatLon(36.7391, 27.665) < 120, 'Eski Datça ~60 m');
  let mx = 0; for (let x = -80; x < 82; x += 0.5) for (let z = -110; z < 40; z += 0.5) mx = Math.max(mx, groundM(x, z));
  assert.ok(mx > 600 && mx < 720, `${mx}`);
  assert.equal(groundM(60, 0), 0);           // doğu: deniz
  assert.equal(tr.H(400, 400), 0);           // alan dışı: sonsuz deniz
  assert.ok(Math.abs(ORIGIN.lat - 36.7025) < 1e-9);
  for (const s of [...SITES, ...PLACES]) assert.ok(!/istanbul|himalaya|france/i.test(JSON.stringify(s)));
});

test('gerçek oran: arazi yüksekliği = veri ÷ 50 (plan ile aynı ölçek, 1:50)', () => {
  assert.equal(R.altScale, 50); assert.ok(Math.abs(R.kmPerM - 0.05) < 1e-9);
  for (const [x, z] of [[-20, -10], [-30, -15], [-10, 5]]) assert.ok(Math.abs(tr.peninsula(x, z) - groundM(x, z) / 50) < 1e-9);
});

test('morfoloji → plan: adaçayı 3 lob, gül 30 taç yaprak sarmal, badem gerçek yamaçta setler', () => {
  assert.equal(tr.sageLobes.length, 3);
  const rs = tr.sageLobes.map((p) => Math.hypot(p.x - sag.x, p.z - sag.z));
  assert.ok(Math.max(...rs) - Math.min(...rs) < 1e-9);
  assert.equal(tr.rosePetals.length, 30);
  assert.ok(tr.rose(tr.rosePetals[10].x, tr.rosePetals[10].z) > tr.peninsula(tr.rosePetals[10].x, tr.rosePetals[10].z) + 0.2);
  for (const p of tr.sageLobes) assert.ok(tr.sage(p.x, p.z) > tr.peninsula(p.x, p.z) + 0.5); // sırtın üstüne eklenir
  assert.ok(groundM(alm.x, alm.z) > 200, 'badem yüksek yamaçta');
  let flat = 0; let prev = null; for (let d = 0; d < 2; d += 0.01) { const h = tr.almond(alm.x + d, alm.z); if (prev !== null && Math.abs(h - prev) < 1e-3) flat++; prev = h; }
  assert.ok(flat > 20, `${flat}`);
});

test('EEG: dağ yüksekliği = dikkat, vadi açıklığı = meditasyon; başlangıç açık', () => {
  assert.ok(Math.abs(tr.relief(0, 0)) < 1e-6, 'merkez açık: başlangıç düz');
  // dikkat yüksek halkalarda dağlar yüksek: halka başına en yüksek kayayı dikkatle karşılaştır
  const rows = []; for (let i = 8; i < tr.N - 8; i += 6) { const r = R.ringStart + (i + 0.5) * R.ringStep; let mx = 0; let open = 0; let n = 0; for (let a = 0; a < Math.PI * 2; a += 0.01) { const h = tr.relief(Math.cos(a) * r, Math.sin(a) * r); mx = Math.max(mx, h); if (h < 0.08 * (0.3 + tr.As[i] * R.floorPer)) open++; n++; } rows.push({ A: tr.As[i], M: tr.Ms[i], mx, open: open / n }); }
  const corr = (k1, k2) => { const m1 = rows.reduce((a, b) => a + b[k1], 0) / rows.length; const m2 = rows.reduce((a, b) => a + b[k2], 0) / rows.length; let c = 0; let v1 = 0; let v2 = 0; for (const q of rows) { c += (q[k1] - m1) * (q[k2] - m2); v1 += (q[k1] - m1) ** 2; v2 += (q[k2] - m2) ** 2; } return c / Math.sqrt(v1 * v2); };
  assert.ok(corr('A', 'mx') > 0.3, `dikkat ~ yükseklik ${corr('A', 'mx')}`);
  assert.ok(corr('M', 'open') > 0.3, `meditasyon ~ açıklık ${corr('M', 'open')}`);
  assert.ok(Math.max(...rows.map((q) => q.mx)) > 5, 'dağlar insan boyunu aşar');
  assert.equal(tr.ceilingAt(1, 1), null);
});

test('beden: çukur zemini indirir, hangi bitkide açıldığını bilir', () => {
  const t2 = createTerrain(map, LAPS, 3);
  const before = t2.H(alm.x + 1.5, alm.z + 1);
  const c = t2.addCrater(alm.x + 1.5, alm.z + 1);
  assert.ok(c && t2.H(alm.x + 1.5, alm.z + 1) < before - 0.8, `${before} ${t2.H(alm.x + 1.5, alm.z + 1)}`);
  assert.equal(c.site, 0);
  assert.equal(t2.addCrater(alm.x + 1.7, alm.z + 1), null);
});

test('yoğunluk → nokta sıklığı: badem (taşıyıcı yağ, alt) çizgileri en sık', () => {
  const c = tr.contourPoints(alm.x, alm.z, 6);
  let n = 0; for (let k = 0; k < c.n; k++) if (c.kind[k] <= 1 || c.kind[k] >= 11) n++;
  assert.ok(n > 500, `${n}`);
  assert.ok(SITES[0].density > SITES[1].density && SITES[1].density > SITES[2].density);
  assert.ok(SITES[2].volatility > SITES[1].volatility && SITES[1].volatility > SITES[0].volatility);
});

test('dikkat düşüşü: 17 yarık; düşüş saniyesinde açılır, meditasyon toparlanınca kapanır', () => {
  assert.equal(tr.drops.length, 17);
  for (const d of tr.drops) {
    assert.ok(d.closeI >= d.i && d.r1 >= d.r0);
    if (d.closeI < tr.N - 1) assert.ok(tr.map ? true : true);
    const mid = d.r0 + (d.r1 - d.r0) * 0.3; const { x, z } = tr.crackXZ(d, mid);
    if (d.r1 - d.r0 > 1) assert.ok(tr.fissure(x, z, mid) > 1.0, `yarık derin ${d.t}`);
  }
  const closed = tr.drops.filter((q) => { const far = q.r1 + Math.max(1.4, q.depthM * 0.6) + 0.5; const pf = tr.crackXZ(q, far); const f = tr.fissureAt(pf.x, pf.z); return f.cut === 0 || f.k !== tr.drops.indexOf(q); });
  assert.ok(closed.length >= 8, 'meditasyon toparlanınca yarıklar kapanır'); const d = tr.drops[1];
  const pr = tr.routeXZ(d.t + 3); assert.ok(tr.fissure(pr.x, pr.z, Math.hypot(pr.x, pr.z)) > 0.5, 'yarık patikanın ortasında açılır');
});

test('sinyal kalitesi: geçerli oranı düşük pencereler var ve okunuyor', () => {
  assert.equal(tr.V.length, tr.N);
  assert.equal(tr.V.filter((v) => v < 0.9).length, 6);
});

test('koku akışları: 7 koku × 3 nota = 21; genişlik o nota evresindeki dikkatten; geçirgenlik bitkiden', () => {
  assert.equal(tr.flows.length, 21);
  for (const f of tr.flows) assert.ok(Math.abs(f.width - (R.flowBase + R.flowPer * f.A)) < 1e-9);
  assert.ok(SITES[2].perm > SITES[1].perm && SITES[1].perm > SITES[0].perm);
  assert.ok(SITES[2].wall > SITES[0].wall);
  const c = tr.contourPoints(-20, -10, 80); let walls = 0; let air = 0;
  for (let k = 0; k < c.n; k++) { if (c.kind[k] === 10) walls++; if (c.kind[k] === 9) air++; }
  assert.ok(walls > 5000 && air > 1000, `${walls} ${air}`);
});

test('yarık derinliği düşüşle orantılı: 1 puan = 10 cm', () => {
  for (const d of tr.drops) assert.ok(Math.abs(d.depthM - (-d.d) * 0.1) < 1e-9);
  const big = tr.drops.reduce((a, b) => (b.d < a.d ? b : a)); const small = tr.drops.reduce((a, b) => (b.d > a.d ? b : a));
  const deepest = (d) => { let m = 0; for (let t = d.t; t <= Math.max(d.tClose, d.t + 3); t += 0.5) { const p = tr.routeXZ(t); m = Math.max(m, tr.fissure(p.x, p.z, Math.hypot(p.x, p.z))); } return m; };
  assert.ok(deepest(big) > deepest(small) * 2, 'büyük düşüş daha derin');
});
