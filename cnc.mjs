/**
 * LESSON 01 — Introduction to CNC Machining.
 *
 * A 5–6 minute landscape lesson in the course identity: same palette, fonts,
 * score and chrome as the intro and ed13 films, built on the motion layer.
 *
 * The picture is locked to the narration: every section starts on its first
 * spoken line (from cncvo/timing.json) and its beats are those line starts, so
 * a re-render after a script edit stays in sync. Cuts are felt, never guessed.
 *
 *   node cnc.mjs                              -> videos/cnc_silent.mp4
 *   MODE=dump TIMES=4,70,240 DUMP=frames node cnc.mjs
 */
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import * as E from './engine.mjs';
import * as M from './motion.mjs';

const W = 1920, H = 1080, FPS = 30;
E.setView(W, H);
const { C, TECH, SANS } = E;
const p = (t, s, d) => M.clamp((t - s) / d);
const TAU = Math.PI * 2;

/* ============================== script -> scenes ============================== */

const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc_script.json', 'utf8'));
const timing = JSON.parse(fs.readFileSync(process.env.TIMING || 'cncvo/timing.json', 'utf8'));
if (timing.lines.length !== script.lines.length) {
  console.error(`timing has ${timing.lines.length} lines, script has ${script.lines.length}`);
  process.exit(1);
}

const scenes = [];
{
  let li = 0;
  for (const sec of script.sections) {
    const lines = timing.lines.slice(li, li + sec.lines);
    const start = scenes.length ? Math.max(0, lines[0].start - 0.45) : 0;
    scenes.push({
      ...sec, lines, start,
      beats: lines.map(l => Math.max(0, l.start - start)),
    });
    li += sec.lines;
  }
  scenes.forEach((s, i) => {
    s.end = i + 1 < scenes.length ? scenes[i + 1].start : timing.duration;
  });
}
const DUR = scenes[scenes.length - 1].end;
const CUT = 0.55;

/* ============================== palette / materials ============================== */

const MAT = {
  base: '#173247', body: '#1E4057', body2: '#244C68',
  table: '#2C5A78', steel: '#3B6B88', work: '#356E8F',
  cut: '#79B9D2', tool: '#B9873A', holder: '#2F5873',
  dark: '#12283A',
};

/* ============================== 3D primitives ============================== */

function box(cx, cy, cz, w, h, d, color, alpha = 1) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const P = (x, y, z) => [x, y, z];
  const p000 = P(x0, y0, z0), p100 = P(x1, y0, z0), p110 = P(x1, y1, z0), p010 = P(x0, y1, z0);
  const p001 = P(x0, y0, z1), p101 = P(x1, y0, z1), p111 = P(x1, y1, z1), p011 = P(x0, y1, z1);
  const tris = [
    [p001, p101, p111], [p001, p111, p011],
    [p100, p000, p010], [p100, p010, p110],
    [p000, p001, p011], [p000, p011, p010],
    [p100, p110, p111], [p100, p111, p101],
    [p010, p011, p111], [p010, p111, p110],
    [p000, p100, p110], [p000, p110, p010],
  ];
  const e = [[p000, p100], [p100, p110], [p110, p010], [p010, p000],
    [p001, p101], [p101, p111], [p111, p011], [p011, p001],
    [p000, p001], [p100, p101], [p110, p111], [p010, p011]];
  return { tris, edges: e, color, alpha, model: null };
}

/** A rectangle outline with rounded corners, as points for extrude(). */
function roundedRect(w, h, r, seg = 5) {
  const pts = [];
  const corner = (cx, cy, a0) => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  corner(w / 2 - r, h / 2 - r, 0);
  corner(-w / 2 + r, h / 2 - r, Math.PI / 2);
  corner(-w / 2 + r, -h / 2 + r, Math.PI);
  corner(w / 2 - r, -h / 2 + r, Math.PI * 1.5);
  return pts;
}

/**
 * The finished part of the lesson: a machined flange with a stepped boss.
 * The boss is an extruded circle, not a lathe: `lathe` surfaces are open at the
 * ends, and an open boss shows its own interior through the bore.
 */
function finishedPart() {
  const holes = [M.circlePoints(0.42, 34)];
  for (const [hx, hy] of [[1.02, 0.62], [-1.02, 0.62], [1.02, -0.62], [-1.02, -0.62]]) {
    holes.push(M.circlePoints(0.14, 20).map(([x, y]) => [x + hx, y + hy]));
  }
  const flange = M.extrude(roundedRect(3.0, 2.0, 0.22, 7), 0.26, { holes, color: '#265470' });
  const boss = M.extrude(M.circlePoints(0.66, 34), 1.00, { color: '#38708F' });
  const bossTop = M.extrude(M.circlePoints(0.42, 28), 1.18, { color: '#4A87A6' });
  return { flange, boss, bossTop };
}

const FINISHED = finishedPart();

/** Keep the flange and its two boss steps rigidly together at one spin. */
function placeFinished(spin, y) {
  const d1 = 0.13 + 0.50, d2 = 0.13 + 0.59;
  const at = d => [Math.sin(spin) * d, y, Math.cos(spin) * d];
  FINISHED.flange.model = M.model({ pos: [0, y, 0], rot: [0, spin, 0] });
  FINISHED.boss.model = M.model({ pos: at(d1), rot: [0, spin, 0] });
  FINISHED.bossTop.model = M.model({ pos: at(d2), rot: [0, spin, 0] });
}

/* ============================== machine scene ============================== */

/**
 * Builds a vertical machining centre around a facing operation.
 * `u` is cutting progress 0..1: the table pass moves the tool across the block
 * while the top face drops by `depth`, so the solid really gets shorter.
 */
function machine(t, o = {}) {
  const {
    depth = 0.55, passes = 7, passDur = 2.2, phase = 0,
    z0 = -0.72, z1 = 0.62, top = -0.96, cutStart = 0.4,
  } = o;

  const cycle = t + phase;
  const passIdx = Math.floor(cycle / passDur) % passes;
  const local = (cycle % passDur) / passDur;
  const tri = local < 0.5 ? local * 2 : 2 - local * 2;
  const toolX = M.lerp(-1.42, 1.42, tri);
  const toolZ = M.lerp(z0, z1, passIdx / (passes - 1));
  const u = M.clamp((t - cutStart) / 14);
  const topY = top - depth * u;
  const spin = t * 9.5;

  const meshes = [];
  // floor
  meshes.push(M.grid({ size: 9, step: 0.8, y: -3.02, alpha: 0.10 }));

  // base and column
  meshes.push(box(0, -2.70, -0.1, 9.0, 0.55, 4.6, MAT.base));
  meshes.push(box(0, -2.34, 0.1, 7.4, 0.30, 3.2, MAT.body));
  meshes.push(box(0, -0.55, -1.95, 3.5, 4.0, 0.85, MAT.body));
  // the head rides the column in X and carries the spindle: the cutter must
  // never float away from the machine that is turning it
  const dy = topY + 0.96;   // the head follows the cut down, as a real one does
  meshes.push(box(toolX * 0.92, 1.30 + dy, -1.32, 2.5, 1.20, 1.5, MAT.body2));
  meshes.push(box(toolX * 0.92, 0.72 + dy, -1.62, 1.5, 2.6, 0.30, MAT.dark));
  meshes.push(box(toolX, 0.28 + dy, -1.00, 0.86, 1.05, 0.80, MAT.body2));
  meshes.push(box(toolX, -0.30 + dy, -0.92, 0.50, 0.30, 0.50, MAT.steel));
  // table, vise jaws and the workpiece
  meshes.push(box(0, -2.02, 0.15, 4.9, 0.46, 2.7, MAT.table));
  meshes.push(box(0.02, -1.99, 0.15, 4.3, 0.10, 2.2, MAT.steel));
  const wpBottom = -1.95;
  const wpTop = topY;
  meshes.push(box(0, (wpBottom + wpTop) / 2, 0.15, 3.0, wpTop - wpBottom, 1.85, MAT.work));
  // the freshly machined face, a brighter skin on top
  meshes.push(box(0, wpTop + 0.012, 0.15, 3.0, 0.024, 1.85, MAT.cut, 0.95));
  meshes.push(box(-1.72, wpBottom + 0.42, 0.15, 0.26, 0.84, 2.0, MAT.body));
  meshes.push(box(0, wpBottom - 0.05, 0.15, 3.2, 0.10, 2.05, MAT.dark));

  // tool: holder plus a fluted cutter, spun about its own axis
  // the holder runs up into the spindle housing; without that the cutter looks
  // pasted in front of the machine instead of held by it
  const holder = M.lathe([
    [0, 0.10], [0.44, 0.10], [0.44, 1.18], [0.36, 1.42], [0.36, 1.56], [0, 1.56],
  ], { seg: 18, color: MAT.holder });
  holder.model = M.model({ pos: [toolX, wpTop + 0.52, toolZ], rot: [0, t * 6, 0] });
  meshes.push(holder);

  const cutter = M.lathe([
    [0, -0.50], [0.08, -0.48], [0.24, -0.32], [0.35, -0.17],
    [0.38, -0.04], [0.38, 0.06], [0, 0.06],
  ], { seg: 24, color: MAT.tool });
  cutter.model = M.model({ pos: [toolX, wpTop + 0.52, toolZ], rot: [0, spin, 0] });
  meshes.push(cutter);

  // flute edges: three helices, so the rotation is visible
  const fluteEdges = [];
  for (let f = 0; f < 3; f++) {
    const a0 = (f / 3) * TAU;
    for (let k = 0; k < 6; k++) {
      const y0 = -0.44 + k * 0.055, y1 = y0 + 0.055;
      const r0 = 0.36, r1 = 0.36;
      const a1 = a0 + (y0 + 0.44) * 2.6, a2 = a0 + (y1 + 0.44) * 2.6;
      fluteEdges.push([
        [Math.cos(a1) * r0, y0, Math.sin(a1) * r0],
        [Math.cos(a2) * r1, y1, Math.sin(a2) * r1],
      ]);
    }
  }
  const flutes = { tris: [], edges: fluteEdges, color: MAT.tool, alpha: 1, model: cutter.model };
  meshes.push(flutes);

  const tip = [toolX, wpTop + 0.02, toolZ];
  return { meshes, tip, topY, toolX, toolZ, u, wpTop, spin };
}

function drawMachine(ctx, st, cam, shift = [0, 0], o = {}) {
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.9, 0.15], r: 4.4, alpha: 0.5 });
  M.draw3d(ctx, proj, st.meshes, {
    fog: [10, 24], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26, ...o,
  });
  ctx.restore();
  return proj;
}

/** Chips leaving the cut, and the coolant stream that carries them away. */
function cutFX(ctx, proj, st, t, shift = [0, 0], strength = 1) {
  const q = proj(st.tip);
  if (!q.vis) return;
  const x = q.x + shift[0], y = q.y + shift[1];
  const s = q.s;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 16; i++) {
    const cyc = (t * 1.9 + i * 0.37) % 1;
    const a = M.noise2(i * 2.1, 0.5, 5) * Math.PI;
    const v = (30 + 70 * (M.noise2(i, 1.3, 7) * 0.5 + 0.5)) * s * 0.06;
    const px = x + Math.cos(a) * v * cyc * 5 + 12 * cyc;
    const py = y - Math.sin(a) * v * cyc * 4 + 210 * cyc * cyc * s * 0.05;
    ctx.globalAlpha = M.clamp((1 - cyc) * 0.7 * strength);
    ctx.fillStyle = i % 3 ? '#BFEFFF' : '#FFD08A';
    const r = Math.max(0.8, (1.6 + 2.2 * (1 - cyc)) * M.clamp(s / 90, 0.5, 2.2));
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU);
    ctx.fill();
  }
  // a short, bright contact flare
  const g = ctx.createRadialGradient(x, y, 0, x, y, 30 * M.clamp(s / 110, 0.4, 2));
  g.addColorStop(0, `rgba(255,246,220,${0.30 * strength})`);
  g.addColorStop(0.4, `rgba(150,235,255,${0.12 * strength})`);
  g.addColorStop(1, 'rgba(63,216,242,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 30 * M.clamp(s / 110, 0.4, 2), 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** The programmed path, drawn as a lit zig-zag over the block. */
function toolpath(ctx, proj, st, o = {}) {
  const { reveal = 1, shift = [0, 0], color = C.cyan } = o;
  const pts = [];
  const top = st.topY + 0.05;
  for (let k = 0; k < 7; k++) {
    const z = M.lerp(-0.72, 0.62, k / 6);
    const dir = k % 2 === 0;
    pts.push([dir ? -1.42 : 1.42, top, z], [dir ? 1.42 : -1.42, top, z]);
    if (k < 6) pts.push([dir ? 1.42 : -1.42, top, M.lerp(-0.72, 0.62, (k + 1) / 6)]);
  }
  const upto = Math.max(1, Math.floor(pts.length * 0.55 * reveal));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i + 1 < upto; i++) {
    const a = proj(pts[i]), b = proj(pts[i + 1]);
    if (!a.vis || !b.vis) continue;
    E.line(ctx, a.x, a.y, b.x, b.y, { w: 2, color, a: 0.42 });
  }
  const da = proj(pts[upto - 1]);
  if (da.vis) {
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = C.cyan;
    ctx.beginPath(); ctx.arc(da.x, da.y, 4, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(da.x, da.y, 12, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ============================== text helpers ============================== */

function wrap(ctx, str, size, weight, family, ls, maxW) {
  const words = str.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (line && E.measure(ctx, test, size, weight, family, ls) > maxW) {
      lines.push(line); line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function para(ctx, str, x, y, o = {}) {
  const {
    size = 34, weight = 400, family = SANS, color = C.dim, ls = 0,
    maxW = 700, lh = 1.34, a = 1, align = 'left',
  } = o;
  const lines = wrap(ctx, str, size, weight, family, ls, maxW);
  lines.forEach((ln, i) => {
    E.text(ctx, ln, x, y + i * size * lh, { size, weight, family, color, a, align, ls });
  });
  return lines.length * size * lh;
}

function check(ctx, x, y, s, a, col = C.mint) {
  if (a <= 0) return;
  E.line(ctx, x, y, x + s * 0.35, y + s * 0.35, { w: 3, color: col, a, cap: 'round' });
  E.line(ctx, x + s * 0.35, y + s * 0.35, x + s, y - s * 0.42, { w: 3, color: col, a, cap: 'round' });
}

function minus(ctx, x, y, s, a, col = C.amber) {
  if (a <= 0) return;
  E.line(ctx, x, y, x + s, y, { w: 3, color: col, a, cap: 'round' });
}

function chip(ctx, str, x, y, a, o = {}) {
  const { col = C.cyan, size = 22, pad = 18, ls = 4 } = o;
  const w = E.measure(ctx, str, size, 600, TECH, ls) + pad * 2;
  ctx.save();
  ctx.globalAlpha = a * 0.10;
  ctx.fillStyle = col;
  E.rrect(ctx, x, y - size - 10, w, size + 24, 8, { fill: col, a: a * 0.08 });
  ctx.restore();
  E.line(ctx, x, y - size - 10, x + w * a, y - size - 10, { w: 1.5, color: col, a: 0.5 * a });
  E.tag(ctx, str, x + pad, y + 2, a, { size, col, ls });
  return w;
}

/** A soft pool of light behind a displayed part, so it sits in space. */
function pedestal(ctx, x, y, r, col = '63,216,242') {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${col},0.13)`);
  g.addColorStop(0.55, `rgba(${col},0.05)`);
  g.addColorStop(1, `rgba(${col},0)`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** X / Y / Z arrows, the machine's coordinate frame. */
function axisGizmo(ctx, x, y, s, a) {
  const axes = [['X', -s, s * 0.10], ['Y', s * 0.78, s * 0.34], ['Z', 0, -s]];
  axes.forEach(([name, dx, dy], i) => {
    const col = i === 1 ? C.mint : C.cyan;
    E.line(ctx, x, y, x + dx, y + dy, { w: 2, color: col, a: 0.8 * a });
    E.arrow(ctx, x + dx, y + dy, Math.atan2(dy, dx), 9, col, a * 0.9);
    E.text(ctx, name, x + dx * 1.30, y + dy * 1.30 + 6, {
      size: 18, family: TECH, weight: 600, color: col, a, align: 'center',
    });
  });
}

/* icons, drawn small and clean, never below 20 px of label */
function iconCar(ctx, x, y, s, a, col) {
  E.line(ctx, x + s * 0.06, y + s * 0.62, x + s * 0.94, y + s * 0.62, { w: 2.4, color: col, a });
  E.line(ctx, x + s * 0.20, y + s * 0.62, x + s * 0.30, y + s * 0.40, { w: 2.4, color: col, a });
  E.line(ctx, x + s * 0.30, y + s * 0.40, x + s * 0.70, y + s * 0.40, { w: 2.4, color: col, a });
  E.line(ctx, x + s * 0.70, y + s * 0.40, x + s * 0.82, y + s * 0.62, { w: 2.4, color: col, a });
  E.circle(ctx, x + s * 0.28, y + s * 0.68, s * 0.10, { stroke: col, lw: 2.2, a });
  E.circle(ctx, x + s * 0.72, y + s * 0.68, s * 0.10, { stroke: col, lw: 2.2, a });
}

function iconPlane(ctx, x, y, s, a, col) {
  // top view, nose to the right: fuselage, swept wings, tailplane
  E.line(ctx, x + s * 0.12, y + s * 0.70, x + s * 0.90, y + s * 0.42, { w: 2.4, color: col, a });
  E.line(ctx, x + s * 0.52, y + s * 0.54, x + s * 0.36, y + s * 0.20, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.60, y + s * 0.51, x + s * 0.82, y + s * 0.26, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.16, y + s * 0.69, x + s * 0.06, y + s * 0.44, { w: 2, color: col, a });
  E.line(ctx, x + s * 0.22, y + s * 0.67, x + s * 0.34, y + s * 0.50, { w: 2, color: col, a });
}

function iconMedical(ctx, x, y, s, a, col) {
  E.circle(ctx, x + s / 2, y + s / 2, s * 0.38, { stroke: col, lw: 2, a });
  E.line(ctx, x + s / 2, y + s * 0.24, x + s / 2, y + s * 0.76, { w: 3, color: col, a });
  E.line(ctx, x + s * 0.24, y + s / 2, x + s * 0.76, y + s / 2, { w: 3, color: col, a });
}

function iconMold(ctx, x, y, s, a, col) {
  // a die block with a cavity cut into its top face
  E.line(ctx, x + s * 0.10, y + s * 0.34, x + s * 0.90, y + s * 0.34, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.10, y + s * 0.34, x + s * 0.10, y + s * 0.80, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.90, y + s * 0.34, x + s * 0.90, y + s * 0.80, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.10, y + s * 0.80, x + s * 0.90, y + s * 0.80, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.36, y + s * 0.34, x + s * 0.36, y + s * 0.56, { w: 2, color: col, a });
  E.line(ctx, x + s * 0.36, y + s * 0.56, x + s * 0.64, y + s * 0.56, { w: 2, color: col, a });
  E.line(ctx, x + s * 0.64, y + s * 0.56, x + s * 0.64, y + s * 0.34, { w: 2, color: col, a });
}

function iconGear(ctx, x, y, s, a, col) {
  E.gearWheel(ctx, x + s / 2, y + s / 2, s * 0.36, 10, a, { col, lw: 2 });
  E.circle(ctx, x + s / 2, y + s / 2, s * 0.12, { stroke: col, lw: 2, a });
}

function iconFactory(ctx, x, y, s, a, col) {
  E.line(ctx, x + s * 0.08, y + s * 0.78, x + s * 0.08, y + s * 0.46, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.08, y + s * 0.46, x + s * 0.34, y + s * 0.62, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.34, y + s * 0.62, x + s * 0.34, y + s * 0.46, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.34, y + s * 0.46, x + s * 0.62, y + s * 0.62, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.62, y + s * 0.62, x + s * 0.62, y + s * 0.34, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.62, y + s * 0.34, x + s * 0.90, y + s * 0.34, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.90, y + s * 0.34, x + s * 0.90, y + s * 0.78, { w: 2.2, color: col, a });
  E.line(ctx, x + s * 0.08, y + s * 0.78, x + s * 0.90, y + s * 0.78, { w: 2.2, color: col, a });
}

/* ============================== 01 · hook ============================== */

function shotHook(ctx, t, s) {
  const B = s.beats;
  // wide establishing that eases into a close-up on the cut
  const u = M.ease.inOutCubic(p(t, 0.4, 17.0));
  const camA = { yaw: 0.86, pitch: 0.30, dist: 15.0, target: [0, -1.0, 0] };
  const camB = { yaw: 0.42, pitch: 0.16, dist: 8.2, target: [0, -0.85, 0.1] };
  const cam = M.camRig(camA, camB, u);
  const st = machine(t, { phase: 0.7, cutStart: 0.2 });
  const shift = [M.lerp(250, 330, u), 30];
  const proj = drawMachine(ctx, st, cam, shift);
  cutFX(ctx, proj, st, t, shift, 0.9);
  toolpath(ctx, proj, st, { reveal: p(t, 2.0, 2.4) * (1 - p(t, 8.0, 2.0)), shift, color: '#8FE6FF' });

  // dust in the light
  M.lightRays(ctx, W, H, { x: W * 0.72, y: -60, count: 7, len: H * 1.2, alpha: 0.035, t, spread: 0.7 });
  M.particles(ctx, W, H, t, { n: 34, seed: 6, alpha: 0.26, rise: 10, color: '#A8ECFF' });

  const a = E.easeOut(p(t, 0.4, 0.9));
  E.tag(ctx, script.module, 122, 300, a, { size: 26, col: C.mint, ls: 8 });
  E.line(ctx, 122, 330, 122 + 64 * a, 330, { w: 2.5, color: C.cyan, a: 0.7 * a });

  M.reveal(ctx, 'INTRODUCTION', 118, 452, {
    t, start: 0.55, gap: 0.09, size: 96, family: TECH, weight: 600, color: C.ink, ls: 2, a,
  });
  M.reveal(ctx, 'TO CNC MACHINING', 118, 566, {
    t, start: 0.8, gap: 0.10, size: 96, family: TECH, weight: 600, color: C.cyan, ls: 2, a,
  });
  E.line(ctx, 122, 616, 122 + 470 * E.easeOut(p(t, 1.4, 0.9)), 616, { w: 2.5, color: C.cyan, a: 0.42 });
  E.text(ctx, 'CNC MACHINING FUNDAMENTALS', 122, 668, {
    size: 30, family: TECH, weight: 600, color: C.dim, ls: 6, a: E.easeOut(p(t, 1.7, 0.8)),
  });

  // callouts keyed to the narration, tracked to real points on the machine
  const c1 = E.easeOut(p(t, 8.0, 0.7));
  if (c1 > 0) {
    const a1 = proj([0, 1.3, -1.32]), a2 = proj([0, st.topY, 0.15]);
    const px = 1500, py = 246;
    E.line(ctx, a1.x + shift[0], a1.y + shift[1], px - 30, py + 8, { w: 1.3, color: C.cyan, a: 0.45 * c1 });
    E.circle(ctx, a1.x + shift[0], a1.y + shift[1], 6, { stroke: C.cyan, lw: 2, a: c1 });
    E.text(ctx, 'SPINDLE', px, py, { size: 34, family: TECH, weight: 600, color: C.cyan, a: c1, ls: 3 });
    E.tag(ctx, 'TURNS THE TOOL', px, py + 38, c1, { size: 19, col: C.faint, ls: 3 });
    void a2;
  }
  const c2 = E.easeOut(p(t, 9.3, 0.7));
  if (c2 > 0) {
    E.tag(ctx, '3-AXIS MOTION  ·  X  Y  Z', 122, 790, c2, { size: 23, col: C.mint, ls: 5 });
    E.tag(ctx, 'MATERIAL: STEEL', 122, 830, c2, { size: 23, col: C.faint, ls: 5 });
  }
  return { proj };
}

/* ============================== 02 · what is it ============================== */

function shotWhat(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.72, pitch: 0.28, dist: 11.8, target: [0, -1.1, 0] },
    { yaw: 0.50, pitch: 0.20, dist: 9.8, target: [0, -1.0, 0] },
    M.clamp(t / 40),
  );
  const st = machine(t, { phase: 2.4, cutStart: 0.2, passDur: 2.6 });
  const shift = [330, 40];
  const proj = drawMachine(ctx, st, cam, shift);
  cutFX(ctx, proj, st, t, shift, 0.85);
  M.particles(ctx, W, H, t, { n: 22, seed: 8, alpha: 0.22, rise: 8, color: '#9FE9FF' });

  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'WHAT IS', 116, 250, {
    t, start: 0.4, gap: 0.08, size: 84, family: TECH, weight: 600, color: C.ink, ls: 2, a: E.easeOut(p(t, 0.3, 0.7)),
  });
  M.reveal(ctx, 'CNC MACHINING?', 116, 346, {
    t, start: 0.52, gap: 0.08, size: 84, family: TECH, weight: 600, color: C.cyan, ls: 2, a: E.easeOut(p(t, 0.3, 0.7)),
  });
  E.line(ctx, 120, 384, 120 + 330 * E.easeOut(p(t, 0.9, 0.9)), 384, { w: 2.5, color: C.cyan, a: 0.4 });

  para(ctx, 'A machine tool that removes material by following a computer program.',
    120, 452, { size: 32, maxW: 690, lh: 1.42, a: E.easeOut(p(t, B[0] ?? 1, 0.8)) });
  E.text(ctx, 'SUBTRACTIVE MANUFACTURING', 120, 566, {
    size: 27, family: TECH, weight: 600, color: C.mint, ls: 5, a: E.easeOut(p(t, B[0] + 0.6, 0.7)),
  });
  E.line(ctx, 120, 592, 120 + 420 * E.easeOut(p(t, B[0] + 0.75, 0.8)), 592, { w: 2, color: C.mint, a: 0.35 });

  const rows = [
    ['PROGRAMMED MOTION', 'The path comes from the program, not the hand.'],
    ['MATERIAL REMOVED', 'Thin layers, pass after pass, until the shape is left.'],
    ['POWER + PRECISION', 'The machine supplies the force and the accuracy.'],
  ];
  rows.forEach(([h, sub], i) => {
    const t0 = (B[4 + i] ?? 14 + i * 5) + 0.1;
    const a = E.easeOut(p(t, t0, 0.6));
    if (a <= 0) return;
    const y = 680 + i * 96;
    E.line(ctx, 120, y - 30, 120 + 470 * a, y - 30, { w: 1.2, color: '#3A5A78', a: 0.5 });
    E.circle(ctx, 134, y - 6, 8, { stroke: C.cyan, lw: 2, a: a * 0.9 });
    E.circle(ctx, 134, y - 6, 2.6, { fill: C.cyan, a });
    E.text(ctx, h, 168, y, { size: 30, family: TECH, weight: 600, color: C.ink, ls: 3, a });
    E.text(ctx, sub, 168, y + 32, { size: 22, family: SANS, color: C.dim, a: 0.9 * a });
  });

  // live machine readout, parked in the empty top-right corner where it can
  // never touch the progress chrome or the machine
  const ra = E.easeOut(p(t, 2.2, 0.8));
  if (ra > 0) {
    // the readout follows the actual facing progress, so the numbers mean
    // something: seven passes, 1.2 mm off the top
    const u = M.clamp((t - 0.2) / 14);
    const pass = Math.min(7, 1 + Math.floor(u * 7));
    const depth = (u * 1.2).toFixed(1);
    const cells = [
      ['PASS', `${String(pass).padStart(2, '0')} / 07`],
      ['DEPTH OF CUT', `${depth} mm`],
      ['SPINDLE', '12 000 rpm'],
    ];
    cells.forEach(([k, v], i) => {
      const y = 168 + i * 62;
      E.tag(ctx, k, 1806, y, ra, { size: 17, col: C.faint, ls: 3, align: 'right' });
      E.text(ctx, v, 1806, y + 32, {
        size: 26, family: TECH, weight: 600, color: i === 1 ? C.amber : C.ink, a: ra, ls: 1, align: 'right',
      });
    });
    E.line(ctx, 1500, 150, 1500, 330, { w: 1.2, color: '#2A4762', a: 0.55 * ra });
  }
  axisGizmo(ctx, 1706, 862, 48, E.easeOut(p(t, 3.0, 0.8)));
  E.tag(ctx, '3 AXES', 1750, 952, E.easeOut(p(t, 3.2, 0.8)), { size: 16, col: C.faint, align: 'center', ls: 3 });
  return { proj };
}

/* ============================== 03 · acronym ============================== */

function shotAcronym(ctx, t, s) {
  const B = s.beats;
  M.particles(ctx, W, H, t, { n: 26, seed: 12, alpha: 0.2, rise: 12, color: '#9FE9FF' });

  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'COMPUTER NUMERICAL CONTROL', 116, 236, {
    t, start: 0.35, gap: 0.07, size: 74, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 0.3, 0.7)), maxW: 1680,
  });
  E.text(ctx, 'THREE WORDS, ONE CONTROL LOOP', 120, 284, {
    size: 25, family: TECH, weight: 600, color: C.faint, ls: 5, a: E.easeOut(p(t, 1.0, 0.8)),
  });

  const cards = [
    ['C', 'COMPUTER', 'Prepares, stores and delivers the program.'],
    ['N', 'NUMERICAL', 'Every position, feed and speed is a number.'],
    ['C', 'CONTROL', 'Reads the numbers and drives the machine.'],
  ];
  const act = t >= B[3] ? 2 : t >= B[2] ? 1 : t >= B[1] ? 0 : -1;
  cards.forEach(([letter, word, sub], i) => {
    const t0 = (B[1 + i] ?? 5 + i * 5);
    const a = E.easeOut(p(t, t0, 0.7));
    const x = 118 + i * 566, y = 388, w = 512, h = 360;
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    E.rrect(ctx, x, y, w, h, 14, { fill: '#0A1524', stroke: i === act ? C.cyan : '#2C4C6C', lw: i === act ? 2.4 : 1.4 });
    ctx.restore();
    E.text(ctx, letter, x + 36, y + 122, {
      size: 128, family: TECH, weight: 600, color: i === act ? C.cyan : C.ink, ls: 0, a: 0.96 * a,
    });
    E.text(ctx, word, x + 36, y + 186, { size: 34, family: TECH, weight: 600, color: C.ink, ls: 4, a });
    E.line(ctx, x + 36, y + 212, x + 36 + 120 * a, y + 212, { w: 2, color: C.cyan, a: 0.5 * a });
    para(ctx, sub, x + 36, y + 268, { size: 24, maxW: 430, lh: 1.4, a: 0.92 * a });
  });

  // the loop under the cards: computer -> numbers -> controller -> motion
  const steps = ['COMPUTER', 'NUMERICAL DATA', 'CONTROLLER', 'MACHINE MOTION'];
  const y0 = 862;
  const xa = 150, xb = 1730;
  const la = E.easeOut(p(t, (B[1] ?? 5) + 0.3, 0.9));
  E.line(ctx, xa, y0, M.lerp(xa, xb, la), y0, { w: 2, color: '#33587A', a: 0.9 });
  steps.forEach((st, i) => {
    const x = M.lerp(xa, xb, i / (steps.length - 1));
    const a = E.easeOut(p(t, (B[1] ?? 5) + 0.35 + i * 0.5, 0.5));
    const active = i === Math.min(3, Math.max(0, Math.floor((t - (B[1] ?? 5)) / 5)));
    E.circle(ctx, x, y0, 7, { fill: active ? C.cyan : '#4E789B', a });
    E.text(ctx, st, x, y0 + 44, {
      size: 24, family: TECH, weight: 600, color: active ? C.cyan : C.dim, align: 'center', ls: 3, a,
    });
  });
  const tipU = E.easeOut(p(t, B[1] ?? 5, 18));
  E.circle(ctx, M.lerp(xa, xb, tipU), y0, 4, { fill: C.cyan, a: 0.9 * la });
}

/* ============================== 04 · how it works ============================== */

const STEPS = [
  ['01', 'CAD DESIGN', 'Model the part'],
  ['02', 'CAM TOOLPATHS', 'Plan the cutter route'],
  ['03', 'G-CODE / M-CODE', 'Write the program'],
  ['04', 'TRANSFER', 'Send it to the machine'],
  ['05', 'CONTROLLER', 'Reads block by block'],
  ['06', 'AXES + SPINDLE', 'Cut the part'],
];

function stepFor(k) {
  if (k <= 0) return 0;
  if (k === 1) return 1;
  if (k === 2 || k === 3 || k === 4) return 2;
  if (k === 5) return 3;
  if (k === 6) return 4;
  return 5;
}

function shotHow(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.55, pitch: 0.30, dist: 9.0, target: [0, -0.95, 0.05] },
    { yaw: 0.34, pitch: 0.22, dist: 7.2, target: [0, -0.9, 0.1] },
    M.clamp(t / 34),
  );
  const st = machine(t, { phase: 5.0, cutStart: 0.4, passDur: 3.0 });
  const shift = [560, 60];
  const proj = drawMachine(ctx, st, cam, shift);
  cutFX(ctx, proj, st, t, shift, 0.8);
  toolpath(ctx, proj, st, { reveal: p(t, 1.0, 2.0), shift });

  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'HOW CNC', 116, 222, {
    t, start: 0.3, gap: 0.07, size: 72, family: TECH, weight: 600, color: C.ink, ls: 2, a: E.easeOut(p(t, 0.2, 0.6)),
  });
  M.reveal(ctx, 'MACHINES WORK', 116, 300, {
    t, start: 0.42, gap: 0.07, size: 72, family: TECH, weight: 600, color: C.cyan, ls: 2, a: E.easeOut(p(t, 0.2, 0.6)),
  });
  E.line(ctx, 120, 334, 120 + 300 * E.easeOut(p(t, 0.9, 0.9)), 334, { w: 2.5, color: C.cyan, a: 0.4 });

  const active = stepFor(Math.max(0, B.findLastIndex(b => b <= t)));
  STEPS.forEach(([n, h, sub], i) => {
    // the six steps are one diagram: they land together, the highlight follows
    // the narration instead of the list itself arriving line by line
    const a = E.easeOut(p(t, 0.45 + i * 0.28, 0.5));
    const y = 400 + i * 76;
    const on = i === active;
    if (a <= 0) return;
    E.rrect(ctx, 118, y - 34, 428, 64, 8, {
      fill: on ? 'rgba(63,216,242,0.08)' : 'transparent',
      stroke: on ? C.cyan : '#2A4762', lw: on ? 1.8 : 1,
    });
    E.text(ctx, n, 136, y + 6, { size: 29, family: TECH, weight: 600, color: on ? C.cyan : C.faint, a });
    E.text(ctx, h, 190, y + 2, { size: 25, family: TECH, weight: 600, color: on ? C.ink : C.dim, ls: 2, a });
    E.text(ctx, sub, 190, y + 24, { size: 19, family: SANS, color: on ? C.mint : C.faint, a: 0.9 * a });
    if (i < STEPS.length - 1) E.line(ctx, 336, y + 32, 336, y + 42, { w: 1.2, color: '#33587A', a: 0.5 * a });
  });

  // G-code panel, only while the program itself is being explained
  const ga = E.easeOut(p(t, (B[2] ?? 12), 0.7)) * (1 - 0.55 * p(t, (B[5] ?? 24), 1.2));
  if (ga > 0.02) {
    const gx = 578, gy = 760;
    ctx.save();
    ctx.globalAlpha = 0.9 * ga;
    E.rrect(ctx, gx - 18, gy - 34, 330, 176, 8, { fill: '#07121E', stroke: '#2C4C6C', lw: 1.2 });
    ctx.restore();
    const code = ['G21 G90 G54', 'M03 S12000', 'G01 X120.0 F250', 'G01 Z-2.0', 'M08', 'M30'];
    code.forEach((ln, i) => {
      E.text(ctx, ln, gx, gy + i * 24, {
        size: 19, family: TECH, weight: 400, color: i === 2 ? C.cyan : C.dim, ls: 1, a: ga * (i < 3 ? 1 : 0.7),
      });
    });
    E.tag(ctx, 'PROGRAM', gx - 6, gy - 46, ga, { size: 18, col: C.faint, ls: 5 });
  }

  // tracked label on the cutting zone
  const ta = E.easeOut(p(t, (B[7] ?? 32), 0.7));
  if (ta > 0) {
    const q = proj([st.toolX, st.topY, st.toolZ]);
    const lx = 1290 + shift[0], ly = 300;
    E.line(ctx, q.x + shift[0], q.y + shift[1], lx - 24, ly + 14, { w: 1.2, color: C.cyan, a: 0.4 * ta });
    E.circle(ctx, q.x + shift[0], q.y + shift[1], 6, { stroke: C.cyan, lw: 2, a: ta });
    E.text(ctx, 'CUTTING ZONE', lx, ly, { size: 26, family: TECH, weight: 600, color: C.cyan, ls: 3, a: ta });
    E.tag(ctx, 'TOOL MEETS MATERIAL', lx, ly + 32, ta, { size: 19, col: C.faint, ls: 3 });
  }
  return { proj };
}

/* ============================== 05 · versus ============================== */

function manualMill(ctx, x, y, sc, t, a) {
  const L = (x1, y1, x2, y2, w = 2.2, col = C.ink, al = 1) =>
    E.line(ctx, x + x1 * sc, y + y1 * sc, x + x2 * sc, y + y2 * sc, { w, color: col, a: a * al, cap: 'round' });
  // base + column + head
  L(0, 250, 380, 250, 2.4);
  L(0, 250, 0, 180, 2.4); L(380, 250, 380, 180, 2.4); L(0, 180, 380, 180, 2.4);
  L(300, 180, 300, 30, 2.4); L(300, 30, 380, 30, 2.4); L(380, 30, 380, 140, 2.4);
  L(250, 30, 330, 30, 2.4); L(250, 30, 250, 80, 2.2); L(330, 30, 330, 80, 2.2);
  // table and part
  L(40, 180, 280, 180, 2.2); L(40, 180, 40, 130, 2, C.dim);
  L(60, 130, 240, 130, 2.4, C.cyan);
  L(60, 130, 60, 108, 2, C.cyan); L(240, 130, 240, 108, 2, C.cyan);
  L(60, 108, 240, 108, 2, C.cyan);
  // spindle
  L(250, 80, 290, 80, 2, C.dim); L(290, 80, 290, 104, 2, C.ink); L(282, 104, 298, 104, 2, C.ink);
  // handwheel with spokes that turn
  const hx = 400, hy = 170, r = 44;
  E.circle(ctx, x + hx * sc, y + hy * sc, r * sc, { stroke: C.amber, lw: 2.4, a: a * 0.9 });
  for (let k = 0; k < 3; k++) {
    const ang = t * 0.9 + (k / 3) * Math.PI;
    E.line(ctx,
      x + hx * sc, y + hy * sc,
      x + (hx + Math.cos(ang) * r * 0.86) * sc, y + (hy + Math.sin(ang) * r * 0.86) * sc,
      { w: 2, color: C.amber, a: a * 0.8 });
  }
  E.circle(ctx, x + hx * sc, y + hy * sc, 7 * sc, { fill: C.amber, a });
  // dial
  E.circle(ctx, x + 470 * sc, y + 96 * sc, 22 * sc, { stroke: C.dim, lw: 1.8, a });
  E.line(ctx, x + 470 * sc, y + 96 * sc,
    x + (470 + Math.cos(t * 1.4) * 16) * sc, y + (96 + Math.sin(t * 1.4) * 16) * sc,
    { w: 1.6, color: C.dim, a });
  E.tag(ctx, 'HANDWHEELS', x + 210 * sc, y + 300 * sc, a, { size: 22, col: C.amber, align: 'center', ls: 5 });
}

function cncMill(ctx, x, y, sc, t, a) {
  const L = (x1, y1, x2, y2, w = 2.2, col = C.ink, al = 1) =>
    E.line(ctx, x + x1 * sc, y + y1 * sc, x + x2 * sc, y + y2 * sc, { w, color: col, a: a * al, cap: 'round' });
  // enclosure with a viewing window
  L(0, 20, 0, 260, 2.6, C.ink); L(0, 260, 400, 260, 2.6, C.ink);
  L(400, 260, 400, 20, 2.6, C.ink); L(0, 20, 400, 20, 2.6, C.ink);
  E.rrect(ctx, x + 26 * sc, y + 44 * sc, 250 * sc, 150 * sc, 8 * sc, { stroke: C.cyan, lw: 1.6, a: a * 0.65 });
  // machine inside: column, head, spindle, table, part
  L(40, 194, 232, 194, 2, C.dim);
  L(196, 194, 196, 60, 2, C.dim); L(196, 60, 130, 60, 2, C.dim);
  L(130, 60, 130, 96, 2, C.ink); L(122, 96, 138, 96, 2, C.ink);
  L(62, 194, 62, 166, 2, C.ink); L(62, 166, 174, 166, 2, C.cyan);
  L(76, 166, 76, 150, 2, C.cyan); L(160, 166, 160, 150, 2, C.cyan); L(76, 150, 160, 150, 2, C.cyan);
  // spindle spinning
  const ang = t * 7;
  E.line(ctx, x + 130 * sc + Math.cos(ang) * 10 * sc, y + 100 * sc,
    x + 130 * sc - Math.cos(ang) * 10 * sc, y + 100 * sc, { w: 1.6, color: C.amber, a: a * 0.9 });
  // program screen on the right
  L(272, 60, 272, 194, 1.8, '#33607F'); L(272, 60, 382, 60, 1.8, '#33607F');
  L(272, 194, 382, 194, 1.8, '#33607F'); L(382, 60, 382, 194, 1.8, '#33607F');
  for (let i = 0; i < 5; i++) {
    E.line(ctx, x + 284 * sc, y + (80 + i * 20) * sc, x + (284 + (60 + (i * 37) % 58)) * sc, y + (80 + i * 20) * sc,
      { w: 2, color: i === 2 ? C.cyan : '#4A7897', a: a * 0.8 });
  }
  E.tag(ctx, 'PROGRAM', x + 276 * sc, y + 210 * sc, a, { size: 20, col: C.cyan, ls: 4 });
  E.tag(ctx, 'CNC', x + 200 * sc, y + 300 * sc, a, { size: 22, col: C.cyan, align: 'center', ls: 5 });
}

function shotVersus(ctx, t, s) {
  const B = s.beats;
  M.particles(ctx, W, H, t, { n: 20, seed: 14, alpha: 0.18, rise: 8, color: '#9FE9FF' });
  const head = E.easeOut(p(t, 0.3, 0.7));
  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'CNC VS CONVENTIONAL', 116, 224, {
    t, start: 0.3, gap: 0.07, size: 70, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: head, maxW: 1650,
  });

  const pa = E.easeOut(p(t, 0.9, 0.7));
  const pb = E.easeOut(p(t, 1.4, 0.7));
  // panels
  const panel = (x, title, col, a) => {
    if (a <= 0) return;
    E.rrect(ctx, x, 258, 812, 360, 12, { fill: 'rgba(8,18,30,0.75)', stroke: '#2A4762', lw: 1.4 });
    E.tag(ctx, title, x + 30, 300, a, { size: 22, col, ls: 5 });
    E.line(ctx, x + 30, 316, x + 30 + 74 * a, 316, { w: 2, color: col, a: 0.7 });
  };
  panel(110, 'CONVENTIONAL', C.amber, pa);
  panel(1000, 'CNC', C.cyan, pb);
  manualMill(ctx, 200, 300, 0.72, t, pa);
  cncMill(ctx, 1090, 300, 0.72, t, pb);

  // comparison rows: each lands with the narration
  const rows = [
    ['CONTROL', 'Handwheels and dials', 'Program and controller'],
    ['HUMAN ROLE', 'Feeds by feel', 'Sets up and monitors'],
    ['ACCURACY', '±0.10 mm typical', '±0.01 mm repeatable'],
    ['SPEED', 'One pass at a time', 'Continuous cutting'],
    ['COMPLEXITY', 'Simple shapes', 'Complex 3D geometry'],
  ];
  rows.forEach(([k, a1, a2], i) => {
    const a = E.easeOut(p(t, 2.4 + i * 0.7, 0.6));
    if (a <= 0) return;
    const y = 700 + i * 58;
    E.line(ctx, 110, y - 32, 110 + 1690 * a, y - 32, { w: 1, color: '#2A4762', a: 0.55 });
    E.tag(ctx, k, 110, y + 4, a, { size: 22, col: C.faint, ls: 5 });
    E.text(ctx, a1, 640, y + 4, { size: 30, family: TECH, weight: 600, color: C.amber, a, ls: 1 });
    E.text(ctx, a2, 1180, y + 4, { size: 30, family: TECH, weight: 600, color: C.cyan, a, ls: 1 });
  });

  const fa = E.easeOut(p(t, 9.4, 0.7));
  if (fa > 0) {
    E.tag(ctx, 'ONE-OFF WORK  ·  MANUAL', 114, 962, fa, { size: 23, col: C.amber, ls: 4 });
    E.tag(ctx, 'PRODUCTION  ·  CNC', 1660, 962, fa, { size: 23, col: C.cyan, ls: 4, align: 'right' });
  }
}

/* ============================== 06 · advantages / limits ============================== */

function shotPros(ctx, t, s) {
  const B = s.beats;
  M.particles(ctx, W, H, t, { n: 22, seed: 18, alpha: 0.18, rise: 10, color: '#9FE9FF' });
  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'ADVANTAGES', 116, 236, {
    t, start: 0.35, gap: 0.07, size: 74, family: TECH, weight: 600, color: C.ink, ls: 2, a: E.easeOut(p(t, 0.3, 0.6)),
  });
  M.reveal(ctx, '& LIMITATIONS', 116, 322, {
    t, start: 0.45, gap: 0.07, size: 74, family: TECH, weight: 600, color: C.cyan, ls: 2, a: E.easeOut(p(t, 0.3, 0.6)),
  });
  E.line(ctx, 120, 360, 120 + 340 * E.easeOut(p(t, 0.9, 0.8)), 360, { w: 2.5, color: C.cyan, a: 0.4 });

  // two balanced columns
  E.rrect(ctx, 110, 404, 860, 520, 12, { fill: 'rgba(8,22,34,0.6)', stroke: '#26584F', lw: 1.4 });
  E.rrect(ctx, 1000, 404, 810, 520, 12, { fill: 'rgba(26,18,8,0.45)', stroke: '#5C4520', lw: 1.4 });
  E.tag(ctx, 'ADVANTAGES', 150, 452, 0.9, { size: 24, col: C.mint, ls: 5 });
  E.tag(ctx, 'LIMITATIONS', 1040, 452, 0.9, { size: 24, col: C.amber, ls: 5 });

  const good = [
    'High accuracy and repeatability',
    'Higher productivity',
    'Complex geometries',
    'Consistent part quality',
    'Less direct manual work',
    'Fast program changes',
  ];
  const bad = [
    'High initial investment',
    'Maintenance and repair costs',
    'Skilled programmers required',
    'Program or setup errors scrap parts',
  ];
  good.forEach((txt, i) => {
    const a = E.easeOut(p(t, (B[i] ?? 5 + i * 4) + 0.05, 0.55));
    if (a <= 0) return;
    const y = 520 + i * 66;
    check(ctx, 150, y - 12, 26, a, C.mint);
    E.text(ctx, txt, 202, y, { size: 27, family: SANS, color: C.ink, a, ls: 0.5 });
    E.line(ctx, 150, y + 28, 150 + 700 * a, y + 28, { w: 1, color: '#2A4A44', a: 0.5 });
  });
  bad.forEach((txt, i) => {
    const a = E.easeOut(p(t, (B[5 + i] ?? 28 + i * 4) + 0.05, 0.55));
    if (a <= 0) return;
    const y = 520 + i * 76;
    minus(ctx, 1040, y - 10, 24, a, C.amber);
    E.text(ctx, txt, 1090, y, { size: 27, family: SANS, color: C.ink, a, ls: 0.5 });
    E.line(ctx, 1040, y + 32, 1040 + 640 * a, y + 32, { w: 1, color: '#4A3A22', a: 0.5 });
  });

  const ba = E.easeOut(p(t, (B[8] ?? 40), 0.8));
  if (ba > 0) {
    E.tag(ctx, 'LIGHTS-OUT MACHINING  ·  PALLETS AND BAR FEEDERS', 116, 984, ba, { size: 22, col: C.mint, ls: 4 });
  }
}

/* ============================== 07 · applications ============================== */

function shotApps(ctx, t, s) {
  const B = s.beats;
  const cam = cameraSlow(t, 0.65, 0.26, 9.4);
  const proj = M.projector(cam, W, H);
  // near-profile, not face-on: a flange read head-on looks like a picture frame
  const spin = 1.30 + 0.16 * Math.sin(t * 0.28);
  placeFinished(spin, 0.2);
  pedestal(ctx, 1420, 560, 330);
  ctx.save();
  ctx.translate(430, -40);
  M.contactShadow(ctx, proj, { pos: [0, -2.6, 0], r: 2.9, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 7, step: 0.9, y: -2.6, alpha: 0.10 }), FINISHED.flange, FINISHED.boss, FINISHED.bossTop], {
    fog: [8, 20], ambient: 0.40, edgeAlpha: 0.48, stroke: '#D7EBFF', lw: 1.6,
    glow: 'rgba(63,216,242,0.16)', specular: 0.18,
  });
  ctx.restore();
  M.particles(ctx, W, H, t, { n: 22, seed: 22, alpha: 0.2, rise: 10, color: '#9FE9FF' });

  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'WHERE CNC IS USED', 116, 220, {
    t, start: 0.3, gap: 0.07, size: 62, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 0.2, 0.6)), maxW: 1060,
  });
  E.line(ctx, 120, 256, 120 + 330 * E.easeOut(p(t, 0.8, 0.8)), 256, { w: 2.5, color: C.cyan, a: 0.4 });

  const cards = [
    ['AUTOMOTIVE', 'Engine blocks, housings, brakes', iconCar],
    ['AEROSPACE', 'Structural and turbine parts', iconPlane],
    ['MEDICAL', 'Implants and instruments', iconMedical],
    ['MOLDS & DIES', 'Cavities and core inserts', iconMold],
    ['PRECISION PARTS', 'Gears, shafts, fittings', iconGear],
    ['INDUSTRIAL', 'Machinery and equipment', iconFactory],
  ];
  cards.forEach(([title, sub, icon], i) => {
    const a = E.easeOut(p(t, 0.8 + i * 0.35, 0.55));
    if (a <= 0) return;
    const col = i % 3, row = Math.floor(i / 3);
    const x = 118 + col * 330, y = 300 + row * 226;
    E.rrect(ctx, x, y, 306, 196, 10, { fill: 'rgba(9,20,33,0.78)', stroke: '#2A4762', lw: 1.2 });
    icon(ctx, x + 26, y + 26, 58, a * 0.95, C.cyan);
    E.text(ctx, title, x + 26, y + 132, { size: 24, family: TECH, weight: 600, color: C.ink, ls: 2, a });
    E.text(ctx, sub, x + 26, y + 162, { size: 18, family: SANS, color: C.dim, a: 0.9 * a });
  });

  const ca = E.easeOut(p(t, (B[4] ?? 28), 0.8));
  if (ca > 0) {
    E.tag(ctx, 'ONE PROCESS, MANY INDUSTRIES', 118, 790, ca, { size: 22, col: C.mint, ls: 5 });
  }
  E.text(ctx, 'MACHINED FLANGE', 1580, 960, {
    size: 24, family: TECH, weight: 600, color: C.dim, align: 'center', ls: 4, a: E.easeOut(p(t, 3, 0.8)),
  });
}

function cameraSlow(t, yaw, pitch, dist) {
  return M.camera({ yaw: yaw + Math.sin(t * 0.12) * 0.08, pitch, dist, target: [0, -0.55, 0] });
}

/* ============================== 08 · process ============================== */

const PROC = [
  ['01', 'CAD DESIGN'],
  ['02', 'CAM PROGRAMMING'],
  ['03', 'G-CODE'],
  ['04', 'MACHINE SETUP'],
  ['05', 'TOOL SETUP'],
  ['06', 'MACHINING'],
  ['07', 'INSPECTION'],
  ['08', 'FINISHED PART'],
];

/* narration beat -> step on the diagram (the G-code line names two steps) */
function procStep(k) {
  return [0, 1, 3, 4, 5, 6, 7][Math.min(6, Math.max(0, k))];
}

function shotProcess(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.9, pitch: 0.30, dist: 8.6, target: [0, -0.4, 0] },
    { yaw: 0.5, pitch: 0.24, dist: 7.8, target: [0, -0.3, 0] },
    M.clamp(t / 34),
  );
  const proj = M.projector(cam, W, H);
  const spin = 1.32 + 0.16 * Math.sin(t * 0.3);
  placeFinished(spin, 0);
  pedestal(ctx, 1460, 800, 300);
  ctx.save();
  ctx.translate(470, 250);
  M.contactShadow(ctx, proj, { pos: [0, -2.5, 0], r: 2.8, alpha: 0.4 });
  M.draw3d(ctx, proj, [M.grid({ size: 6.4, step: 0.9, y: -2.5, alpha: 0.09 }), FINISHED.flange, FINISHED.boss, FINISHED.bossTop], {
    fog: [8, 19], ambient: 0.40, edgeAlpha: 0.48, stroke: '#D7EBFF', lw: 1.6,
    glow: 'rgba(63,216,242,0.16)', specular: 0.18,
  });
  ctx.restore();

  E.tag(ctx, s.part, 120, 118, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'THE COMPLETE PROCESS', 116, 214, {
    t, start: 0.3, gap: 0.07, size: 58, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 0.2, 0.6)), maxW: 1200,
  });

  const k = Math.max(0, B.findLastIndex(b => b <= t));
  // the G-code line names CAM and G-code together, so it lights both in turn
  const active = k === 1 ? (t - (B[1] ?? 0) > 2.4 ? 2 : 1) : procStep(k);
  PROC.forEach(([n, label], i) => {
    const a = E.easeOut(p(t, 0.5 + i * 0.28, 0.5));
    if (a <= 0) return;
    const col = i % 4, row = Math.floor(i / 4);
    const x = 112 + col * 420, y = 268 + row * 170;
    const on = i === active;
    E.rrect(ctx, x, y, 392, 144, 10, {
      fill: on ? 'rgba(63,216,242,0.10)' : 'rgba(9,20,33,0.72)',
      stroke: on ? C.cyan : '#2A4762', lw: on ? 2 : 1.2,
    });
    E.text(ctx, n, x + 22, y + 52, { size: 34, family: TECH, weight: 600, color: on ? C.cyan : C.faint, a });
    E.text(ctx, label, x + 22, y + 98, { size: 25, family: TECH, weight: 600, color: on ? C.ink : C.dim, ls: 1.5, a });
    if (on) E.line(ctx, x + 22, y + 112, x + 22 + 120 * a, y + 112, { w: 2, color: C.cyan, a: 0.7 });
  });

  // connector between the two rows
  E.line(ctx, 112, 452, 112 + 1660 * E.easeOut(p(t, 0.6, 1.2)), 452, { w: 1.2, color: '#2A4762', a: 0.5 });

  const fa = E.easeOut(p(t, 1.2, 0.8));
  if (fa > 0) {
    E.tag(ctx, 'EIGHT STEPS  ·  ONE CONTROLLED SEQUENCE', 122, 946, fa, {
      size: 24, col: C.mint, ls: 4,
    });
  }
  const ca = E.easeOut(p(t, (B[5] ?? 26), 0.8));
  if (ca > 0) {
    E.text(ctx, 'FINISHED PRECISION COMPONENT', 1438, 942, {
      size: 22, family: TECH, weight: 600, color: C.dim, align: 'center', ls: 3, a: ca,
    });
  }
}

/* ============================== 09 · outro ============================== */

function shotOutro(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.85, pitch: 0.26, dist: 9.4, target: [0, -0.2, 0] },
    { yaw: 0.42, pitch: 0.20, dist: 7.6, target: [0, 0, 0] },
    M.clamp(t / 20),
  );
  const proj = M.projector(cam, W, H);
  const spin = 1.38 + 0.14 * Math.sin(t * 0.22);
  placeFinished(spin, 0.4);
  pedestal(ctx, 1400, 700, 330);
  ctx.save();
  ctx.translate(452, 150);
  M.contactShadow(ctx, proj, { pos: [0, -2.0, 0], r: 3.0, alpha: 0.4 });
  M.draw3d(ctx, proj, [FINISHED.flange, FINISHED.boss, FINISHED.bossTop], {
    fog: [8, 20], ambient: 0.40, edgeAlpha: 0.50, stroke: '#D7EBFF', lw: 1.7,
    glow: 'rgba(63,216,242,0.20)', specular: 0.18,
  });
  ctx.restore();
  M.lightRays(ctx, W, H, { x: W * 0.66, y: H * 0.36, count: 5, len: H * 1.0, alpha: 0.022, spread: 1.2, t });
  M.particles(ctx, W, H, t, { n: 30, seed: 30, alpha: 0.26, rise: 14, color: '#A8ECFF' });

  const a1 = E.easeOut(p(t, 0.2, 0.8));
  E.tag(ctx, 'MR. IDRISS  ·  ENGINEERING', 120, 236, a1, { size: 24, col: C.mint, ls: 7 });
  E.line(ctx, 120, 264, 120 + 70 * a1, 264, { w: 2.5, color: C.cyan, a: 0.65 });

  M.reveal(ctx, 'THANKS FOR', 116, 392, {
    t, start: 0.35, gap: 0.09, size: 88, family: TECH, weight: 600, color: C.ink, ls: 2, a: a1,
  });
  M.reveal(ctx, 'WATCHING!', 116, 488, {
    t, start: 0.5, gap: 0.09, size: 88, family: TECH, weight: 600, color: C.cyan, ls: 2, a: a1,
  });
  E.line(ctx, 120, 534, 120 + 420 * E.easeOut(p(t, 0.9, 0.9)), 534, { w: 2.4, color: C.cyan, a: 0.4 });

  const sub = E.easeOut(p(t, (B[1] ?? 6), 0.9));
  para(ctx, 'Subscribe to Mr. Idriss for more engineering lessons.', 120, 602, {
    size: 30, maxW: 690, color: C.dim, a: sub, lh: 1.4,
  });

  const na = E.easeOut(p(t, (B[3] ?? 15), 0.8));
  if (na > 0) {
    E.rrect(ctx, 116, 686, 750, 208, 12, { fill: 'rgba(9,22,36,0.85)', stroke: '#2A5C7C', lw: 1.4 });
    E.text(ctx, 'NEXT LESSON', 146, 736, { size: 22, family: TECH, weight: 600, color: C.mint, ls: 6, a: na });
    para(ctx, 'CNC Machine Types and Components', 146, 800, {
      size: 46, family: TECH, weight: 600, color: C.ink, maxW: 690, a: na, lh: 1.16,
    });
    E.line(ctx, 146, 862, 146 + 250 * na, 862, { w: 2, color: C.cyan, a: 0.4 });
  }
}

/* ============================== cut list / compositor ============================== */

const SHOT = {
  hook: shotHook, what: shotWhat, acronym: shotAcronym, how: shotHow,
  versus: shotVersus, pros: shotPros, apps: shotApps, process: shotProcess, outro: shotOutro,
};

scenes.forEach(sc => { sc.draw = SHOT[sc.id]; });

const main = createCanvas(W, H);
const ctx = main.getContext('2d');
const layA = M.layer(W, H);
const layB = M.layer(W, H);

function cutAt(t) {
  for (let i = 1; i < scenes.length; i++) {
    const T = scenes[i].start;
    if (t >= T - CUT / 2 && t <= T + CUT / 2) {
      return { i, kind: scenes[i].cut || 'dissolve', p: (t - (T - CUT / 2)) / CUT };
    }
  }
  return null;
}

function sceneAt(t) {
  for (let i = scenes.length - 1; i >= 0; i--) if (t >= scenes[i].start) return i;
  return 0;
}

function paint(layerCtx, i, t) {
  const l = layerCtx;
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalAlpha = 1;
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, W, H);
  E.background(l, t);
  const sc = scenes[i];
  sc.draw(l, t - sc.start, sc);
}

function drawFrame(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);

  const cut = cutAt(t);
  if (cut) {
    paint(layA.ctx, cut.i - 1, t);
    paint(layB.ctx, cut.i, t);
    M.transition(ctx, W, H, cut.kind, cut.p, layA.canvas, layB.canvas, cut.i % 2 ? 1 : -1);
  } else {
    // paint straight into the frame: a full-size blit costs ~50 ms here and
    // buys nothing when there is no transition to composite
    const i = sceneAt(t);
    paint(ctx, i, t);
  }

  E.chrome(ctx, t, DUR, scenes);
  if (!cut) M.bloomFrom(ctx, main, { strength: 0.18, size: 0.25 });
  M.vignette(ctx, W, H, 0.52);
  E.grain(ctx, t);

  const fade = Math.min(M.clamp(t / 0.7), M.clamp((DUR - t) / 1.6));
  if (fade < 1) {
    ctx.fillStyle = `rgba(3,6,11,${1 - fade})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ============================== run ============================== */

const TOTAL = Math.round(DUR * FPS);
console.log(`${scenes.length} sections, ${DUR.toFixed(2)}s, ${TOTAL} frames`);

if (process.env.PROFILE) {
  const tt = Number(process.env.PROFILE);
  for (let i = 0; i < 4; i++) drawFrame(tt);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) drawFrame(tt);
  console.log(`frame @${tt}s  ${((performance.now() - t0) / 20).toFixed(1)} ms`);
  process.exit(0);
}

if (process.env.MODE === 'dump') {
  const times = (process.env.TIMES || '4,70,240').split(',').map(Number);
  const dir = process.env.DUMP || 'frames';
  fs.mkdirSync(dir, { recursive: true });
  for (const t of times) {
    drawFrame(t);
    fs.writeFileSync(`${dir}/t${t.toFixed(2)}.png`, main.toBuffer('image/png'));
  }
  console.log('dumped', times.length, 'frames ->', dir);
} else {
  const out = process.env.OUT || 'videos/cnc_silent.mp4';
  fs.mkdirSync(out.replace(/[^/]+$/, '') || '.', { recursive: true });
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'format=yuv420p',
    // two vCPUs: this preset keeps the encoder off the critical path, and at
    // this bitrate the picture is indistinguishable from the slower preset
    '-c:v', 'libx264', '-preset', process.env.PRESET || 'veryfast', '-crf', process.env.CRF || '20',
    '-profile:v', 'high', '-level', '4.2',
    '-movflags', '+faststart', '-y', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const FIRST = Math.max(0, Number(process.env.START || 0));
  const LAST = Math.min(TOTAL, Number(process.env.END || TOTAL));
  (async () => {
    console.log(`rendering frames ${FIRST}..${LAST} of ${TOTAL} @ ${FPS}fps -> ${out}`);
    for (let f = FIRST; f < LAST; f++) {
      drawFrame(f / FPS);
      const buf = Buffer.from(ctx.getImageData(0, 0, W, H).data);
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if ((f - FIRST) % 200 === 0) process.stdout.write(`frame ${f}/${LAST}\n`);
    }
    ff.stdin.end();
    ff.on('close', code => { console.log('ffmpeg exit', code); process.exit(code); });
  })();
}
