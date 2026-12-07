/**
 * Sound cues for the Engineering Drawing course introduction.
 * Run:  node sfx_intro.mjs   ->   introvo/sfx.json
 */
import fs from 'node:fs';

const COUNTS = [1, 1, 1, 1, 1, 1, 1];
const GROUP = COUNTS.flatMap((n, g) => Array(n).fill(g));
const DIR = process.env.VO_DIR || 'introvo';

const timing = JSON.parse(fs.readFileSync(`${DIR}/timing.json`, 'utf8'));
const lines = timing.lines;

const scenes = [];
lines.forEach((l, i) => {
  const g = GROUP[i];
  let s = scenes[scenes.length - 1];
  if (!s || s.g !== g) {
    s = { g, start: i === 0 ? 0 : Math.max(0, l.start - 0.32), beats: [] };
    scenes.push(s);
  }
  s.beats.push(Number(Math.max(0, l.start - s.start).toFixed(3)));
});

const cues = [];
const at = (t, type, gain = 1) => cues.push({ t: +Math.max(0, t).toFixed(3), type, gain });
const beat = (si, bi, off, type, gain = 1) => {
  const s = scenes[si];
  if (!s || s.beats[bi] === undefined) return;
  at(s.start + s.beats[bi] + off, type, gain);
};

let last = -1;
lines.forEach((l, i) => {
  const g = GROUP[i];
  if (g !== last) {
    const t0 = Math.max(0, l.start - 0.32);
    at(t0, 'servo', 0.55);
    at(t0 + 0.02, 'thud', g === 0 ? 0.9 : 0.4);
    last = g;
  }
  at(Math.max(0, l.start - 0.32) + 0.06, 'tick', 0.13);
});

// scene 0 hook
beat(0, 0, 0.25, 'swoosh', 0.5);
beat(0, 0, 1.6, 'click', 0.35);
beat(0, 0, 3.2, 'click', 0.3);
beat(0, 0, 5.0, 'riser', 0.3);

// scenes 1..5 modules: swoosh on entry, ding at end
for (let i = 1; i <= 5; i++) {
  beat(i, 0, 0.3, 'swoosh', 0.35);
  beat(i, 0, 6.0, 'click', 0.3);
}

// scene 6 close
beat(6, 0, 0.3, 'riser', 0.3);
beat(6, 0, 2.0, 'ding', 0.4);
beat(6, 0, 4.5, 'chime', 0.55);
at(timing.duration - 2.4, 'servo', 0.3);

cues.sort((a, b) => a.t - b.t);
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(`${DIR}/sfx.json`, JSON.stringify(cues, null, 0));
console.log(`${DIR}/sfx.json  ` + cues.length + ' cues  last ' + cues[cues.length - 1].t + 's');
