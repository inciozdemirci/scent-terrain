// audio.js
// DİJİTAL SES: nefes ya da doğa sesi yok; her şey aynı ton dizisinden (D minör pentatonik, kök D3 = 146,83 Hz) üretilir,
// böylece bütün sesler birbiriyle uyumlu. Kaynakları:
//   saat      her 3 saniyelik pencerede bir nota: perdesi o pencerenin DİKKAT puanı (0–100 → 10 basamak), sesi sinyal kalitesi
//   zemin     sürekli düşük ton (kök + beşli); parlaklığı (filtre) MEDİTASYON puanı
//   bitki     bulunduğun bitkinin arpeji: badem kök, bir oktav aşağı, yavaş · gül beşli, orta · adaçayı iki oktav yukarı, hızlı
//             (hız = uçuculuk)
//   yelpaze   her vuruşta bitkinin akoru kısa bir parıltı olarak çalar
//   kokladın  bitkinin üç notası yukarı doğru dizilir (iz bırakıldı)
//   yarık     dizinin basamaklarından aşağı inen bir kayma + kısa dijital gürültü
//   kesişme   dikkat = meditasyon anında iki ses tek perdede buluşur
// Tarayıcılar sesi ancak bir dokunuştan/tıklamadan sonra başlatır: start() bir kullanıcı hareketiyle çağrılır.

const ROOT = 146.83;
const SCALE = [0, 3, 5, 7, 10];                       // minör pentatonik (yarım ton)
const hz = (deg, oct = 0) => {
  const o = Math.floor(deg / SCALE.length); const d = ((deg % SCALE.length) + SCALE.length) % SCALE.length;
  return ROOT * 2 ** (oct + o + SCALE[d] / 12);
};
/** Dikkat puanı (0–100) → dizideki basamak (0–9). */
export const attentionDegree = (a) => Math.max(0, Math.min(9, Math.round((a / 100) * 9)));
/** Bitkinin notası: 0 badem, 1 gül, 2 adaçayı. */
export const PLANT_TONE = Object.freeze([{ deg: 0, oct: -1, rate: 1.2 }, { deg: 3, oct: 0, rate: 0.55 }, { deg: 0, oct: 2, rate: 0.22 }]);
export const toneHz = hz;

export class SoundScape {
  constructor() { this.ctx = null; this.lastWin = -1; this.site = -1; this.arpT = 0; this.arpStep = 0; this.on = false; }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = 0.55; this.master.connect(c.destination);
    // basit dijital yankı: geciktirme + geri besleme
    this.delay = c.createDelay(1.0); this.delay.delayTime.value = 0.375;
    const fb = c.createGain(); fb.gain.value = 0.32; this.delay.connect(fb); fb.connect(this.delay);
    const wet = c.createGain(); wet.gain.value = 0.35; this.delay.connect(wet); wet.connect(this.master);
    this.bus = c.createGain(); this.bus.gain.value = 1; this.bus.connect(this.master); this.bus.connect(this.delay);
    // zemin tonu
    this.droneF = c.createBiquadFilter(); this.droneF.type = 'lowpass'; this.droneF.frequency.value = 400; this.droneF.Q.value = 6;
    this.droneG = c.createGain(); this.droneG.gain.value = 0.0; this.droneF.connect(this.droneG); this.droneG.connect(this.master);
    for (const [f, t] of [[hz(0, -1), 'triangle'], [hz(3, -1), 'sawtooth'], [hz(0, -2), 'sine']]) {
      const o = c.createOscillator(); o.type = t; o.frequency.value = f; const g = c.createGain(); g.gain.value = t === 'sawtooth' ? 0.08 : 0.3;
      o.connect(g); g.connect(this.droneF); o.start();
    }
    this.droneG.gain.setTargetAtTime(0.16, c.currentTime, 2);
    this.on = true;
  }

  blip(freq, { dur = 0.18, type = 'square', vol = 0.12, at = 0, glideTo = null } = {}) {
    if (!this.ctx) return; const c = this.ctx; const t = c.currentTime + at;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.min(8000, freq * 6);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(f); f.connect(g); g.connect(this.bus); o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur = 0.6, vol = 0.08, at = 0) {
    if (!this.ctx) return; const c = this.ctx; const t = c.currentTime + at;
    const n = Math.floor(c.sampleRate * dur); const b = c.createBuffer(1, n, c.sampleRate); const d = b.getChannelData(0);
    let hold = 0; for (let i = 0; i < n; i++) { if (i % 24 === 0) hold = Math.random() * 2 - 1; d[i] = hold * (1 - i / n); } // örnek tutma: dijital, kırık
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.5;
    const g = c.createGain(); g.gain.value = vol; s.connect(f); f.connect(g); g.connect(this.bus); s.start(t);
  }

  /** Her karede: i pencere, A/M/V o pencerenin değerleri, site bulunduğun bitki (−1 yok). */
  update(dt, { i = -1, A = 0, M = 0, V = 1, site = -1 } = {}) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx;
    if (i !== this.lastWin && i >= 0) {
      this.lastWin = i;
      this.blip(hz(attentionDegree(A), 1), { dur: 0.35, type: 'triangle', vol: 0.06 + 0.08 * V });
    }
    this.droneF.frequency.setTargetAtTime(180 + M * 14, c.currentTime, 0.8);
    if (site !== this.site) { this.site = site; this.arpStep = 0; this.arpT = 0; }
    if (site >= 0) {
      const p = PLANT_TONE[site]; this.arpT += dt;
      if (this.arpT >= p.rate) {
        this.arpT = 0; const seq = [0, 2, 4, 2]; const deg = p.deg + seq[this.arpStep++ % seq.length];
        this.blip(hz(deg, p.oct), { dur: 0.2 + p.rate * 0.6, type: site === 2 ? 'square' : 'triangle', vol: site === 0 ? 0.09 : 0.05 });
      }
    }
  }

  stroke(site) {
    if (site < 0 || !this.ctx) return; const p = PLANT_TONE[site];
    [0, 2, 4].forEach((d, k) => this.blip(hz(p.deg + d, p.oct + 1), { dur: 0.22, type: 'square', vol: 0.035, at: k * 0.03 }));
  }
  smelled(site) {
    if (!this.ctx) return;
    [0, 1, 2].forEach((k) => { const p = PLANT_TONE[k]; this.blip(hz(p.deg, Math.max(0, p.oct)), { dur: 0.9, type: 'triangle', vol: k === site ? 0.14 : 0.07, at: k * 0.18 }); });
  }
  chasm(drop) {
    if (!this.ctx) return;
    const top = attentionDegree(Math.min(100, 50 - drop.d)) + 5;
    for (let k = 0; k < 7; k++) this.blip(hz(top - k, 0), { dur: 0.3, type: 'sawtooth', vol: 0.07, at: k * 0.11 });
    this.blip(hz(0, -1), { dur: 1.6, type: 'sine', vol: 0.18, at: 0.1, glideTo: hz(0, -2) });
    this.noise(0.9, 0.06, 0.05);
  }
  crossing() { if (!this.ctx) return; this.blip(hz(5, 0), { dur: 0.8, type: 'sine', vol: 0.08 }); this.blip(hz(5, 0) * 1.003, { dur: 0.8, type: 'sine', vol: 0.08 }); }
}
