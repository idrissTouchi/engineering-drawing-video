/**
 * Beat sheet -> timing.json + sfx.json for the showcase reel.
 *
 * `audio.mjs` derives the score length and its scene hits from timing.json, so
 * the reel needs no narration: one "line" per shot is enough to lock music,
 * SFX cues and the cut list to the same clock.
 *
 * Run:  node showcase_timeline.mjs   ->   showcasevo/timing.json, showcasevo/sfx.json
 */
import fs from 'node:fs';

const DIR = process.env.VO_DIR || 'showcasevo';
const beats = JSON.parse(fs.readFileSync(process.env.BEATS || 'showcase_beats.json', 'utf8'));

const lines = [];
const cuts = [];
let cursor = 0;
beats.shots.forEach((shot, i) => {
  lines.push({
    i: i + 1,
    text: shot.label || shot.id,
    start: +cursor.toFixed(3),
    dur: +shot.dur.toFixed(3),
    end: +(cursor + shot.dur).toFixed(3),
  });
  if (i > 0) cuts.push({ t: cursor, in: shot.in || 'dissolve' });
  cursor += shot.dur;
});

fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(`${DIR}/timing.json`, JSON.stringify({
  voice: 'score-only',
  duration: +cursor.toFixed(3),
  lines,
}, null, 2));

/* A cut is felt before it is seen: each transition gets an approach cue, and
 * the impact lands on the first frame of the new shot. */
const cues = [];
const at = (t, type, gain = 1) => {
  if (t >= 0) cues.push({ t: +t.toFixed(3), type, gain });
};
for (const c of cuts) {
  // audio.mjs already lands a swoosh+impact on every scene mark; only the cuts
  // that need their own signature get an extra cue.
  if (c.in === 'zoom') at(c.t - 1.15, 'riser', 0.4);
  if (c.in === 'glitch') at(c.t - 0.05, 'zip', 0.5);
  if (c.in === 'iris') at(c.t + 0.05, 'chime', 0.5);
}
for (const c of beats.cues || []) at(c.t, c.type, c.gain ?? 1);

cues.sort((a, b) => a.t - b.t);
fs.writeFileSync(`${DIR}/sfx.json`, JSON.stringify(cues));
console.log(`${DIR}/timing.json  ${lines.length} shots  ${cursor.toFixed(2)}s`);
console.log(`${DIR}/sfx.json     ${cues.length} cues  last ${cues[cues.length - 1].t}s`);
