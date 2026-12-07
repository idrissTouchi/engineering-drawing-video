/**
 * Sound cues for Engineering Drawing — Lesson 13 (final lesson).
 * Run:  node sfx_ed13.mjs   ->   voed13/sfx.json
 */
import fs from 'node:fs';

const COUNTS = [8, 9, 9, 12, 12, 10, 18, 3];
const GROUP = COUNTS.flatMap((n, g) => Array(n).fill(g));
const DIR = process.env.VO_DIR || 'voed13';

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

// 0 hook: the sheet lands, then the five layers light
beat(0, 0, 0.25, 'swoosh', 0.5);
beat(0, 1, 0.2, 'tick', 0.3);
beat(0, 4, 0.2, 'click', 0.35);
beat(0, 4, 1.0, 'click', 0.3);
beat(0, 4, 1.8, 'click', 0.3);
beat(0, 4, 2.6, 'click', 0.3);
beat(0, 4, 3.4, 'click', 0.3);
beat(0, 7, 0.3, 'riser', 0.3);

// 1 title block: one click per field
[2, 3, 4, 5, 6, 7].forEach(bi => beat(1, bi, 0.25, 'click', 0.4));
beat(1, 8, 0.4, 'ding', 0.35);

// 2 number / revision / scale
beat(2, 1, 0.3, 'click', 0.35);
beat(2, 2, 0.4, 'tick', 0.3);
beat(2, 3, 0.3, 'beep', 0.4);
beat(2, 4, 0.3, 'click', 0.3);
beat(2, 5, 0.3, 'tick', 0.3);
beat(2, 5, 1.0, 'tick', 0.3);
beat(2, 5, 1.7, 'tick', 0.3);
beat(2, 8, 0.4, 'ding', 0.3);

// 3 tolerances and views
beat(3, 1, 0.35, 'click', 0.35);
beat(3, 3, 0.3, 'beep', 0.35);
beat(3, 5, 0.4, 'swoosh', 0.35);
beat(3, 6, 0.3, 'tick', 0.3);
beat(3, 9, 0.3, 'tick', 0.3);
beat(3, 10, 0.4, 'tick', 0.3);

// 4 dimensions
beat(4, 1, 0.3, 'tick', 0.4);
beat(4, 2, 0.3, 'tick', 0.4);
beat(4, 3, 0.3, 'tick', 0.4);
beat(4, 4, 0.3, 'tick', 0.4);
beat(4, 6, 0.3, 'click', 0.35);
beat(4, 8, 0.3, 'ding', 0.3);

// 5 inspection
beat(5, 1, 0.3, 'click', 0.4);
beat(5, 3, 0.35, 'beep', 0.4);
beat(5, 4, 0.3, 'tick', 0.35);
beat(5, 5, 0.3, 'servo', 0.3);
beat(5, 7, 0.3, 'ding', 0.35);

// 6 the exercise: a mark per step
[2, 3, 4, 5, 9, 12, 15, 16].forEach((bi, i) => {
  beat(6, bi, 0.3, i === 7 ? 'thud' : 'tick', 0.45);
});
beat(6, 1, 0.3, 'swoosh', 0.35);
beat(6, 6, 0.3, 'tick', 0.3);
beat(6, 7, 0.3, 'tick', 0.3);
beat(6, 8, 0.3, 'tick', 0.3);
beat(6, 10, 0.3, 'click', 0.3);
beat(6, 11, 0.3, 'click', 0.3);
beat(6, 17, 0.4, 'chime', 0.35);

// 7 close
beat(7, 0, 1.2, 'riser', 0.25);
beat(7, 1, 0.4, 'ding', 0.35);
beat(7, 2, 0.3, 'chime', 0.55);
at(timing.duration - 2.4, 'servo', 0.3);

cues.sort((a, b) => a.t - b.t);
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(`${DIR}/sfx.json`, JSON.stringify(cues, null, 0));
console.log(`${DIR}/sfx.json  ` + cues.length + ' cues  last ' + cues[cues.length - 1].t + 's');
