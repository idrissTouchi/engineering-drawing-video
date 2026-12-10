/**
 * LESSON 04 — Cutting Tools and Tool Selection.
 *
 * Module 2 opens here. Same pipeline, palette, type, chrome and score as
 * Lessons 01-03; the picture is locked to the narration (cnc4vo/timing.json),
 * and every tool on screen is a real solid: a revolved profile for a cutter,
 * an extruded polygon for an insert, a box for a holder.
 *
 *   node cnc4.mjs                              -> videos/cnc4_silent.mp4
 *   MODE=dump TIMES=4,60,150 DUMP=frames node cnc4.mjs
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

const script = JSON.parse(fs.readFileSync(process.env.SCRIPT || 'cnc4_script.json', 'utf8'));
const timing = JSON.parse(fs.readFileSync(process.env.TIMING || 'cnc4vo/timing.json', 'utf8'));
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
  cut: '#79B9D2', holder: '#2F5873', dark: '#12283A', panel: '#0B1B2A',
};
const TOOL = {
  hss: '#AFC3D4', carbide: '#C9A257', ceramic: '#D7DEE6',
  edge: '#E6F3FF', insert: '#C9A257', insertC: '#B9C7D4',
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

const setModel = (m, o) => { m.model = M.model(o); return m; };

/* ---------- cutter profiles: one profile drives 3D and 2D ---------- */

const ballProfile = (() => {
  const q = [[0, 0]];
  for (let i = 1; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    q.push([0.30 * Math.cos(a), 0.30 + 0.30 * Math.sin(a)]);
  }
  q.push([0.30, 1.05], [0.32, 1.09], [0.32, 1.22], [0.21, 1.26], [0.21, 1.95], [0, 1.95]);
  return q;
})();

const tapProfile = (() => {
  const q = [[0, 0], [0.22, 0], [0.22, 0.06]];
  for (let y = 0.06; y < 1.12; y += 0.075) q.push([0.30, y], [0.255, y + 0.045]);
  q.push([0.255, 1.18], [0.33, 1.24], [0.33, 1.92], [0, 1.92]);
  return q;
})();

const PROFILES = {
  flat: [[0, 0], [0.29, 0], [0.30, 0.03], [0.30, 1.05], [0.32, 1.09], [0.32, 1.22], [0.21, 1.26], [0.21, 1.95], [0, 1.95]],
  ball: ballProfile,
  corner: [[0, 0.07], [0.24, 0.07], [0.29, 0.02], [0.30, 0.13], [0.30, 1.05], [0.32, 1.09], [0.32, 1.22], [0.21, 1.26], [0.21, 1.95], [0, 1.95]],
  face: [[0, 0], [0.80, 0], [0.80, 0.10], [0.92, 0.16], [0.92, 0.40], [0.40, 0.46], [0.40, 0.86], [0, 0.86]],
  drill: [[0, 0], [0.07, 0.16], [0.28, 0.34], [0.28, 1.20], [0.33, 1.26], [0.33, 1.90], [0, 1.90]],
  reamer: [[0, 0], [0.19, 0], [0.19, 0.04], [0.27, 0.08], [0.27, 1.15], [0.32, 1.20], [0.32, 1.90], [0, 1.90]],
  tap: tapProfile,
};

function toolMesh(kind, color) {
  const prof = PROFILES[kind] || PROFILES.flat;
  const col = color || (kind === 'face' ? MAT.steel : TOOL.carbide);
  return M.lathe(prof, { seg: kind === 'face' ? 44 : 34, color: col });
}

function holderMesh() {
  return M.lathe([[0, 0], [0.34, 0], [0.42, 0.14], [0.42, 0.50], [0.30, 0.58], [0.30, 0.66], [0, 0.66]], { seg: 24, color: MAT.holder });
}

/* ---------- indexable inserts ---------- */

const INS = {
  C: { pts: [[0.90, 0], [0, 0.62], [-0.90, 0], [0, -0.62]], deg: '80°' },
  D: { pts: [[1.00, 0], [0, 0.45], [-1.00, 0], [0, -0.45]], deg: '55°' },
  V: { pts: [[1.12, 0], [0, 0.28], [-1.12, 0], [0, -0.28]], deg: '35°' },
  S: { pts: [[0.78, 0.78], [-0.78, 0.78], [-0.78, -0.78], [0.78, -0.78]], deg: '90°' },
  T: { pts: [[0, 0.90], [-0.80, -0.45], [0.80, -0.45]], deg: '60°' },
  R: { pts: M.circlePoints(0.80, 40), deg: 'ROUND' },
};
const INS_ORDER = ['C', 'D', 'V', 'S', 'T', 'R'];

function insertMesh(id, scale = 1, color = TOOL.insert) {
  const s = INS[id] || INS.C;
  const hole = [M.circlePoints(0.19, 22)];
  return M.extrude(s.pts.map(([x, y]) => [x * scale, y * scale]), 0.15 * scale, { holes: hole, color });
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

function trail(ctx, proj, pts, { col = C.cyan, a = 1, w = 3.4, shift = [0, 0] } = {}) {
  if (a <= 0 || pts.length < 2) return;
  for (let i = 1; i < pts.length; i++) {
    const q0 = proj(pts[i - 1]), q1 = proj(pts[i]);
    if (!q0.vis || !q1.vis) continue;
    const f = i / (pts.length - 1);
    E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1],
      { w: w * (0.35 + 0.65 * f), color: col, a: a * (0.10 + 0.75 * f) });
  }
}

/** A helical flute on a cutter, in world space. */
function helix(ctx, proj, base, ang, r, y0, y1, turns, phase, o = {}) {
  const { col = TOOL.edge, a = 0.5, w = 1.8, seg = 40, shift = [0, 0] } = o;
  let prev = null;
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, th = phase + u * turns * TAU + ang;
    const q = proj([base[0] + Math.cos(th) * r, base[1] + y0 + (y1 - y0) * u, base[2] + Math.sin(th) * r]);
    if (prev && q.vis && prev.vis) E.line(ctx, prev.x + shift[0], prev.y + shift[1], q.x + shift[0], q.y + shift[1], { w, color: col, a });
    prev = q;
  }
}

/** Straight flute on a reamer or tap. */
function straightFlute(ctx, proj, base, ang, r, y0, y1, o = {}) {
  const { col = TOOL.edge, a = 0.45, w = 1.6 } = o;
  const k = [Math.cos(ang + Math.PI / 2) * 0.12, Math.sin(ang + Math.PI / 2) * 0.12];
  const A = [base[0] + Math.cos(ang) * r, base[1] + y0, base[2] + Math.sin(ang) * r];
  const B = [base[0] + Math.cos(ang) * r + k[0], base[1] + y1, base[2] + Math.sin(ang) * r + k[1]];
  const qa = proj(A), qb = proj(B);
  if (qa.vis && qb.vis) E.line(ctx, qa.x, qa.y, qb.x, qb.y, { w, color: col, a });
}

/* ============================== text helpers ============================== */

function wrap(ctx, str, size, weight, family, ls, maxW) {
  const words = str.split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (line && E.measure(ctx, test, size, weight, family, ls) > maxW) { out.push(line); line = w; }
    else line = test;
  }
  if (line) out.push(line);
  return out;
}

function para(ctx, str, x, y, o = {}) {
  const { size = 30, weight = 400, family = SANS, color = C.dim, ls = 0, maxW = 640, lh = 1.36, a = 1, align = 'left' } = o;
  const lines = wrap(ctx, str, size, weight, family, ls, maxW);
  lines.forEach((ln, i) => E.text(ctx, ln, x, y + i * size * lh, { size, weight, family, color, a, align, ls }));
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
  const { x = 116, y = 118, size = 58 } = o;
  E.tag(ctx, s.part, x, y, 0.9, { size: 24, col: C.mint, ls: 8 });
  const parts = s.title.split(' · ');
  parts.forEach((line, i) => {
    M.reveal(ctx, line, x - 4, y + 78 + i * size * 1.03, {
      t, start: 0.28 + i * 0.12, gap: 0.07, size, family: TECH, weight: 600,
      color: i === 0 ? C.ink : C.cyan, ls: 2, a: E.easeOut(p(t, 0.2, 0.6)),
    });
  });
  const y2 = y + 78 + (parts.length - 1) * size * 1.03 + size * 0.42;
  E.line(ctx, x + 4, y2, x + 4 + 300 * E.easeOut(p(t, 0.8, 0.9)), y2, { w: 2.5, color: C.cyan, a: 0.42 });
  return y2 + 34;
}

function rowItem(ctx, x, y, w, title, sub, a, on, o = {}) {
  const { size = 24, subSize = 18, col = C.cyan } = o;
  if (a <= 0) return;
  E.rrect(ctx, x, y - 32, w, 64, 8, {
    fill: on ? 'rgba(63,216,242,0.09)' : 'rgba(8,18,30,0.45)',
    stroke: on ? col : '#2A4762', lw: on ? 1.8 : 1, a,
  });
  E.text(ctx, title, x + 18, y - 1, { size, family: TECH, weight: 600, color: on ? C.ink : C.dim, ls: 2, a });
  E.text(ctx, sub, x + 18, y + 22, { size: subSize, family: SANS, color: on ? C.mint : C.faint, a: 0.95 * a });
}

/* ============================== 2D tool drawings ============================== */

/** Mirrored silhouette of a revolved cutter profile. */
function drawTool2D(ctx, kind, cx, yBase, scale, a, col, lw = 2.6) {
  if (a <= 0) return;
  const prof = PROFILES[kind] || PROFILES.flat;
  const pts = prof.map(([r, y]) => [cx + r * scale, yBase - y * scale]);
  const left = prof.map(([r, y]) => [cx - r * scale, yBase - y * scale]).reverse();
  ctx.save();
  ctx.globalAlpha = M.clamp(a);
  ctx.beginPath();
  const all = [...left, ...pts];
  all.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(35,60,84,0.72)';
  ctx.fill();
  ctx.strokeStyle = col || '#CBE3F7';
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // flute lines on the cutting body
  const bodyTop = Math.max(...prof.map(q => q[1])) * 0.60;
  ctx.strokeStyle = col || '#CBE3F7';
  ctx.globalAlpha = 0.32 * a;
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) {
    const y0 = 0.05 + i * 0.14 * bodyTop;
    const y1 = y0 + 0.10 * bodyTop;
    const rMax = 0.31 * scale;
    ctx.beginPath();
    ctx.moveTo(cx - rMax, yBase - y0 * scale);
    ctx.lineTo(cx + rMax, yBase - y1 * scale);
    ctx.stroke();
  }
  ctx.restore();
}

function insert2D(ctx, cx, cy, s, id, a, on, col) {
  if (a <= 0) return;
  const sh = INS[id] || INS.C;
  ctx.save();
  ctx.globalAlpha = M.clamp(a);
  ctx.beginPath();
  sh.pts.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x * s, cy - y * s) : ctx.moveTo(cx + x * s, cy - y * s)));
  ctx.closePath();
  ctx.fillStyle = on ? 'rgba(201,162,87,0.30)' : 'rgba(40,66,90,0.55)';
  ctx.fill();
  ctx.strokeStyle = on ? C.amber : (col || '#7EA2BE');
  ctx.lineWidth = on ? 2.4 : 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 0.19 * s, 0, TAU);
  ctx.strokeStyle = '#0B1B2A';
  ctx.lineWidth = Math.max(1.5, 0.07 * s);
  ctx.stroke();
  ctx.restore();
}

/* ============================== 3D assemblies ============================== */

function bench(t, o = {}) {
  const { kind = 'flat', x = 0.3, z = 0.2, tip = 0.1, spin = 0 } = o;
  const meshes = [];
  meshes.push(box(0, -1.62, 0.1, 5.8, 0.32, 3.4, MAT.table));
  meshes.push(box(0, -1.44, 0.1, 5.5, 0.05, 3.1, MAT.steel));
  for (const tz of [-0.7, 0.1, 0.9]) meshes.push(box(0, -1.415, tz, 5.5, 0.03, 0.14, MAT.dark));
  meshes.push(box(x, tip + 3.05, z, 1.15, 0.95, 1.15, MAT.body2));
  meshes.push(box(x, tip + 2.52, z, 0.72, 0.16, 0.72, MAT.steel));
  meshes.push(setModel(holderMesh(), { pos: [x, tip + 1.95, z], rot: [0, spin, 0] }));
  meshes.push(setModel(toolMesh(kind), { pos: [x, tip, z], rot: [0, spin, 0] }));
  meshes.push(box(0, -0.98, 0.35, 2.8, 0.92, 1.7, MAT.work));
  meshes.push(box(0, -0.515, 0.35, 2.8, 0.016, 1.7, MAT.cut));
  return { meshes, tip: [x, tip, z] };
}

function turningToolGroup(base, yaw) {
  const out = [];
  out.push(setModel(box(0, 0.58, 0, 0.6, 0.34, 1.5, MAT.holder), { pos: base, rot: [0, yaw, 0] }));
  out.push(setModel(insertMesh('C', 0.52), { pos: [base[0], base[1] + 0.92, base[2]], rot: [-Math.PI / 2, yaw, 0] }));
  return out;
}

/* ============================== 01 · hook ============================== */

function shotHook(ctx, t, s) {
  const B = s.beats;
  const dive = M.ease.inOutCubic(p(t, 0.4, 2.4));
  const lift = M.ease.inOutCubic(p(t, B[5] ?? 22, 3.0));
  const x = 0.16 + Math.cos(t * 0.72) * 0.55;
  const z = 0.20 + Math.sin(t * 0.72) * 0.28;
  const tip = M.lerp(0.35, -0.60, dive) + lift * 0.95;
  const st = bench(t, { kind: 'flat', x, z, tip, spin: t * 10 });
  const cam = M.camRig(
    { yaw: 0.66, pitch: 0.15, dist: 8.4, target: [0, -0.24, 0.24] },
    { yaw: 0.34, pitch: 0.22, dist: 10.2, target: [0.1, -0.30, 0.2] },
    M.ease.inOutCubic(p(t, 0.2, 20)),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 52];
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.82, 0.2], r: 3.4, alpha: 0.38 });
  M.draw3d(ctx, proj, [M.grid({ size: 11, step: 1.0, y: -1.84, alpha: 0.09 }), ...st.meshes], {
    fog: [10, 26], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.16)', specular: 0.40, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, st.tip, t, shift, tip < -0.46 ? 0.9 : 0);

  // flutes on the visible cutter
  for (let k = 0; k < 4; k++) {
    helix(ctx, proj, [x, tip, z], t * 10, 0.302, 0.05, 1.02, 2.4, k * TAU / 4 + 0.4, { a: 0.35, w: 1.6, shift });
  }

  M.lightRays(ctx, W, H, { x: W * 0.78, y: -90, count: 6, len: H * 1.25, alpha: 0.03, t, spread: 0.8 });
  M.particles(ctx, W, H, t, { n: 26, seed: 6, alpha: 0.20, rise: 11, color: '#A8ECFF' });

  const fadeA = E.easeOut(p(t, 0.3, 0.8)) * (1 - p(t, 6.0, 1.0));
  const fadeB = E.easeOut(p(t, B[3] ?? 13, 0.9));
  hookScrim(ctx, p(t, 0.2, 1.2));
  if (fadeA > 0.01) {
    E.tag(ctx, script.module, 122, 654, fadeA, { size: 23, col: C.mint, ls: 8 });
    E.line(ctx, 122, 678, 122 + 64 * fadeA, 678, { w: 2.4, color: C.cyan, a: 0.7 * fadeA });
    M.reveal(ctx, 'CUTTING TOOLS', 118, 752, { t, start: 0.45, gap: 0.09, size: 64, family: TECH, weight: 600, color: C.ink, ls: 2, a: fadeA });
    M.reveal(ctx, 'AND TOOL SELECTION', 118, 818, { t, start: 0.62, gap: 0.09, size: 64, family: TECH, weight: 600, color: C.cyan, ls: 2, a: fadeA });
    E.tag(ctx, 'CNC MACHINING FUNDAMENTALS', 122, 872, fadeA * 0.95, { size: 21, col: C.dim, ls: 5 });
  }
  if (fadeB > 0.01) {
    E.tag(ctx, 'THE QUESTION', 122, 618, fadeB, { size: 22, col: C.mint, ls: 7 });
    E.line(ctx, 122, 640, 122 + 54 * fadeB, 640, { w: 2.4, color: C.cyan, a: 0.7 * fadeB });
    M.reveal(ctx, 'How do we choose the', 118, 712, { t, start: (B[3] ?? 13) + 0.1, gap: 0.05, size: 52, family: TECH, weight: 600, color: C.ink, ls: 1.5, a: fadeB });
    M.reveal(ctx, 'right cutting tool?', 118, 772, { t, start: (B[3] ?? 13) + 0.4, gap: 0.05, size: 52, family: TECH, weight: 600, color: C.cyan, ls: 1.5, a: fadeB });
    const ans = E.easeOut(p(t, (B[4] ?? 18), 0.9));
    if (ans > 0) E.text(ctx, 'FINISH  ·  TOOL LIFE  ·  SPEED  ·  ACCURACY', 122, 856, { size: 21, family: TECH, weight: 600, color: C.dim, a: ans, ls: 4 });
  }
}

function hookScrim(ctx, a) {
  if (a <= 0.01) return;
  const g = ctx.createLinearGradient(0, 470, 0, H - 40);
  g.addColorStop(0, 'rgba(3,7,13,0)');
  g.addColorStop(0.45, `rgba(3,7,13,${0.55 * a})`);
  g.addColorStop(1, `rgba(3,7,13,${0.86 * a})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 470, 1060, H - 500);
  ctx.restore();
}

/* ============================== 02 · types ============================== */

const RING = [
  ['flat', 'END MILL'], ['face', 'FACE MILL'], ['drill', 'DRILL'],
  ['reamer', 'REAMER'], ['tap', 'TAP'], ['turn', 'TURNING TOOL'],
];

function shotTypes(ctx, t, s) {
  const active = Math.max(0, Math.min(5, Math.floor(t / 4.2)));
  const u = M.clamp((t - active * 4.2) / 0.9);
  const pop = 0.88 + 0.12 * M.ease.outCubic(Math.min(1, u * 1.6));
  const [kind, name] = RING[active];
  const cam = M.camRig(
    { yaw: 0.46, pitch: 0.18, dist: 5.4, target: [0, 0.15, 0] },
    { yaw: 0.24, pitch: 0.20, dist: 5.1, target: [0, 0.18, 0] },
    M.clamp(t / 34),
  );
  const proj = M.projector(cam, W, H);
  const shift = [450, -170];
  const spin = t * 2.6;
  const meshes = [];
  meshes.push(box(0, -1.45, 0, 1.5, 0.18, 1.5, MAT.body2));
  meshes.push(box(0, -1.33, 0, 1.1, 0.08, 1.1, MAT.steel));
  if (kind === 'turn') meshes.push(...turningToolGroup([0, -1.29, 0], 0.8));
  else meshes.push(setModel(toolMesh(kind), { pos: [0, -1.29, 0], rot: [0, spin, 0], scale: pop }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.55, 0], r: 1.9, alpha: 0.34 });
  M.draw3d(ctx, proj, [M.grid({ size: 4.4, step: 0.8, y: -1.56, alpha: 0.08 }), ...meshes], {
    fog: [8, 22], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.25,
    glow: 'rgba(63,216,242,0.16)', specular: 0.40, specPow: 26,
  });
  ctx.restore();
  if (kind === 'flat' || kind === 'ball' || kind === 'corner') {
    for (let k = 0; k < 4; k++) helix(ctx, proj, [0, -1.29, 0], spin, 0.302, 0.06, 1.0, 2.4, k * TAU / 4, { a: 0.30, w: 1.4, shift });
  }
  if (kind === 'drill') {
    for (let k = 0; k < 4; k++) helix(ctx, proj, [0, -1.29, 0], spin, 0.286, 0.36, 1.15, 2.0, k * TAU / 4, { a: 0.26, w: 1.3, shift });
  }

  const q = proj([0, -1.58, 0.9]);
  if (q.vis) E.tag(ctx, name, q.x + shift[0], q.y + shift[1] + 34, 1, { size: 23, col: C.cyan, ls: 4, align: 'center' });

  M.particles(ctx, W, H, t, { n: 18, seed: 8, alpha: 0.16, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 54 });

  RING.forEach(([, nm], i) => {
    const a = E.easeOut(p(t, 0.8 + i * 0.22, 0.55));
    if (a <= 0) return;
    const y = 470 + i * 62;
    const on = i === active;
    E.circle(ctx, 138, y - 8, 12, { fill: on ? 'rgba(63,216,242,0.16)' : 'rgba(8,18,30,0.5)', stroke: on ? C.cyan : '#2A4762', lw: 1.4, a });
    E.text(ctx, nm, 170, y - 1, { size: 23, family: TECH, weight: 600, color: on ? C.ink : C.dim, a, ls: 1.5 });
  });

  E.tag(ctx, 'CHOOSE BY OPERATION, MATERIAL AND GEOMETRY', 116, 900, E.easeOut(p(t, (s.beats[7] ?? 28), 0.9)), { size: 18, col: C.mint, ls: 3 });
}

/* ============================== 03 · mills ============================== */

function shotMills(ctx, t, s) {
  const B = s.beats;
  // 3D: end mill and face mill on pedestals
  const cam = M.camRig(
    { yaw: 0.60, pitch: 0.16, dist: 9.4, target: [0.1, -0.05, 0.2] },
    { yaw: 0.30, pitch: 0.20, dist: 9.0, target: [0.1, -0.02, 0.2] },
    M.clamp(t / 40),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 0];
  const spin = t * 4.2;
  const meshes = [];
  meshes.push(box(-1.05, -1.55, 0.2, 1.1, 0.16, 1.1, MAT.body2));
  meshes.push(box(1.15, -1.55, 0.2, 1.9, 0.16, 1.9, MAT.body2));
  meshes.push(setModel(toolMesh('flat'), { pos: [-1.05, -1.47, 0.2], rot: [0, spin, 0] }));
  meshes.push(setModel(toolMesh('face'), { pos: [1.15, -1.40, 0.2], rot: [0, spin * 0.6, 0] }));
  meshes.push(setModel(holderMesh(), { pos: [-1.05, 0.48, 0.2], rot: [0, spin, 0] }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.66, 0.2], r: 3.0, alpha: 0.32 });
  M.draw3d(ctx, proj, [M.grid({ size: 6, step: 0.9, y: -1.66, alpha: 0.08 }), ...meshes], {
    fog: [9, 24], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.15)', specular: 0.38, specPow: 26,
  });
  ctx.restore();
  for (let k = 0; k < 4; k++) helix(ctx, proj, [-1.05, -1.47, 0.2], spin, 0.302, 0.06, 1.0, 2.4, k * TAU / 4, { a: 0.28, w: 1.4, shift });

  const qe = proj([-1.05, -1.66, 1.0]), qf = proj([1.15, -1.66, 1.2]);
  if (qe.vis) E.tag(ctx, 'END MILL', qe.x + shift[0], qe.y + shift[1] + 34, 0.95, { size: 22, col: C.cyan, ls: 4, align: 'center' });
  if (qf.vis) E.tag(ctx, 'FACE MILL', qf.x + shift[0], qf.y + shift[1] + 34, 0.95, { size: 22, col: C.mint, ls: 4, align: 'center' });

  M.particles(ctx, W, H, t, { n: 16, seed: 10, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 52 });

  // three end mill tips, side by side
  const kinds = [['flat', 'FLAT END', 'Square floor, sharp corner'], ['ball', 'BALL NOSE', 'Rounded floor, curved surfaces'], ['corner', 'CORNER RADIUS', 'Small round, stronger corner']];
  kinds.forEach(([kind, name, sub], i) => {
    const a = E.easeOut(p(t, 0.9 + i * 0.6, 0.6));
    if (a <= 0) return;
    const x = 150 + i * 265, yBase = 700;
    E.rrect(ctx, x - 30, 520, 240, 220, 10, { fill: 'rgba(8,19,31,0.72)', stroke: '#2A4762', lw: 1, a });
    drawTool2D(ctx, kind, x + 90, yBase, 74, a, '#CFE6FF', 2.2);
    E.tag(ctx, name, x + 90, 752, a, { size: 18, col: i === 0 ? C.cyan : C.ink, ls: 2, align: 'center' });
    E.text(ctx, sub, x + 90, 778, { size: 14, family: SANS, color: C.faint, a: a * 0.95, align: 'center' });
  });

  // operation chips
  const ops = ['SLOT', 'POCKET', 'CONTOUR', 'FACE'];
  ops.forEach((txt, i) => {
    const a = E.easeOut(p(t, (B[2] ?? 8) + i * 0.35, 0.5));
    if (a <= 0) return;
    const x = 128 + i * 168;
    E.rrect(ctx, x, 828, 150, 44, 7, { fill: i === 3 ? 'rgba(111,242,206,0.10)' : 'rgba(8,18,30,0.6)', stroke: i === 3 ? C.mint : '#2A4762', lw: 1.2, a });
    E.text(ctx, txt, x + 75, 857, { size: 18, family: TECH, weight: 600, color: i === 3 ? C.mint : C.dim, a, align: 'center', ls: 2 });
  });

  E.tag(ctx, 'END MILL FOR SHAPE  ·  FACE MILL FOR FLAT AREA', 116, 936, E.easeOut(p(t, (B[7] ?? 28), 0.9)), { size: 19, col: C.mint, ls: 3 });
}

/* ============================== 04 · holes ============================== */

function holesPanel(ctx, x, y, w, h, a, phase, u) {
  if (a <= 0) return;
  E.rrect(ctx, x, y, w, h, 12, { fill: 'rgba(6,15,26,0.93)', stroke: '#2B4C6C', lw: 1.3, a });
  const bx = x + 54, by = y + 96, bw = w - 108, bh = h - 150;
  const cx = x + w / 2;
  // steel section, with the hole cut through the middle
  const hw = 62;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(44,84,114,0.85)';
  ctx.strokeStyle = '#8FB6CF';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.rect(bx, by, cx - hw / 2 - bx, bh);
  ctx.rect(cx + hw / 2, by, bx + bw - (cx + hw / 2), bh);
  ctx.fill(); ctx.stroke();
  // hatched section marks
  ctx.strokeStyle = 'rgba(143,182,207,0.30)';
  ctx.lineWidth = 1;
  for (let d = -bh; d < bw; d += 16) {
    ctx.beginPath();
    ctx.moveTo(bx + d, by + bh);
    ctx.lineTo(bx + d + bh, by);
    ctx.stroke();
  }
  ctx.fillStyle = '#050C15';
  ctx.fillRect(cx - hw / 2, by, hw, bh);
  ctx.restore();
  // hole centre line
  E.line(ctx, cx, by - 24, cx, by + bh + 24, { w: 1, color: C.faint, a: 0.5 * a, dash: [12, 8, 3, 8] });

  const tipY = by + bh * (0.20 + 0.72 * M.clamp(u));
  const toolA = a;
  // the active tool, in section
  if (phase === 0) {
    // twist drill: point, lips, flutes, shank
    ctx.save();
    ctx.globalAlpha = toolA;
    ctx.strokeStyle = '#DCEBFF';
    ctx.fillStyle = 'rgba(90,120,145,0.85)';
    ctx.lineWidth = 2.2;
    const wTop = 46;
    ctx.beginPath();
    ctx.moveTo(cx, tipY + 18);
    ctx.lineTo(cx - wTop, tipY - 46);
    ctx.lineTo(cx - wTop, by - 140);
    ctx.lineTo(cx + wTop, by - 140);
    ctx.lineTo(cx + wTop, tipY - 46);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // flutes
    ctx.strokeStyle = '#B9D3E6';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      const yy = tipY - 60 - i * 22;
      if (yy < by - 138) break;
      ctx.beginPath();
      ctx.moveTo(cx - wTop + 6, yy);
      ctx.lineTo(cx + wTop - 6, yy - 8);
      ctx.stroke();
    }
    ctx.restore();
    E.tag(ctx, 'DRILL', cx - wTop - 14, tipY - 60, a, { size: 17, col: C.cyan, ls: 3, align: 'right' });
  } else if (phase === 1) {
    // reamer: straight fluted body
    ctx.save();
    ctx.globalAlpha = toolA;
    ctx.strokeStyle = '#DCEBFF';
    ctx.fillStyle = 'rgba(120,140,160,0.85)';
    ctx.lineWidth = 2.2;
    const wTop = 44;
    ctx.beginPath();
    ctx.rect(cx - wTop, tipY - 6, wTop * 2, 150);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#C9DCEA';
    ctx.lineWidth = 1.2;
    for (const xx of [cx - wTop + 10, cx - 8, cx + 8, cx + wTop - 10]) {
      ctx.beginPath(); ctx.moveTo(xx, tipY); ctx.lineTo(xx, tipY + 146); ctx.stroke();
    }
    ctx.restore();
    E.tag(ctx, 'REAMER', cx - wTop - 14, tipY + 40, a, { size: 17, col: C.mint, ls: 3, align: 'right' });
  } else {
    // tap: threaded body inside the hole
    ctx.save();
    ctx.globalAlpha = toolA;
    ctx.strokeStyle = '#DCEBFF';
    ctx.fillStyle = 'rgba(120,140,160,0.9)';
    ctx.lineWidth = 2.2;
    const wTop = 30;
    ctx.beginPath(); ctx.rect(cx - wTop, tipY, wTop * 2, 190); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#FFD08A';
    ctx.lineWidth = 1.4;
    for (let yy = tipY + 10; yy < tipY + 180; yy += 12) {
      ctx.beginPath();
      ctx.moveTo(cx - wTop, yy);
      ctx.lineTo(cx + wTop, yy + 5);
      ctx.stroke();
    }
    ctx.restore();
    // finished internal thread below the tap
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(201,162,87,0.75)';
    ctx.lineWidth = 1.3;
    for (let yy = tipY + 196; yy < by + bh; yy += 12) {
      ctx.beginPath();
      ctx.moveTo(cx - hw / 2, yy);
      ctx.lineTo(cx - hw / 2 + 12, yy + 5);
      ctx.lineTo(cx - hw / 2, yy + 10);
      ctx.moveTo(cx + hw / 2, yy);
      ctx.lineTo(cx + hw / 2 - 12, yy + 5);
      ctx.lineTo(cx + hw / 2, yy + 10);
      ctx.stroke();
    }
    ctx.restore();
    E.tag(ctx, 'TAP', cx - 30 - 14, tipY + 60, a, { size: 17, col: C.amber, ls: 3, align: 'right' });
  }

  E.tag(ctx, 'SECTION', x + 24, y + 40, a * 0.9, { size: 15, col: C.faint, ls: 4 });
  E.text(ctx, phase === 0 ? 'CREATE' : phase === 1 ? 'FINISH' : 'THREAD', x + w - 24, y + 40, {
    size: 16, family: TECH, weight: 600, color: phase === 0 ? C.cyan : phase === 1 ? C.mint : C.amber, a, align: 'right', ls: 3,
  });
  E.tag(ctx, 'ROUGH  ·  OVERSIZE', x + 54, y + h - 26, a * 0.8, { size: 14, col: C.faint, ls: 3 });
}

function shotHoles(ctx, t, s) {
  const B = s.beats;
  const phase = t < (B[3] ?? 12) ? 0 : t < (B[6] ?? 24) ? 1 : 2;
  const kind = phase === 0 ? 'drill' : phase === 1 ? 'reamer' : 'tap';
  const u0 = (B[3] ?? 12);
  const u1 = (B[6] ?? 24);
  const u = phase === 0 ? p(t, 0.6, Math.max(2, u0 - 0.6)) : phase === 1 ? p(t, u0, Math.max(2, u1 - u0)) : p(t, u1, 4);

  const cam = M.camRig(
    { yaw: 0.56, pitch: 0.16, dist: 8.8, target: [0, 0.05, 0] },
    { yaw: 0.34, pitch: 0.20, dist: 9.2, target: [0, 0.05, 0] },
    M.clamp(t / 38),
  );
  const proj = M.projector(cam, W, H);
  const shift = [450, -150];
  const tip = M.lerp(0.22, -0.26, M.ease.inOutCubic(u));
  const spin = t * 7;
  const meshes = [];
  meshes.push(box(0, -0.35, 0, 2.0, 0.70, 1.4, MAT.work));
  meshes.push(box(0, -0.008, 0, 2.0, 0.016, 1.4, MAT.cut));
  meshes.push(setModel(toolMesh(kind), { pos: [0, tip, 0], rot: [0, spin, 0] }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -0.72, 0.2], r: 1.5, alpha: 0.30 });
  M.draw3d(ctx, proj, [M.grid({ size: 3.4, step: 0.6, y: -0.72, alpha: 0.07 }), ...meshes], {
    fog: [8, 22], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.2,
    glow: 'rgba(63,216,242,0.14)', specular: 0.36, specPow: 24,
  });
  ctx.restore();
  chips(ctx, proj, [0, tip, 0], t, shift, tip < -0.02 ? 0.75 : 0);
  // the bore, on the top face
  const qh = proj([0, 0.012, 0]);
  if (qh.vis) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#050C15';
    ctx.beginPath();
    ctx.ellipse(qh.x + shift[0], qh.y + shift[1], 0.30 * qh.s, 0.15 * qh.s, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(159,196,218,0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
  if (kind === 'drill') {
    for (let k = 0; k < 4; k++) helix(ctx, proj, [0, tip, 0], spin, 0.286, 0.36, 1.15, 2.0, k * TAU / 4, { a: 0.22, w: 1.3, shift });
  }

  M.particles(ctx, W, H, t, { n: 16, seed: 12, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 50 });
  holesPanel(ctx, 96, 430, 730, 470, E.easeOut(p(t, 0.6, 0.9)), phase, u);

  const rows = [
    [C.cyan, 'DRILL', 'Makes the hole, removes the bulk'],
    [C.mint, 'REAMER', 'Finishes size and surface'],
    [C.amber, 'TAP', 'Cuts the internal thread'],
  ];
  const act = phase;
  rows.forEach(([col, h, sub], i) => {
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 3.0, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 900, 560 + i * 80, 600, h, sub, a, i === act, { col, size: 23, subSize: 17 });
  });

  E.tag(ctx, 'ONE HOLE  ·  THREE OPERATIONS', 900, 850, E.easeOut(p(t, (B[8] ?? 32), 0.9)), { size: 19, col: C.mint, ls: 3 });
}

/* ============================== 05 · turning ============================== */

const shaftProfile = [[0, 0], [0.32, 0], [0.32, 0.40], [0.46, 0.44], [0.46, 1.20], [0.38, 1.25], [0.38, 1.90], [0, 1.90]];

function shotTurning(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.52, pitch: 0.20, dist: 9.6, target: [0.15, 0.0, 0.15] },
    { yaw: 0.26, pitch: 0.17, dist: 9.0, target: [0.1, 0.02, 0.15] },
    M.clamp(t / 40),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, -30];
  const spin = t * 2.2;
  const meshes = [];
  // bed + headstock
  meshes.push(box(0, -1.55, 0.15, 5.6, 0.24, 2.2, MAT.body2));
  meshes.push(box(2.35, -0.75, 0.15, 0.7, 1.5, 0.9, MAT.body));
  meshes.push(box(-1.55, -1.35, 0.15, 0.5, 0.4, 0.7, MAT.body));
  // the shaft, axis along X
  const shaft = M.lathe(shaftProfile, { seg: 44, color: '#4E7E9C' });
  shaft.model = M.model({ pos: [1.25, -0.32, 0.15], rot: [0, 0, Math.PI / 2], scale: 1.05 });
  meshes.push(shaft);
  // chuck
  const chuck = M.lathe([[0, 0], [0.55, 0], [0.62, 0.10], [0.62, 0.42], [0, 0.42]], { seg: 30, color: MAT.holder });
  chuck.model = M.model({ pos: [1.35, -0.32, 0.15], rot: [0, 0, Math.PI / 2] });
  meshes.push(chuck);
  // insert holder above the shaft, travelling along X
  const ix = M.lerp(0.95, 0.05, M.ease.inOutCubic(p(t, 0.8, 8)));
  meshes.push(setModel(box(ix + 0.30, 0.52, 0.15, 0.55, 0.30, 1.1, MAT.holder), { pos: [0, 0, 0] }));
  meshes.push(setModel(insertMesh('C', 0.50), { pos: [ix, 0.30, 0.15], rot: [-Math.PI / 2, 0.3, 0] }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.7, 0.15], r: 3.2, alpha: 0.30 });
  M.draw3d(ctx, proj, [M.grid({ size: 7, step: 0.9, y: -1.7, alpha: 0.08 }), ...meshes], {
    fog: [9, 24], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.14)', specular: 0.38, specPow: 26,
  });
  ctx.restore();
  chips(ctx, proj, [ix, 0.24, 0.15], t, shift, 0.85);
  const pts = [];
  for (let q = Math.max(0, t - 3); q <= t; q += 0.05) pts.push([M.lerp(0.95, 0.05, M.ease.inOutCubic(p(q, 0.8, 8))), 0.24, 0.15]);
  trail(ctx, proj, pts, { col: C.amber, a: 0.7, w: 2.6, shift });

  M.particles(ctx, W, H, t, { n: 16, seed: 14, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 50 });

  // insert shape library
  INS_ORDER.forEach((id, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 150 + col * 240, y = 500 + row * 190;
    const a = E.easeOut(p(t, 1.0 + i * 0.30, 0.55));
    if (a <= 0) return;
    const on = i === Math.min(5, Math.floor(t / 4.0));
    E.rrect(ctx, x - 82, y - 78, 164, 150, 10, { fill: on ? 'rgba(201,162,87,0.08)' : 'rgba(8,19,31,0.6)', stroke: on ? C.amber : '#2A4762', lw: on ? 1.8 : 1, a });
    insert2D(ctx, x, y - 8, 66, id, a, on);
    E.text(ctx, id, x - 64, y + 58, { size: 22, family: TECH, weight: 600, color: on ? C.amber : C.dim, a, ls: 2 });
    E.text(ctx, INS[id].deg, x + 66, y + 58, { size: 14, family: TECH, weight: 600, color: C.faint, a, align: 'right', ls: 1 });
  });

  E.tag(ctx, 'INDEXABLE INSERTS  ·  SHAPE SETS STRENGTH AND REACH', 116, 890, E.easeOut(p(t, (B[7] ?? 28), 0.9)), { size: 17, col: C.mint, ls: 3 });
  E.tag(ctx, 'TURNING  ·  FACING  ·  GROOVING  ·  PARTING  ·  THREADING', 116, 922, E.easeOut(p(t, (B[2] ?? 8), 0.9)) * 0.95, { size: 16, col: C.faint, ls: 3 });
}

/* ============================== 06 · materials ============================== */

const MATS = [
  { key: 'HSS', col: '#AFC3D4', hard: 0.35, tough: 0.92, heat: 0.35, speed: 0.30, use: 'Drills, taps, form tools' },
  { key: 'CARBIDE', col: '#C9A257', hard: 0.78, tough: 0.58, heat: 0.80, speed: 0.75, use: 'Milling, turning, inserts' },
  { key: 'CERAMIC', col: '#D7DEE6', hard: 0.95, tough: 0.30, heat: 0.96, speed: 0.94, use: 'Hard steel, cast iron' },
];

function shotMaterials(ctx, t, s) {
  const B = s.beats;
  // 3D samples on pedestals
  const cam = M.camRig(
    { yaw: 0.55, pitch: 0.16, dist: 9.2, target: [0, 0.1, 0.1] },
    { yaw: 0.28, pitch: 0.18, dist: 8.8, target: [0, 0.1, 0.1] },
    M.clamp(t / 36),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 0];
  const meshes = [];
  const xs = [-1.35, 0, 1.35];
  MATS.forEach((m, i) => {
    meshes.push(box(xs[i], -1.55, 0.1, 1.0, 0.16, 1.0, MAT.body2));
    if (i === 0) meshes.push(setModel(toolMesh('drill', m.col), { pos: [xs[i], -1.47, 0.1], rot: [0, 0.6, 0] }));
    else meshes.push(setModel(insertMesh('C', 0.85, m.col), { pos: [xs[i], -1.02, 0.1], rot: [-Math.PI / 2, 0.5, 0] }));
  });
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.66, 0.1], r: 3.2, alpha: 0.30 });
  M.draw3d(ctx, proj, [M.grid({ size: 5, step: 0.8, y: -1.66, alpha: 0.07 }), ...meshes], {
    fog: [9, 24], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.2,
    glow: 'rgba(63,216,242,0.13)', specular: 0.40, specPow: 26,
  });
  ctx.restore();
  MATS.forEach((m, i) => {
    const q = proj([xs[i], -1.66, 0.9]);
    if (q.vis) E.tag(ctx, m.key, q.x + shift[0], q.y + shift[1] + 32, 0.95, { size: 20, col: m.col, ls: 4, align: 'center' });
  });

  M.particles(ctx, W, H, t, { n: 16, seed: 16, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 54 });

  // comparison: three columns, four property bars
  const tx = 116, ty = 470, colW = 196;
  const heads = ['HARDNESS', 'TOUGHNESS', 'HEAT', 'SPEED'];
  const keys = ['hard', 'tough', 'heat', 'speed'];
  heads.forEach((h, r) => {
    E.text(ctx, h, tx, ty + 30 + r * 74, { size: 17, family: TECH, weight: 600, color: C.faint, a: 0.9, ls: 3 });
  });
  MATS.forEach((m, i) => {
    const a = E.easeOut(p(t, 0.9 + i * 0.5, 0.7));
    if (a <= 0) return;
    const cx = tx + 220 + i * colW;
    E.text(ctx, m.key, cx, ty + 8, { size: 22, family: TECH, weight: 600, color: m.col, a, ls: 2 });
    keys.forEach((k, r) => {
      const by = ty + 30 + r * 74 + 12;
      E.rrect(ctx, cx, by - 12, 150, 14, 7, { fill: 'rgba(8,18,30,0.7)', stroke: '#223E58', lw: 1, a });
      E.rrect(ctx, cx, by - 12, 150 * m[k] * a, 14, 7, { fill: m.col, stroke: null, a: a * 0.9 });
    });
    E.text(ctx, m.use, cx, ty + 30 + 4 * 74 + 4, { size: 15, family: SANS, color: C.dim, a, maxW: 180 });
  });

  E.tag(ctx, 'NO BEST GRADE  ·  THE JOB CHOOSES THE MATERIAL', 116, 946, E.easeOut(p(t, (B[7] ?? 30), 0.9)), { size: 18, col: C.mint, ls: 3 });
}

/* ============================== 07 · geometry ============================== */

function wedgeDiagram(ctx, cx, cy, sc, a, rake, clear) {
  if (a <= 0) return;
  const rAng = (rake * Math.PI) / 180;
  const cAng = (clear * Math.PI) / 180;
  const R = 300;
  const rakeEnd = [cx + Math.cos(rAng) * R, cy - Math.sin(rAng) * R];
  const F = 190;
  const flankEnd = [cx + Math.sin(cAng) * F, cy + Math.cos(cAng) * F];
  const BR = 470, BB = cy + 230;

  // workpiece, to the left of the cutting edge
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(44,84,114,0.72)';
  ctx.strokeStyle = '#8FB6CF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(cx - 380, cy - 260, 380, 260);
  ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - 380, cy - 260, 380, 260);
  ctx.clip();
  ctx.strokeStyle = 'rgba(143,182,207,0.26)';
  ctx.lineWidth = 1;
  for (let d = -700; d < 700; d += 20) {
    ctx.beginPath();
    ctx.moveTo(cx + d, cy);
    ctx.lineTo(cx + d + 260, cy - 260);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  E.tag(ctx, 'WORKPIECE', cx - 360, cy - 286, a * 0.95, { size: 15, col: C.faint, ls: 3 });

  // the machined surface, below the edge
  E.line(ctx, cx, cy, cx, cy + 250, { w: 1.6, color: C.cyan, a: 0.7 * a, dash: [9, 7] });
  E.tag(ctx, 'MACHINED SURFACE', cx - 16, cy + 276, a * 0.9, { size: 15, col: C.cyan, ls: 3, align: 'right' });

  // tool body
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(rakeEnd[0], rakeEnd[1]);
  ctx.lineTo(cx + BR, rakeEnd[1] + 6);
  ctx.lineTo(cx + BR, BB);
  ctx.lineTo(flankEnd[0], flankEnd[1]);
  ctx.closePath();
  ctx.fillStyle = 'rgba(201,162,87,0.20)';
  ctx.fill();
  ctx.strokeStyle = '#E6C077';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // reference lines: horizontal for the rake, vertical for the clearance
  E.line(ctx, cx, cy, cx + 360, cy, { w: 1.3, color: C.faint, a: 0.65 * a, dash: [7, 7] });
  E.line(ctx, cx, cy, cx, cy + 210, { w: 1.3, color: C.faint, a: 0.65 * a, dash: [7, 7] });

  // angle arcs
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = C.amber;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 104, -rAng, 0, false);
  ctx.stroke();
  ctx.strokeStyle = C.mint;
  ctx.beginPath();
  ctx.arc(cx, cy, 84, Math.PI / 2 - cAng, Math.PI / 2, false);
  ctx.stroke();
  ctx.restore();

  E.text(ctx, 'γ', cx + 64, cy - 24, { size: 28, family: TECH, weight: 600, color: C.amber, a, align: 'center' });
  E.tag(ctx, 'RAKE', cx + 152, cy - 34, a, { size: 14, col: C.amber, ls: 3 });
  E.text(ctx, 'α', cx + 32, cy + 120, { size: 28, family: TECH, weight: 600, color: C.mint, a, align: 'center' });
  E.tag(ctx, 'CLEARANCE', cx + 60, cy + 156, a, { size: 14, col: C.mint, ls: 3 });

  // chip: a ribbon leaving the rake face
  ctx.save();
  ctx.globalAlpha = 0.9 * a;
  ctx.strokeStyle = '#CFE6FF';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 78, cy - 36);
  ctx.bezierCurveTo(cx + 170, cy - 72, cx + 300, cy - 150, cx + 330, cy - 260);
  ctx.stroke();
  ctx.globalAlpha = 0.4 * a;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 88, cy - 44);
  ctx.bezierCurveTo(cx + 178, cy - 86, cx + 306, cy - 164, cx + 340, cy - 268);
  ctx.stroke();
  ctx.restore();
  E.tag(ctx, 'CHIP', cx + 356, cy - 282, a, { size: 15, col: C.dim, ls: 3 });

  E.tag(ctx, 'INSERT SECTION', cx + BR - 210, BB + 34, a * 0.95, { size: 15, col: C.faint, ls: 3 });
}

function shotGeometry(ctx, t, s) {
  const B = s.beats;
  sectionHead(ctx, s, t, { size: 54 });

  const rake = 12 + 10 * (0.5 + 0.5 * Math.sin(t * 0.7));
  const clear = 6 + 4 * (0.5 + 0.5 * Math.sin(t * 0.9 + 1));
  wedgeDiagram(ctx, 1240, 560, 1, E.easeOut(p(t, 0.5, 1.0)), rake, clear);

  M.particles(ctx, W, H, t, { n: 14, seed: 18, alpha: 0.12, rise: 7, color: '#9FE9FF' });

  const rows = [
    ['RAKE ANGLE', 'Slope of the chip face'],
    ['CLEARANCE', 'Keeps the flank off the cut'],
    ['HELIX ANGLE', 'How smoothly the flute shears'],
    ['FLUTE COUNT', 'Finer feed, less chip room'],
    ['NOSE RADIUS', 'Smooths the surface'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 2.2, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 116, 452 + i * 82, 560, h, sub, a, i === 0 && t < (B[2] ?? 10), { size: 22, subSize: 16 });
  });

  E.tag(ctx, 'TRADE-OFFS  ·  EVERY ANGLE HAS A REASON', 116, 930, E.easeOut(p(t, (B[6] ?? 24), 0.9)), { size: 18, col: C.mint, ls: 3 });
}

/* ============================== 08 · holders ============================== */

function shotHolders(ctx, t, s) {
  const B = s.beats;
  const sep = M.ease.inOutCubic(p(t, (B[1] ?? 6), 3.0));
  const cam = M.camRig(
    { yaw: 0.50, pitch: 0.12, dist: 10.2, target: [0.05, 0.55, 0.1] },
    { yaw: 0.26, pitch: 0.14, dist: 9.6, target: [0.05, 0.55, 0.1] },
    M.clamp(t / 32),
  );
  const proj = M.projector(cam, W, H);
  const shift = [430, 40];
  const spin = t * 3.4;
  const meshes = [];
  // spindle nose
  meshes.push(box(0, 2.55 + sep * 0.9, 0.1, 1.5, 0.7, 1.5, MAT.body2));
  meshes.push(box(0, 2.15 + sep * 0.9, 0.1, 0.95, 0.24, 0.95, MAT.steel));
  // holder
  meshes.push(setModel(holderMesh(), { pos: [0, 1.42 + sep * 1.15, 0.1], rot: [0, spin, 0] }));
  // collet + nut
  meshes.push(setModel(M.lathe([[0.30, 0], [0.34, 0.18], [0.46, 0.30], [0.46, 0.44], [0, 0.44]], { seg: 24, color: MAT.steel }), { pos: [0, 0.72 + sep * 0.55, 0.1], rot: [0, spin, 0] }));
  // tool
  meshes.push(setModel(toolMesh('flat'), { pos: [0, -0.55 - sep * 0.15, 0.1], rot: [0, spin, 0] }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  // dashed spin axis through the whole stack
  const q0 = proj([0, 3.4, 0.1]), q1 = proj([0, -1.0, 0.1]);
  if (q0.vis && q1.vis) {
    ctx.save();
    ctx.setLineDash([10, 8]);
    E.line(ctx, q0.x + shift[0], q0.y + shift[1], q1.x + shift[0], q1.y + shift[1], { w: 1.4, color: C.cyan, a: 0.45 });
    ctx.restore();
  }
  M.draw3d(ctx, proj, [M.grid({ size: 5, step: 0.9, y: -1.7, alpha: 0.07 }), ...meshes], {
    fog: [10, 26], edgeAlpha: 0.30, stroke: '#CFE6FF', lw: 1.3,
    glow: 'rgba(63,216,242,0.15)', specular: 0.40, specPow: 26,
  });
  ctx.restore();

  // exploded callouts
  const tags = [[[0, 2.6 + sep * 0.9, 0.1], 'SPINDLE'], [[0, 1.75 + sep * 1.15, 0.1], 'HOLDER'], [[0, 0.95 + sep * 0.55, 0.1], 'COLLET'], [[0.0, -0.35 - sep * 0.15, 0.1], 'TOOL']];
  tags.forEach(([pt, lab], i) => {
    const q = proj(pt);
    if (!q.vis) return;
    const a = E.easeOut(p(t, (B[1] ?? 6) + i * 0.45, 0.6));
    if (a <= 0) return;
    const x = 1660, y = 300 + i * 86;
    E.line(ctx, q.x + shift[0] + 14, q.y + shift[1], x - 30, y - 6, { w: 1.1, color: C.cyan, a: 0.4 * a });
    E.rrect(ctx, x - 22, y - 24, 190, 38, 6, { fill: 'rgba(5,13,23,0.86)', stroke: '#2A4762', lw: 1, a });
    E.text(ctx, lab, x, y, { size: 18, family: TECH, weight: 600, color: C.ink, a, ls: 3 });
  });

  M.particles(ctx, W, H, t, { n: 16, seed: 20, alpha: 0.14, rise: 8, color: '#9FE9FF' });

  sectionHead(ctx, s, t, { size: 50 });

  const rows = [
    ['COLLET CHUCK', 'Even grip, very low runout'],
    ['END MILL HOLDER', 'Set screw, heavy roughing'],
    ['FACE MILL ARBOR', 'Wide body on a strong taper'],
    ['RIGIDITY AND RUNOUT', 'The two numbers that cost tool life'],
  ];
  rows.forEach(([h, sub], i) => {
    const a = E.easeOut(p(t, (B[0] ?? 0.5) + 1.0 + i * 2.0, 0.7));
    if (a <= 0) return;
    rowItem(ctx, 116, 470 + i * 88, 610, h, sub, a, i === 3 && t > (B[5] ?? 22), { size: 23, subSize: 17 });
  });

  E.tag(ctx, 'CLEAN THE TAPER  ·  SEAT THE TOOL  ·  TORQUE IT', 116, 900, E.easeOut(p(t, (B[6] ?? 26), 0.9)), { size: 18, col: C.mint, ls: 3 });
}

/* ============================== 09 · selection ============================== */

function shotSelection(ctx, t, s) {
  const B = s.beats;
  sectionHead(ctx, s, t, { size: 52 });

  const factors = ['MATERIAL', 'OPERATION', 'GEOMETRY', 'FINISH', 'MACHINE'];
  factors.forEach((f, i) => {
    const a = E.easeOut(p(t, 0.5 + i * 0.22, 0.55));
    if (a <= 0) return;
    const x = 120 + i * 232;
    E.rrect(ctx, x, 420, 210, 54, 8, { fill: i === 0 ? 'rgba(63,216,242,0.10)' : 'rgba(8,18,30,0.6)', stroke: i === 0 ? C.cyan : '#2A4762', lw: 1.3, a });
    E.text(ctx, f, x + 105, 455, { size: 18, family: TECH, weight: 600, color: i === 0 ? C.ink : C.dim, a, align: 'center', ls: 3 });
  });
  // funnel arrow
  const fa = E.easeOut(p(t, 1.6, 0.7));
  E.line(ctx, 960, 486, 960, 556, { w: 2, color: C.cyan, a: 0.5 * fa });
  E.arrow(ctx, 960, 566, Math.PI / 2, 12, C.cyan, fa);

  const cards = [
    ['FLAT FACE', 'FACE MILL', 'Wide, several inserts, one flat pass', C.mint],
    ['SLOT', 'END MILL', 'No wider than the slot, right flutes', C.cyan],
    ['ACCURATE HOLE', 'DRILL + REAM', 'Drill for size, ream for finish', C.amber],
    ['CYLINDRICAL PART', 'TURNING TOOL', 'Insert shape matches the profile', '#B79BFF'],
  ];
  const active = Math.min(3, Math.floor(t / 4.6));
  cards.forEach(([title, pick, sub, col], i) => {
    const a = E.easeOut(p(t, 2.0 + i * 0.5, 0.6));
    if (a <= 0) return;
    const x = 96 + i * 432, y = 600;
    const on = i === active;
    E.rrect(ctx, x, y, 408, 268, 12, { fill: on ? 'rgba(63,216,242,0.07)' : 'rgba(7,16,27,0.9)', stroke: on ? col : '#2A4762', lw: on ? 2 : 1.2, a });
    E.tag(ctx, String(i + 1), x + 26, y + 42, a, { size: 16, col: C.faint, ls: 2 });
    E.text(ctx, title, x + 26, y + 86, { size: 20, family: TECH, weight: 600, color: C.dim, a, ls: 2 });
    E.line(ctx, x + 26, y + 104, x + 26 + 320 * a, y + 104, { w: 1.4, color: '#2A4762', a });
    E.text(ctx, pick, x + 26, y + 160, { size: 34, family: TECH, weight: 600, color: on ? col : C.ink, a, ls: 1 });
    para(ctx, sub, x + 26, y + 198, { size: 19, color: C.dim, maxW: 356, a, lh: 1.28 });
  });

  E.tag(ctx, 'THE TOOL FITS THE WHOLE OPERATION', 116, 946, E.easeOut(p(t, (B[6] ?? 26), 0.9)), { size: 19, col: C.mint, ls: 3 });
}

/* ============================== 10 · outro ============================== */

function finishedShaft() {
  const profile = [[0, 0], [0.42, 0], [0.42, 0.16], [0.30, 0.20], [0.30, 0.72], [0.50, 0.78], [0.50, 1.10], [0.38, 1.16], [0.38, 1.62], [0.24, 1.68], [0.24, 1.86], [0, 1.86]];
  return M.lathe(profile, { seg: 36, color: '#4E86A6' });
}

function shotOutro(ctx, t, s) {
  const B = s.beats;
  const cam = M.camRig(
    { yaw: 0.64, pitch: 0.16, dist: 9.4, target: [0, -0.1, 0.2] },
    { yaw: 0.32, pitch: 0.18, dist: 11.2, target: [0.5, -0.2, 0.2] },
    M.ease.inOutCubic(p(t, 0.2, 14)),
  );
  const proj = M.projector(cam, W, H);
  const shift = [520, 60];
  const meshes = [];
  meshes.push(box(0, -1.60, 0.2, 5.4, 0.30, 3.2, MAT.table));
  meshes.push(box(0, -1.42, 0.2, 5.2, 0.05, 3.0, MAT.steel));
  const shaft = finishedShaft();
  shaft.model = M.model({ pos: [-0.45, -1.38, 0.25] });
  meshes.push(shaft);
  // a standing end mill beside it, the tool that made it
  meshes.push(setModel(toolMesh('flat'), { pos: [1.65, -1.38, 0.1], rot: [0, t * 2.2, 0] }));
  meshes.push(box(1.65, -1.62, 0.1, 1.0, 0.16, 1.0, MAT.body2));
  meshes.push(setModel(insertMesh('C', 0.7), { pos: [-1.55, -1.00, 0.55], rot: [-Math.PI / 2, 0.5, 0] }));
  ctx.save();
  ctx.translate(shift[0], shift[1]);
  M.contactShadow(ctx, proj, { pos: [0, -1.70, 0.2], r: 3.4, alpha: 0.34 });
  M.draw3d(ctx, proj, [M.grid({ size: 8, step: 1.0, y: -1.70, alpha: 0.08 }), ...meshes], {
    fog: [10, 26], edgeAlpha: 0.31, stroke: '#D7EBFF', lw: 1.35,
    glow: 'rgba(63,216,242,0.17)', specular: 0.42, specPow: 28,
  });
  ctx.restore();
  for (let k = 0; k < 4; k++) helix(ctx, proj, [1.65, -1.38, 0.1], t * 2.2, 0.302, 0.06, 1.0, 2.2, k * TAU / 4, { a: 0.26, w: 1.3, shift });

  M.lightRays(ctx, W, H, { x: W * 0.74, y: H * 0.28, count: 5, len: H * 1.05, alpha: 0.024, spread: 1.2, t });
  M.particles(ctx, W, H, t, { n: 26, seed: 30, alpha: 0.20, rise: 12, color: '#A8ECFF' });

  const a1 = E.easeOut(p(t, 0.2, 0.8));
  E.tag(ctx, 'MR. IDRISS  ·  ENGINEERING', 120, 190, a1, { size: 24, col: C.mint, ls: 7 });
  E.line(ctx, 120, 218, 120 + 70 * a1, 218, { w: 2.5, color: C.cyan, a: 0.65 });

  M.reveal(ctx, 'Thanks for Watching!', 116, 322, { t, start: 0.35, gap: 0.09, size: 76, family: TECH, weight: 600, color: C.ink, ls: 1, a: a1 });
  E.line(ctx, 120, 372, 120 + 420 * E.easeOut(p(t, 0.9, 0.9)), 372, { w: 2.4, color: C.cyan, a: 0.4 });

  const sub = E.easeOut(p(t, (B[2] ?? 6), 0.9));
  para(ctx, 'Subscribe to Mr. Idriss for More Engineering Lessons.', 118, 430, { size: 28, maxW: 720, color: C.dim, a: sub, lh: 1.38 });

  const na = E.easeOut(p(t, (B[3] ?? 12), 0.9));
  if (na > 0) {
    E.rrect(ctx, 116, 548, 824, 300, 12, { fill: 'rgba(9,22,36,0.9)', stroke: '#2A5C7C', lw: 1.4, a: na });
    E.tag(ctx, 'UP NEXT', 148, 586, na, { size: 18, col: C.mint, ls: 5 });
    para(ctx, 'Next Lesson: Cutting Parameters and Machining Calculations', 148, 636, {
      size: 30, family: TECH, weight: 600, color: C.ink, maxW: 756, a: na, lh: 1.26,
    });
    E.line(ctx, 148, 752, 148 + 400 * na, 752, { w: 2, color: C.cyan, a: 0.4 });
    E.tag(ctx, 'MODULE 2  ·  CNC TOOLS AND CUTTING PARAMETERS', 148, 790, na * 0.9, { size: 16, col: C.faint, ls: 3 });
  }
  void s;
}

/* ============================== cut list / compositor ============================== */

const SHOT = {
  hook: shotHook, types: shotTypes, mills: shotMills, holes: shotHoles,
  turning: shotTurning, materials: shotMaterials, geometry: shotGeometry,
  holders: shotHolders, selection: shotSelection, outro: shotOutro,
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
  const times = (process.env.TIMES || '4,60,150').split(',').map(Number);
  const dir = process.env.DUMP || 'frames';
  fs.mkdirSync(dir, { recursive: true });
  for (const t of times) {
    drawFrame(t);
    fs.writeFileSync(`${dir}/t${t.toFixed(2)}.png`, main.toBuffer('image/png'));
  }
  console.log('dumped', times.length, 'frames ->', dir);
} else {
  const out = process.env.OUT || 'videos/cnc4_silent.mp4';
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
