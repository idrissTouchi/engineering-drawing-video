/**
 * LESSON 03 — CNC Axes, Coordinates and Machine Setup.
 *
 * Same pipeline, palette, type, chrome and score as Lessons 01 and 02. The
 * picture is locked to the narration: every section starts on its first spoken
 * line (from cnc3vo/timing.json) and the reveals hang off those line starts, so
 * a re-render after a script edit stays in sync.
 *
 * One convention runs through the whole film, and every number on screen comes
 * out of it:
 *
 *   world X  -> machine X (left to right)
 *   world Z  -> machine Y (front to back, away from the operator)
 *   world Y  -> machine Z (down is negative, as on a real control)
 *   machine zero is the reference corner: back, left, top of the Z travel
 *
 * So a readout is never typed in by hand and can never contradict the arrows.
 *
 *   node cnc3.mjs                             -> videos/cnc3_silent.mp4
 *   MODE=dump TIMES=4,70,240 DUMP=frames node cnc3.mjs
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

const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc3_script.json', 'utf8'));
const timing = JSON.parse(fs.readFileSync(process.env.TIMING || 'cnc3vo/timing.json', 'utf8'));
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
    scenes.push({ ...sec, lines, start, beats: lines.map(l => Math.max(0, l.start - start)) });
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
  jaw: '#2A536F',
};

/* ============================== machine coordinates ==============================
 * One mapping for the whole lesson. REF is machine zero: the reference corner
 * at the back, left and top of the Z travel. 1 world unit = 100 mm.
 */

const MM = 100;
const REF = [-2.6, 0.40, -1.6];
const mcs = (x, y, z) => [(x - REF[0]) * MM, (z - REF[2]) * MM, (y - REF[1]) * MM];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const fmt = v => (v < 0 ? '-' : '') + Math.abs(v).toFixed(3);
const num = v => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(0);

// the block on the table, and the datum the programmer picks on it
const WORK = { x0: -1.5, x1: 1.5, z0: -0.65, z1: 1.35, top: -0.62, bottom: -1.60 };
const DATUM = [WORK.x0, WORK.top, WORK.z0];
const OFF54 = mcs(DATUM[0], DATUM[1], DATUM[2]);      // 110 / 95 / -102
const wcsOf = (x, y, z) => {
  const m = mcs(x, y, z);
  return [m[0] - OFF54[0], m[1] - OFF54[1], m[2] - OFF54[2]];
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

/** Rounded rectangle outline, as points for extrude(). */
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

function holderAt(pos, spin, scale = 1) {
  const h = M.lathe([
    [0, -0.30], [0.26, -0.27], [0.34, -0.12], [0.38, 0.10],
    [0.38, 0.30], [0.30, 0.44], [0.30, 0.53], [0, 0.53],
  ], { seg: 16, color: MAT.holder });
  h.model = M.model({ pos, rot: [0, spin, 0], scale });
  return h;
}

function cutterAt(pos, spin, scale = 1) {
  const c = M.lathe([
    [0, 0], [0.16, 0.03], [0.30, 0.14], [0.32, 0.30], [0.27, 0.42], [0, 0.42],
  ], { seg: 18, color: MAT.tool });
  c.model = M.model({ pos, rot: [0, spin, 0], scale });
  return c;
}

/* ============================== FX ============================== */

function chips(ctx, proj, pt, t, shift = [0, 0], strength = 1) {
  if (strength <= 0) return;
  const q = proj(pt);
  if (!q.vis) return;
  const x = q.x + shift[0], y = q.y + shift[1];
  const s = M.clamp(q.s / 95, 0.5, 2.0);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i++) {
    const cyc = (t * 1.9 + i * 0.43) % 1;
    const a = M.noise2(i * 2.3, 0.4, 5) * Math.PI;
    const v = (30 + 60 * (M.noise2(i, 1.7, 7) * 0.5 + 0.5)) * s;
    const px = x + Math.cos(a) * v * cyc * 2.6 + 8 * cyc * s;
    const py = y - Math.sin(a) * v * cyc * 2.2 + 46 * cyc * cyc * s;
    ctx.globalAlpha = M.clamp((1 - cyc) * 0.6 * strength);
    ctx.fillStyle = i % 3 ? '#BFEFFF' : '#FFD08A';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.8, (1.4 + 1.8 * (1 - cyc)) * s * 0.7), 0, TAU);
    ctx.fill();
  }
  const R = 26 * s;
  const g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, `rgba(255,246,220,${0.30 * strength})`);
  g.addColorStop(0.4, `rgba(150,235,255,${0.12 * strength})`);
  g.addColorStop(1, 'rgba(63,216,242,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Polyline through world points, fading toward the tail. */
function trail(ctx, proj, pts, { col = C.cyan, a = 1, w = 3.4, shift = [0, 0] } = {}) {
  if (a <= 0 || pts.length < 2) return;
  for (let i = 1; i < pts.length; i++) {
    const q0 = proj(pts[i - 1]), q1 = proj(pts[i]);
    if (!q0.vis || !q1.vis) continue;
    const f = i / (pts.length - 1);
    E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1],
      { w: w * (0.35 + 0.65 * f), color: col, a: a * (0.10 + 0.75 * f) });
  }
  const q = proj(pts[pts.length - 1]);
  if (q.vis) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.18 * a;
    ctx.beginPath();
    ctx.arc(q.x + shift[0], q.y + shift[1], 10, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * X / Y / Z arrows on the machine: X right, Y away from the operator, Z up.
 * With `both`, the negative half of every axis is drawn dashed, so + and - are
 * visible at the same time and with the same colour.
 */
function axisTriad(ctx, proj, origin, a, o = {}) {
  const { len = 1.15, shift = [0, 0], both = false, active = -1, labels = true, lw = 2.6, negLen = 0.55 } = o;
  if (a <= 0.01) return;
  const o0 = proj(origin);
  if (!o0.vis) return;
  const dirs = [[1, 0, 0], [0, 0, 1], [0, 1, 0]];
  const cols = [C.cyan, C.mint, C.amber];
  const names = ['X', 'Y', 'Z'];
  dirs.forEach((d, i) => {
    for (const sgn of both ? [1, -1] : [1]) {
      const L = len * (sgn < 0 ? negLen : 1);
      const end = [origin[0] + d[0] * L * sgn, origin[1] + d[1] * L * sgn, origin[2] + d[2] * L * sgn];
      const q = proj(end);
      if (!q.vis) continue;
      const x0 = o0.x + shift[0], y0 = o0.y + shift[1], x1 = q.x + shift[0], y1 = q.y + shift[1];
      const on = active < 0 || active === i;
      ctx.save();
      if (sgn < 0) ctx.setLineDash([7, 7]);
      E.line(ctx, x0, y0, x1, y1, { w: on ? lw : lw * 0.7, color: cols[i], a: (on ? 0.95 : 0.42) * a, cap: 'round' });
      ctx.restore();
      E.arrow(ctx, x1, y1, Math.atan2(y1 - y0, x1 - x0), on ? 11 : 8, cols[i], (on ? 0.95 : 0.42) * a);
      if (labels) {
        const lab = names[i] + (sgn < 0 ? '-' : both ? '+' : '');
        const lx = x1 + (x1 - x0) * 0.30, ly = y1 + (y1 - y0) * 0.30 + 7;
        const lw = E.measure(ctx, lab, 21, 600, TECH, 0) + 12;
        E.rrect(ctx, lx - lw / 2, ly - 17, lw, 24, 4, {
          fill: 'rgba(5,13,23,0.72)', stroke: null, a: (on ? 0.95 : 0.5) * a,
        });
        E.text(ctx, lab, lx, ly, {
          size: 21, family: TECH, weight: 600, color: cols[i], a: (on ? 1 : 0.55) * a, align: 'center',
        });
      }
    }
  });
}

/** Target marker with an optional label chip. */
function marker(ctx, proj, pt, { a = 1, col = C.cyan, label = '', sub = '', shift = [0, 0], dx = 26, dy = -34 } = {}) {
  if (a <= 0.01) return;
  const q = proj(pt);
  if (!q.vis) return;
  const x = q.x + shift[0], y = q.y + shift[1];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  E.circle(ctx, x, y, 13 * a, { stroke: col, lw: 1.6, a: 0.55 * a });
  E.circle(ctx, x, y, 5.5, { fill: col, a: 0.95 * a });
  ctx.restore();
  E.line(ctx, x - 18, y, x + 18, y, { w: 1.2, color: col, a: 0.5 * a });
  E.line(ctx, x, y - 18, x, y + 18, { w: 1.2, color: col, a: 0.5 * a });
  if (label) {
    const lx = M.clamp(x + dx, 120, 1560);
    const ly = M.clamp(y + dy, 236, 900);
    E.line(ctx, x, y, lx - 6, ly + 7, { w: 1.2, color: col, a: 0.45 * a });
    E.tag(ctx, label, lx, ly, a, { size: 19, col, ls: 3 });
    if (sub) E.tag(ctx, sub, lx, ly + 24, a * 0.9, { size: 15, col: C.faint, ls: 3 });
  }
}

/** 3D dashed measure line with a value at its middle. */
function dim3d(ctx, proj, A, Bv, { a = 1, col = C.dim, label = '', shift = [0, 0], off = [0, -22] } = {}) {
  if (a <= 0.01) return;
  const q0 = proj(A), q1 = proj(Bv);
  if (!q0.vis || !q1.vis) return;
  ctx.save();
  ctx.setLineDash([8, 7]);
  E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1], { w: 1.5, color: col, a: 0.75 * a });
  ctx.restore();
  if (label) {
    const mx = (q0.x + q1.x) / 2 + shift[0] + off[0];
    const my = (q0.y + q1.y) / 2 + shift[1] + off[1];
    const w = E.measure(ctx, label, 17, 600, TECH, 2) + 18;
    E.rrect(ctx, mx - w / 2, my - 15, w, 26, 5, { fill: 'rgba(6,14,24,0.86)', stroke: '#2A4762', lw: 1, a });
    E.text(ctx, label, mx, my + 6, { size: 17, family: TECH, weight: 600, color: C.dim, a, align: 'center', ls: 2 });
  }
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
  const { size = 30, weight = 400, family = SANS, color = C.dim, ls = 0, maxW = 640, lh = 1.36, a = 1, align = 'left' } = o;
  const lines = wrap(ctx, str, size, weight, family, ls, maxW);
  lines.forEach((ln, i) => {
    E.text(ctx, ln, x, y + i * size * lh, { size, weight, family, color, a, align, ls });
  });
  return lines.length * size * lh;
}

function scrim(ctx, x, y, w, h, a = 1) {
  if (a <= 0.01) return;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, `rgba(4,9,16,${0.86 * a})`);
  g.addColorStop(0.55, `rgba(4,9,16,${0.62 * a})`);
  g.addColorStop(1, 'rgba(4,9,16,0)');
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function sectionHead(ctx, s, t, o = {}) {
  const { x = 116, y = 118, size = 62 } = o;
  E.tag(ctx, s.part, x, y, 0.9, { size: 24, col: C.mint, ls: 8 });
  const a1 = E.easeOut(p(t, 0.2, 0.6));
  const parts = s.title.split(' · ');
  parts.forEach((line, i) => {
    M.reveal(ctx, line, x - 4, y + 82 + i * size * 1.03, {
      t, start: 0.3 + i * 0.12, gap: 0.07, size, family: TECH, weight: 600,
      color: i === 0 ? C.ink : C.cyan, ls: 2, a: a1,
    });
  });
  const y2 = y + 82 + (parts.length - 1) * size * 1.03 + size * 0.42;
  E.line(ctx, x + 4, y2, x + 4 + 300 * E.easeOut(p(t, 0.8, 0.9)), y2, { w: 2.5, color: C.cyan, a: 0.42 });
  return y2 + 34;
}

function rowItem(ctx, x, y, w, title, sub, a, on, o = {}) {
  const { size = 25, subSize = 19, col = C.cyan } = o;
  if (a <= 0) return;
  E.rrect(ctx, x, y - 33, w, 66, 8, {
    fill: on ? 'rgba(63,216,242,0.09)' : 'rgba(8,18,30,0.45)',
    stroke: on ? col : '#2A4762', lw: on ? 1.8 : 1, a,
  });
  E.text(ctx, title, x + 18, y - 1, { size, family: TECH, weight: 600, color: on ? C.ink : C.dim, ls: 2, a });
  E.text(ctx, sub, x + 18, y + 23, { size: subSize, family: SANS, color: on ? C.mint : C.faint, a: 0.95 * a });
}

/** Horizontal controller readout: XYZ values, right-aligned so digits do not dance. */
function coordBar(ctx, x, y, w, a, o = {}) {
  const {
    title = 'MACHINE COORDINATES  ·  MCS', vals = [0, 0, 0],
    active = -1, names = ['X', 'Y', 'Z'], accent = C.cyan,
  } = o;
  if (a <= 0.01) return;
  E.rrect(ctx, x, y, w, 104, 9, { fill: 'rgba(6,15,26,0.9)', stroke: '#2B4C6C', lw: 1.3, a });
  E.tag(ctx, title, x + 22, y + 30, a, { size: 16, col: C.faint, ls: 4 });
  const gw = (w - 40) / 3;
  const cols = [C.cyan, C.mint, C.amber];
  vals.forEach((v, i) => {
    const gx = x + 22 + i * gw;
    const on = active < 0 || active === i;
    E.text(ctx, names[i], gx, y + 76, {
      size: 22, family: TECH, weight: 600, color: on ? cols[i] : C.faint, a, ls: 2,
    });
    E.text(ctx, fmt(v), gx + gw - 26, y + 78, {
      size: 33, family: TECH, weight: 600, color: on ? C.ink : C.dim, a, align: 'right', ls: 1,
    });
    if (i) E.line(ctx, gx - 12, y + 52, gx - 12, y + 88, { w: 1, color: '#2A4762', a: 0.7 * a });
  });
  void accent;
}

/** Big value block, used where the numbers are the lesson. */
function valueStack(ctx, x, y, a, vals, o = {}) {
  const { size = 38, gap = 56, names = ['X', 'Y', 'Z'] } = o;
  if (a <= 0.01) return;
  const cols = [C.cyan, C.mint, C.amber];
  vals.forEach((v, i) => {
    E.text(ctx, names[i], x, y + i * gap, { size: 24, family: TECH, weight: 600, color: cols[i], a, ls: 2 });
    E.text(ctx, fmt(v), x + 40, y + i * gap, {
      size, family: TECH, weight: 600, color: C.ink, a, ls: 1,
    });
  });
}

/* ============================== the mill ============================== */

/**
 * Gantry milling machine. X is the head carriage on the cross beam, Y is the
 * beam on the columns, Z is the head slide. The tool tip is the position the
 * readouts describe, so arrows, values and metal always agree.
 */
function millRig(t, o = {}) {
  const { x = 0, z = 0.35, tip = 0.2, work = true, spinRate = 9 } = o;
  const spin = t * spinRate;
  const meshes = [];

  meshes.push(box(0, -2.74, 0, 8.8, 0.48, 4.5, MAT.base));
  meshes.push(box(0, -2.38, 0, 8.2, 0.24, 4.0, MAT.body));

  for (const sx of [-1, 1]) {
    meshes.push(box(sx * 3.68, 0.0, -1.90, 0.68, 4.6, 1.00, MAT.body));
    meshes.push(box(sx * 3.68, -2.0, -1.90, 1.10, 0.52, 1.35, MAT.body2));
    meshes.push(box(sx * 3.68, 1.95, -1.30, 0.82, 0.82, 0.96, MAT.body2));
    meshes.push(box(sx * 3.68, 1.95, -1.30, 0.48, 0.48, 0.16, MAT.paint));
  }

  // cross beam: rides the columns (the Y axis)
  meshes.push(box(0, 2.18, z, 7.5, 0.56, 0.92, MAT.body2));
  meshes.push(box(0, 2.18, z + 0.48, 6.9, 0.26, 0.06, MAT.paint));
  meshes.push(box(0, 1.94, z - 0.44, 6.7, 0.10, 0.10, MAT.steel));

  // Z slide, head and spindle: they travel in X with the carriage
  meshes.push(box(x, tip + 2.10, z - 0.46, 0.80, 0.70, 0.24, MAT.body));
  meshes.push(box(x, tip + 1.50, z, 1.06, 0.98, 1.02, MAT.body2));
  meshes.push(box(x, tip + 1.86, z + 0.53, 0.86, 0.42, 0.10, MAT.paint));
  meshes.push(box(x, tip + 1.02, z, 0.56, 0.34, 0.56, MAT.steel));
  meshes.push(box(x, tip + 0.86, z, 0.46, 0.10, 0.46, MAT.paint));
  meshes.push(holderAt([x, tip + 0.40, z], spin));
  meshes.push(cutterAt([x, tip, z], spin));

  // table, T-slots and the work
  meshes.push(box(0, -1.78, 0.30, 5.6, 0.40, 3.3, MAT.table));
  meshes.push(box(0, -1.60, 0.30, 5.4, 0.04, 3.1, MAT.steel));
  for (const tz of [-0.60, 0.30, 1.20]) {
    meshes.push(box(0, -1.585, tz, 5.4, 0.03, 0.14, MAT.dark));
  }
  if (work) {
    const h = WORK.top - WORK.bottom;
    meshes.push(box(0, WORK.top - h / 2, 0.35, WORK.x1 - WORK.x0, h, WORK.z1 - WORK.z0, MAT.work));
    meshes.push(box(0, WORK.top + 0.008, 0.35, WORK.x1 - WORK.x0, 0.016, WORK.z1 - WORK.z0, MAT.cut));
  }

  return {
    meshes,
    tip: [x, tip, z],
    anchors: {
      spindle: [x, tip + 1.50, z],
      tip: [x, tip, z],
      work: [0, WORK.top, 0.35],
      workCorner: DATUM,
      table: [0, -1.78, 0.30],
      beam: [0, 2.18, z],
    },
  };
}

/* ============================== the vise setup ============================== */

function setupRig(t, o = {}) {
  const { clamp = 0, chip = 0, spin = 0 } = o;
  const meshes = [];
  meshes.push(box(0, -2.74, 0, 9.0, 0.48, 4.8, MAT.base));
  meshes.push(box(0, -2.38, 0, 8.2, 0.24, 4.2, MAT.body));
  meshes.push(box(0, -1.80, 0.30, 5.2, 0.42, 3.0, MAT.table));
  for (const tz of [-0.55, 0.30, 1.15]) meshes.push(box(0, -1.575, tz, 5.2, 0.03, 0.13, MAT.dark));
  // the frame behind the table, so the vise sits on a machine, not a plate
  for (const sx of [-1, 1]) {
    meshes.push(box(sx * 3.95, -0.15, -1.98, 0.66, 3.9, 0.92, MAT.body));
    meshes.push(box(sx * 3.95, 1.72, -1.30, 0.80, 0.80, 0.95, MAT.body2));
  }
  meshes.push(box(0, 1.98, -1.30, 7.9, 0.46, 0.90, MAT.body2));

  // vise: body, fixed jaw, moving jaw on the screw
  meshes.push(box(0, -1.50, 0.35, 4.0, 0.26, 2.5, MAT.body2));
  meshes.push(box(1.42, -1.10, 0.35, 0.40, 0.86, 2.5, MAT.jaw));
  meshes.push(box(1.62, -1.10, 0.35, 0.14, 0.72, 2.2, MAT.dark));
  const jawX = -1.42 + (1 - clamp) * 0.34;
  void spin;
  meshes.push(box(jawX, -1.10, 0.35, 0.40, 0.86, 2.5, MAT.jaw));
  meshes.push(box(jawX - 0.22, -1.10, 0.35, 0.14, 0.72, 2.2, MAT.dark));
  // screw and handle
  meshes.push(box(-1.95, -1.28, 0.35, 0.62, 0.12, 0.12, MAT.steel));
  meshes.push(box(-2.30, -1.28, 0.35, 0.10, 0.70, 0.10, MAT.steel));
  meshes.push(box(-2.30, -0.95, 0.35, 0.10, 0.10, 0.46, MAT.steel));

  // parallels under the part, and the part itself
  for (const pz of [0.02, 0.68]) meshes.push(box(0, -1.545, pz, 2.2, 0.13, 0.20, MAT.steel));
  meshes.push(box(0, -1.10, 0.35, 2.2, 0.76, 1.5, MAT.work));
  meshes.push(box(0, -0.712, 0.35, 2.2, 0.016, 1.5, MAT.cut));

  // a chip under the front edge of the part: the reason for the cleaning step
  if (chip > 0.01) {
    meshes.push(box(-0.55, -1.474, 1.02, 0.22, 0.03, 0.18, '#E1E9F2', chip));
  }

  return {
    meshes,
    anchors: {
      part: [0, -1.10, 0.35], top: [0, -0.71, 0.35], jaw: [jawX, -1.10, 0.35],
      chip: [-0.55, -1.47, 1.10],
    },
    jawX,
    spin,
  };
}

/* ============================== motion helpers ============================== */

function fromKeys(t, keys) {
  if (t <= keys[0][0]) {
    const k = keys[0][1];
    return { x: k[0], z: k[1], tip: k[2] };
  }
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const d = Math.max(0.001, keys[i][0] - keys[i - 1][0]);
      const u = M.ease.inOutCubic(M.clamp((t - keys[i - 1][0]) / d));
      const A = keys[i - 1][1], Bv = keys[i][1];
      return { x: M.lerp(A[0], Bv[0], u), z: M.lerp(A[1], Bv[1], u), tip: M.lerp(A[2], Bv[2], u) };
    }
  }
  const k = keys[keys.length - 1][1];
  return { x: k[0], z: k[1], tip: k[2] };
}

function sampleTrail(fn, t, back = 4.5, step = 0.06) {
  const pts = [];
  for (let s = Math.max(0, t - back); s <= t + 1e-6; s += step) pts.push(fn(s));
  return pts;
}

/* ============================== 01 · hook ============================== */

function hookPos(t) {
  const a = t * 0.85;
  const dive = M.ease.inOutCubic(p(t, 0.15, 2.2));
  const lift = M.ease.inOutCubic(p(t, 16.5, 3.4));
  return {
    x: 0.12 + Math.cos(a) * 0.64,
    z: 0.36 + Math.sin(a) * 0.56,
    tip: M.lerp(0.40, -0.72, dive) + lift * 1.12,
  };
}

function shotHook(ctx, t, s) {
  const cam = M.camRig(
    { yaw: 0.70, pitch: 0.14, dist: 9.4, target: [0.1, -0.42, 0.42] },
    { yaw: 0.26, pitch: 0.23, dist: 13.9, target: [0, -0.78, 0.1] },
    M.ease.inOutCubic(p(t, 0.2, 22)),
  );
  const proj = M.projector(cam, W, H);
  const shift = [330, 40];
  const pos = hookPos(t);
  const st = millRig(t, { ...pos, spinRate: 11 });
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 13, step: 1.0, y: -3.0, alpha: 0.11 }), ...st.meshes], {
    fog: [11, 27], edgeAlpha: 0.32, stroke: '#CFE6FF', lw: 1.35,
    glow: 'rgba(63,216,242,0.16)', specular: 0.38, specPow: 26,
  });
  ctx.restore();

  trail(ctx, proj, sampleTrail(hookPos, t, 4, 0.05).map(q => [q.x, q.tip + 0.02, q.z]), {
    col: C.cyan, a: p(t, 1.4, 1.2), shift, w: 3.6,
  });
  chips(ctx, proj, st.tip, t, shift, p(t, 1.2, 1) * 0.9);
  axisTriad(ctx, proj, st.tip, E.easeOut(p(t, 1.1, 1.2)), { len: 1.25, shift });

  M.lightRays(ctx, W, H, { x: W * 0.78, y: -90, count: 6, len: H * 1.25, alpha: 0.03, t, spread: 0.8 });
  M.particles(ctx, W, H, t, { n: 28, seed: 6, alpha: 0.22, rise: 11, color: '#A8ECFF' });

  // text block, bottom left: the title, then the question
  const fadeA = E.easeOut(p(t, 0.3, 0.8)) * (1 - p(t, 6.2, 1.0));
  const fadeB = E.easeOut(p(t, 7.0, 0.9));
  comScrim(ctx, p(t, 0.2, 1.2));
  if (fadeA > 0.01) {
    E.tag(ctx, script.module, 122, 660, fadeA, { size: 23, col: C.mint, ls: 8 });
    E.line(ctx, 122, 684, 122 + 64 * fadeA, 684, { w: 2.4, color: C.cyan, a: 0.7 * fadeA });
    M.reveal(ctx, 'AXES, COORDINATES', 118, 754, {
      t, start: 0.45, gap: 0.08, size: 60, family: TECH, weight: 600, color: C.ink, ls: 2, a: fadeA,
    });
    M.reveal(ctx, 'AND MACHINE SETUP', 118, 816, {
      t, start: 0.6, gap: 0.08, size: 60, family: TECH, weight: 600, color: C.cyan, ls: 2, a: fadeA,
    });
    E.tag(ctx, 'CNC MACHINING FUNDAMENTALS', 122, 872, fadeA * 0.95, { size: 21, col: C.dim, ls: 5 });
  }
  if (fadeB > 0.01) {
    E.tag(ctx, 'THE QUESTION', 122, 618, fadeB, { size: 22, col: C.mint, ls: 7 });
    E.line(ctx, 122, 640, 122 + 54 * fadeB, 640, { w: 2.4, color: C.cyan, a: 0.7 * fadeB });
    M.reveal(ctx, 'How does a CNC machine', 118, 712, {
      t, start: 7.1, gap: 0.06, size: 56, family: TECH, weight: 600, color: C.ink, ls: 1.5, a: fadeB,
    });
    M.reveal(ctx, 'know exactly where to', 118, 772, {
      t, start: 7.35, gap: 0.06, size: 56, family: TECH, weight: 600, color: C.ink, ls: 1.5, a: fadeB,
    });
    M.reveal(ctx, 'move its cutting tool?', 118, 832, {
      t, start: 7.6, gap: 0.06, size: 56, family: TECH, weight: 600, color: C.cyan, ls: 1.5, a: fadeB,
    });
    const ans = E.easeOut(p(t, (s.beats[3] ?? 16), 0.9));
    if (ans > 0) {
      E.line(ctx, 122, 872, 122 + 54 * ans, 872, { w: 2, color: C.cyan, a: 0.5 });
      E.text(ctx, 'A COORDINATE SYSTEM  ·  THREE AXES  ·  ONE REFERENCE', 122, 906, {
        size: 20, family: TECH, weight: 600, color: C.dim, a: ans, ls: 4,
      });
    }
  }
}

function comScrim(ctx, a) {
  if (a <= 0.01) return;
  const g = ctx.createLinearGradient(0, 470, 0, H - 40);
  g.addColorStop(0, 'rgba(3,7,13,0)');
  g.addColorStop(0.45, `rgba(3,7,13,${0.55 * a})`);
  g.addColorStop(1, `rgba(3,7,13,${0.86 * a})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 470, 1080, H - 500);
  ctx.restore();
}

/* ============================== 02 · the three axes ============================== */

function axesPos(t, B) {
  const b1 = B[1] ?? 6, b2 = B[2] ?? 11, b3 = B[3] ?? 17, b4 = B[4] ?? 23, b5 = B[5] ?? 28;
  const keys = [
    [0, [-1.25, 0.35, -0.60]],
    [b1, [-1.25, 0.35, -0.60]],
    [b1 + 2.6, [1.25, 0.35, -0.60]],
    [b2, [1.25, 0.35, -0.60]],
    [b2 + 2.6, [1.25, 1.25, -0.60]],
    [b3, [1.25, 1.25, -0.60]],
    [b3 + 2.2, [1.25, 1.25, -0.82]],
    [b4, [1.25, 1.25, -0.82]],
    [b4 + 1.6, [0.0, 0.36, -0.60]],
    [b5, [0.0, 0.36, -0.60]],
  ];
  if (t < b5) return fromKeys(t, keys);
  const tEnd = B[8] ?? 44;
  const u = p(t, b5, Math.max(2, tEnd - b5 + 1.2));
  const a = -Math.PI / 2 + u * TAU * 1.25;
  return { x: Math.cos(a) * 0.62, z: 0.36 + Math.sin(a) * 0.62, tip: -0.60 };
}

function shotAxes(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.62, pitch: 0.27, dist: 12.9, target: [0, -0.72, 0.1] },
    { yaw: 0.44, pitch: 0.24, dist: 12.1, target: [0, -0.68, 0.1] },
    M.clamp(t / 44),
  );
  const proj = M.projector(cam, W, H);
  const shift = [490, 55];
  const pos = axesPos(t, B);
  const st = millRig(t, pos);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 12, step: 0.95, y: -3.0, alpha: 0.10 }), ...st.meshes], {
    fog: [12, 30], edgeAlpha: 0.31, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();

  trail(ctx, proj, sampleTrail(q => axesPos(q, B), t, 4.2).map(q => [q.x, q.tip + 0.02, q.z]), {
    col: C.cyan, a: 0.95, shift, w: 3.6,
  });
  chips(ctx, proj, st.tip, t, shift, pos.tip < -0.64 ? 0.75 : 0);

  // phase: which axis is moving
  const b1 = B[1] ?? 6, b2 = B[2] ?? 11, b3 = B[3] ?? 17, b4 = B[4] ?? 23, b5 = B[5] ?? 28;
  const phase = t < b1 - 1.2 ? -1 : t < b2 ? 0 : t < b3 ? 1 : t < b4 ? 2 : -1;
  axisTriad(ctx, proj, st.tip, E.easeOut(p(t, 0.9, 1.0)), { len: 1.1, shift, active: phase });

  M.particles(ctx, W, H, t, { n: 20, seed: 8, alpha: 0.18, rise: 9, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 60 });

  const rows = [
    ['X AXIS', 'Left and right, the longest travel'],
    ['Y AXIS', 'Forward and backward, across'],
    ['Z AXIS', 'Up and down, the depth of cut'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, 0.9 + i * 0.28, 0.6));
    if (a <= 0) return;
    rowItem(ctx, 116, 468 + i * 88, 660, h, sub, a, i === phase);
  });

  const noteA = E.easeOut(p(t, b5, 0.8));
  if (noteA > 0) {
    E.tag(ctx, 'TWO OR THREE AXES TOGETHER', 120, 838, noteA, { size: 19, col: C.mint, ls: 4 });
    E.text(ctx, '>  A CURVE, A RAMP, A CIRCLE', 120, 872, {
      size: 26, family: TECH, weight: 600, color: C.ink, a: noteA, ls: 3,
    });
  } else {
    const a0 = E.easeOut(p(t, b1 - 1.0, 0.8));
    E.tag(ctx, 'ONE AXIS AT A TIME', 120, 838, a0, { size: 19, col: C.mint, ls: 4 });
    E.text(ctx, '>  A STRAIGHT LINE', 120, 872, {
      size: 26, family: TECH, weight: 600, color: C.ink, a: a0, ls: 3,
    });
  }

  const m = mcs(pos.x, pos.tip, pos.z);
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.6, 0.8)), {
    title: 'MACHINE POSITION  ·  MCS', vals: m, active: phase,
  });

  E.tag(ctx, 'GANTRY MILL  ·  X AND Y ON THE HEAD, Z ON THE SPINDLE', 900, 948,
    E.easeOut(p(t, 1.6, 0.8)) * 0.9, { size: 16, col: C.faint, ls: 3, align: 'right' });
  void b3;
}

/* ============================== 03 · signs ============================== */

function shotSigns(ctx, t, s) {
  const B = s.beats;
  const b2 = B[2] ?? 11, b3 = B[3] ?? 16, b4 = B[4] ?? 21, b5 = B[5] ?? 26;
  const X0 = DATUM[0] + 0.55, Z0 = DATUM[2] + 0.55;
  const keys = [
    [0, [X0, Z0, WORK.top]],
    [b2 - 0.8, [X0, Z0, WORK.top]],
    [b2 + 1.5, [X0 + 0.50, Z0, WORK.top]],
    [b3 - 0.7, [X0 + 0.50, Z0, WORK.top]],
    [b3 + 0.4, [X0, Z0, WORK.top]],
    [b3 + 1.9, [X0 - 0.30, Z0, WORK.top]],
    [b4 - 0.6, [X0 - 0.30, Z0, WORK.top]],
    [b4 + 0.4, [X0, Z0, WORK.top]],
    [b4 + 1.5, [X0, Z0, WORK.top + 0.20]],
    [b5 - 0.5, [X0, Z0, WORK.top + 0.20]],
    [b5 + 0.5, [X0, Z0, WORK.top]],
    [b5 + 2.0, [X0, Z0, WORK.top - 0.10]],
  ];
  const pos = fromKeys(t, keys);
  const cam = M.camRig(
    { yaw: 0.42, pitch: 0.29, dist: 12.4, target: [-0.45, -0.88, 0.2] },
    { yaw: 0.30, pitch: 0.25, dist: 11.8, target: [-0.42, -0.86, 0.2] },
    M.clamp(t / 34),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 52];
  const st = millRig(t, pos);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 12, step: 0.95, y: -3.0, alpha: 0.09 }), ...st.meshes], {
    fog: [11, 28], edgeAlpha: 0.31, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.7);

  // the four programmed moves, drawn where they happen
  const O = [X0, WORK.top + 0.01, Z0];
  const ax = (t0, t1) => E.easeOut(p(t, t0, 0.8)) * (1 - p(t, t1, 0.5));
  const aXP = ax(b2 - 1.0, b3 - 1.4);
  const aXN = ax(b3 + 0.2, b4 - 1.0);
  const aZP = ax(b4 + 0.2, b5 - 0.9);
  const aZN = ax(b5 + 0.2, b5 + 4);
  const arm = (end, col, a, label, dash, off = [0, -28], size = 22, base = O) => {
    if (a <= 0.01) return;
    const q0 = proj(base), q1 = proj(end);
    if (!q0.vis || !q1.vis) return;
    ctx.save();
    if (dash) ctx.setLineDash([9, 8]);
    E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1], { w: 3, color: col, a: 0.9 * a });
    ctx.restore();
    E.arrow(ctx, q1.x + shift[0], q1.y + shift[1], Math.atan2(q1.y - q0.y, q1.x - q0.x), 13, col, a);
    const w = E.measure(ctx, label, size, 600, TECH, 2) + 20;
    const mx = q1.x + shift[0] + off[0], my = q1.y + shift[1] + off[1];
    E.rrect(ctx, mx - w / 2, my - 24, w, 30, 6, { fill: 'rgba(5,12,21,0.9)', stroke: col, lw: 1.2, a });
    E.text(ctx, label, mx, my - 2, { size, family: TECH, weight: 600, color: col, a, align: 'center', ls: 2 });
  };
  // Y is the depth axis: both directions, on the free corner of the table
  const aY = E.easeOut(p(t, (B[1] ?? 6), 0.9));
  const YO = [-2.05, WORK.top + 0.01, 1.45];
  arm([YO[0], YO[1], YO[2] + 0.72], C.mint, aY * 0.9, '+Y', false, [46, 20], 19, YO);
  arm([YO[0], YO[1], YO[2] - 0.55], C.mint, aY * 0.9, '-Y', true, [-46, -14], 19, YO);
  if (aY > 0.02) {
    const qq = proj([YO[0] + 0.05, YO[1] + 0.02, YO[2] - 0.55]);
    if (qq.vis) E.tag(ctx, 'Y AXIS', qq.x + shift[0] + 10, qq.y + shift[1] + 64, aY * 0.9, { size: 16, col: C.mint, ls: 3 });
  }

  arm([X0 + 0.50, WORK.top + 0.01, Z0], C.cyan, aXP, 'X +50', false, [0, -30]);
  arm([X0 - 0.30, WORK.top + 0.01, Z0], C.cyan, aXN, 'X -30', true, [8, 34]);
  arm([X0, WORK.top + 0.21, Z0], C.amber, aZP, 'Z +20', false, [74, 8]);
  arm([X0, WORK.top - 0.09, Z0], C.amber, aZN, 'Z -10', true, [74, 8]);

  marker(ctx, proj, DATUM, { a: E.easeOut(p(t, 0.8, 0.8)), col: C.mint, shift });

  M.particles(ctx, W, H, t, { n: 18, seed: 11, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 56 });

  const rows = [
    [C.cyan, 'X +50', '50 mm to the right of zero'],
    [C.cyan, 'X -30', '30 mm back to the left'],
    [C.amber, 'Z +20', '20 mm up, clear of the part'],
    [C.amber, 'Z -10', '10 mm down, into the cut'],
  ];
  const on = t < b3 - 1.2 ? 0 : t < b4 - 1.0 ? 1 : t < b5 - 0.9 ? 2 : 3;
  rows.forEach(([col, code, sub], i) => {
    const a = E.easeOut(p(t, 0.9 + i * 0.22, 0.55));
    if (a <= 0) return;
    const y = 470 + i * 78;
    const hot = i === on;
    E.rrect(ctx, 116, y - 30, 664, 64, 8, {
      fill: hot ? 'rgba(63,216,242,0.09)' : 'rgba(8,18,30,0.45)',
      stroke: hot ? col : '#2A4762', lw: hot ? 1.8 : 1, a,
    });
    E.text(ctx, code, 138, y + 2, { size: 28, family: TECH, weight: 600, color: col, a, ls: 3 });
    E.text(ctx, sub, 300, y + 2, { size: 21, family: SANS, color: hot ? C.ink : C.faint, a: 0.95 * a });
  });

  // number line for X, the clearest way to show a sign
  const na = E.easeOut(p(t, 1.2, 0.9));
  if (na > 0) {
    const x0 = 150, x1 = 740, y = 848;
    E.line(ctx, x0, y, x1, y, { w: 2, color: '#33587A', a: 0.9 * na });
    const at = v => M.lerp(x0, x1, (v + 60) / 120);
    for (let v = -60; v <= 60; v += 10) {
      const big = v % 30 === 0;
      E.line(ctx, at(v), y - (big ? 10 : 5), at(v), y + (big ? 10 : 5), { w: big ? 2 : 1, color: '#4A6E90', a: 0.8 * na });
      if (big) E.text(ctx, (v > 0 ? '+' : '') + v, at(v), y + 32, {
        size: 18, family: TECH, weight: 600, color: v === 0 ? C.mint : C.faint, a: na, align: 'center',
      });
    }
    E.line(ctx, at(0), y - 26, at(0), y + 20, { w: 2.4, color: C.mint, a: 0.8 * na });
    const wx = (pos.x - DATUM[0]) * MM;
    E.circle(ctx, at(wx), y, 8, { fill: C.cyan, a: na });
    E.text(ctx, num(wx), at(wx), y - 20, {
      size: 22, family: TECH, weight: 600, color: C.cyan, a: na, align: 'center',
    });
    E.tag(ctx, 'POSITION ON X  ·  MILLIMETRES FROM WORK ZERO', 150, 916, na * 0.95, { size: 16, col: C.faint, ls: 3 });
  }

  const wv = wcsOf(pos.x, pos.tip, pos.z);
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.6, 0.8)), {
    title: 'WORK POSITION  ·  G54', vals: wv,
    active: t < b4 - 1.0 ? 0 : 2,
  });
}

/* ============================== 04 · machine coordinate system ============================== */

function shotMcs(ctx, t, s) {
  const B = s.beats;
  const b2 = B[2] ?? 11, b3 = B[3] ?? 16, b4 = B[4] ?? 22, b5 = B[5] ?? 27;
  const HOME = [REF[0] + 0.30, REF[2] + 0.20, REF[1]];
  const keys = [
    [0, [0.9, 0.55, 0.10]],
    [b2 - 0.4, [0.9, 0.55, 0.10]],
    [b4 + 0.2, HOME],
    [b5 - 0.6, HOME],
    [b5 + 2.6, [0.4, 0.30, -0.25]],
  ];
  const pos = fromKeys(t, keys);
  const homing = t > b2 - 0.4 && t < b4 + 0.4;
  const cam = M.camRig(
    { yaw: 0.60, pitch: 0.26, dist: 13.8, target: [-0.35, -0.80, -0.10] },
    { yaw: 0.44, pitch: 0.22, dist: 12.9, target: [-0.5, -0.76, -0.10] },
    M.clamp(t / 38),
  );
  const proj = M.projector(cam, W, H);
  const shift = [465, 50];
  const st = millRig(t, pos);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.4 });
  M.draw3d(ctx, proj, [M.grid({ size: 13, step: 1.0, y: -3.0, alpha: 0.09 }), ...st.meshes], {
    fog: [12, 30], edgeAlpha: 0.3, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.14)', specular: 0.34, specPow: 24,
  });
  ctx.restore();

  // the reference corner: machine zero, fixed to the frame
  marker(ctx, proj, REF, {
    a: E.easeOut(p(t, b3 - 1.2, 1.0)), col: C.amber, label: 'MACHINE ZERO', sub: 'FIXED TO THE FRAME', shift, dx: -330, dy: -120,
  });
  const la = E.easeOut(p(t, b3 - 1.0, 1.0));
  axisTriad(ctx, proj, REF, la, { len: 0.85, shift, both: false, lw: 2.2 });

  M.particles(ctx, W, H, t, { n: 18, seed: 13, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 58 });

  const rows = [
    ['FIXED TO THE MACHINE', 'Set by the builder, not by the part.'],
    ['FOUND BY HOMING', 'Every axis returns to its reference.'],
    ['NEVER CHANGES', 'The same zero for every job.'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 2.6, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 116, 470 + i * 86, 660, h, sub, a, homing && i === 1);
  });

  // homing status
  const ha = E.easeOut(p(t, b2 - 1.0, 0.6));
  if (ha > 0) {
    E.rrect(ctx, 116, 772, 664, 108, 9, { fill: 'rgba(8,19,31,0.85)', stroke: '#2A4762', lw: 1.2, a: ha });
    const done = t > b4 + 0.2;
    E.tag(ctx, 'REFERENCE RETURN', 140, 806, ha, { size: 17, col: C.faint, ls: 4 });
    E.text(ctx, done ? 'AXES AT ZERO' : 'HOMING ...', 140, 852, {
      size: 30, family: TECH, weight: 600, color: done ? C.mint : C.amber, a: ha, ls: 2,
    });
    const lampOn = done ? 1 : 0.25 + 0.2 * Math.sin(t * 6);
    E.circle(ctx, 730, 840, 9, { fill: done ? C.mint : C.amber, a: ha * lampOn });
  }

  const m = mcs(pos.x, pos.tip, pos.z);
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.6, 0.8)), {
    title: 'MACHINE COORDINATES  ·  MCS', vals: m, active: homing ? -1 : 0,
  });

  E.tag(ctx, 'G28  ·  RETURN TO MACHINE REFERENCE', 900, 948, E.easeOut(p(t, b3, 0.8)),
    { size: 16, col: C.faint, ls: 3, align: 'right' });
}

/* ============================== 05 · work coordinate system ============================== */

function shotWcs(ctx, t, s) {
  const B = s.beats;
  const b2 = B[2] ?? 11, b3 = B[3] ?? 16, b5 = B[5] ?? 25;
  const keys = [
    [0, [DATUM[0] + 0.9, DATUM[2] + 0.9, 0.10]],
    [b2, [DATUM[0] + 0.9, DATUM[2] + 0.9, 0.10]],
    [b3 + 1.6, [DATUM[0] + 0.55, DATUM[2] + 0.55, WORK.top + 0.22]],
    [b5, [DATUM[0] + 0.55, DATUM[2] + 0.55, WORK.top + 0.22]],
    [b5 + 2.4, [DATUM[0] + 1.1, DATUM[2] + 0.4, WORK.top + 0.05]],
  ];
  const pos = fromKeys(t, keys);
  const cam = M.camRig(
    { yaw: 0.50, pitch: 0.26, dist: 13.7, target: [-0.30, -0.92, 0.05] },
    { yaw: 0.34, pitch: 0.24, dist: 12.8, target: [-0.28, -0.88, 0.05] },
    M.clamp(t / 34),
  );
  const proj = M.projector(cam, W, H);
  const shift = [455, 55];
  const st = millRig(t, pos);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.4 });
  M.draw3d(ctx, proj, [M.grid({ size: 12, step: 0.95, y: -3.0, alpha: 0.09 }), ...st.meshes], {
    fog: [12, 30], edgeAlpha: 0.3, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.14)', specular: 0.34, specPow: 24,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.5);

  // the datum on the part, and the machine reference it is measured from
  const da = E.easeOut(p(t, b2 - 0.6, 0.9));
  marker(ctx, proj, DATUM, { a: da, col: C.cyan, label: 'WORK ZERO  G54', sub: 'X0  Y0  Z0', shift, dx: -230, dy: 46 });
  const oa = E.easeOut(p(t, b3 - 0.6, 1.0));
  marker(ctx, proj, REF, { a: oa * 0.9, col: C.amber, label: '', shift });

  M.particles(ctx, W, H, t, { n: 18, seed: 15, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 62 });

  const rows = [
    ['A DATUM YOU CHOOSE', 'A corner, a centre, or a face.'],
    ['STORED AS AN OFFSET', 'Measured from machine zero.'],
    ['PROGRAMMED FROM THE PART', 'X0 Y0 Z0 sits on the datum.'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 3.0, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 116, 472 + i * 86, 660, h, sub, a, i === 2 && t > b3);
  });

  const wv = wcsOf(pos.x, pos.tip, pos.z);
  const mv = mcs(pos.x, pos.tip, pos.z);
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.7, 0.8)), {
    title: 'MACHINE COORDINATES  ·  MCS', vals: mv,
  });
  coordBar(ctx, 900, 214, 940, E.easeOut(p(t, 0.9, 0.8)), {
    title: 'WORK COORDINATES  ·  G54', vals: wv, accent: C.mint,
  });

  const ta = E.easeOut(p(t, b3 + 1.0, 0.9));
  if (ta > 0) {
    E.tag(ctx, 'SAME TOOL POINT  ·  TWO SETS OF NUMBERS', 116, 712, ta, { size: 18, col: C.mint, ls: 4 });
  }

  E.tag(ctx, 'OFFSET G54  ·  X 110.000   Y 95.000   Z -102.000', 116, 892,
    E.easeOut(p(t, b3 + 2.0, 0.9)), { size: 20, col: C.dim, ls: 3 });
}

/* ============================== 06 · machine zero and work zero ============================== */

function shotZeros(ctx, t, s) {
  const B = s.beats;
  const b3 = B[3] ?? 16, b4 = B[4] ?? 22;
  const shiftW = M.ease.inOutCubic(p(t, b3, 2.6));
  const datum = [DATUM[0] + 0.20 * shiftW, DATUM[1], DATUM[2]];
  const keys = [
    [0, [DATUM[0] + 0.62, DATUM[2] + 0.62, WORK.top + 0.16]],
    [b4, [DATUM[0] + 0.62, DATUM[2] + 0.62, WORK.top + 0.16]],
  ];
  const pos = fromKeys(t, keys);
  const cam = M.camRig(
    { yaw: 0.58, pitch: 0.28, dist: 13.4, target: [-0.45, -0.95, -0.10] },
    { yaw: 0.44, pitch: 0.25, dist: 12.7, target: [-0.5, -0.93, -0.10] },
    M.clamp(t / 30),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 58];
  const st = millRig(t, pos);
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.38 });
  M.draw3d(ctx, proj, [M.grid({ size: 12, step: 0.95, y: -3.0, alpha: 0.08 }), ...st.meshes], {
    fog: [12, 30], edgeAlpha: 0.3, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.14)', specular: 0.32, specPow: 24,
  });
  ctx.restore();

  const a = E.easeOut(p(t, 0.7, 0.9));
  marker(ctx, proj, REF, { a, col: C.amber, label: 'MACHINE ZERO', sub: 'MCS  X0 Y0 Z0', shift, dx: -300, dy: -64 });
  marker(ctx, proj, datum, { a, col: C.mint, label: 'WORK ZERO', sub: 'WCS  X0 Y0 Z0', shift, dx: -285, dy: 56 });

  // the offset: a dotted staircase from machine zero to the work datum
  const oa = E.easeOut(p(t, (B[1] ?? 6), 1.0));
  const A1 = [datum[0], REF[1], REF[2]];
  const A2 = [datum[0], REF[1], datum[2]];
  [[REF, A1], [A1, A2], [A2, datum]].forEach(([P, Q]) => {
    const q0 = proj(P), q1 = proj(Q);
    if (!q0.vis || !q1.vis) return;
    ctx.save();
    ctx.setLineDash([7, 7]);
    E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1], { w: 1.6, color: C.amber, a: 0.8 * oa });
    ctx.restore();
  });

  M.particles(ctx, W, H, t, { n: 16, seed: 17, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 54 });

  // two cards: the question each zero answers
  const ca = E.easeOut(p(t, 0.9, 0.9));
  if (ca > 0) {
    const card = (x, y, w, col, head, sub) => {
      E.rrect(ctx, x, y, w, 132, 10, { fill: 'rgba(8,19,31,0.88)', stroke: col, lw: 1.4, a: ca });
      E.tag(ctx, head, x + 22, y + 34, ca, { size: 17, col, ls: 4 });
      para(ctx, sub, x + 22, y + 66, { size: 23, color: C.ink, maxW: w - 44, a: ca, lh: 1.22 });
    };
    card(116, 424, 330, C.amber, 'MACHINE ZERO', 'Where is the machine?');
    card(466, 424, 330, C.mint, 'WORK ZERO', 'Where is the part?');
  }

  const rows = [
    ['ONE OFFSET APART', 'X, Y and Z distance, stored once.'],
    ['CHANGE THE OFFSET', 'Work values change. The machine does not move.'],
    ['CHECK IT FIRST', 'A wrong datum scraps the part.'],
  ];
  rows.forEach(([h, sub], i) => {
    const ra = E.easeOut(p(t, (B[1] ?? 6) + i * 3.2, 0.7));
    if (ra <= 0) return;
    rowItem(ctx, 116, 606 + i * 78, 680, h, sub, ra, (i === 1 && t > b3) || (i === 2 && t > b4), { size: 23, subSize: 18 });
  });

  // the tool does not move, so MCS is fixed while the work values change
  const mv = mcs(pos.x, pos.tip, pos.z);
  const off = [(datum[0] - REF[0]) * MM, (datum[2] - REF[2]) * MM, (datum[1] - REF[1]) * MM];
  const wv = [mv[0] - off[0], mv[1] - off[1], mv[2] - off[2]];
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.7, 0.8)), {
    title: 'MACHINE COORDINATES  ·  MCS  ·  THE TOOL HAS NOT MOVED', vals: mv,
  });
  coordBar(ctx, 900, 214, 940, E.easeOut(p(t, 0.9, 0.8)), {
    title: 'WORK COORDINATES  ·  G54', vals: wv, accent: C.mint,
  });

  const va = E.easeOut(p(t, 0.9, 0.8));
  E.tag(ctx, 'STORED OFFSET', 116, 836, va, { size: 17, col: C.faint, ls: 4 });
  E.text(ctx, `X ${fmt(off[0])}    Y ${fmt(off[1])}    Z ${fmt(off[2])}`, 116, 874, {
    size: 25, family: TECH, weight: 600, color: C.dim, a: va, ls: 2,
  });
  E.tag(ctx, 'MACHINE ZERO  ≠  WORK ZERO', 116, 926, va * 0.95, { size: 19, col: C.amber, ls: 4 });
}

/* ============================== 07 · cartesian ============================== */

function shotCartesian(ctx, t, s) {
  const B = s.beats;
  const b3 = B[3] ?? 16, b5 = B[5] ?? 26;
  const cam = M.camRig(
    { yaw: 0.80, pitch: 0.22, dist: 9.2, target: [0.10, 0.55, 0.30] },
    { yaw: 0.60, pitch: 0.18, dist: 8.6, target: [0.10, 0.60, 0.30] },
    M.clamp(t / 34),
  );
  const proj = M.projector(cam, W, H);
  const shift = [500, 30];
  const S = 0.026;                         // world units per millimetre

  // the two programmed examples
  const P1 = [50 * S, 10 * S, 30 * S];
  const P2 = [-20 * S, -5 * S, 40 * S];
  const move = (t0, t1, A, Bv, u) => {
    const k = M.ease.inOutCubic(M.clamp((u - t0) / Math.max(0.001, t1 - t0)));
    return [M.lerp(A[0], Bv[0], k), M.lerp(A[1], Bv[1], k), M.lerp(A[2], Bv[2], k)];
  };
  let pt = [0, 0, 0];
  let vals = [0, 0, 0];
  if (t < b3) {
    const t0 = B[1] ?? 6;
    // origin -> X -> Y -> Z, so each number lands on its own axis
    if (t < t0) pt = [0, 0, 0];
    else if (t < t0 + 1.4) pt = move(t0, t0 + 1.4, [0, 0, 0], [P1[0], 0, 0], t);
    else if (t < t0 + 2.6) pt = move(t0 + 1.4, t0 + 2.6, [P1[0], 0, 0], [P1[0], 0, P1[2]], t);
    else pt = move(t0 + 2.6, t0 + 3.8, [P1[0], 0, P1[2]], P1, t);
  } else if (t < b5) {
    pt = move(t < b5 - 1.2 ? b3 : b5 - 1.2, b5 - 1.2, P1, P2, t);
    if (t < b5 - 1.2) pt = P1;
  } else {
    pt = P2;
  }
  vals = [pt[0] / S, pt[2] / S, pt[1] / S];

  const LEN = 2.5;
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.draw3d(ctx, proj, [M.grid({ size: 2.6, step: 0.36, y: 0, alpha: 0.12 })], {
    fog: [14, 34], edgeAlpha: 0.26, stroke: '#CFE6FF', lw: 1.2,
    glow: 'rgba(63,216,242,0.12)', specular: 0.2, specPow: 18,
  });

  // axes: X right, Y away, Z up
  const O = [0, 0, 0];
  const ax = [
    ['X', [LEN, 0, 0], C.cyan, 'mm'],
    ['Y', [0, 0, LEN], C.mint, 'mm'],
    ['Z', [0, LEN, 0], C.amber, 'mm'],
  ];
  const q0 = proj(O);
  const aa = E.easeOut(p(t, 0.4, 1.0));
  ax.forEach(([n, e, col], i) => {
    const q1 = proj(e);
    if (!q0.vis || !q1.vis) return;
    E.line(ctx, q0.x, q0.y, q1.x, q1.y, { w: 2.6, color: col, a: 0.92 * aa });
    E.arrow(ctx, q1.x, q1.y, Math.atan2(q1.y - q0.y, q1.x - q0.x), 14, col, aa);
    const lx = q1.x + (q1.x - q0.x) * 0.10, ly = q1.y + (q1.y - q0.y) * 0.10 + 8;
    E.rrect(ctx, lx - 16, ly - 24, 32, 32, 5, { fill: 'rgba(5,13,23,0.8)', stroke: col, lw: 1.1, a: aa });
    E.text(ctx, n, lx, ly + 2, { size: 24, family: TECH, weight: 600, color: col, a: aa, align: 'center' });
    // scale ticks every 20 mm
    for (let mm = 20; mm <= 100; mm += 20) {
      const w = i === 0 ? [mm * S, 0, 0] : i === 1 ? [0, 0, mm * S] : [0, mm * S, 0];
      const qa = proj(w);
      if (!qa.vis) continue;
      E.line(ctx, qa.x, qa.y, qa.x + (i === 1 ? 8 : 6), qa.y + (i === 2 ? 0 : 4), { w: 1.2, color: col, a: 0.45 * aa });
    }
  });
  E.circle(ctx, q0.x, q0.y, 4, { fill: C.ink, a: aa });
  E.text(ctx, '0,0,0', q0.x - 14, q0.y + 38, { size: 20, family: TECH, weight: 600, color: C.dim, a: aa, align: 'right' });
  ctx.restore();

  // the point, its drop lines and its live values
  const q = proj(pt);
  if (q.vis) {
    const x = q.x + shift[0], y = q.y + shift[1];
    const pg = E.easeOut(p(t, 0.7, 0.6));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, 46);
    g.addColorStop(0, `rgba(160,245,255,${0.55 * pg})`);
    g.addColorStop(0.35, `rgba(63,216,242,${0.22 * pg})`);
    g.addColorStop(1, 'rgba(63,216,242,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 46, 0, TAU);
    ctx.fill();
    ctx.restore();
    E.circle(ctx, x, y, 7, { fill: C.ink, a: pg });

    // drop to the floor, and to each axis
    const drops = [
      [[pt[0], pt[1], pt[2]], [pt[0], 0, pt[2]], C.dim, 0.5],
      [[pt[0], 0, pt[2]], [pt[0], 0, 0], C.cyan, 0.55],
      [[pt[0], 0, pt[2]], [0, 0, pt[2]], C.mint, 0.55],
    ];
    drops.forEach(([A, Bv, col, al]) => {
      const qa = proj(A), qb = proj(Bv);
      if (!qa.vis || !qb.vis) return;
      ctx.save();
      ctx.setLineDash([5, 6]);
      E.line(ctx, qa.x + shift[0], qa.y + shift[1], qb.x + shift[0], qb.y + shift[1], { w: 1.1, color: col, a: al * pg });
      ctx.restore();
    });

    const label = `${vals[0].toFixed(0)}, ${vals[1].toFixed(0)}, ${vals[2].toFixed(0)}`;
    const lw = E.measure(ctx, label, 24, 600, TECH, 2) + 26;
    const lx = 1500, ly = 372;
    E.line(ctx, x + 8, y - 8, lx + 8, ly + 16, { w: 1.1, color: C.cyan, a: 0.4 * pg });
    E.rrect(ctx, lx, ly - 24, lw, 36, 7, { fill: 'rgba(5,13,23,0.9)', stroke: C.cyan, lw: 1.2, a: pg });
    E.text(ctx, label, lx + 12, ly, { size: 24, family: TECH, weight: 600, color: C.ink, a: pg, ls: 2 });
  }

  // the same point, on the part: the diagram is not abstract for long
  const ia = E.easeOut(p(t, (B[1] ?? 6), 0.9));
  if (ia > 0) {
    const bx = 116, by = 774, bw = 484, bh = 184;
    E.tag(ctx, 'ON THE PART  ·  TOP VIEW', bx + 2, by - 14, ia, { size: 16, col: C.mint, ls: 4 });
    E.rrect(ctx, bx, by, bw, bh, 11, { fill: 'rgba(7,16,27,0.93)', stroke: '#2B4C6C', lw: 1.2, a: ia });
    const ox = bx + 176, oy = by + bh - 14, s = 1.42;   // px per millimetre
    const pxm = v => ox + v * s, pym = v => oy - v * s;
    // the block, its datum corner and its axes
    E.rrect(ctx, ox, pym(100), 100 * s, 100 * s, 3, { fill: 'rgba(44,88,120,0.35)', stroke: '#5D8CA9', lw: 1.4, a: ia });
    for (let v = 50; v < 100; v += 50) {
      E.line(ctx, pxm(v), pym(0), pxm(v), pym(100), { w: 1, color: '#3A5D7C', a: 0.7 * ia });
      E.line(ctx, pxm(0), pym(v), pxm(100), pym(v), { w: 1, color: '#3A5D7C', a: 0.7 * ia });
    }
    E.line(ctx, pxm(0), pym(0), pxm(112), pym(0), { w: 1.8, color: C.cyan, a: ia });
    E.arrow(ctx, pxm(112), pym(0), 0, 9, C.cyan, ia);
    E.line(ctx, pxm(0), pym(0), pxm(0), pym(112), { w: 1.8, color: C.mint, a: ia });
    E.arrow(ctx, pxm(0), pym(112), -Math.PI / 2, 9, C.mint, ia);
    E.text(ctx, 'X', pxm(112) + 12, pym(0) + 6, { size: 18, family: TECH, weight: 600, color: C.cyan, a: ia });
    E.text(ctx, 'Y', pxm(0), pym(112) - 12, { size: 18, family: TECH, weight: 600, color: C.mint, a: ia, align: 'center' });
    // the tool at the programmed point
    const qx = pxm(50), qy = pym(30);
    ctx.save();
    ctx.setLineDash([4, 5]);
    E.line(ctx, qx, qy, qx, pym(0), { w: 1, color: C.cyan, a: 0.45 * ia });
    E.line(ctx, qx, qy, pxm(0), qy, { w: 1, color: C.mint, a: 0.45 * ia });
    ctx.restore();
    E.circle(ctx, qx, qy, 6, { fill: C.ink, a: ia });
    E.circle(ctx, qx, qy, 13, { stroke: C.cyan, lw: 1.4, a: 0.55 * ia });
    E.text(ctx, 'X50  Y30', qx + 22, qy - 14, { size: 19, family: TECH, weight: 600, color: C.ink, a: ia, ls: 1 });
    E.text(ctx, '0,0', pxm(0) - 8, pym(0) + 22, { size: 16, family: TECH, weight: 600, color: C.mint, a: ia, align: 'right' });
  }

  M.particles(ctx, W, H, t, { n: 20, seed: 19, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 58 });

  // live values, and the two examples from the narration
  const va = E.easeOut(p(t, 1.0, 0.8));
  valueStack(ctx, 116, 446, va, vals, { size: 40, gap: 56 });
  const ex = E.easeOut(p(t, b3 + 0.4, 0.8));
  if (ex > 0) {
    E.line(ctx, 116, 596, 116 + 240 * ex, 596, { w: 2, color: C.cyan, a: 0.4 });
    E.tag(ctx, 'EXAMPLE 1', 116, 630, ex, { size: 16, col: C.mint, ls: 4 });
    E.text(ctx, 'X 50    Y 30    Z 10', 116, 660, { size: 24, family: TECH, weight: 600, color: C.dim, a: ex, ls: 2 });
    E.tag(ctx, 'EXAMPLE 2', 116, 692, ex, { size: 16, col: C.mint, ls: 4 });
    E.text(ctx, 'X -20   Y 40   Z -5', 116, 722, { size: 24, family: TECH, weight: 600, color: C.dim, a: ex, ls: 2 });
  }
}

/* ============================== 08 · G90 / G91 ============================== */

const PATH = [[0, 0], [50, 30], [80, 50]];

function plotPanel(ctx, x, y, w, h, a, o = {}) {
  const { title, sub, col = C.cyan, mode = 'abs', u = 0 } = o;
  if (a <= 0.01) return;
  E.rrect(ctx, x, y, w, h, 12, { fill: 'rgba(7,16,27,0.92)', stroke: '#2B4C6C', lw: 1.3, a });
  E.tag(ctx, title, x + 26, y + 36, a, { size: 22, col, ls: 5 });
  E.tag(ctx, sub, x + w - 26, y + 36, a * 0.9, { size: 15, col: C.faint, ls: 3, align: 'right' });

  const gx = x + 70, gy = y + 86, gw = w - 130, gh = h - 132;
  const sc = Math.min(gw / 100, gh / 60);
  const px = v => gx + v * sc;
  const py = v => gy + gh - v * sc;

  // grid every 10 mm
  for (let v = 0; v <= 100; v += 10) {
    E.line(ctx, px(v), py(0), px(v), py(60), { w: 1, color: '#22405C', a: 0.7 * a });
  }
  for (let v = 0; v <= 60; v += 10) {
    E.line(ctx, px(0), py(v), px(100), py(v), { w: 1, color: '#22405C', a: 0.7 * a });
  }
  E.line(ctx, px(0), py(0), px(100), py(0), { w: 1.8, color: '#3F6285', a: 0.9 * a });
  E.line(ctx, px(0), py(0), px(0), py(60), { w: 1.8, color: '#3F6285', a: 0.9 * a });
  E.tag(ctx, 'X', px(100) + 8, py(0) + 6, a, { size: 17, col: C.cyan, ls: 2 });
  E.tag(ctx, 'Y', px(0) - 6, py(60) - 10, a, { size: 17, col: C.mint, ls: 2, align: 'right' });
  for (let v = 0; v <= 100; v += 50) {
    E.text(ctx, String(v), px(v), py(0) + 26, { size: 15, family: TECH, weight: 600, color: C.faint, a, align: 'center' });
  }
  for (let v = 0; v <= 60; v += 30) {
    E.text(ctx, String(v), px(0) - 14, py(v) + 5, { size: 15, family: TECH, weight: 600, color: C.faint, a, align: 'right' });
  }

  // path, drawn up to the animated point
  const seg = [[PATH[0], PATH[1]], [PATH[1], PATH[2]]];
  const head = u * 2;
  ctx.save();
  seg.forEach(([A, Bv], i) => {
    if (head <= i) return;
    const f = M.clamp(head - i);
    const ex = M.lerp(A[0], Bv[0], f), ey = M.lerp(A[1], Bv[1], f);
    E.line(ctx, px(A[0]), py(A[1]), px(ex), py(ey), { w: 3.4, color: col, a: 0.95 * a });
    if (f >= 1) {
      E.circle(ctx, px(Bv[0]), py(Bv[1]), 5, { fill: col, a });
    }
  });
  ctx.restore();

  // the moving tool
  const p0 = M.clamp(head);
  const A = p0 < 1 ? PATH[0] : PATH[1];
  const Bv = p0 < 1 ? PATH[1] : PATH[2];
  const f = p0 < 1 ? p0 : p0 - 1;
  const tx = M.lerp(A[0], Bv[0], f), ty = M.lerp(A[1], Bv[1], f);
  if (a > 0.5) {
    E.circle(ctx, px(tx), py(ty), 9, { fill: 'rgba(63,216,242,0.22)', a });
    E.circle(ctx, px(tx), py(ty), 5, { fill: C.ink, a });
    E.line(ctx, px(tx) - 16, py(ty), px(tx) + 16, py(ty), { w: 1, color: C.cyan, a: 0.4 * a });
    E.line(ctx, px(tx), py(ty) - 16, px(tx), py(ty) + 16, { w: 1, color: C.cyan, a: 0.4 * a });
  }

  // direction chevrons, so each move reads as a distance and a direction
  seg.forEach(([A, Bv], i) => {
    if (head <= i) return;
    const f = M.clamp(head - i);
    for (const k of [0.35, 0.72]) {
      if (f < k) continue;
      const ex = M.lerp(A[0], Bv[0], k), ey = M.lerp(A[1], Bv[1], k);
      const ang = Math.atan2(-(Bv[1] - A[1]), Bv[0] - A[0]);
      E.arrow(ctx, px(ex), py(ey), ang, 9, col, 0.85 * a);
    }
  });

  // labels: absolute positions, or incremental steps
  if (mode === 'abs') {
    [[1, 'X50 Y30'], [2, 'X80 Y50']].forEach(([i, lab]) => {
      if (head < i) return;
      const vx = PATH[i][0], vy = PATH[i][1];
      E.text(ctx, lab, px(vx) + 18, py(vy) + 28, {
        size: 19, family: TECH, weight: 600, color: i === 2 ? C.ink : C.dim, a, ls: 1,
      });
    });
  } else {
    if (head > 0.15) {
      const lx = (px(0) + px(50)) / 2 - 6, ly = (py(0) + py(30)) / 2 - 18;
      E.text(ctx, 'X+50  Y+30', lx, ly, { size: 19, family: TECH, weight: 600, color: C.ink, a, align: 'center', ls: 1 });
    }
    if (head > 1.15) {
      const lx = (px(50) + px(80)) / 2 - 6, ly = (py(30) + py(50)) / 2 - 18;
      E.text(ctx, 'X+30  Y+20', lx, ly, { size: 19, family: TECH, weight: 600, color: C.ink, a, align: 'center', ls: 1 });
    }
  }
}

function shotG90(ctx, t, s) {
  const B = s.beats;
  const b2 = B[2] ?? 11, b5 = B[5] ?? 26;
  const head = E.easeOut(p(t, b2 - 0.4, 5.2)) * 2;

  E.tag(ctx, s.part, 116, 112, 0.9, { size: 24, col: C.mint, ls: 8 });
  M.reveal(ctx, 'ABSOLUTE AND INCREMENTAL', 112, 186, {
    t, start: 0.25, gap: 0.07, size: 56, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 0.2, 0.6)),
  });
  E.text(ctx, 'TWO WAYS TO SAY WHERE THE TOOL GOES', 116, 224, {
    size: 20, family: TECH, weight: 600, color: C.faint, ls: 4, a: E.easeOut(p(t, 0.7, 0.8)),
  });

  const a = E.easeOut(p(t, 0.5, 0.9));
  plotPanel(ctx, 96, 256, 824, 456, a, { title: 'G90  ·  ABSOLUTE', sub: 'ALL FROM THE WORK ORIGIN', col: C.cyan, mode: 'abs', u: head / 2 });
  plotPanel(ctx, 1000, 256, 824, 456, a, { title: 'G91  ·  INCREMENTAL', sub: 'EACH FROM THE LAST POINT', col: C.mint, mode: 'inc', u: head / 2 });

  // live tool position, in the program block rather than on the plot
  const p0 = M.clamp(head);
  const A = p0 < 1 ? PATH[0] : PATH[1];
  const Bv = p0 < 1 ? PATH[1] : PATH[2];
  const f = p0 < 1 ? p0 : p0 - 1;
  const tx = M.lerp(A[0], Bv[0], f), ty = M.lerp(A[1], Bv[1], f);
  const live = `X ${tx.toFixed(1)}   Y ${ty.toFixed(1)}`;

  const prog = (x, y, lines, col, active) => {
    E.rrect(ctx, x, y, 700, 180, 10, { fill: 'rgba(6,14,24,0.9)', stroke: '#2A4762', lw: 1.2, a });
    E.tag(ctx, 'PROGRAM', x + 24, y + 30, a * 0.9, { size: 15, col: C.faint, ls: 4 });
    E.text(ctx, live, x + 676, y + 30, { size: 19, family: TECH, weight: 600, color: col, a, align: 'right', ls: 2 });
    lines.forEach((ln, i) => {
      const on = i === active;
      if (on) E.rrect(ctx, x + 10, y + 48 + i * 34, 680, 32, 5, { fill: 'rgba(63,216,242,0.10)', stroke: null, a });
      E.text(ctx, ln, x + 26, y + 72 + i * 34, {
        size: 24, family: TECH, weight: 600,
        color: on ? C.ink : i === 0 ? col : C.faint, a, ls: 2,
      });
    });
  };
  prog(96, 736, ['G90', 'X0   Y0', 'X50  Y30', 'X80  Y50'], C.cyan, t < b2 - 0.4 ? 0 : Math.min(3, 1 + Math.floor(head)));
  prog(1000, 736, ['G91', 'X+50  Y+30', 'X+30  Y+20'], C.mint, t < b2 - 0.4 ? 0 : Math.min(2, 1 + Math.floor(head)));

  const fa = E.easeOut(p(t, b5, 0.9));
  if (fa > 0) {
    E.line(ctx, 1516, 222, 1824, 222, { w: 2, color: C.mint, a: 0.5 * fa });
    E.text(ctx, 'SAME PATH  ·  SAME END POINT', 1824, 208, {
      size: 19, family: TECH, weight: 600, color: C.mint, a: fa, ls: 3, align: 'right',
    });
    E.text(ctx, 'DIFFERENT NUMBERS', 1824, 250, {
      size: 19, family: TECH, weight: 600, color: C.dim, a: fa, ls: 3, align: 'right',
    });
  }
}

/* ============================== 09 · workpiece setup ============================== */

function shotSetup(ctx, t, s) {
  const B = s.beats;
  const clamp = M.ease.inOutCubic(p(t, (B[3] ?? 16) - 1.0, 2.2));
  const chip = 1 - M.clamp((t - (B[1] ?? 6)) / 1.2);
  const cam = M.camRig(
    { yaw: 0.60, pitch: 0.28, dist: 10.6, target: [0, -1.35, 0.35] },
    { yaw: 0.40, pitch: 0.23, dist: 12.0, target: [0, -1.28, 0.32] },
    M.clamp(t / 32),
  );
  const proj = M.projector(cam, W, H);
  const shift = [400, 90];
  const st = setupRig(t, { clamp, chip });
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.6, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 11, step: 0.9, y: -3.0, alpha: 0.09 }), ...st.meshes], {
    fog: [10, 26], edgeAlpha: 0.32, stroke: '#CFE6FF', lw: 1.32,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();

  M.particles(ctx, W, H, t, { n: 18, seed: 21, alpha: 0.15, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 58 });

  const steps = [
    'Clean the table and the part',
    'Set the part on parallels',
    'Clamp with a vise or fixture',
    'Keep the force over the supports',
    'Tap down, check with an indicator',
    'Clamp firm, never distorted',
  ];
  const act = Math.max(0, Math.min(5, B.findLastIndex(b => b <= t)));
  steps.forEach((txt, i) => {
    const a = E.easeOut(p(t, 0.9 + i * 0.5, 0.6));
    if (a <= 0) return;
    const y = 462 + i * 62;
    const on = i === act;
    E.circle(ctx, 138, y - 8, 13, {
      fill: on ? 'rgba(63,216,242,0.16)' : 'rgba(8,18,30,0.5)',
      stroke: on ? C.cyan : '#2A4762', lw: 1.4, a,
    });
    E.text(ctx, String(i + 1), 138, y - 1, {
      size: 18, family: TECH, weight: 600, color: on ? C.cyan : C.faint, a, align: 'center',
    });
    E.text(ctx, txt, 170, y - 1, {
      size: 24, family: TECH, weight: 600, color: on ? C.ink : C.dim, a, ls: 1.5,
    });
  });

  // chip callout: the reason for the cleaning step
  const ca = E.easeOut(p(t, 0.8, 0.8)) * M.clamp(chip * 2);
  if (ca > 0.02) {
    const q = proj(st.anchors.chip);
    if (q.vis) {
      const mx = q.x + shift[0], my = q.y + shift[1];
      const lx = Math.max(900, mx - 320), ly = Math.max(300, my - 170);
      E.circle(ctx, mx, my, 16, { stroke: C.bad, lw: 2, a: ca });
      E.line(ctx, mx - 10, my - 12, lx + 210, ly + 14, { w: 1.2, color: C.bad, a: 0.55 * ca });
      E.tag(ctx, 'A CHIP TILTS THE PART', lx, ly, ca, { size: 19, col: C.bad, ls: 3 });
      E.tag(ctx, 'CLEAN IT FIRST', lx, ly + 26, ca * 0.9, { size: 15, col: C.faint, ls: 3 });
    }
  }

  // dial indicator inset: a real check, not a promise
  const ia = E.easeOut(p(t, (B[4] ?? 22), 0.9));
  if (ia > 0) {
    const x = 116, y = 806, w = 300, h = 128;
    E.rrect(ctx, x, y, w, h, 10, { fill: 'rgba(7,16,27,0.92)', stroke: '#2B4C6C', lw: 1.2, a: ia });
    E.tag(ctx, 'DIAL INDICATOR', x + 18, y + 28, ia, { size: 15, col: C.faint, ls: 4 });
    const cx = x + 78, cy = y + 78, r = 40;
    E.circle(ctx, cx, cy, r, { stroke: '#4E7396', lw: 1.6, a: ia });
    for (let i = 0; i <= 10; i++) {
      const ang = -Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      E.line(ctx, cx + Math.cos(ang) * (r - 8), cy + Math.sin(ang) * (r - 8), cx + Math.cos(ang) * r, cy + Math.sin(ang) * r,
        { w: 1, color: '#4E7396', a: ia });
    }
    const need = -0.35 + Math.sin(t * 1.6) * 0.10 - clamp * 0.02;
    E.line(ctx, cx, cy, cx + Math.cos(need) * (r - 12), cy + Math.sin(need) * (r - 12), { w: 2, color: C.cyan, a: ia });
    E.text(ctx, '0.01 mm', x + w - 18, y + 74, { size: 22, family: TECH, weight: 600, color: C.ink, a: ia, align: 'right', ls: 1 });
    E.text(ctx, 'ON THE TOP FACE', x + w - 18, y + 100, { size: 14, family: TECH, weight: 600, color: C.faint, a: ia, align: 'right', ls: 3 });
  }

  E.tag(ctx, 'WORKHOLDING IS PART OF THE PROGRAM', 116, 962, E.easeOut(p(t, 1.2, 0.8)) * 0.95,
    { size: 17, col: C.mint, ls: 4 });
}

/* ============================== 10 · work offsets ============================== */

const PARTS = [
  { x: -1.05, z: -0.20, g: 'G54' },
  { x: 0.40, z: -0.20, g: 'G55' },
  { x: 1.85, z: -0.20, g: 'G56' },
];
const partOrigin = q => [q.x - 0.45, WORK.top, q.z - 0.45];

function shotOffsets(ctx, t, s) {
  const B = s.beats;
  const b2 = B[2] ?? 11, b3 = B[3] ?? 16, b5 = B[5] ?? 25;
  const selT = Math.max(0, t - (b3 - 0.6));
  const sel = M.clamp(Math.floor(selT / 5.2), 0, 2);
  const prev = Math.max(0, sel - 1);
  const blend = M.ease.inOutCubic(M.clamp((selT % 5.2) / 1.3));

  // the same tool path, run on the part that owns the active offset
  const at = (q, tt) => [q.x + Math.sin(tt * 1.15) * 0.27, q.z + Math.cos(tt * 1.15) * 0.27];
  const P = at(PARTS[sel], t), Q = at(PARTS[prev], t);
  const x = M.lerp(Q[0], P[0], blend);
  const z = M.lerp(Q[1], P[1], blend);
  const tip = WORK.top + 0.02;

  const cam = M.camRig(
    { yaw: 0.44, pitch: 0.38, dist: 12.4, target: [0, -1.15, -0.05] },
    { yaw: 0.33, pitch: 0.34, dist: 11.9, target: [0, -1.12, -0.05] },
    M.clamp(t / 32),
  );
  const proj = M.projector(cam, W, H);
  const shift = [405, 20];
  const st = millRig(t, { x, z, tip, work: false });
  const parts = [];
  for (const q of PARTS) {
    parts.push(box(q.x, -1.11, q.z, 0.9, 0.98, 0.9, MAT.work));
    parts.push(box(q.x, -0.612, q.z, 0.9, 0.016, 0.9, MAT.cut));
  }

  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 13, step: 1.0, y: -3.0, alpha: 0.09 }), ...st.meshes, ...parts], {
    fog: [12, 30], edgeAlpha: 0.31, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.36, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.8);

  // one path drawn on every part: same program, different zero
  const la = E.easeOut(p(t, 0.5, 0.9));
  const pa = E.easeOut(p(t, 0.8, 1.2));
  PARTS.forEach((q, i) => {
    const o = partOrigin(q);
    const on = i === sel;
    const a = pa * (on ? 1 : 0.4);
    const pts = [];
    for (let k = 0; k <= 36; k++) {
      const ang = (k / 36) * TAU * 0.8 + 0.4;
      pts.push([q.x + Math.cos(ang) * 0.27, WORK.top + 0.02, q.z + Math.sin(ang) * 0.27]);
    }
    trail(ctx, proj, pts, { col: C.cyan, a, shift, w: on ? 3.4 : 2.2 });
    marker(ctx, proj, o, { a: la * (on ? 1 : 0.45), col: on ? C.mint : C.faint, shift });
    const qq = proj([o[0], WORK.top - 0.72, o[2] + 0.48]);
    if (qq.vis) {
      E.text(ctx, q.g, qq.x + shift[0], qq.y + shift[1], {
        size: on ? 28 : 24, family: TECH, weight: 600, color: on ? C.ink : C.dim, a: la * (on ? 1 : 0.8), align: 'center', ls: 2,
      });
    }
  });

  sectionHead(ctx, s, t, { size: 50 });
  E.text(ctx, 'THE SAME PROGRAM, REFERENCED TO SIX ZEROS', 116, 316, {
    size: 20, family: TECH, weight: 600, color: C.faint, ls: 3, a: E.easeOut(p(t, 0.8, 0.8)),
  });

  const rows = [
    ['SIX STANDARD OFFSETS', 'G54 to G59, stored in the control.'],
    ['ONE ZERO PER PART', 'Each fixture keeps its own datum.'],
    ['SELECT IT, THEN CUT', 'The program uses the active offset.'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 2.8, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 116, 424 + i * 72, 640, h, sub, a, i === 0 && t > b2, { size: 22, subSize: 17 });
  });

  // controller screen: the six offsets, with the active one lit
  const sa = E.easeOut(p(t, 1.0, 0.9));
  if (sa > 0) {
    const x0 = 116, y0 = 626, w = 470, h = 300;
    E.rrect(ctx, x0, y0, w, h, 10, { fill: 'rgba(5,13,23,0.93)', stroke: '#2B4C6C', lw: 1.3, a: sa });
    E.tag(ctx, 'WORK OFFSETS  ·  X VALUE', x0 + 20, y0 + 30, sa, { size: 15, col: C.faint, ls: 4 });
    for (let i = 0; i < 6; i++) {
      const on = i === sel;
      const yy = y0 + 52 + i * 32;
      if (on) E.rrect(ctx, x0 + 12, yy - 6, w - 24, 30, 5, { fill: 'rgba(63,216,242,0.10)', stroke: null, a: sa });
      E.text(ctx, 'G' + (54 + i), x0 + 24, yy + 16, {
        size: 21, family: TECH, weight: 600, color: on ? C.cyan : C.faint, a: sa, ls: 2,
      });
      const q = PARTS[i];
      const val = q ? fmt(mcs(...partOrigin(q))[0]) : 'NOT SET';
      E.text(ctx, val, x0 + w - 22, yy + 16, {
        size: 18, family: TECH, weight: 600, color: on ? C.ink : C.faint, a: sa, align: 'right', ls: 1,
      });
    }
    E.line(ctx, x0 + 20, y0 + h - 44, x0 + w - 20, y0 + h - 44, { w: 1, color: '#2A4762', a: 0.8 * sa });
    E.tag(ctx, 'ACTIVE OFFSET', x0 + 20, y0 + h - 16, sa, { size: 15, col: C.mint, ls: 3 });
    E.text(ctx, 'G' + (54 + sel), x0 + w - 20, y0 + h - 10, {
      size: 24, family: TECH, weight: 600, color: C.mint, a: sa, align: 'right', ls: 2,
    });
  }

  const o = partOrigin(PARTS[sel]);
  const wv = [(x - o[0]) * MM, (z - o[2]) * MM, (tip - o[1]) * MM];
  coordBar(ctx, 900, 96, 940, E.easeOut(p(t, 0.7, 0.8)), {
    title: 'WORK POSITION  ·  G' + (54 + sel), vals: wv, accent: C.mint,
  });

  E.tag(ctx, 'SAME PATH  ·  DIFFERENT ZERO', 900, 948, E.easeOut(p(t, b5, 0.9)),
    { size: 18, col: C.mint, ls: 3, align: 'right' });
}

/* ============================== 11 · outro ============================== */

function finishedFlange() {
  const profile = [
    [0, 0], [0.86, 0], [0.86, 0.10], [0.80, 0.14], [0.80, 0.28],
    [0.56, 0.32], [0.56, 0.62], [0.48, 0.66], [0.48, 0.86], [0.30, 0.90],
    [0.30, 1.02], [0, 1.02],
  ];
  return M.lathe(profile, { seg: 30, color: '#4C8AA8' });
}

function shotOutro(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.70, pitch: 0.20, dist: 10.8, target: [0.1, -0.9, 0.25] },
    { yaw: 0.40, pitch: 0.20, dist: 14.2, target: [0.35, -0.95, 0.30] },
    M.ease.inOutCubic(p(t, 0.2, 16)),
  );
  const proj = M.projector(cam, W, H);
  const shift = [455, 30];
  const tip = M.lerp(-0.70, 0.30, M.ease.inOutCubic(p(t, 0.4, 9)));
  const st = millRig(t, { x: 0.55, z: 0.30, tip, spinRate: 7 });
  const flange = finishedFlange();
  flange.model = M.model({ pos: [2.15, WORK.top + 0.02, 0.85] });

  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -2.95, 0.3], r: 4.8, alpha: 0.42 });
  M.draw3d(ctx, proj, [M.grid({ size: 13, step: 1.0, y: -3.0, alpha: 0.10 }), ...st.meshes, flange], {
    fog: [12, 30], edgeAlpha: 0.33, stroke: '#D7EBFF', lw: 1.4,
    glow: 'rgba(63,216,242,0.18)', specular: 0.4, specPow: 28,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, 0.6 * (1 - p(t, 2.6, 4)));

  M.lightRays(ctx, W, H, { x: W * 0.76, y: H * 0.3, count: 5, len: H * 1.05, alpha: 0.024, spread: 1.2, t });
  M.particles(ctx, W, H, t, { n: 26, seed: 30, alpha: 0.22, rise: 13, color: '#A8ECFF' });

  const a1 = E.easeOut(p(t, 0.2, 0.8));
  E.tag(ctx, 'MR. IDRISS  ·  ENGINEERING', 120, 196, a1, { size: 24, col: C.mint, ls: 7 });
  E.line(ctx, 120, 224, 120 + 70 * a1, 224, { w: 2.5, color: C.cyan, a: 0.65 });

  M.reveal(ctx, 'Thanks for Watching!', 116, 330, {
    t, start: 0.35, gap: 0.09, size: 78, family: TECH, weight: 600, color: C.ink, ls: 1, a: a1,
  });
  E.line(ctx, 120, 380, 120 + 420 * E.easeOut(p(t, 0.9, 0.9)), 380, { w: 2.4, color: C.cyan, a: 0.4 });

  const sub = E.easeOut(p(t, (B[2] ?? 6), 0.9));
  para(ctx, 'Subscribe to Mr. Idriss for More Engineering Lessons.', 118, 438, {
    size: 28, maxW: 720, color: C.dim, a: sub, lh: 1.38,
  });

  const na = E.easeOut(p(t, (B[3] ?? 12), 0.9));
  if (na > 0) {
    E.rrect(ctx, 116, 560, 812, 316, 12, { fill: 'rgba(9,22,36,0.9)', stroke: '#2A5C7C', lw: 1.4, a: na });
    E.tag(ctx, 'UP NEXT', 148, 600, na, { size: 18, col: C.mint, ls: 5 });
    para(ctx, 'Coming Next: Module 2 – CNC Tools and Cutting Parameters', 148, 646, {
      size: 27, family: TECH, weight: 600, color: C.ink, maxW: 744, a: na, lh: 1.24,
    });
    E.line(ctx, 148, 708, 148 + 320 * na, 708, { w: 1.8, color: '#2A5C7C', a: 0.9 * na });
    para(ctx, 'Lesson 04 – Cutting Tools and Tool Selection', 148, 766, {
      size: 30, family: TECH, weight: 600, color: C.ink, maxW: 744, a: na, lh: 1.24,
    });
    E.line(ctx, 148, 828, 148 + 400 * na, 828, { w: 2, color: C.cyan, a: 0.4 });
  }
  void s;
}

/* ============================== cut list / compositor ============================== */

const SHOT = {
  hook: shotHook, axes: shotAxes, signs: shotSigns, mcs: shotMcs, wcs: shotWcs,
  zeros: shotZeros, cartesian: shotCartesian, g90g91: shotG90, setup: shotSetup,
  offsets: shotOffsets, outro: shotOutro,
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
  const out = process.env.OUT || 'videos/cnc3_silent.mp4';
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
