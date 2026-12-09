/**
 * CNC lesson -> SFX cue sheet.
 *
 * Cues are derived from the narration timing, never from hardcoded seconds:
 * every line gets the cue type the script asks for, and every section boundary
 * gets a low impact so a cut is felt as well as seen.
 */
import fs from 'node:fs';

const DIR = process.env.VO_DIR || 'cncvo';
const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc_script.json', 'utf8'));
const timing = JSON.parse(fs.readFileSync(`${DIR}/timing.json`, 'utf8'));

const cues = [];
const at = (t, type, gain = 1) => {
  if (t >= 0) cues.push({ t: +t.toFixed(3), type, gain });
};

let index = 0;
script.sections.forEach((section, s) => {
  const start = timing.lines[index].start;
  if (s > 0) at(start - 0.5, 'thud', 0.55);
  (section.sfx || []).forEach((type, k) => {
    if (index + k < timing.lines.length) at(timing.lines[index + k].start, type, 0.75);
  });
  index += section.lines;
});

cues.sort((a, b) => a.t - b.t);
fs.writeFileSync(`${DIR}/sfx.json`, JSON.stringify(cues, null, 2));
console.log(`${DIR}/sfx.json  ${cues.length} cues  last ${cues[cues.length - 1].t}s`);
