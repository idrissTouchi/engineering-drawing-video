/**
 * CNC lesson -> narration input.
 *
 * `cnc_script.json` holds the words and the section map. vo.py only wants a
 * plain array of lines, and the gaps have to breathe between sections, so this
 * writes both: cncvo/lines.json and cncvo/gaps.txt (one value per line).
 */
import fs from 'node:fs';

const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc_script.json', 'utf8'));
const DIR = process.env.VO_DIR || 'cncvo';
fs.mkdirSync(DIR, { recursive: true });

const gaps = [];
let k = 0;
for (const section of script.sections) {
  const n = section.lines;
  for (let i = 0; i < n; i++) {
    // A section ends on a longer pause: the cut and the next headline need room.
    gaps.push(i === n - 1 ? 0.9 : 0.45);
    k++;
  }
}
if (k !== script.lines.length) {
  console.error(`section map covers ${k} lines, script has ${script.lines.length}`);
  process.exit(1);
}

fs.writeFileSync(`${DIR}/lines.json`, JSON.stringify(script.lines, null, 2));
fs.writeFileSync(`${DIR}/gaps.txt`, gaps.join(','));
console.log(`${DIR}/lines.json  ${script.lines.length} lines  ${script.sections.length} sections`);
