/**
 * Score + SFX + voiceover mix for the GD&T short.
 * Reads vo/timing.json (narration timing) and vo/vo.wav (narration), writes mix.wav.
 */
import fs from 'node:fs';

const VO_DIR = process.env.VO_DIR || 'vo';
const OUT = process.env.OUT || 'mix.wav';

const timing = fs.existsSync(`${VO_DIR}/timing.json`)
  ? JSON.parse(fs.readFileSync(`${VO_DIR}/timing.json`, 'utf8'))
  : { lines: [{ start: 0.5 }, { start: 7.6 }, { start: 14.4 }, { start: 22.0, dur: 7.5 }], duration: 32 };

const SR = 48000;
const TAIL = Number(process.env.TAIL || 2.2);
const DUR = timing.lines[timing.lines.length - 1].end + TAIL;
const N = Math.round(SR * DUR);
const L = new Float32Array(N), R = new Float32Array(N);

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* ---------- ambient pad: Dm - Bb - F - C, looped ---------- */
const chords = [
  [146.83, 174.61, 220.0, 293.66],
  [116.54, 146.83, 174.61, 233.08],
  [174.61, 220.0, 261.63, 349.23],
  [130.81, 164.81, 196.0, 261.63],
];
const CH = 8.5, XF = 3.0;

for (let t0 = 0, c = 0; t0 < DUR; t0 += CH, c++) {
  const chord = chords[c % chords.length];
  const t1 = Math.min(DUR, t0 + CH + XF);
  for (let i = Math.floor(t0 * SR); i < Math.floor(t1 * SR); i++) {
    const t = i / SR;
    const env = clamp((t - t0) / 2.4) * clamp((t1 - t) / XF);
    let sL = 0, sR = 0;
    chord.forEach((f, k) => {
      const det = 1 + (k % 2 === 0 ? 0.0016 : -0.0013);
      const amp = [0.34, 0.26, 0.20, 0.13][k];
      const lfo = 0.86 + 0.14 * Math.sin(2 * Math.PI * (0.06 + k * 0.013) * t + k);
      const ph = 2 * Math.PI * f * det * t;
      const v = Math.sin(ph) * 0.62 + Math.sin(ph * 2) * 0.10 + Math.sin(ph * 3.01) * 0.03;
      sL += v * amp * lfo * (k % 2 ? 0.92 : 1.05);
      sR += v * amp * lfo * (k % 2 ? 1.05 : 0.92);
    });
    const sub = Math.sin(2 * Math.PI * (chord[0] / 2) * t) * 0.09 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 0.05 * t));
    L[i] += (sL + sub) * env * 0.34;
    R[i] += (sR + sub) * env * 0.34;
  }
}

/* ---------- soft pulse ---------- */
for (let t0 = 1.0; t0 < DUR - 1.5; t0 += 4.0) {
  for (let i = Math.floor(t0 * SR); i < Math.floor((t0 + 0.5) * SR); i++) {
    const lt = i / SR - t0;
    const env = Math.exp(-lt * 9) * clamp(lt / 0.02);
    const v = Math.sin(2 * Math.PI * 62 * lt * (1 - lt * 0.25)) * env * 0.10;
    L[i] += v; R[i] += v;
  }
}

/* ---------- whoosh + impact on each scene change ---------- */
const noise = () => Math.random() * 2 - 1;
const marks = timing.lines.map((l, i) => (i === 0 ? 0.05 : Math.max(0, l.start - 0.32)));

marks.forEach((m, idx) => {
  for (let i = Math.floor(m * SR); i < Math.floor((m + 1.1) * SR) && i < N; i++) {
    const lt = i / SR - m;
    const env = Math.exp(-lt * 6.5) * clamp(lt / 0.004);
    const v = Math.sin(2 * Math.PI * 54 * lt) * env * (idx === 0 ? 0.30 : 0.42);
    L[i] += v; R[i] += v;
  }
  let lpL = 0, lpR = 0;
  for (let i = Math.floor((m - 0.6) * SR); i < Math.floor((m + 0.9) * SR) && i < N; i++) {
    if (i < 0) continue;
    const lt = i / SR - m;
    const env = lt < 0 ? Math.pow(clamp((lt + 0.6) / 0.6), 3) * 0.55 : Math.exp(-lt * 4.2) * 0.55;
    const a = 0.06 + 0.5 * clamp((lt + 0.6) / 1.5);
    lpL += (noise() - lpL) * a;
    lpR += (noise() - lpR) * a;
    L[i] += lpL * env * 0.22;
    R[i] += lpR * env * 0.22;
  }
});

/* ---------- reverb ---------- */
function reverb(ch, taps) {
  const out = new Float32Array(ch.length);
  for (const [d, g] of taps) {
    const D = Math.floor(d * SR);
    for (let i = 0; i < ch.length; i++) {
      const prev = i >= D ? out[i - D] : 0;
      out[i] = ch[i] + prev * g;
    }
  }
  for (let i = 0; i < ch.length; i++) ch[i] = ch[i] * 0.84 + out[i] * 0.16;
}
reverb(L, [[0.077, 0.30], [0.131, 0.24], [0.211, 0.18]]);
reverb(R, [[0.089, 0.30], [0.149, 0.24], [0.233, 0.18]]);

/* ---------- music bed level ---------- */
function peakOf(ch) {
  let p = 0.0001;
  for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]));
  return p;
}
const bed = 0.20 / Math.max(peakOf(L), peakOf(R));
for (let i = 0; i < N; i++) { L[i] *= bed; R[i] *= bed; }

/* ---------- narration ---------- */
const vo = fs.existsSync(`${VO_DIR}/vo.wav`)
  ? (() => {
      const buf = fs.readFileSync(`${VO_DIR}/vo.wav`);
      const n = (buf.length - 44) / 4;
      const mono = new Float32Array(n);
      for (let i = 0; i < n; i++) mono[i] = buf.readInt16LE(44 + i * 4) / 32768;
      return mono;
    })()
  : null;

if (vo) {
  // ducking: follow the speech envelope, ~120 ms smoothing
  const duck = new Float32Array(N).fill(1);
  let env = 0;
  const atk = 1 - Math.exp(-1 / (0.02 * SR));
  const rel = 1 - Math.exp(-1 / (0.30 * SR));
  for (let i = 0; i < N; i++) {
    const s = i < vo.length ? Math.abs(vo[i]) : 0;
    env += (s - env) * (s > env ? atk : rel);
    duck[i] = 1 - 0.68 * clamp(env / 0.05);
  }
  for (let i = 0; i < N; i++) {
    const g = duck[i];
    L[i] = L[i] * g + (i < vo.length ? vo[i] : 0);
    R[i] = R[i] * g + (i < vo.length ? vo[i] : 0);
  }
}

/* ---------- optional SFX layer, cued per video ----------
 * Cue types: tick, click, servo, ding, thud (lesson set)
 *            riser, swoosh, ratchet, beep, spark, chime, motor, zip (3D set)
 * Each cue is { t: seconds, type, gain? } in the video's own timeline.
 */
const SFX_FILE = process.env.SFX_FILE || '';
if (SFX_FILE && fs.existsSync(SFX_FILE)) {
  const cues = JSON.parse(fs.readFileSync(SFX_FILE, 'utf8'));
  const nz = () => Math.random() * 2 - 1;
  for (const { t: tc, type, gain = 1 } of cues) {
    const a0 = Math.round(tc * SR);
    const g = 0.55 * gain;
    const put = (i, v, mg) => {
      const k = a0 + i;
      if (k >= 0 && k < N) { L[k] += v * mg * g; R[k] += v * mg * g; }
    };
    const putLR = (i, l, r, mg) => {
      const k = a0 + i;
      if (k >= 0 && k < N) { L[k] += l * mg * g; R[k] += r * mg * g; }
    };

    if (type === 'tick') {
      for (let i = 0, n = Math.round(0.10 * SR); i < n; i++) {
        const lt = i / SR, env = Math.exp(-lt * 80) * clamp(lt / 0.002);
        const v = (Math.sin(2 * Math.PI * 2700 * lt) * 0.7 + Math.sin(2 * Math.PI * 4100 * lt) * 0.3) * env;
        put(i, v, 0.16);
      }
    } else if (type === 'click') {
      let lp = 0;
      for (let i = 0, n = Math.round(0.07 * SR); i < n; i++) {
        const lt = i / SR, env = Math.exp(-lt * 130) * clamp(lt / 0.001);
        lp += (nz() - lp) * 0.35;
        put(i, (lp * 0.8 + Math.sin(2 * Math.PI * 900 * lt) * 0.4) * env, 0.15);
      }
    } else if (type === 'servo') {
      let lp = 0, ph = 0;
      for (let i = 0, n = Math.round(1.15 * SR); i < n; i++) {
        const lt = i / SR;
        ph += 2 * Math.PI * (260 + 520 * clamp(lt / 1.15)) / SR;
        const env = clamp(lt / 0.18) * Math.exp(-lt * 2.2);
        lp += (nz() - lp) * 0.10;
        put(i, (Math.sin(ph) * 0.5 + lp * 0.5) * env, 0.11);
      }
    } else if (type === 'ding') {
      for (let i = 0, n = Math.round(0.9 * SR); i < n; i++) {
        const lt = i / SR, env = Math.exp(-lt * 6);
        const v = Math.sin(2 * Math.PI * 1560 * lt) * 0.55
          + Math.sin(2 * Math.PI * 2340 * lt) * 0.25
          + Math.sin(2 * Math.PI * 3120 * lt) * 0.12;
        put(i, v * env, 0.13);
      }
    } else if (type === 'thud') {
      for (let i = 0, n = Math.round(0.45 * SR); i < n; i++) {
        const lt = i / SR, env = Math.exp(-lt * 16) * clamp(lt / 0.004);
        put(i, Math.sin(2 * Math.PI * (86 - 20 * lt) * lt) * env, 0.30);
      }
    } else if (type === 'riser') {
      // air + a sine swell climbing into a reveal, 1.2 s
      let lp = 0;
      for (let i = 0, n = Math.round(1.2 * SR); i < n; i++) {
        const lt = i / SR, u = lt / 1.2;
        const env = Math.pow(u, 2.4) * (1 - clamp((u - 0.96) / 0.04));
        lp += (nz() - lp) * (0.02 + 0.28 * u);
        const f = 160 * Math.pow(6.5, u);
        put(i, (Math.sin(2 * Math.PI * f * lt) * 0.45 + lp * 0.7) * env, 0.24);
      }
    } else if (type === 'swoosh') {
      // a surface passing the camera, panning right to left
      let lpL = 0, lpR = 0;
      for (let i = 0, n = Math.round(0.55 * SR); i < n; i++) {
        const lt = i / SR, u = lt / 0.55;
        const env = Math.sin(Math.PI * Math.pow(u, 0.8));
        const a = 0.03 + 0.35 * Math.sin(Math.PI * u);
        lpL += (nz() - lpL) * a;
        lpR += (nz() - lpR) * a;
        const pan = 1 - 2 * u;
        putLR(i, lpL * env * (0.75 + 0.45 * pan), lpR * env * (0.75 - 0.45 * pan), 0.20);
      }
    } else if (type === 'ratchet') {
      // pawl over gear teeth: seven clicks, tightening as it goes
      for (let k2 = 0; k2 < 7; k2++) {
        const t0 = k2 * (0.075 - k2 * 0.006);
        const amp = 1 - k2 * 0.07;
        for (let i = 0, n = Math.round(0.05 * SR); i < n; i++) {
          const lt = i / SR;
          const env = Math.exp(-lt * 150) * clamp(lt / 0.0012);
          const v = (Math.sin(2 * Math.PI * 2100 * lt) * 0.6 + nz() * 0.5) * env * amp;
          put(Math.round(t0 * SR) + i, v, 0.17);
        }
      }
    } else if (type === 'beep') {
      // two short console beeps: step confirmed / system armed
      for (const [t0, dur, f] of [[0, 0.085, 880], [0.14, 0.07, 1320]]) {
        for (let i = 0, n = Math.round(dur * SR); i < n; i++) {
          const lt = i / SR;
          const env = clamp(lt / 0.004) * clamp((dur - lt) / 0.02);
          const s = Math.sin(2 * Math.PI * f * lt);
          put(Math.round(t0 * SR) + i, (s * 0.45 + (s >= 0 ? 0.55 : -0.55)) * env, 0.09);
        }
      }
    } else if (type === 'spark') {
      // welding / shorting crackle: clustered high-passed bursts
      const onsets = Array.from({ length: 18 }, () => Math.random() * 0.45).sort((p, q) => p - q);
      let prevN = 0;
      for (const t0 of onsets) {
        const amp = 0.35 + Math.random() * 0.65;
        const pan = Math.random() * 1.4 - 0.7;
        for (let i = 0, n = Math.round(0.035 * SR); i < n; i++) {
          const lt = i / SR;
          const env = Math.exp(-lt * 90) * clamp(lt / 0.0008);
          const s = nz();
          const v = (s - prevN * 0.7) * env * amp;
          prevN = s;
          putLR(Math.round(t0 * SR) + i, v * (0.7 + 0.4 * pan), v * (0.7 - 0.4 * pan), 0.16);
        }
      }
    } else if (type === 'chime') {
      // three ascending bell notes, spread a little across the field
      for (const [t0, f] of [[0, 784], [0.10, 987.77], [0.20, 1174.66]]) {
        const pan = (f - 980) / 400;
        for (let i = 0, n = Math.round(1.5 * SR); i < n; i++) {
          const lt = i / SR;
          const env = Math.exp(-lt * 3.4) * clamp(lt / 0.004);
          const v = Math.sin(2 * Math.PI * f * lt) * 0.62
            + Math.sin(2 * Math.PI * f * 2.01 * lt) * 0.24
            + Math.sin(2 * Math.PI * f * 3.02 * lt) * 0.10;
          putLR(Math.round(t0 * SR) + i, v * env * (0.85 + 0.3 * pan), v * env * (0.85 - 0.3 * pan), 0.10);
        }
      }
    } else if (type === 'motor') {
      // spindle spin-up and settle: saw + air climbing in pitch
      let ph = 0, lp = 0;
      for (let i = 0, n = Math.round(1.0 * SR); i < n; i++) {
        const lt = i / SR, u = lt;
        ph += 2 * Math.PI * (70 + 250 * Math.sqrt(u)) / SR;
        const saw = ((ph / (2 * Math.PI)) % 1) * 2 - 1;
        lp += (nz() - lp) * (0.05 + 0.25 * u);
        const env = clamp(lt / 0.12) * (1 - clamp((u - 0.85) / 0.15));
        put(i, (saw * 0.35 + lp * 0.55 + Math.sin(ph) * 0.25) * env, 0.13);
      }
    } else if (type === 'zip') {
      // fast downward sweep for a cut, a slide or a snap
      let ph = 0;
      for (let i = 0, n = Math.round(0.3 * SR); i < n; i++) {
        const lt = i / SR, u = lt / 0.3;
        ph += 2 * Math.PI * (1700 * Math.pow(0.18, u)) / SR;
        const env = Math.sin(Math.PI * Math.pow(u, 0.5)) * (1 - u * 0.4);
        put(i, Math.sin(ph) * env, 0.12);
      }
    }
  }
  console.log(`sfx ${cues.length} cues  <- ${SFX_FILE}`);
}

/* ---------- master ---------- */
for (let i = 0; i < N; i++) {
  L[i] = Math.tanh(L[i] * 1.05);
  R[i] = Math.tanh(R[i] * 1.05);
}
const fin = Math.floor(0.4 * SR), fout = Math.floor(1.6 * SR);
for (let i = 0; i < fin; i++) { const g = i / fin; L[i] *= g; R[i] *= g; }
for (let i = 0; i < fout; i++) { const g = i / fout; L[N - 1 - i] *= g; R[N - 1 - i] *= g; }

const pk = Math.max(peakOf(L), peakOf(R));
const norm = 0.94 / pk;
for (let i = 0; i < N; i++) { L[i] *= norm; R[i] *= norm; }

const bytes = 44 + N * 4;
const buf = Buffer.alloc(bytes);
buf.write('RIFF', 0); buf.writeUInt32LE(bytes - 8, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);

let o = 44;
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(clamp(L[i], -1, 1) * 32767), o); o += 2;
  buf.writeInt16LE(Math.round(clamp(R[i], -1, 1) * 32767), o); o += 2;
}
fs.writeFileSync(OUT, buf);
console.log(`${OUT} ${DUR.toFixed(2)}s  peak ${pk.toFixed(3)}  vo ${vo ? 'yes' : 'no'}`);
