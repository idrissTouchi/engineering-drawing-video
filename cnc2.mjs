/**
 * LESSON 02 — CNC Machine Types and Components.
 *
 * Same pipeline, palette, type, chrome and score as Lesson 01. The picture is
 * locked to the narration: every section starts on its first spoken line (from
 * cnc2vo/timing.json) and every highlight is one of those line starts, so a
 * re-render after a script edit stays in sync.
 *
 * The machines are built here, not copied from stock: a vertical mill, a lathe
 * with chuck and turret, a drilling machine with real bores, an enclosed
 * machining centre with a magazine, a 3/4/5-axis comparison and an exploded
 * component view.
 *
 *   node cnc2.mjs                             -> videos/cnc2_silent.mp4
 *   MODE=dump TIMES=4,70,240 DUMP=frames node cnc2.mjs
 */
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { mat4 } from 'gl-matrix';
import * as E from './engine.mjs';
import * as M from './motion.mjs';

const W = 1920, H = 1080, FPS = 30;
E.setView(W, H);
const { C, TECH, SANS } = E;
const p = (t, s, d) => M.clamp((t - s) / d);
const TAU = Math.PI * 2;

/* ============================== script -> scenes ============================== */

const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc2_script.json', 'utf8'));
const timing = JSON.parse(fs.readFileSync(process.env.TIMING || 'cnc2vo/timing.json', 'utf8'));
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
  cut: '#79B9D2', tool: '#C99745', holder: '#2F5873',
  dark: '#12283A', paint: '#27536E', panel: '#0B1B2A',
};

/* ============================== 3D primitives ============================== */

function box(cx, cy, cz, w, h, d, color, alpha = 1) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const p000 = [x0, y0, z0], p100 = [x1, y0, z0], p110 = [x1, y1, z0], p010 = [x0, y1, z0];
  const p001 = [x0, y0, z1], p101 = [x1, y0, z1], p111 = [x1, y1, z1], p011 = [x0, y1, z1];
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

/** Move/rotate/scale a whole rig built at the origin into the scene. */
function placeAll(meshes, { pos = [0, 0, 0], rotY = 0, scale = 1 } = {}) {
  const G = mat4.create();
  mat4.translate(G, G, pos);
  if (rotY) mat4.rotateY(G, G, rotY);
  if (scale !== 1) mat4.scale(G, G, [scale, scale, scale]);
  for (const m of meshes) {
    m.model = mat4.multiply(mat4.create(), G, m.model || M.model({}));
  }
  return meshes;
}

/** Same transform as placeAll, for a single point (label anchors). */
function placePoint(pt, { pos = [0, 0, 0], rotY = 0, scale = 1 } = {}) {
  const x = pt[0] * scale, y = pt[1] * scale, z = pt[2] * scale;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return [pos[0] + x * c + z * s, pos[1] + y, pos[2] - x * s + z * c];
}

/**
 * A revolved solid whose axis lies along +X (bar stock, chuck, quill).
 * The points are mapped once, not with a model rotation: rotateX-then-rotateZ
 * would tumble the bar instead of spinning it about its own axis.
 */
function xSolid(profile, { color, seg = 20, spin = 0, pos = [0, 0, 0] } = {}) {
  const m = M.lathe(profile, { seg, color });
  const c = Math.cos(spin), s = Math.sin(spin);
  const tf = ([x, y, z]) => [y + pos[0], z * c - x * s + pos[1], z * s + x * c + pos[2]];
  return {
    ...m,
    tris: m.tris.map(t => t.map(tf)),
    edges: m.edges.map(e => e.map(tf)),
    model: null,
  };
}

/** A tool holder: taper up into the spindle, collet down onto the cutter. */
function holderMesh(pos, spin, scale = 1) {
  const h = M.lathe([
    [0, -0.46], [0.30, -0.42], [0.40, -0.20], [0.44, 0.10],
    [0.44, 0.52], [0.34, 0.72], [0.34, 0.86], [0, 0.86],
  ], { seg: 16, color: MAT.holder });
  h.model = M.model({ pos, rot: [0, spin, 0], scale });
  return h;
}

/* ============================== FX ============================== */

/** Chips leaving a cut point, plus the contact flare. */
function chips(ctx, proj, pt, t, shift = [0, 0], strength = 1) {
  const q = proj(pt);
  if (!q.vis) return;
  const x = q.x + shift[0], y = q.y + shift[1];
  const s = q.s;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 14; i++) {
    const cyc = (t * 1.8 + i * 0.41) % 1;
    const a = M.noise2(i * 2.1, 0.5, 5) * Math.PI;
    const v = (34 + 70 * (M.noise2(i, 1.3, 7) * 0.5 + 0.5)) * s * 0.05;
    const px = x + Math.cos(a) * v * cyc * 5 + 10 * cyc;
    const py = y - Math.sin(a) * v * cyc * 4 + 190 * cyc * cyc * s * 0.05;
    ctx.globalAlpha = M.clamp((1 - cyc) * 0.65 * strength);
    ctx.fillStyle = i % 3 ? '#BFEFFF' : '#FFD08A';
    const r = Math.max(0.8, (1.5 + 2.0 * (1 - cyc)) * M.clamp(s / 90, 0.5, 2.1));
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(x, y, 0, x, y, 28 * M.clamp(s / 110, 0.4, 2));
  g.addColorStop(0, `rgba(255,246,220,${0.30 * strength})`);
  g.addColorStop(0.4, `rgba(150,235,255,${0.12 * strength})`);
  g.addColorStop(1, 'rgba(63,216,242,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 28 * M.clamp(s / 110, 0.4, 2), 0, TAU);
  ctx.fill();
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
    size = 30, weight = 400, family = SANS, color = C.dim, ls = 0,
    maxW = 640, lh = 1.36, a = 1, align = 'left',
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

function chip(ctx, str, x, y, a, o = {}) {
  const { col = C.cyan, size = 21, pad = 16, ls = 4 } = o;
  const w = E.measure(ctx, str, size, 600, TECH, ls) + pad * 2;
  E.rrect(ctx, x, y - size - 8, w, size + 20, 7, { fill: 'rgba(10,26,40,0.8)', stroke: '#2C4C6C', lw: 1.2, a });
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

/**
 * X / Y / Z arrows drawn in the picture. On a machine the frame is X right,
 * Y away from the operator and Z up the spindle, so `machine` maps the labels
 * to those directions instead of the world axes.
 */
function axisTriad(ctx, proj, origin, a, o = {}) {
  const { len = 1.25, shift = [0, 0], machine = true } = o;
  if (a <= 0.01) return;
  const d = machine
    ? [[1, 0, 0], [0, 0, 1], [0, 1, 0]]
    : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const axes = [
    ['X', [origin[0] + d[0][0] * len, origin[1] + d[0][1] * len, origin[2] + d[0][2] * len], C.cyan],
    ['Y', [origin[0] + d[1][0] * len, origin[1] + d[1][1] * len, origin[2] + d[1][2] * len], C.mint],
    ['Z', [origin[0] + d[2][0] * len, origin[1] + d[2][1] * len, origin[2] + d[2][2] * len], C.amber],
  ];
  const o0 = proj(origin);
  if (!o0.vis) return;
  for (const [name, end, col] of axes) {
    const q = proj(end);
    if (!q.vis) continue;
    const x0 = o0.x + shift[0], y0 = o0.y + shift[1];
    const x1 = q.x + shift[0], y1 = q.y + shift[1];
    E.line(ctx, x0, y0, x1, y1, { w: 2.6, color: col, a: 0.9 * a, cap: 'round' });
    const ang = Math.atan2(y1 - y0, x1 - x0);
    E.arrow(ctx, x1, y1, ang, 11, col, a);
    E.text(ctx, name, x1 + (x1 - x0) * 0.26, y1 + (y1 - y0) * 0.26 + 7, {
      size: 22, family: TECH, weight: 600, color: col, a, align: 'center',
    });
  }
}

/** Small flat axis legend for a machine section: X right, Y depth, Z up. */
function axisLegend(ctx, x, y, a) {
  if (a <= 0.02) return;
  const arrow = (dx, dy, col, label) => {
    E.line(ctx, x, y, x + dx, y + dy, { w: 2.4, color: col, a: 0.85 * a, cap: 'round' });
    E.arrow(ctx, x + dx, y + dy, Math.atan2(dy, dx), 9, col, a);
    E.text(ctx, label, x + dx * 1.34, y + dy * 1.34 + 6, {
      size: 19, family: TECH, weight: 600, color: col, a, align: 'center',
    });
  };
  arrow(52, 0, C.cyan, 'X');
  arrow(-40, 18, C.mint, 'Y');
  arrow(0, -50, C.amber, 'Z');
  E.tag(ctx, 'MACHINE AXES', x + 96, y + 6, a * 0.9, { size: 16, col: C.faint, ls: 3 });
}

/** A curved arrow around a rotary axis: A turns about X, C turns about Y. */
function rotArc(ctx, proj, c, r, plane, a, col = C.amber, shift = [0, 0]) {
  if (a <= 0.01) return;
  const N = 26;
  let prev = null, before = null;
  for (let i = 0; i <= N; i++) {
    const th = -0.9 + (i / N) * 3.9;
    const pt = plane === 'A'
      ? [c[0], c[1] + Math.cos(th) * r, c[2] + Math.sin(th) * r]
      : [c[0] + Math.cos(th) * r, c[1], c[2] + Math.sin(th) * r];
    const q = proj(pt);
    if (prev && prev.vis && q.vis) {
      E.line(ctx, prev.x + shift[0], prev.y + shift[1], q.x + shift[0], q.y + shift[1],
        { w: 2.2, color: col, a: 0.75 * a });
      before = prev;
    }
    prev = q;
  }
  if (prev && before && prev.vis) {
    E.arrow(ctx, prev.x + shift[0], prev.y + shift[1],
      Math.atan2(prev.y - before.y, prev.x - before.x), 10, col, a);
  }
}

/* ============================== finished flange ============================== */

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
function placeFinished(spin, y) {
  const d1 = 0.13 + 0.50, d2 = 0.13 + 0.59;
  const at = d => [Math.sin(spin) * d, y, Math.cos(spin) * d];
  FINISHED.flange.model = M.model({ pos: [0, y, 0], rot: [0, spin, 0] });
  FINISHED.boss.model = M.model({ pos: at(d1), rot: [0, spin, 0] });
  FINISHED.bossTop.model = M.model({ pos: at(d2), rot: [0, spin, 0] });
}
function drawFinished(ctx, proj, shift, t, o = {}) {
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.0, 0], r: 2.9, alpha: 0.4 });
  M.draw3d(ctx, proj, [FINISHED.flange, FINISHED.boss, FINISHED.bossTop], {
    fog: [8, 20], ambient: 0.42, edgeAlpha: 0.50, stroke: '#D7EBFF', lw: 1.7,
    glow: 'rgba(63,216,242,0.20)', specular: 0.18, ...o,
  });
  ctx.restore();
}

/* ============================== 01 · milling machine ============================== */

function millRig(t, o = {}) {
  const {
    depth = 0.55, passes = 7, passDur = 2.4, phase = 0, cutStart = 0.4, top = -0.96,
  } = o;

  const cycle = t + phase;
  const passIdx = Math.floor(cycle / passDur) % passes;
  const local = (cycle % passDur) / passDur;
  const tri = local < 0.5 ? local * 2 : 2 - local * 2;
  const toolX = M.lerp(-1.42, 1.42, tri);
  const toolZ = M.lerp(-0.72, 0.62, passIdx / (passes - 1));
  const u = M.clamp((t - cutStart) / 14);
  const topY = top - depth * u;
  const spin = t * 9.5;

  const meshes = [];
  meshes.push(box(0, -2.70, -0.1, 9.0, 0.55, 4.6, MAT.base));
  meshes.push(box(0, -2.34, 0.1, 7.4, 0.30, 3.2, MAT.body));
  meshes.push(box(0, -0.55, -1.95, 3.5, 4.0, 0.85, MAT.body));
  const dy = topY + 0.96;
  meshes.push(box(toolX * 0.92, 1.30 + dy, -1.32, 2.5, 1.20, 1.5, MAT.body2));
  meshes.push(box(toolX * 0.92, 0.72 + dy, -1.62, 1.5, 2.6, 0.30, MAT.dark));
  meshes.push(box(toolX, 0.28 + dy, -1.00, 0.86, 1.05, 0.80, MAT.body2));
  meshes.push(box(toolX, -0.30 + dy, -0.92, 0.50, 0.30, 0.50, MAT.steel));
  meshes.push(box(0, -2.02, 0.15, 4.9, 0.46, 2.7, MAT.table));
  meshes.push(box(0.02, -1.99, 0.15, 4.3, 0.10, 2.2, MAT.steel));
  const wpBottom = -1.95;
  const wpTop = topY;
  meshes.push(box(0, (wpBottom + wpTop) / 2, 0.15, 3.0, wpTop - wpBottom, 1.85, MAT.work));
  meshes.push(box(0, wpTop + 0.012, 0.15, 3.0, 0.024, 1.85, MAT.cut, 0.95));
  meshes.push(box(-1.72, wpBottom + 0.42, 0.15, 0.26, 0.84, 2.0, MAT.body));
  meshes.push(box(0, wpBottom - 0.05, 0.15, 3.2, 0.10, 2.05, MAT.dark));

  const holder = holderMesh([toolX, wpTop + 0.52, toolZ], t * 6);
  meshes.push(holder);

  const cutter = M.lathe([
    [0, -0.50], [0.08, -0.48], [0.24, -0.32], [0.35, -0.17],
    [0.38, -0.04], [0.38, 0.06], [0, 0.06],
  ], { seg: 24, color: MAT.tool });
  cutter.model = M.model({ pos: [toolX, wpTop + 0.52, toolZ], rot: [0, spin, 0] });
  meshes.push(cutter);

  const fluteEdges = [];
  for (let f = 0; f < 3; f++) {
    const a0 = (f / 3) * TAU;
    for (let k = 0; k < 6; k++) {
      const y0 = -0.44 + k * 0.055, y1 = y0 + 0.055;
      const a1 = a0 + (y0 + 0.44) * 2.6, a2 = a0 + (y1 + 0.44) * 2.6;
      fluteEdges.push([
        [Math.cos(a1) * 0.36, y0, Math.sin(a1) * 0.36],
        [Math.cos(a2) * 0.36, y1, Math.sin(a2) * 0.36],
      ]);
    }
  }
  meshes.push({ tris: [], edges: fluteEdges, color: MAT.tool, alpha: 1, model: cutter.model });

  return {
    meshes,
    tip: [toolX, wpTop + 0.02, toolZ],
    topY, toolX, toolZ, spin,
    anchors: {
      spindle: [toolX * 0.92, 1.30 + dy, -1.32],
      tool: [toolX, wpTop + 0.62, toolZ],
      table: [0, -2.02, 0.15],
      work: [0, wpTop, 0.15],
    },
  };
}

/* ============================== 02 · lathe ============================== */

function latheRig(t, o = {}) {
  const { cutStart = 1.4, tail = true } = o;
  const AX = -1.05;                  // spindle axis height
  const u = M.clamp((t - cutStart) / 15);
  const spin = t * 8.2;
  const meshes = [];

  meshes.push(box(0, -2.62, 0, 8.8, 0.42, 3.1, MAT.base));
  meshes.push(box(0.15, -2.32, 0, 8.1, 0.26, 2.7, MAT.body));
  // headstock and chuck
  meshes.push(box(-3.02, -1.25, 0, 1.9, 2.0, 1.9, MAT.body2));
  meshes.push(box(-3.02, -0.32, 0, 2.0, 0.22, 2.0, MAT.body));
  meshes.push(xSolid([[0, 0], [0.86, 0], [0.86, 0.30], [0.66, 0.40], [0, 0.40]],
    { color: '#30617F', seg: 22, spin: spin * 0.55, pos: [-2.10, AX, 0] }));
  for (let k = 0; k < 3; k++) {
    const a = spin * 0.55 + (k / 3) * TAU;
    const jaw = box(0, 0, 0, 0.28, 0.32, 0.22, MAT.steel);
    jaw.model = M.model({
      pos: [-1.66, AX + Math.cos(a) * 0.60, Math.sin(a) * 0.60], rot: [a, 0, 0],
    });
    meshes.push(jaw);
  }

  // the bar: turned down behind the tool, so the diameter really changes
  const L = 2.9;
  const xc = 0.35 + 1.35 * u;
  const turn = 0.55 * u;
  const r = 0.70 - turn;
  const prof = [
    [0, 0], [0.70, 0], [0.70, Math.max(0.04, xc - 0.03)],
    [r, xc + 0.05], [r, L - 0.12], [r - 0.08, L - 0.02], [r - 0.08, L], [0, L],
  ];
  meshes.push(xSolid(prof, { color: '#4E8CA9', seg: 24, spin, pos: [-1.60, AX, 0] }));

  // tool, turret and carriage
  const tx = -1.60 + xc;
  const tip = [tx, AX, r];
  meshes.push(box(tx, -2.02, 0.05, 1.3, 0.42, 2.2, MAT.body));
  meshes.push(box(tx, -1.34, 1.55, 1.0, 0.72, 0.95, MAT.body2));
  meshes.push(box(tx, -1.05, 1.02, 0.22, 0.24, 1.05, MAT.steel));
  meshes.push(box(tx, -1.05, 0.58, 0.17, 0.17, 0.16, MAT.tool));

  if (tail) {
    meshes.push(box(2.30, -1.28, 0, 1.0, 1.9, 1.3, MAT.body2));
    meshes.push(box(2.30, -0.30, 0, 1.1, 0.22, 1.4, MAT.body));
    meshes.push(xSolid([[0, 0], [0.13, 0], [0.13, 0.55], [0, 0.55]],
      { color: MAT.steel, seg: 14, pos: [1.28, AX, 0] }));
  }

  return {
    meshes, tip, anchors: {
      chuck: [-2.20, AX, 0],
      tool: [tx, -1.02, 0.62],
      bar: [-0.2, AX + r, 0],
      turret: [tx, -1.30, 1.28],
    },
  };
}

/* ============================== 03 · drilling machine ============================== */

const HOLES = [[-1.00, -0.52], [0.92, -0.56], [-0.92, 0.54], [0.86, 0.46]];

function drillRig(t, o = {}) {
  const { top = -1.35, cycle = 4.6 } = o;
  // a scene is painted for a moment before it starts (the cut lead-in), so the
  // clock can be negative here: clamp it before the modulo picks a hole
  const tt = Math.max(0, t);
  const lt = tt % cycle;
  const k = Math.floor(tt / cycle) % HOLES.length;
  const prev = (k + HOLES.length - 1) % HOLES.length;
  const move = M.ease.inOutCubic(M.clamp(lt / 0.7));
  const hx = M.lerp(HOLES[prev][0], HOLES[k][0], move);
  const hz = M.lerp(HOLES[prev][1], HOLES[k][1], move);
  const dip = M.clamp((lt - 0.9) / 1.7);
  const depth = Math.sin(Math.PI * 0.5 * M.clamp(dip)) * (1 - M.clamp((lt - 3.0) / 0.6));
  const spin = t * 13;
  const tipY = top + 0.72 - 1.05 * depth;

  const meshes = [];
  meshes.push(box(0, -2.62, 0, 7.0, 0.44, 3.4, MAT.base));
  meshes.push(box(0, -2.30, 0, 6.2, 0.24, 3.0, MAT.body));
  meshes.push(box(2.10, -0.60, -1.55, 1.5, 4.4, 1.1, MAT.body));
  meshes.push(box(0.2, 1.55, -1.55, 4.2, 0.5, 1.1, MAT.body));
  meshes.push(box(0, -2.02, 0.1, 4.8, 0.42, 2.8, MAT.table));
  meshes.push(box(0, -1.86, 0.1, 4.2, 0.10, 2.3, MAT.steel));

  // block with real bores; holes appear in the order they are drilled
  const drilled = Math.min(HOLES.length, k + (lt > 2.6 ? 1 : 0));
  const holes = HOLES.slice(0, drilled).map(([hx2, hz2]) =>
    M.circlePoints(0.17, 16).map(([x, y]) => [x + hx2, y - hz2]));
  const block = M.extrude(roundedRect(3.2, 2.0, 0.12, 5), 0.5, { holes, color: '#2E6282' });
  block.model = M.model({ pos: [0, -1.60, 0], rot: [-Math.PI / 2, 0, 0] });
  meshes.push(block);

  // head and quill follow the hole in X
  meshes.push(box(hx, 1.30, -0.75, 1.5, 1.0, 1.5, MAT.body2));
  meshes.push(box(hx, 0.62, -0.75, 0.72, 1.1, 0.72, MAT.steel));
  const quill = M.lathe([[0, 0], [0.24, 0], [0.24, 0.5], [0.18, 0.58], [0, 0.58]],
    { seg: 14, color: '#9FB6C9' });
  quill.model = M.model({ pos: [hx, tipY + 0.62, hz] });
  meshes.push(quill);

  const drill = M.lathe([
    [0, 0], [0.07, 0.04], [0.18, 0.30], [0.26, 0.42], [0.26, 1.45], [0, 1.45],
  ], { seg: 16, color: '#C9D8E6' });
  drill.model = M.model({ pos: [hx, tipY, hz], rot: [0, spin, 0] });
  meshes.push(drill);

  // one flute mark, off-axis, so the rotation is visible and not a trick
  const fl = box(0, 0, 0, 0.055, 1.05, 0.055, '#7E96AB');
  const fa = spin;
  fl.model = M.model({ pos: [hx + Math.cos(fa) * 0.235, tipY + 0.92, hz + Math.sin(fa) * 0.235] });
  meshes.push(fl);

  return {
    meshes, tip: [hx, tipY, hz], hx, hz, depth,
    anchors: { head: [hx, 1.3, -0.75], block: [0, top, 0.1], table: [0, -2.0, 0.1] },
  };
}

/* ============================== 04 · machining centre ============================== */

function centerRig(t, o = {}) {
  const { explode = 0 } = o;
  const X = explode;
  const P = (c, d) => [c[0] + d[0] * X, c[1] + d[1] * X, c[2] + d[2] * X];
  const spin = t * 9;
  const u = M.clamp((t - 0.3) / 20);
  const topY = -1.10 - 0.34 * u;
  const toolX = Math.sin(t * 0.8) * 1.05;
  const toolZ = Math.cos(t * 0.55) * 0.55;
  const meshes = [];

  const bed = P([0, -2.62, 0], [0, -1, 0]);
  meshes.push(box(bed[0], bed[1], bed[2], 9.2, 0.62, 4.5, MAT.base));
  const plate = P([0, -2.16, 0], [0, -1, 0]);
  meshes.push(box(plate[0], plate[1], plate[2], 8.6, 0.26, 4.0, MAT.body));

  const col = P([0.4, -0.20, -2.05], [0, 0, -1]);
  meshes.push(box(col[0], col[1], col[2], 3.0, 4.3, 0.95, MAT.body));
  meshes.push(box(col[0], col[1], col[2] + 0.55, 2.0, 3.6, 0.16, MAT.paint));

  const head = P([toolX, 1.05, -1.0], [0, 0.7, 0]);
  meshes.push(box(head[0], head[1], head[2], 1.45, 1.10, 1.15, MAT.body2));
  const sp = P([toolX, 0.30, -0.95], [0, 0.7, 0]);
  meshes.push(box(sp[0], sp[1], sp[2], 0.46, 1.75, 0.46, MAT.steel));
  meshes.push(box(sp[0], sp[1] - 0.72, sp[2], 0.60, 0.24, 0.60, MAT.paint));

  const tab = P([0, -1.80, 0.2], [0, -0.35, 1]);
  meshes.push(box(tab[0], tab[1], tab[2], 5.0, 0.44, 2.9, MAT.table));
  const wp = P([0, -1.38, 0.2], [0, 0.35, 1]);
  meshes.push(box(wp[0], wp[1], wp[2], 2.7, 0.42, 1.75, MAT.work));
  meshes.push(box(wp[0], wp[1] + 0.225, wp[2], 2.7, 0.03, 1.75, MAT.cut, 0.95));
  // the pocket the tool is opening
  meshes.push(box(wp[0] + toolX * 0.6, wp[1] + 0.19, wp[2] + toolZ * 0.5, 0.95, 0.05, 0.95, MAT.dark));
  // the cutter tip sits on the work, not above it, and the holder rides 0.4
  // higher so the two never swallow each other
  const toolY = topY + 0.34 + 0.7 * X;
  meshes.push(holderMesh([toolX, toolY + 0.40, toolZ], t * 5, 0.62));
  const cutter = M.lathe([
    [0, -0.34], [0.10, -0.32], [0.24, -0.16], [0.30, -0.04], [0.30, 0.06], [0, 0.06],
  ], { seg: 18, color: MAT.tool });
  cutter.model = M.model({ pos: [toolX, toolY, toolZ], rot: [0, spin, 0] });
  meshes.push(cutter);

  // umbrella magazine with tool holders, above the column
  const mag = P([2.35, 1.62, -1.15], [0.9, 0.2, 0]);
  const disc = M.lathe([[0, 0], [1.02, 0], [1.02, 0.16], [0.62, 0.22], [0, 0.22]],
    { seg: 22, color: MAT.body2 });
  disc.model = M.model({ pos: mag });
  meshes.push(disc);
  for (let k = 0; k < 8; k++) {
    const a = spin * 0.35 + (k / 8) * TAU;
    meshes.push(box(mag[0] + Math.cos(a) * 0.82, mag[1] - 0.26, mag[2] + Math.sin(a) * 0.82,
      0.16, 0.40, 0.16, MAT.steel));
  }
  const arm = box(0, 0, 0, 1.0, 0.16, 0.18, MAT.steel);
  arm.model = M.model({ pos: [mag[0] - 0.5, mag[1] - 0.12, mag[2]], rot: [0, t * 0.35, 0] });
  meshes.push(arm);

  // control panel: a machine console, not a laptop
  const pan = P([-3.95, -1.05, 1.85], [-0.9, 0, 0.5]);
  meshes.push(box(pan[0], pan[1], pan[2], 0.55, 1.9, 1.05, MAT.body2));
  meshes.push(box(pan[0] + 0.31, pan[1] + 0.35, pan[2], 0.06, 0.95, 0.82, MAT.panel));
  meshes.push(box(pan[0] + 0.34, pan[1] + 0.35, pan[2], 0.05, 0.62, 0.56, '#1E4E6B'));
  meshes.push(box(pan[0] + 0.05, pan[1] - 0.75, pan[2], 0.12, 0.7, 0.12, MAT.steel));
  meshes.push(box(pan[0], -2.30, pan[2], 0.42, 0.62, 0.42, MAT.body));
  const cab = P([-3.95, -2.35, -1.35], [-0.85, 0, -0.6]);
  meshes.push(box(cab[0], cab[1], cab[2], 1.4, 1.5, 1.5, MAT.body));

  // enclosure glass fades as the machine opens up
  const gA = (1 - X) * 0.92;
  if (gA > 0.02) {
    // open frame with a solid back wall, no tinted glass: a film over the whole
    // machine hides the parts the section is naming
    meshes.push(box(0, 0.25, -2.42, 8.7, 4.6, 0.14, MAT.base, gA));
    meshes.push(box(0, 2.58, 0.1, 8.8, 0.16, 4.5, MAT.body, gA));
    meshes.push(box(-4.32, 0.4, 2.26, 0.24, 4.4, 0.24, MAT.body, gA));
    meshes.push(box(4.32, 0.4, 2.26, 0.24, 4.4, 0.24, MAT.body, gA));
    meshes.push(box(0, 2.28, 2.26, 8.7, 0.6, 0.24, MAT.body, gA));
    meshes.push(box(0, -2.28, 2.26, 8.7, 0.22, 0.26, MAT.body, gA));
    meshes.push(box(-4.32, 2.50, 0.1, 0.24, 0.24, 4.4, MAT.body, gA));
    meshes.push(box(4.32, 2.50, 0.1, 0.24, 0.24, 4.4, MAT.body, gA));
  }

  return {
    meshes, tip: [toolX, topY + 0.05, toolZ], topY, toolX, toolZ,
    anchors: {
      bed: [bed[0], bed[1], bed[2]],
      column: [col[0], col[1] + 0.6, col[2]],
      spindle: [sp[0], sp[1], sp[2]],
      table: [tab[0], tab[1], tab[2]],
      work: [wp[0], wp[1], wp[2]],
      magazine: [mag[0], mag[1], mag[2]],
      panel: [pan[0], pan[1] + 0.4, pan[2]],
      cabinet: [cab[0], cab[1], cab[2]],
    },
  };
}

/* ============================== 05 · axis machines ============================== */

function axisRig(kind, t) {
  const meshes = [];
  const three = kind === '3';
  const five = kind === '5';
  const tbl = three ? [Math.sin(t * 0.75) * 0.5, 0, Math.cos(t * 0.6) * 0.42] : [0, 0, 0];
  const headZ = three ? -0.15 + Math.sin(t * 1.05) * 0.22 : -0.15;
  const spinA = t * 2.0;
  const spinC = t * 1.4;

  meshes.push(box(0, -1.98, 0, 4.6, 0.42, 3.3, MAT.base));
  meshes.push(box(0.1, -1.64, 0, 3.9, 0.26, 2.8, MAT.body));
  meshes.push(box(1.58, -0.05, -0.88, 1.0, 3.2, 1.0, MAT.body2));
  meshes.push(box(1.58, 1.66, -0.60, 1.2, 0.55, 1.5, MAT.body));

  const headX = 0.55;
  meshes.push(box(headX, 0.90, headZ, 1.35, 0.85, 1.15, MAT.body2));
  meshes.push(box(headX, 0.34, headZ, 0.46, 0.55, 0.46, MAT.steel));
  meshes.push(holderMesh([headX, 0.30, headZ], t * 5, 0.72));
  const cut = M.lathe([[0, -0.34], [0.10, -0.32], [0.26, -0.12], [0.30, 0], [0.30, 0.06], [0, 0.06]],
    { seg: 16, color: MAT.tool });
  cut.model = M.model({ pos: [headX, 0.30, headZ], rot: [0, t * 9, 0], scale: 0.85 });
  meshes.push(cut);

  if (three) {
    meshes.push(box(tbl[0], -1.24 + tbl[1], 0.15 + tbl[2], 2.6, 0.34, 1.9, MAT.table));
    meshes.push(box(tbl[0], -0.98 + tbl[1], 0.15 + tbl[2], 1.7, 0.44, 1.25, MAT.work));
    meshes.push(box(tbl[0], -0.75 + tbl[1], 0.15 + tbl[2], 1.7, 0.03, 1.25, MAT.cut, 0.95));
  } else {
    // rotary table / trunnion, so A and C are real motions
    meshes.push(box(0, -1.30, 0.15, 3.0, 0.36, 2.2, MAT.table));
    if (kind === '4') {
      const chuck = xSolid([[0, 0], [0.70, 0], [0.70, 0.26], [0.52, 0.34], [0, 0.34]],
        { color: '#2B5875', seg: 18, spin: spinA, pos: [-1.05, -0.72, 0.15] });
      meshes.push(chuck);
      meshes.push(box(-0.55, -1.10, 0.15, 0.5, 0.5, 0.7, MAT.body2));
      meshes.push(xSolid([[0, 0], [0.40, 0], [0.40, 1.7], [0.30, 1.78], [0, 1.78]],
        { color: MAT.work, seg: 18, spin: spinA, pos: [-0.72, -0.72, 0.15] }));
      meshes.push(box(-0.05, -0.38, 0.42, 0.16, 0.16, 0.5, MAT.tool));
    } else {
      // trunnion: two uprights, a cradle that tilts in A and turns in C
      const tilt = Math.sin(spinA) * 0.55;
      const py = -0.72;
      meshes.push(box(-1.15, py, 0.15, 0.34, 1.3, 0.34, MAT.body2));
      meshes.push(box(1.15, py, 0.15, 0.34, 1.3, 0.34, MAT.body2));
      const cradle = box(0, 0, 0, 2.0, 0.22, 1.5, MAT.table);
      cradle.model = M.model({ pos: [0, py + 0.55, 0.15], rot: [tilt, spinC, 0] });
      meshes.push(cradle);
      const work = box(0, 0, 0, 1.35, 0.42, 0.95, MAT.work);
      work.model = M.model({ pos: [0, py + 0.80, 0.15], rot: [tilt, spinC, 0] });
      meshes.push(work);
      const skin = box(0, 0, 0, 1.35, 0.03, 0.95, MAT.cut);
      skin.model = M.model({ pos: [0, py + 1.01, 0.15], rot: [tilt, spinC, 0] });
      meshes.push(skin);
    }
  }

  return {
    meshes,
    axes: [0.55, -1.55, 0.15],
    anchor: { head: [headX, 0.9, headZ], work: [0, -0.9, 0.15] },
    spinA, spinC,
  };
}

/* ============================== shared HUD ============================== */

function sectionHead(ctx, s, t, o = {}) {
  const { x = 116, y = 118, size = 70 } = o;
  E.tag(ctx, s.part, x, y, 0.9, { size: 24, col: C.mint, ls: 8 });
  const a1 = E.easeOut(p(t, 0.2, 0.6));
  M.reveal(ctx, s.title.split(' · ')[0], x - 4, y + 82, {
    t, start: 0.3, gap: 0.07, size, family: TECH, weight: 600, color: C.ink, ls: 2, a: a1, maxW: 760,
  });
  const second = s.title.split(' · ')[1];
  if (second) {
    M.reveal(ctx, second, x - 4, y + 82 + size * 1.02, {
      t, start: 0.42, gap: 0.07, size, family: TECH, weight: 600, color: C.cyan, ls: 2, a: a1, maxW: 760,
    });
  }
  const y2 = y + 82 + (second ? size * 2.02 : size * 1.05);
  E.line(ctx, x + 4, y2, x + 4 + 300 * E.easeOut(p(t, 0.8, 0.9)), y2, { w: 2.5, color: C.cyan, a: 0.42 });
  return y2 + 56;
}

function rowItem(ctx, x, y, w, title, sub, a, on, o = {}) {
  const { size = 26, subSize = 20, col = C.cyan } = o;
  if (a <= 0) return;
  E.rrect(ctx, x, y - 34, w, 68, 8, {
    fill: on ? 'rgba(63,216,242,0.09)' : 'rgba(8,18,30,0.45)',
    stroke: on ? col : '#2A4762', lw: on ? 1.8 : 1,
  });
  E.text(ctx, title, x + 18, y - 2, {
    size, family: TECH, weight: 600, color: on ? C.ink : C.dim, ls: 2, a,
  });
  E.text(ctx, sub, x + 18, y + 24, {
    size: subSize, family: SANS, color: on ? C.mint : C.faint, a: 0.95 * a,
  });
}

/* ============================== 01 · hook ============================== */

function shotHook(ctx, t, s) {
  const u = M.ease.inOutCubic(p(t, 0.3, 17));
  const cam = M.camRig(
    { yaw: 0.52, pitch: 0.26, dist: 14.8, target: [0, -0.80, 0] },
    { yaw: 0.30, pitch: 0.21, dist: 13.2, target: [0, -0.75, 0] },
    u,
  );
  const proj = M.projector(cam, W, H);
  const shift = [0, -26];
  const millAt = { pos: [-5.35, 0, 0.6], rotY: 0.28, scale: 0.60 };
  const latheAt = { pos: [0.2, 0, -0.9], rotY: 0.05, scale: 0.58 };
  const fiveAt = { pos: [5.55, 0, 0.7], rotY: -0.28, scale: 0.62 };

  const mill = millRig(t, { phase: 1.4, cutStart: 0.1 });
  const lathe = latheRig(t, {});
  const five = axisRig('5', t);
  const meshes = [
    M.grid({ size: 18, step: 1.2, y: -2.78, alpha: 0.16 }),
    ...placeAll(mill.meshes, millAt),
    ...placeAll(lathe.meshes, latheAt),
    ...placeAll(five.meshes, fiveAt),
  ];

  ctx.save();
  ctx.translate(shift[0], shift[1]);
  for (const tf of [millAt, latheAt, fiveAt]) {
    M.contactShadow(ctx, proj, { pos: placePoint([0, -2.72, 0.3], tf), r: 3.4 * tf.scale, alpha: 0.5 });
  }
  M.draw3d(ctx, proj, meshes, {
    fog: [22, 46], edgeAlpha: 0.34, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.14)', specular: 0.34, specPow: 24,
  });
  ctx.restore();

  chips(ctx, proj, placePoint(mill.tip, millAt), t, shift, 0.75);
  chips(ctx, proj, placePoint(lathe.tip, latheAt), t, shift, 0.7);
  chips(ctx, proj, placePoint([five.anchor.head[0], five.anchor.head[1] - 0.5, five.anchor.head[2]], fiveAt), t, shift, 0.45);

  M.lightRays(ctx, W, H, { x: W * 0.74, y: -80, count: 6, len: H * 1.25, alpha: 0.03, t, spread: 0.8 });
  M.particles(ctx, W, H, t, { n: 30, seed: 6, alpha: 0.24, rise: 11, color: '#A8ECFF' });

  // one label above each machine, so the four types are named in the picture
  const calls = [
    ['MILLING', 'TOOL ROTATES', mill.anchors.spindle, millAt],
    ['TURNING', 'WORKPIECE ROTATES', lathe.anchors.chuck, latheAt],
    ['5-AXIS', 'TWO ROTARY AXES', five.anchor.work, fiveAt],
  ];
  calls.forEach(([head, sub, pt, tf], i) => {
    const ca = E.easeOut(p(t, 1.5 + i * 0.8, 0.7));
    if (ca <= 0) return;
    const q = proj(placePoint(pt, tf));
    if (!q.vis) return;
    const lx = M.clamp(q.x + shift[0], 340, 1650);
    const ly = 148;
    E.line(ctx, q.x + shift[0], q.y + shift[1], lx, ly + 44, { w: 1.2, color: C.cyan, a: 0.35 * ca });
    E.circle(ctx, q.x + shift[0], q.y + shift[1], 5, { stroke: C.cyan, lw: 2, a: ca });
    E.text(ctx, head, lx, ly, { size: 28, family: TECH, weight: 600, color: C.ink, ls: 3, a: ca, align: 'center' });
    E.tag(ctx, sub, lx, ly + 26, ca, { size: 16, col: C.faint, ls: 3, align: 'center' });
  });

  // title block sits below the machines, so no word lands on a machine part
  const a = E.easeOut(p(t, 0.25, 0.9));
  E.tag(ctx, script.module, 122, 690, a, { size: 24, col: C.mint, ls: 8 });
  E.line(ctx, 122, 716, 122 + 64 * a, 716, { w: 2.4, color: C.cyan, a: 0.7 * a });
  M.reveal(ctx, 'MACHINE TYPES', 118, 780, {
    t, start: 0.45, gap: 0.09, size: 62, family: TECH, weight: 600, color: C.ink, ls: 2, a,
  });
  M.reveal(ctx, 'AND COMPONENTS', 118, 844, {
    t, start: 0.65, gap: 0.09, size: 62, family: TECH, weight: 600, color: C.cyan, ls: 2, a,
  });
  E.text(ctx, 'CNC MACHINING FUNDAMENTALS', 122, 894, {
    size: 24, family: TECH, weight: 600, color: C.dim, ls: 5, a: E.easeOut(p(t, 1.2, 0.8)),
  });
  E.tag(ctx, 'ONE CONTROL PRINCIPLE  ·  DIFFERENT MACHINES', 122, 950, E.easeOut(p(t, 4.2, 0.8)), {
    size: 19, col: C.mint, ls: 4,
  });
}

/* ============================== 02 · milling ============================== */

function shotMill(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.84, pitch: 0.30, dist: 13.4, target: [0, -1.05, 0.1] },
    { yaw: 0.52, pitch: 0.22, dist: 11.6, target: [0, -1.0, 0.1] },
    M.clamp(t / 34),
  );
  const st = millRig(t, { phase: 2.2, cutStart: 0.3, passDur: 2.6 });
  const shift = [470, -30];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.9, 0.15], r: 4.2, alpha: 0.45 });
  M.draw3d(ctx, proj, [M.grid({ size: 11, step: 0.9, y: -3.0, alpha: 0.10 }), ...st.meshes], {
    fog: [10, 24], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.95);

  M.particles(ctx, W, H, t, { n: 20, seed: 8, alpha: 0.2, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 62 });

  E.tag(ctx, 'THE TOOL ROTATES  ·  THE PART IS CLAMPED', 120, 396, E.easeOut(p(t, 0.7, 0.7)), {
    size: 21, col: C.mint, ls: 4,
  });

  const rows = [
    ['FACE MILLING', 'A flat, square top surface.'],
    ['SLOT MILLING', 'A straight channel, cut in one path.'],
    ['CONTOUR MILLING', 'A curved outline, followed pass by pass.'],
  ];
  const act = B.findLastIndex(b => b <= t);
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[3 + i] ?? 16 + i * 5), 0.6));
    if (a <= 0) return;
    rowItem(ctx, 116, 486 + i * 94, 660, h, sub, a, i === Math.max(0, act - 2));
  });

  // live spindle reading, in the empty top-right corner
  const ra = E.easeOut(p(t, 1.6, 0.8));
  if (ra > 0) {
    const cells = [['SPINDLE', '12 000 rpm'], ['FEED', '850 mm/min'], ['AXES', 'X · Y · Z']];
    cells.forEach(([k, v], i) => {
      const y = 176 + i * 58;
      E.tag(ctx, k, 1802, y, ra, { size: 16, col: C.faint, ls: 3, align: 'right' });
      E.text(ctx, v, 1802, y + 28, {
        size: 24, family: TECH, weight: 600, color: i === 0 ? C.cyan : C.ink, a: ra, align: 'right',
      });
    });
    E.line(ctx, 1520, 158, 1520, 316, { w: 1.2, color: '#2A4762', a: 0.5 * ra });
  }

  axisLegend(ctx, 150, 820, E.easeOut(p(t, 2.4, 0.8)));

  E.tag(ctx, 'MILLING  ·  THE MOST COMMON CNC MACHINE', 120, 940, E.easeOut(p(t, 2.0, 0.8)), {
    size: 22, col: C.faint, ls: 4,
  });
}

/* ============================== 03 · lathe ============================== */

function shotLathe(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.30, pitch: 0.28, dist: 12.4, target: [0.2, -0.95, 0.1] },
    { yaw: 0.13, pitch: 0.23, dist: 11.0, target: [0.2, -0.9, 0.1] },
    M.clamp(t / 34),
  );
  const st = latheRig(t, {});
  const shift = [380, 10];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.9, 0.2], r: 4.4, alpha: 0.45 });
  M.draw3d(ctx, proj, [M.grid({ size: 11, step: 0.9, y: -2.9, alpha: 0.10 }), ...st.meshes], {
    fog: [10, 25], edgeAlpha: 0.32, stroke: '#CFE6FF', lw: 1.35,
    glow: 'rgba(63,216,242,0.16)', specular: 0.34, specPow: 24,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 1.0);
  M.particles(ctx, W, H, t, { n: 20, seed: 10, alpha: 0.2, rise: 9, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 62 });

  E.tag(ctx, 'THE WORKPIECE ROTATES  ·  THE TOOL FEEDS', 120, 396, E.easeOut(p(t, 0.7, 0.7)), {
    size: 21, col: C.mint, ls: 4,
  });

  const rows = [
    ['FACING', 'Square the end of the bar.'],
    ['STRAIGHT TURNING', 'Reduce the diameter along the axis.'],
    ['TAPER TURNING', 'Cut a cone at a set angle.'],
    ['THREADING', 'Cut a screw thread in one pass.'],
  ];
  const act = B.findLastIndex(b => b <= t);
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[3 + i] ?? 16 + i * 4.5), 0.6));
    if (a <= 0) return;
    rowItem(ctx, 116, 470 + i * 82, 660, h, sub, a, i === Math.max(0, act - 2), { size: 24 });
  });

  const ca = E.easeOut(p(t, (B[2] ?? 11), 0.8));
  if (ca > 0) {
    chip(ctx, 'MILLING · TOOL TURNS', 118, 872, ca, { col: C.cyan });
    chip(ctx, 'TURNING · PART TURNS', 452, 872, ca, { col: C.mint });
  }

  E.tag(ctx, 'CYLINDRICAL PARTS  ·  FAST FROM BAR STOCK', 120, 946, E.easeOut(p(t, 2.0, 0.8)), {
    size: 21, col: C.faint, ls: 4,
  });
}

/* ============================== 04 · drilling ============================== */

function sectionInset(ctx, x, y, w, h, a, depth, t) {
  if (a <= 0) return;
  E.rrect(ctx, x, y, w, h, 10, { fill: 'rgba(7,17,28,0.92)', stroke: '#2C4C6C', lw: 1.3, a });
  E.tag(ctx, 'SECTION VIEW', x + 18, y + 30, a, { size: 17, col: C.faint, ls: 4 });
  const bx = x + 40, by = y + 74, bw = w - 80, bh = h - 118;
  // block
  E.rrect(ctx, bx, by, bw, bh, 4, { fill: 'rgba(44,88,120,0.5)', stroke: '#5D8CA9', lw: 1.6, a });
  // hole through the block, growing with the drill
  const hw = 22;
  const cx2 = bx + bw * 0.5;
  const dh = bh * (0.25 + 0.75 * M.clamp(depth));
  ctx.save();
  ctx.globalAlpha = a * 0.95;
  ctx.fillStyle = '#061019';
  ctx.beginPath();
  ctx.moveTo(cx2 - hw, by + 2);
  ctx.lineTo(cx2 + hw, by + 2);
  ctx.lineTo(cx2 + hw, by + bh - 4);
  ctx.lineTo(cx2 - hw, by + bh - 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // drill tip in the hole
  const dy = by + 2 + dh;
  E.line(ctx, cx2 - hw, by + 2, cx2, dy, { w: 1.6, color: '#C9D8E6', a: a * 0.9 });
  E.line(ctx, cx2 + hw, by + 2, cx2, dy, { w: 1.6, color: '#C9D8E6', a: a * 0.9 });
  E.line(ctx, cx2, dy - 16, cx2, dy + 18, { w: 1.6, color: C.cyan, a: a * 0.8 });
  E.tag(ctx, 'DRILL', x + w - 22, y + h - 18, a * 0.8, { size: 16, col: C.faint, ls: 3, align: 'right' });
  void t;
}

function shotDrill(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.58, pitch: 0.26, dist: 12.0, target: [0, -1.1, 0] },
    { yaw: 0.38, pitch: 0.19, dist: 10.0, target: [0, -1.05, 0] },
    M.clamp(t / 30),
  );
  const st = drillRig(t, {});
  const shift = [510, 30];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.9, 0.1], r: 3.6, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 9, step: 0.85, y: -2.9, alpha: 0.10 }), ...st.meshes], {
    fog: [10, 24], edgeAlpha: 0.32, stroke: '#CFE6FF', lw: 1.35,
    glow: 'rgba(63,216,242,0.14)', specular: 0.34, specPow: 24,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, st.depth > 0.2 ? 0.85 : 0);
  M.particles(ctx, W, H, t, { n: 18, seed: 12, alpha: 0.18, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 62 });

  const rows = [
    ['PROGRAMMED POSITION', 'The table puts each hole on its coordinate.'],
    ['ROTATING DRILL', 'The bit turns and feeds down along Z.'],
    ['HOLE PATTERN', 'One program, hole after hole.'],
  ];
  const act = B.findLastIndex(b => b <= t);
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1 + i] ?? 6 + i * 5), 0.6));
    if (a <= 0) return;
    rowItem(ctx, 116, 468 + i * 92, 660, h, sub, a, i === Math.max(0, act - 1), { size: 24 });
  });

  sectionInset(ctx, 116, 740, 480, 250, E.easeOut(p(t, (B[3] ?? 16), 0.8)), st.depth, t);

  E.tag(ctx, 'FIXTURE PLATES  ·  ENGINE COMPONENTS', 640, 812, E.easeOut(p(t, (B[5] ?? 27), 0.8)), {
    size: 19, col: C.faint, ls: 4,
  });

  E.tag(ctx, '4 HOLES  ·  ONE PROGRAM', 1180, 946, E.easeOut(p(t, 2.2, 0.8)), {
    size: 21, col: C.mint, ls: 4,
  });
}

/* ============================== 05 · machining centres ============================== */

function shotCenters(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.66, pitch: 0.26, dist: 14.4, target: [0, -0.8, 0] },
    { yaw: 0.44, pitch: 0.20, dist: 12.6, target: [0, -0.7, 0] },
    M.clamp(t / 32),
  );
  const st = centerRig(t, {});
  const shift = [520, 20];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.2], r: 4.6, alpha: 0.45 });
  M.draw3d(ctx, proj, [M.grid({ size: 12, step: 0.95, y: -3.0, alpha: 0.09 }), ...st.meshes], {
    fog: [14, 34], ambient: 0.32, edgeAlpha: 0.34, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.9);

  // tool-change indicator: the last part of every cycle is a change
  const changing = t % 9 > 6.4;
  M.particles(ctx, W, H, t, { n: 18, seed: 14, alpha: 0.18, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 60 });

  const rows = [
    ['TOOL MAGAZINE', 'Up to 24 tools, ready to change.'],
    ['AUTOMATIC TOOL CHANGE', 'Spindle to magazine in seconds.'],
    ['MILL · DRILL · BORE · TAP', 'Four operations, one machine.'],
    ['ONE SETUP', 'Fewer handling steps, fewer errors.'],
  ];
  const act = B.findLastIndex(b => b <= t);
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1 + i] ?? 6 + i * 4.6), 0.6));
    if (a <= 0) return;
    rowItem(ctx, 116, 462 + i * 82, 670, h, sub, a, i === Math.max(0, act - 1), { size: 23 });
  });

  // ATC readout
  const ra = E.easeOut(p(t, 2.0, 0.8));
  if (ra > 0) {
    E.rrect(ctx, 116, 812, 470, 120, 10, { fill: 'rgba(8,20,32,0.9)', stroke: '#2A4762', lw: 1.2, a: ra });
    E.tag(ctx, 'AUTOMATIC TOOL CHANGER', 138, 846, ra, { size: 17, col: C.faint, ls: 4 });
    const tool = `T${String(((Math.floor(t / 9) % 12) + 1)).padStart(2, '0')} > T${String(((Math.floor(t / 9) + 1) % 12) + 1).padStart(2, '0')}`;
    E.text(ctx, changing ? 'CHANGING' : 'READY', 138, 892, {
      size: 30, family: TECH, weight: 600, color: changing ? C.amber : C.mint, a: ra, ls: 2,
    });
    E.text(ctx, tool, 420, 892, { size: 26, family: TECH, weight: 600, color: C.dim, a: ra, align: 'right', ls: 2 });
    E.line(ctx, 138, 912, 138 + 400 * E.easeOut(p(t, 2.4, 1.0)), 912, { w: 2, color: changing ? C.amber : C.cyan, a: 0.5 * ra });
  }

  E.tag(ctx, 'ONE MACHINE  ·  MANY OPERATIONS', 1180, 946, E.easeOut(p(t, 2.2, 0.8)), {
    size: 21, col: C.mint, ls: 4,
  });
}

/* ============================== 06 · axes ============================== */

const AXIS_CARDS = [
  ['3 AXIS', 'X · Y · Z', 'Three straight lines. The top face and one setup.'],
  ['4 AXIS', '+ A ROTARY', 'The part turns about X. More sides, one setup.'],
  ['5 AXIS', '+ A AND C', 'Tilt and rotate. Almost any direction in one setup.'],
];

function shotAxes(ctx, t, s) {
  const B = s.beats;
  const u = M.ease.inOutCubic(M.clamp(t / 40));
  const cam = M.camRig(
    { yaw: 0.34, pitch: 0.30, dist: 16.8, target: [0, -0.45, 0] },
    { yaw: 0.20, pitch: 0.26, dist: 15.4, target: [0, -0.4, 0] },
    u,
  );
  const proj = M.projector(cam, W, H);
  const shift = [-46, 20];
  const at = k => ({ pos: [k === 0 ? -4.6 : k === 1 ? 0 : 4.6, 0, 0], rotY: 0, scale: 0.63 });
  const rigs = [axisRig('3', t), axisRig('4', t), axisRig('5', t)];
  const meshes = [M.grid({ size: 15, step: 1.1, y: -2.72, alpha: 0.09 })];
  rigs.forEach((r, i) => meshes.push(...placeAll(r.meshes, at(i))));

  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.draw3d(ctx, proj, meshes, {
    fog: [14, 34], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.25,
    glow: 'rgba(63,216,242,0.14)', specular: 0.32, specPow: 22,
  });
  ctx.restore();
  rigs.forEach((r, i) => chips(ctx, proj, placePoint([r.anchor.head[0], r.anchor.head[1] - 0.55, r.anchor.head[2]], at(i)), t, shift, 0.4));

  M.particles(ctx, W, H, t, { n: 20, seed: 16, alpha: 0.18, rise: 9, color: '#9FE9FF' });

  E.tag(ctx, s.part, 116, 112, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, '3 · 4 · 5 AXIS', 112, 214, {
    t, start: 0.3, gap: 0.08, size: 74, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 0.2, 0.6)),
  });
  E.text(ctx, 'HOW MANY DIRECTIONS CAN THE TOOL REACH?', 116, 258, {
    size: 24, family: TECH, weight: 600, color: C.faint, ls: 4, a: E.easeOut(p(t, 0.9, 0.8)),
  });

  // one axis triad per machine, in the picture
  rigs.forEach((r, i) => {
    const a = E.easeOut(p(t, 1.4 + i * 0.35, 0.8));
    const tf = at(i);
    const org = placePoint([r.axes[0] + 1.30, -1.85, r.axes[2] + 0.45], tf);
    axisTriad(ctx, proj, org, a, { len: 1.15, shift });
  });
  // rotary arrows for the 4- and 5-axis machines
  rotArc(ctx, proj, placePoint([rigs[1].axes[0] - 0.2, -0.72, 0.15], at(1)), 0.95, 'A',
    E.easeOut(p(t, (B[3] ?? 16), 0.9)), C.amber, shift);
  rotArc(ctx, proj, placePoint([0, -0.10, 0.15], at(2)), 1.25, 'C',
    E.easeOut(p(t, (B[5] ?? 27), 0.9)), C.amber, shift);

  const act = B.findLastIndex(b => b <= t);
  const cardOn = act >= 8 ? 2 : act >= 5 ? 2 : act >= 3 ? 1 : act >= 1 ? 0 : -1;
  AXIS_CARDS.forEach(([title, sub, line], i) => {
    const a = E.easeOut(p(t, 1.0 + i * 0.3, 0.6));
    if (a <= 0) return;
    const x = 108 + i * 576, y = 838, w = 552, h = 136;
    const on = i === cardOn;
    E.rrect(ctx, x, y, w, h, 10, {
      fill: on ? 'rgba(63,216,242,0.10)' : 'rgba(8,18,30,0.8)',
      stroke: on ? C.cyan : '#2A4762', lw: on ? 2 : 1.2, a,
    });
    E.text(ctx, title, x + 24, y + 44, {
      size: 34, family: TECH, weight: 600, color: on ? C.cyan : C.ink, ls: 2, a,
    });
    E.text(ctx, sub, x + 24, y + 74, { size: 20, family: TECH, weight: 600, color: C.mint, ls: 4, a });
    para(ctx, line, x + 24, y + 104, { size: 21, maxW: w - 48, a: 0.92 * a, lh: 1.25 });
  });
}

/* ============================== 07 · components ============================== */

const COMPONENTS = [
  ['MACHINE BED & FRAME', 'Rigidity and support'],
  ['SPINDLE', 'Turns the tool or the work'],
  ['BALL SCREW', 'Rotation into linear movement'],
  ['TURRET', 'Indexes the lathe tools'],
  ['AUTOMATIC TOOL CHANGER', 'Moves tools to the spindle'],
  ['CONTROL PANEL', 'Operator interface'],
  ['CNC CONTROLLER', 'Reads the program, drives the axes'],
  ['FEEDBACK SCALE', 'Measures the real position'],
];

function shotParts(ctx, t, s) {
  const B = s.beats;
  const explode = 0.62 * M.ease.inOutCubic(p(t, 2.8, 2.8));
  const cam = M.camRig(
    { yaw: 0.58, pitch: 0.24, dist: 16.6, target: [0.3, -0.7, 0] },
    { yaw: 0.44, pitch: 0.21, dist: 15.6, target: [0.3, -0.6, 0] },
    M.clamp(t / 36),
  );
  const st = centerRig(t, { explode });
  const shift = [500, 30];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -3.0, 0.2], r: 5.0, alpha: 0.42 });
  M.draw3d(ctx, proj, st.meshes, {
    fog: [14, 34], ambient: 0.32, edgeAlpha: 0.34, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.34, specPow: 24,
  });
  ctx.restore();
  M.particles(ctx, W, H, t, { n: 18, seed: 18, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 58 });

  const idx = B.findLastIndex(b => b <= t);
  const map = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 7, 7];
  const active = map[Math.max(0, idx)] ?? -1;

  COMPONENTS.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, 0.4 + i * 0.26, 0.5));
    if (a <= 0) return;
    rowItem(ctx, 116, 384 + i * 68, 700, h, sub, a, i === active, { size: 22, subSize: 18 });
  });

  // callout to the highlighted component, so the words point at real metal
  const key = ['bed', 'spindle', 'spindle', 'bed', 'magazine', 'magazine', 'panel', 'cabinet', 'cabinet', 'spindle', 'spindle'][Math.max(0, idx)];
  const ca = E.easeOut(p(t, 0.8, 0.7));
  if (ca > 0 && st.anchors[key] && active >= 0) {
    const q = proj(st.anchors[key]);
    if (q.vis) {
      const lx = Math.min(1500, Math.max(860, q.x + shift[0] + 110));
      const ly = Math.max(176, q.y + shift[1] - 40);
      E.line(ctx, q.x + shift[0], q.y + shift[1], lx - 16, ly - 6, { w: 1.2, color: C.cyan, a: 0.45 * ca });
      E.circle(ctx, q.x + shift[0], q.y + shift[1], 5, { stroke: C.cyan, lw: 2, a: ca });
      E.tag(ctx, COMPONENTS[Math.max(0, active)][0], lx, ly, ca, { size: 19, col: C.cyan, ls: 3 });
    }
  }

  E.tag(ctx, explode > 0.20 ? 'EXPLODED VIEW  ·  MAIN COMPONENTS' : 'COMPLETE MACHINE', 116, 946,
    E.easeOut(p(t, 0.6, 0.8)), { size: 21, col: C.mint, ls: 4 });
}

/* ============================== 08 · together ============================== */

const TOGETHER = [
  ['CNC CONTROLLER', 'Reads and interprets the program'],
  ['SPINDLE', 'Rotates the cutting tool'],
  ['AXES', 'Position the tool and the part'],
  ['TOOL CHANGER', 'Selects the next tool'],
  ['MACHINE BED', 'Holds the whole operation rigid'],
];

function shotTogether(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.70, pitch: 0.24, dist: 13.4, target: [0, -0.6, 0] },
    { yaw: 0.48, pitch: 0.20, dist: 12.0, target: [0, -0.5, 0] },
    M.clamp(t / 26),
  );
  const st = centerRig(t, {});
  const shift = [490, 10];
  const proj = M.projector(cam, W, H);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.2], r: 4.6, alpha: 0.45 });
  M.draw3d(ctx, proj, st.meshes, {
    fog: [14, 34], ambient: 0.32, edgeAlpha: 0.34, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.20)', specular: 0.38, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 1.0);
  M.particles(ctx, W, H, t, { n: 20, seed: 20, alpha: 0.18, rise: 9, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 62 });

  const idx = Math.max(0, B.findLastIndex(b => b <= t));
  const map = [0, 1, 3, 4, 4];
  const active = map[Math.min(map.length - 1, idx)];
  TOGETHER.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, 0.55 + i * 0.3, 0.5));
    if (a <= 0) return;
    rowItem(ctx, 116, 452 + i * 80, 640, h, sub, a, i === active, { size: 24, subSize: 19 });
  });

  // the run of the machine, chained under the rows
  const chain = ['PROGRAM', 'MOTION', 'CUT', 'PART'];
  const y0 = 862;
  const xa = 150, xb = 700;
  E.line(ctx, xa, y0, xb, y0, { w: 2, color: '#33587A', a: 0.8 * E.easeOut(p(t, 0.8, 0.9)) });
  chain.forEach((c, i) => {
    const x = M.lerp(xa, xb, i / (chain.length - 1));
    const a = E.easeOut(p(t, 0.9 + i * 0.35, 0.5));
    E.circle(ctx, x, y0, 6, { fill: i === 3 ? C.mint : C.cyan, a });
    E.text(ctx, c, x, y0 + 32, { size: 20, family: TECH, weight: 600, color: C.dim, a, align: 'center', ls: 3 });
  });

  E.tag(ctx, 'COORDINATED MOTION  ·  FINISHED COMPONENT', 116, 946, E.easeOut(p(t, 2.2, 0.8)), {
    size: 21, col: C.mint, ls: 4,
  });
}

/* ============================== 09 · outro ============================== */

function shotOutro(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.72, pitch: 0.24, dist: 12.2, target: [0, -0.5, 0] },
    { yaw: 0.44, pitch: 0.18, dist: 10.4, target: [0, -0.35, 0] },
    M.clamp(t / 22),
  );
  const proj = M.projector(cam, W, H);
  const shift = [470, 150];
  const st = centerRig(t, {});
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.2], r: 4.6, alpha: 0.4 });
  M.draw3d(ctx, proj, st.meshes, {
    fog: [14, 34], ambient: 0.32, edgeAlpha: 0.36, stroke: '#D7EBFF', lw: 1.4,
    glow: 'rgba(63,216,242,0.18)', specular: 0.36, specPow: 26,
  });
  ctx.restore();
  M.lightRays(ctx, W, H, { x: W * 0.70, y: H * 0.36, count: 5, len: H * 1.0, alpha: 0.022, spread: 1.2, t });
  M.particles(ctx, W, H, t, { n: 28, seed: 30, alpha: 0.24, rise: 14, color: '#A8ECFF' });

  const a1 = E.easeOut(p(t, 0.2, 0.8));
  E.tag(ctx, 'MR. IDRISS  ·  ENGINEERING', 120, 236, a1, { size: 24, col: C.mint, ls: 7 });
  E.line(ctx, 120, 264, 120 + 70 * a1, 264, { w: 2.5, color: C.cyan, a: 0.65 });

  M.reveal(ctx, 'THANKS FOR', 116, 392, {
    t, start: 0.35, gap: 0.09, size: 86, family: TECH, weight: 600, color: C.ink, ls: 2, a: a1,
  });
  M.reveal(ctx, 'WATCHING!', 116, 488, {
    t, start: 0.5, gap: 0.09, size: 86, family: TECH, weight: 600, color: C.cyan, ls: 2, a: a1,
  });
  E.line(ctx, 120, 534, 120 + 420 * E.easeOut(p(t, 0.9, 0.9)), 534, { w: 2.4, color: C.cyan, a: 0.4 });

  const sub = E.easeOut(p(t, (B[2] ?? 6), 0.9));
  para(ctx, 'Subscribe to Mr. Idriss for more engineering lessons.', 120, 600, {
    size: 29, maxW: 690, color: C.dim, a: sub, lh: 1.4,
  });

  const na = E.easeOut(p(t, (B[3] ?? 12), 0.8));
  if (na > 0) {
    E.rrect(ctx, 116, 676, 790, 220, 12, { fill: 'rgba(9,22,36,0.85)', stroke: '#2A5C7C', lw: 1.4, a: na });
    E.text(ctx, 'NEXT LESSON', 146, 726, { size: 22, family: TECH, weight: 600, color: C.mint, ls: 6, a: na });
    para(ctx, 'CNC Axes, Coordinates and Machine Setup', 146, 786, {
      size: 40, family: TECH, weight: 600, color: C.ink, maxW: 730, a: na, lh: 1.18,
    });
    E.line(ctx, 146, 866, 146 + 250 * na, 866, { w: 2, color: C.cyan, a: 0.4 });
  }
}

/* ============================== cut list / compositor ============================== */

const SHOT = {
  hook: shotHook, mill: shotMill, lathe: shotLathe, drill: shotDrill,
  centers: shotCenters, axes: shotAxes, parts: shotParts, together: shotTogether,
  outro: shotOutro,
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
    paint(ctx, sceneAt(t), t);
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
  const out = process.env.OUT || 'videos/cnc2_silent.mp4';
  fs.mkdirSync(out.replace(/[^/]+$/, '') || '.', { recursive: true });
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'format=yuv420p',
    '-c:v', 'libx264', '-preset', process.env.PRESET || 'ultrafast', '-crf', process.env.CRF || '21',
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
