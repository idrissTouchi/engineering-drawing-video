/**
 * Shared engine for the GD&T vertical shorts: 1080x1920, deterministic canvas
 * frames piped straight into ffmpeg.
 *
 * A short is just a list of scene functions; run() pulls the timeline from the
 * voiceover (vo/timing.json) so picture, voice and score stay locked together.
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mat4, vec3 } from 'gl-matrix';
import earcut from 'earcut';
import * as d3ease from 'd3-ease';
import opentype from 'opentype.js';

export const FPS = 30;
/** Live view size: shorts are 1080x1920, lessons are 1920x1080. */
export let W = 1080, H = 1920;
export function setView(w, h) { W = w; H = h; }

export const C = {
  ink: '#EAF2FF', dim: '#A3BAD6', faint: '#5A7092',
  cyan: '#3FD8F2', mint: '#6FF2CE', amber: '#FFB43A',
  bad: '#FF6B7A', bg: '#05080F',
};
export const TECH = 'Franklin Gothic Demi Cond';
export const SANS = 'Segoe UI';

/* ---------- fonts ----------
 * The design is built on Franklin Gothic Demi Cond (TECH) and Segoe UI (SANS),
 * which only exist on Windows. assets/fonts holds open-licence stand-ins (SIL
 * OFL): Roboto Condensed SemiBold and Inter, pinned to the weights the scenes
 * use. Each is registered under the original family name when that family is
 * not installed, so a Linux/cloud render uses the same layout code with
 * near-identical metrics.
 *   FONT_STANDINS=auto   (default) stand-ins only where the real font is absent
 *   FONT_STANDINS=force  always use them (layout check on a Windows machine)
 *   FONT_STANDINS=off    never use them
 */
const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'fonts');
const FONT_STANDINS = [
  ['Franklin Gothic Demi Cond', 'RobotoCondensed-SemiBold.ttf', 600],
  ['Segoe UI', 'Inter-Regular.ttf', 400],
  ['Segoe UI', 'Inter-SemiBold.ttf', 600],
];
const fontMode = process.env.FONT_STANDINS || 'auto';
if (fontMode !== 'off') {
  const installed = new Set(GlobalFonts.families.map(f => f.family.toLowerCase()));
  for (const [family, file, weight] of FONT_STANDINS) {
    const filePath = join(FONT_DIR, file);
    if (fontMode !== 'force' && installed.has(family.toLowerCase())) continue;
    if (fs.existsSync(filePath)) {
      GlobalFonts.registerFromPath(filePath, family, { weight, style: 'normal' });
    }
  }
}

/* ---------- math ---------- */
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOut = t => 1 - Math.pow(1 - t, 3);
export const easeOutExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
export const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** 0..1 progress of [start, start+dur] */
export const P = (t, start, dur) => clamp((t - start) / dur);

/* ---------- primitives ---------- */
export function alpha(ctx, a) { ctx.globalAlpha = clamp(ctx.globalAlpha * a); }

function setFont(ctx, size, weight, family) { ctx.font = `${weight} ${size}px "${family}"`; }

/** Single source of truth for text layout: per-glyph widths, tracking included. */
function runOf(ctx, str, size, weight, family, ls) {
  setFont(ctx, size, weight, family);
  const chars = [...str];
  const widths = chars.map(c => ctx.measureText(c).width);
  const total = widths.reduce((s, v) => s + v, 0) + ls * Math.max(0, chars.length - 1);
  return { chars, widths, total };
}

export const measure = (ctx, str, size, weight = 400, family = SANS, ls = 0) =>
  runOf(ctx, str, size, weight, family, ls).total;

export function text(ctx, str, x, y, o = {}) {
  const { size = 44, weight = 400, family = SANS, color = C.ink, align = 'left',
    a = 1, ls = 0, baseline = 'alphabetic' } = o;
  ctx.save();
  alpha(ctx, a);
  const run = runOf(ctx, str, size, weight, family, ls);
  ctx.fillStyle = color;
  ctx.textBaseline = baseline;
  if (ls) {
    let cx = align === 'center' ? x - run.total / 2 : align === 'right' ? x - run.total : x;
    ctx.textAlign = 'left';
    run.chars.forEach((c, i) => { ctx.fillText(c, cx, y); cx += run.widths[i] + ls; });
  } else {
    ctx.textAlign = align;
    ctx.fillText(str, x, y);
  }
  ctx.restore();
}

export function line(ctx, x1, y1, x2, y2, o = {}) {
  const { w = 2, color = C.ink, a = 1, dash = null, cap = 'butt' } = o;
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = cap;
  ctx.setLineDash(dash || []);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.restore();
}

export function circle(ctx, x, y, r, o = {}) {
  const { fill = null, stroke = null, lw = 2, a = 1, dash = null, from = null, to = null } = o;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  if (from === null) ctx.arc(x, y, r, 0, Math.PI * 2);
  else ctx.arc(x, y, r, from, to);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.setLineDash(dash || []); ctx.strokeStyle = stroke; ctx.lineWidth = lw;
    ctx.lineCap = 'round'; ctx.stroke();
  }
  ctx.restore();
}

export function arrow(ctx, x, y, angle, size = 16, color = C.ink, a = 1) {
  ctx.save();
  alpha(ctx, a);
  ctx.translate(x, y); ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.42); ctx.lineTo(-size, size * 0.42);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ---------- shared scene kit ----------
 * Lifted verbatim out of render11/render12: every short frames its panels,
 * headers and transition FX from this one implementation.
 */
export function rrect(ctx, x, y, w, h, r, o = {}) {
  const { stroke = C.cyan, fill = null, lw = 3, a = 1 } = o;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.restore();
}

/** Scene title at the series position, with its cyan underline. */
export function head(ctx, t, title, o = {}) {
  const { size = 132, color = C.cyan, start = 0.08 } = o;
  text(ctx, title, 540, 486, {
    size, family: TECH, weight: 600, color, align: 'center',
    a: easeOutExpo(P(t, start, 0.95)), ls: 2,
  });
  const r = easeOut(P(t, start + 0.25, 0.9));
  line(ctx, 540 - 290 * r, 556, 540 + 290 * r, 556, { w: 2.5, color: C.cyan, a: 0.42 });
}

/** Full-frame light sweep used on hooks and outros. */
export function scanFlash(ctx, tl, dur = 0.75) {
  const p = tl / dur;
  if (p <= 0 || p >= 1) return;
  const y = lerp(-140, H + 140, easeOut(p));
  const g = ctx.createLinearGradient(0, y - 150, 0, y + 150);
  g.addColorStop(0, 'rgba(120,240,255,0)');
  g.addColorStop(0.5, `rgba(150,245,255,${0.16 * (1 - p)})`);
  g.addColorStop(1, 'rgba(63,216,242,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(0, y - 150, W, 300);
  ctx.restore();
  line(ctx, 0, y, W, y, { w: 2, color: '#CFF8FF', a: 0.30 * (1 - p) });
}

/** Scene-entry tear lines. */
export function glitchBands(ctx, tl) {
  const p = P(tl, 0, 0.20);
  if (p <= 0 || p >= 1) return;
  ctx.save();
  ctx.globalAlpha = 0.55 * (1 - p);
  for (let k = 0; k < 6; k++) {
    const y = 260 + k * 280 + Math.sin(k * 7.7) * 34;
    ctx.fillStyle = k % 2 ? 'rgba(63,216,242,0.30)' : 'rgba(255,180,58,0.20)';
    ctx.fillRect(0, y, W, 2 + (k % 3) * 4);
  }
  ctx.restore();
}

/** Text that lands with a short overshoot. */
export function popText(ctx, str, x, y, o, tl, t0) {
  const p = P(tl, t0, 0.45);
  if (p <= 0) return;
  const e = easeOutExpo(p);
  const s = 1 + 0.18 * (1 - e);
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s); ctx.translate(-x, -y);
  alpha(ctx, p);
  text(ctx, str, x, y, o);
  ctx.restore();
}

/** Position symbol: circle with the crossed axes of a location control. */
export function posSym(ctx, x, y, s, a = 1, col = C.cyan) {
  circle(ctx, x, y, s * 0.30, { stroke: col, lw: 4.4, a });
  line(ctx, x - s * 0.46, y, x + s * 0.46, y, { w: 4.4, color: col, a });
  line(ctx, x, y - s * 0.46, x, y + s * 0.46, { w: 4.4, color: col, a });
}

/**
 * Feature control frame built from stacked rows of cells, for composite frames.
 * rows = [[['sym'], ['tol', '0.5'], ['d', 'A'], ['d', 'B']], ...]
 */
export function fcfRows(ctx, x, y, h, rows, a = 1) {
  if (a <= 0) return;
  rows.forEach((cells, r) => {
    let cx = x;
    const ry = y + r * h;
    cells.forEach(([w, kind, txt]) => {
      rrect(ctx, cx, ry, w, h, 4, {
        stroke: C.cyan, lw: 2.6, a: 0.85 * a, fill: 'rgba(6,14,24,0.94)',
      });
      const mx = cx + w / 2, my = ry + h / 2;
      if (kind === 'sym') posSym(ctx, mx, my, h * 0.92, a);
      else if (kind === 'tol') {
        text(ctx, '\u2300' + txt, mx, my + h * 0.15, {
          size: h * 0.42, family: TECH, weight: 600, color: C.ink, align: 'center', a,
        });
      } else {
        text(ctx, txt, mx, my + h * 0.15, {
          size: h * 0.44, family: TECH, weight: 600, color: C.ink, align: 'center', a,
        });
      }
      cx += w;
    });
  });
}

/** Engineering dimension line: extension ticks, arrows and a masked label. */
export function dimLine(ctx, x1, x2, y, o = {}) {
  const { label = '', color = C.cyan, a = 1, tick = 22, size = 64 } = o;
  line(ctx, x1, y, x2, y, { w: 2, color, a: a * 0.8 });
  arrow(ctx, x1, y, Math.PI, 18, color, a);
  arrow(ctx, x2, y, 0, 18, color, a);
  line(ctx, x1, y - tick / 2, x1, y + tick / 2, { w: 1.6, color, a: a * 0.6 });
  line(ctx, x2, y - tick / 2, x2, y + tick / 2, { w: 1.6, color, a: a * 0.6 });
  if (label) {
    const w = measure(ctx, label, size, 500, TECH);
    ctx.save();
    alpha(ctx, a);
    ctx.fillStyle = C.bg;
    ctx.fillRect((x1 + x2) / 2 - w / 2 - 20, y - size - 6, w + 40, size + 16);
    ctx.restore();
    text(ctx, label, (x1 + x2) / 2, y - 22, { size, family: TECH, weight: 500, color, align: 'center', a });
  }
}

export const glow = (ctx, color, blur) => { ctx.shadowColor = color; ctx.shadowBlur = blur; };

/** One line of words laid out left to right, each word with its own colour and size. */
export function inline(ctx, x, y, parts, o = {}) {
  const { size = 44, weight = 600, family = TECH, gap = 22, a = 1, align = 'center' } = o;
  const widths = parts.map(p => measure(ctx, p.s, p.size || size, p.weight || weight, family, p.ls || 0));
  const total = widths.reduce((s, w) => s + w, 0) + gap * (parts.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  parts.forEach((p, i) => {
    text(ctx, p.s, cx, y, {
      size: p.size || size, weight: p.weight || weight, family, align: 'left',
      color: p.color || C.ink, a, ls: p.ls || 0,
    });
    cx += widths[i] + gap;
  });
  return total;
}

/* ---------- parts and diagrams ---------- */

/** Filled rounded block, used for bars, bands and marks. */
export function bar(ctx, x, y, w, h, col, a) {
  if (w <= 0 || a <= 0) return;
  rrect(ctx, x, y, w, h, 8, { fill: col, stroke: null, a });
}

/** Dashed rectangle: a boundary drawn in space rather than on the part. */
export function dbox(ctx, x, y, w, h, a, col = C.amber, lw = 3) {
  if (a <= 0) return;
  const d = [14, 10];
  line(ctx, x, y, x + w, y, { w: lw, color: col, a, dash: d });
  line(ctx, x + w, y, x + w, y + h, { w: lw, color: col, a, dash: d });
  line(ctx, x + w, y + h, x, y + h, { w: lw, color: col, a, dash: d });
  line(ctx, x, y + h, x, y, { w: lw, color: col, a, dash: d });
}

/** Vertical blank (pin or shaft) with a centre line and a cylinder end cap. */
export function pin(ctx, cx, top, bot, w, a, o = {}) {
  if (a <= 0) return;
  const { fill = 'rgba(233,241,250,0.08)', stroke = C.ink, lw = 4, axis = true } = o;
  if (axis) {
    line(ctx, cx, top - 26, cx, bot + 26, {
      w: 2, color: C.cyan, a: 0.30 * a, dash: [16, 10, 4, 10],
    });
  }
  const t0 = top + 18;
  rrect(ctx, cx - w / 2, t0, w, bot - t0, 10, { fill, stroke, lw, a });
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.ellipse(cx, t0, w / 2, 18, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(233,241,250,0.15)';
  ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();
}

/** Section through a plate: two solid blocks with a gap of holeW between them. */
export function plateHole(ctx, x, y, w, h, holeW, a, o = {}) {
  if (a <= 0) return;
  const { col = C.ink, lw = 4 } = o;
  const hx = 540 - holeW / 2;
  ctx.save();
  alpha(ctx, a);
  ctx.fillStyle = 'rgba(34,52,72,0.92)';
  ctx.strokeStyle = col; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.rect(x, y, hx - x, h); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.rect(hx + holeW, y, x + w - (hx + holeW), h); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** Ⓟ — circle with the projection letter inside. */
export function pSym(ctx, x, y, s, a = 1, col = C.amber) {
  if (a <= 0) return;
  circle(ctx, x, y, s, { stroke: col, lw: Math.max(2.4, s * 0.13), a });
  text(ctx, 'P', x, y + s * 0.34, {
    size: s * 1.32, family: TECH, weight: 600, color: col, align: 'center', a, ls: 0,
  });
}

/** Acceptance mark: a drawn tick. */
export function tick(ctx, x, y, s, a, col = C.mint, w = 8) {
  if (a <= 0) return;
  line(ctx, x - s * 0.5, y, x - s * 0.06, y + s * 0.44, { w, color: col, a, cap: 'round' });
  line(ctx, x - s * 0.06, y + s * 0.44, x + s * 0.56, y - s * 0.44, { w, color: col, a, cap: 'round' });
}

/** Rejection mark: a drawn cross. */
export function cross(ctx, x, y, s, a, col = C.bad, w = 8) {
  if (a <= 0) return;
  line(ctx, x - s / 2, y - s / 2, x + s / 2, y + s / 2, { w, color: col, a, cap: 'round' });
  line(ctx, x + s / 2, y - s / 2, x - s / 2, y + s / 2, { w, color: col, a, cap: 'round' });
}

/** The mating part in section: a block with a clearance hole at the centre. */
export function mating(ctx, y0, y1, clearW, a, col = C.cyan, lw = 3) {
  if (a <= 0) return;
  const hx = 540 - clearW / 2;
  ctx.save();
  alpha(ctx, a);
  ctx.fillStyle = 'rgba(34,52,72,0.38)';
  ctx.strokeStyle = col; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.rect(220, y0, hx - 220, y1 - y0); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.rect(hx + clearW, y0, 860 - (hx + clearW), y1 - y0); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** Stud, bolt or pin: a rounded bar drawn between two points. */
export function stud(ctx, x0, y0, x1, y1, w, a, col = C.ink, dash = null) {
  if (a <= 0) return;
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  ctx.save();
  alpha(ctx, a);
  ctx.translate(x0, y0);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, -w / 2);
  ctx.lineTo(len, -w / 2);
  ctx.arc(len, 0, w / 2, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(0, w / 2);
  ctx.arc(0, 0, w / 2, Math.PI / 2, -Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(233,241,250,0.10)';
  ctx.fill();
  ctx.setLineDash(dash || []);
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** Vertical dimension with arrows, ticks and a masked label. */
export function vdim(ctx, x, y0, y1, label, a, col = C.amber, size = 46) {
  if (a <= 0) return;
  const t2 = size * 0.37;
  line(ctx, x, y0, x, y1, { w: 2, color: col, a: 0.75 * a });
  arrow(ctx, x, y0, -Math.PI / 2, 17, col, a);
  arrow(ctx, x, y1, Math.PI / 2, 17, col, a);
  line(ctx, x - t2, y0, x + t2, y0, { w: 1.8, color: col, a: 0.55 * a });
  line(ctx, x - t2, y1, x + t2, y1, { w: 1.8, color: col, a: 0.55 * a });
  const w = measure(ctx, label, size, 600, TECH);
  ctx.save();
  alpha(ctx, a);
  ctx.fillStyle = C.bg;
  ctx.fillRect(x - w / 2 - 14, (y0 + y1) / 2 - size * 0.78, w + 28, size * 1.44);
  ctx.restore();
  text(ctx, label, x, (y0 + y1) / 2 + size * 0.13, {
    size, family: TECH, weight: 600, color: col, align: 'center', a,
  });
}

/** Rough cast surface: u in 0..1 across the width, returns the height offset. */
const castWave = u => 0.55 * Math.sin(u * 9.1 + 0.4) + 0.30 * Math.sin(u * 16.3 + 1.9) + 0.15 * Math.sin(u * 27.7 + 0.2);
export const castTop = (x, y, w, u, amp = 18) => y + amp * castWave(u);

/** Block of a casting: one flat edge, one rough cast edge. side = 'top' | 'bottom'. */
export function castBlock(ctx, x, y, w, h, a, o = {}) {
  const { col = C.ink, lw = 4, amp = 18, side = 'top', fill = 'rgba(34,52,72,0.92)',
    tilt = 0, pivotU = 0.5 } = o;
  if (a <= 0) return;
  const N = 90;
  ctx.save();
  alpha(ctx, a);
  if (tilt) {
    const px = x + w * pivotU, py = y + h;
    ctx.translate(px, py); ctx.rotate(tilt); ctx.translate(-px, -py);
  }
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N, px = x + w * u;
    const py = side === 'top' ? y + amp * castWave(u) : y + h - amp * castWave(u);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  if (side === 'top') { ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); }
  else { ctx.lineTo(x + w, y); ctx.lineTo(x, y); }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** Datum target point: the X mark itself. */
export function targetPt(ctx, x, y, s, a, col = C.amber, w = 7) {
  if (a <= 0) return;
  line(ctx, x - s / 2, y - s / 2, x + s / 2, y + s / 2, { w, color: col, a, cap: 'round' });
  line(ctx, x + s / 2, y - s / 2, x - s / 2, y + s / 2, { w, color: col, a, cap: 'round' });
}

/** Datum target line: a phantom line (dash-dot-dot) between two X marks. */
export function phantom(ctx, x1, y1, x2, y2, a, col = C.amber, w = 2.4) {
  if (a <= 0) return;
  line(ctx, x1, y1, x2, y2, { w, color: col, a: 0.9 * a, dash: [30, 9, 6, 9, 6, 9] });
}

/** Datum target area: a hatched circle. */
export function hatchCircle(ctx, cx, cy, r, a, col = C.amber, lw = 3) {
  if (a <= 0) return;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  for (let d = -r * 2; d <= r * 2; d += 13) {
    line(ctx, cx + d - r, cy + r, cx + d + r, cy - r, { w: 1.4, color: col, a: 0.30 * a });
  }
  ctx.restore();
  circle(ctx, cx, cy, r, { stroke: col, lw, a });
}

/** Datum target symbol: one circle split by a line, size above, target number below. */
export function targetSym(ctx, cx, cy, r, size, num, a, col = C.cyan) {
  if (a <= 0) return;
  circle(ctx, cx, cy, r, { stroke: col, lw: 3, a, fill: 'rgba(6,14,24,0.94)' });
  line(ctx, cx - r, cy, cx + r, cy, { w: 2.6, color: col, a });
  text(ctx, size, cx, cy - r * 0.16, {
    size: r * 0.62, family: TECH, weight: 600, color: C.ink, align: 'center', a,
  });
  text(ctx, num, cx, cy + r * 0.74, {
    size: r * 0.78, family: TECH, weight: 600, color: col, align: 'center', a,
  });
}

/** Datum feature symbol: filled triangle, letter in a box. (x, y) is the tip. */
export function datumSym(ctx, x, y, s, letter, a, col = C.cyan, flip = false) {
  if (a <= 0) return;
  const d = flip ? -1 : 1;
  ctx.save();
  alpha(ctx, a);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - s * 0.40, y + d * s * 0.62);
  ctx.lineTo(x + s * 0.40, y + d * s * 0.62);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  const by = y + d * (s * 0.62 + s * 0.10);
  rrect(ctx, x - s * 0.54, by, s * 1.08, s * 1.06, 3, {
    stroke: col, lw: 2.4, a, fill: 'rgba(6,14,24,0.94)',
  });
  text(ctx, letter, x, by + s * 0.80, {
    size: s * 0.90, family: TECH, weight: 600, color: C.ink, align: 'center', a,
  });
}

/** Concentricity symbol: two concentric circles. */
export function concSym(ctx, x, y, s, a = 1, col = C.cyan) {
  if (a <= 0) return;
  circle(ctx, x, y, s, { stroke: col, lw: Math.max(2.4, s * 0.15), a });
  circle(ctx, x, y, s * 0.55, { stroke: col, lw: Math.max(2.4, s * 0.15), a });
}

/** Symmetry symbol: two parallel lines with a centre line between them. */
export function symSym(ctx, x, y, s, a = 1, col = C.cyan) {
  if (a <= 0) return;
  line(ctx, x - s, y - s * 0.46, x + s, y - s * 0.46, { w: Math.max(2.4, s * 0.14), color: col, a });
  line(ctx, x - s, y + s * 0.46, x + s, y + s * 0.46, { w: Math.max(2.4, s * 0.14), color: col, a });
  line(ctx, x - s, y, x + s, y, { w: Math.max(2, s * 0.11), color: col, a: 0.9 * a, dash: [s * 0.34, s * 0.12, s * 0.08, s * 0.12] });
}

/** Profile of a surface symbol: a closed half circle. */
export function profSym(ctx, x, y, s, a = 1, col = C.cyan) {
  if (a <= 0) return;
  const w = Math.max(2.4, s * 0.15);
  circle(ctx, x, y, s * 0.82, { stroke: col, lw: w, a, from: Math.PI, to: Math.PI * 2 });
  line(ctx, x - s * 0.82, y, x + s * 0.82, y, { w, color: col, a });
}

/** Maximum material condition modifier: circled M. */
export function mmcSym(ctx, x, y, s, a = 1, col = C.cyan) {
  if (a <= 0) return;
  circle(ctx, x, y, s, { stroke: col, lw: Math.max(2.4, s * 0.15), a });
  text(ctx, 'M', x, y + s * 0.04, {
    size: s * 1.28, family: TECH, weight: 600, color: col, align: 'center', a, baseline: 'middle',
  });
}

/** Least material condition modifier: circled L. */
export function lmcSym(ctx, x, y, s, a = 1, col = C.cyan) {
  if (a <= 0) return;
  circle(ctx, x, y, s, { stroke: col, lw: Math.max(2.4, s * 0.15), a });
  text(ctx, 'L', x, y + s * 0.04, {
    size: s * 1.28, family: TECH, weight: 600, color: col, align: 'center', a, baseline: 'middle',
  });
}

/**
 * A hole in a plate, seen square on: material ring, bore, and the position zone
 * sitting off centre by `off` — the picture the material-condition modifiers live on.
 */
export function holeView(ctx, cx, cy, R, r, a, o = {}) {
  const { zone = 0, off = 0, dir = -Math.PI / 4, lw = 4, col = C.ink,
    zoneCol = C.amber, mat = 'rgba(34,52,72,0.92)', hole = '#070C14' } = o;
  if (a <= 0) return;
  circle(ctx, cx, cy, R, { fill: mat, stroke: col, lw, a });
  circle(ctx, cx, cy, r, { fill: hole, stroke: col, lw, a });
  line(ctx, cx - 10, cy, cx + 10, cy, { w: 2, color: C.dim, a: 0.72 * a });
  line(ctx, cx, cy - 10, cx, cy + 10, { w: 2, color: C.dim, a: 0.72 * a });
  if (zone > 0) {
    circle(ctx, cx + Math.cos(dir) * off, cy + Math.sin(dir) * off, zone, {
      stroke: zoneCol, lw: 2.6, a: 0.9 * a, dash: [11, 8],
    });
  }
}

/* ---------- gears ---------- */

/**
 * Gear wheel seen face on: trapezoid teeth around a rim, bore at the centre.
 * `twist` leans every tooth side, which is how a helical gear reads in one view.
 */
export function gearWheel(ctx, cx, cy, R, teeth, a = 1, o = {}) {
  const { col = C.ink, lw = 3.4, fill = 'rgba(34,52,72,0.92)', twist = 0,
    rot = 0, tooth = 0.17, bore = 0.30, ring = 0.74 } = o;
  if (a <= 0) return;
  const h = R * tooth, root = R - h;
  const step = Math.PI * 2 / teeth;
  const skew = twist * step * 0.45;
  const prof = [[0, root], [0.24, root], [0.36, R], [0.64, R], [0.76, root], [1, root]];
  const px = (ang, rr) => {
    const th = ang + ((rr - root) / h) * skew + rot;
    return [cx + Math.cos(th) * rr, cy + Math.sin(th) * rr];
  };
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    prof.forEach(([f, rr], k) => {
      const [x, y] = px(i * step + f * step, rr);
      (i === 0 && k === 0) ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
  }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();
  circle(ctx, cx, cy, root * ring, { stroke: col, lw: 2, a: 0.42 * a });
  circle(ctx, cx, cy, R * bore, { fill: '#070C14', stroke: col, lw: lw * 0.85, a });
  line(ctx, cx - R * 0.17, cy, cx + R * 0.17, cy, { w: 2, color: C.dim, a: 0.6 * a });
  line(ctx, cx, cy - R * 0.17, cx, cy + R * 0.17, { w: 2, color: C.dim, a: 0.6 * a });
}

/**
 * Bevel gear in side view: a cone on a shaft, teeth standing on its wide rim.
 * `dir` aims the apex (-1 left, 1 right); rotate the context to mesh it at 90°.
 */
export function bevelGear(ctx, cx, cy, R, a = 1, o = {}) {
  const { col = C.ink, lw = 3.4, teeth = 14, dir = -1, fill = 'rgba(34,52,72,0.92)',
    tip = 0.085 } = o;
  if (a <= 0) return;
  const fx = R * 0.34, fy = R;
  const bxc = cx + dir * R * 1.02;
  const bx = R * 0.09, by = R * 0.24;
  const tw = R * tip;

  // the shaft the cone is cut on
  stud(ctx, cx + dir * R * 1.46, cy, bxc + dir * R * 0.04, cy, R * 0.20, a, col);

  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(cx, cy - fy);
  ctx.lineTo(bxc, cy - by);
  ctx.lineTo(bxc, cy + by);
  ctx.lineTo(cx, cy + fy);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();

  // teeth standing on the wide rim
  const tq = (Math.PI * 2 / teeth) * 0.42;
  for (let k = 0; k < teeth; k++) {
    const th = (k / teeth) * Math.PI * 2 + Math.PI / teeth;
    const q = [[fx, fy, th - tq], [fx, fy, th + tq],
      [fx + tw, fy + tw, th + tq * 0.55], [fx + tw, fy + tw, th - tq * 0.55]];
    ctx.save();
    alpha(ctx, a);
    ctx.beginPath();
    q.forEach(([ex, ey, an], i) => {
      const x = cx + Math.cos(an) * ex, y = cy + Math.sin(an) * ey;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = lw * 0.65; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  alpha(ctx, a);
  ctx.beginPath(); ctx.ellipse(cx, cy, fx, fy, 0, 0, Math.PI * 2);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(bxc, cy, bx, by, 0, 0, Math.PI * 2);
  ctx.strokeStyle = col; ctx.lineWidth = lw * 0.9; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(cx, cy, fx * 0.42, fy * 0.30, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#070C14'; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw * 0.8; ctx.stroke();
  ctx.restore();
}

/** Worm: a threaded cylinder, axis horizontal. */
export function wormScrew(ctx, cx, cy, len, r, a = 1, o = {}) {
  const { col = C.ink, lw = 3.4, turns = 6, thread = C.cyan,
    fill = 'rgba(34,52,72,0.92)' } = o;
  if (a <= 0) return;
  const x0 = cx - len / 2;
  rrect(ctx, x0, cy - r, len, r * 2, r * 0.38, { fill, stroke: col, lw, a });
  const pitch = len / turns;

  // keep the thread inside the barrel
  const rr = r * 0.38;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(x0 + rr, cy - r);
  ctx.lineTo(x0 + len - rr, cy - r);
  ctx.quadraticCurveTo(x0 + len, cy - r, x0 + len, cy - r + rr);
  ctx.lineTo(x0 + len, cy + r - rr);
  ctx.quadraticCurveTo(x0 + len, cy + r, x0 + len - rr, cy + r);
  ctx.lineTo(x0 + rr, cy + r);
  ctx.quadraticCurveTo(x0, cy + r, x0, cy + r - rr);
  ctx.lineTo(x0, cy - r + rr);
  ctx.quadraticCurveTo(x0, cy - r, x0 + rr, cy - r);
  ctx.closePath();
  ctx.clip();
  for (let k = 0; k < turns; k++) {
    const x = x0 + pitch * (k + 0.5);
    line(ctx, x - r * 0.46, cy - r * 0.92, x + r * 0.46, cy + r * 0.92, {
      w: Math.max(2, r * 0.15), color: thread, a: 0.80 * a, cap: 'round',
    });
    line(ctx, x - r * 0.46 + pitch * 0.5, cy - r * 0.92, x + r * 0.46 + pitch * 0.5, cy + r * 0.92, {
      w: Math.max(2, r * 0.10), color: thread, a: 0.34 * a, cap: 'round',
    });
  }
  ctx.restore();
  line(ctx, x0 - 26, cy, x0 + len + 26, cy, {
    w: 1.6, color: C.cyan, a: 0.22 * a, dash: [16, 10, 4, 10],
  });
}

/** Linear gear: a bar with teeth along its top edge, from x0 to x1. */
export function rackBar(ctx, x0, x1, y, h, teeth, a = 1, o = {}) {
  const { col = C.ink, lw = 3.4, fill = 'rgba(34,52,72,0.92)', tooth = 0.34 } = o;
  if (a <= 0) return;
  const pitch = (x1 - x0) / teeth, th = h * tooth;
  const prof = [[0, 0], [0.26, 0], [0.38, -th], [0.62, -th], [0.74, 0], [1, 0]];
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(x0, y + h);
  ctx.lineTo(x1, y + h);
  ctx.lineTo(x1, y);
  for (let i = teeth - 1; i >= 0; i--) {
    for (let k = prof.length - 2; k >= 0; k--) {
      const [f, dy] = prof[k];
      ctx.lineTo(x0 + (i + f) * pitch, y + dy);
    }
  }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

/** Closed section out of round: a wavy ring, lobes around the circumference. */
export function wavyRing(ctx, cx, cy, r, a, o = {}) {
  const { col = C.ink, lw = 4, amp = 16, lobes = 3, phase = 0, rot = 0, ecc = 0, eccDir = 0,
    fill = 'rgba(34,52,72,0.92)' } = o;
  if (a <= 0) return;
  const N = 180;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const th = rot + (i / N) * Math.PI * 2;
    const rr = r + amp * Math.sin(lobes * th + phase) * 0.7 + amp * 0.3 * Math.sin(2 * lobes * th + phase * 1.7)
      + ecc * Math.cos(th - eccDir);
    const px = cx + Math.cos(th) * rr, py = cy + Math.sin(th) * rr;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** A straight edge with roughness: amp pushes it off the line along its normal. */
export function wavyLine(ctx, x0, y0, x1, y1, amp, a, o = {}) {
  const { col = C.ink, lw = 4, phase = 0, dash = [] } = o;
  if (a <= 0) return;
  const N = 80;
  const ang = Math.atan2(y1 - y0, x1 - x0);
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const px = lerp(x0, x1, u), py = lerp(y0, y1, u);
    const off = amp * castWave(u * 0.9 + phase * 0.11);
    const nx = Math.cos(ang + Math.PI / 2) * off, ny = Math.sin(ang + Math.PI / 2) * off;
    i ? ctx.lineTo(px + nx, py + ny) : ctx.moveTo(px + nx, py + ny);
  }
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.restore();
}

/** Two-segment leader with an arrowhead at the target end. */
export function leader(ctx, x0, y0, x1, y1, x2, y2, a, col = C.cyan, w = 2) {
  if (a <= 0) return;
  line(ctx, x0, y0, x1, y1, { w, color: col, a: 0.8 * a });
  line(ctx, x1, y1, x2, y2, { w, color: col, a: 0.8 * a });
  arrow(ctx, x2, y2, Math.atan2(y2 - y1, x2 - x1), 17, col, a);
}

export const noGlow = ctx => { ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; };

/** Dashed circle that spins; the visual motif for "a boundary in space". */
export function dashedRing(ctx, cx, cy, r, angle, o = {}) {
  const { color = C.amber, lw = 2.4, a = 1, dash = [7, 12] } = o;
  ctx.save();
  alpha(ctx, a);
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

/* ---------- the part ---------- */
export function drawPart(ctx, t, o) {
  const { cx, cy, R, zone = false } = o;

  // bolt circle + centre lines (behind)
  circle(ctx, cx, cy, R * 0.72, { stroke: C.cyan, lw: 1.4, a: 0.28, dash: [4, 13], from: t * 0.1, to: t * 0.1 + Math.PI * 2 });
  ctx.save();
  ctx.setLineDash([20, 7, 3, 7]); ctx.strokeStyle = '#7FA6C8'; ctx.lineWidth = 1.4; ctx.globalAlpha *= 0.30;
  ctx.beginPath(); ctx.moveTo(cx - R - 78, cy); ctx.lineTo(cx + R + 78, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - R - 78); ctx.lineTo(cx, cy + R + 78); ctx.stroke();
  ctx.restore();

  // outer profile
  const rev = easeInOut(P(t, 0.1, 1.3));
  ctx.save();
  glow(ctx, 'rgba(63,216,242,0.35)', 20);
  circle(ctx, cx, cy, R, { stroke: C.cyan, lw: 5, a: 0.95, from: -Math.PI / 2, to: -Math.PI / 2 + Math.PI * 2 * rev });
  noGlow(ctx);
  ctx.restore();

  // centre bore
  const bp = easeInOut(P(t, 0.5, 0.85));
  if (bp > 0) {
    circle(ctx, cx, cy, R * 0.34, { stroke: C.ink, lw: 3.6, a: 0.92, from: Math.PI / 2, to: Math.PI / 2 + Math.PI * 2 * bp });
  }

  // bolt holes
  for (let i = 0; i < 4; i++) {
    const ang = -Math.PI / 4 + i * Math.PI / 2;
    const p = easeInOut(P(t, 0.75 + i * 0.1, 0.6));
    if (p <= 0) continue;
    circle(ctx, cx + Math.cos(ang) * R * 0.72, cy + Math.sin(ang) * R * 0.72, R * 0.112, {
      stroke: C.ink, lw: 3.2, a: 0.85, from: ang - Math.PI / 2, to: ang - Math.PI / 2 + Math.PI * 2 * p,
    });
  }

  // the permitted boundary around the bore
  if (zone && bp > 0.6) {
    dashedRing(ctx, cx, cy, R * 0.34 + 30, t * 0.25, { color: C.amber, lw: 3, a: 0.9 });
  }

  // scan band
  const sp = P(t, 0.9, 1.7);
  if (sp > 0 && sp < 1) {
    const sy = cy - R - 60 + (R * 2 + 120) * easeInOut(sp);
    const g = ctx.createLinearGradient(0, sy - 70, 0, sy + 70);
    g.addColorStop(0, 'rgba(63,216,242,0)');
    g.addColorStop(0.5, 'rgba(120,240,255,0.26)');
    g.addColorStop(1, 'rgba(63,216,242,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(cx - R - 70, sy - 70, R * 2 + 140, 140);
    ctx.restore();
    line(ctx, cx - R - 58, sy, cx + R + 58, sy, { w: 1.6, color: '#BDF6FF', a: 0.5 });
  }
}

/* ---------- lesson kit (16:9 course) ---------- */

/** Section header for the landscape course: kicker, title, cyan rule. */
export function titleBlock(ctx, t, kicker, title, o = {}) {
  const { x = 132, y = 104, size = 52, color = C.ink, start = 0.10, maxW = 1100 } = o;
  if (kicker) {
    text(ctx, kicker, x, y, {
      size: 19, family: TECH, weight: 600, color: C.mint, align: 'left',
      a: easeOut(P(t, start, 0.6)), ls: 6,
    });
  }
  const a2 = easeOut(P(t, start + 0.06, 0.7));
  text(ctx, title, x, y + 62, {
    size, family: TECH, weight: 600, color, align: 'left', a: a2, ls: 1,
  });
  if (a2 > 0) {
    const w = Math.min(maxW, measure(ctx, title, size, 600, TECH, 1));
    line(ctx, x, y + 88, x + w * easeOut(P(t, start + 0.2, 0.9)), y + 88, {
      w: 2.5, color: C.cyan, a: 0.42,
    });
  }
}

/**
 * Stepped shaft in 2.5D: cantilever ⌀30 for 60 mm, then ⌀20 for 40 mm.
 * k = pixels per millimetre, (cx, cy) is the middle of the shaft axis.
 */
export function shaft3d(ctx, cx, cy, k, a = 1, o = {}) {
  const { col = C.ink, lw = 4 } = o;
  if (a <= 0) return;
  const x0 = cx - 50 * k, x1 = cx + 10 * k, x2 = cx + 50 * k;
  const r1 = 15 * k, r2 = 10 * k, cap = rr => Math.max(7, rr * 0.17);
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(x0, cy - r1);
  ctx.lineTo(x1, cy - r1);
  ctx.lineTo(x1, cy - r2);
  ctx.lineTo(x2 - cap(r2), cy - r2);
  ctx.ellipse(x2, cy, cap(r2), r2, 0, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x1, cy + r2);
  ctx.lineTo(x1, cy + r1);
  ctx.lineTo(x0, cy + r1);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, cy - r1, 0, cy + r1);
  g.addColorStop(0, '#57789E');
  g.addColorStop(0.26, '#2F4E6E');
  g.addColorStop(0.62, '#152739');
  g.addColorStop(1, '#0A1420');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();

  ctx.save();
  alpha(ctx, a);
  ctx.beginPath(); ctx.ellipse(x2, cy, cap(r2), r2, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#3C5A7A'; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x2, cy, cap(r2) * 0.5, r2 * 0.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(8,16,26,0.75)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x1, cy, cap(r1), r1, 0, -Math.PI / 2, Math.PI / 2);
  ctx.strokeStyle = col; ctx.lineWidth = lw * 0.8; ctx.stroke();
  ctx.restore();

  line(ctx, x0 - 22, cy, x2 + 30, cy, { w: 1.8, color: C.cyan, a: 0.32 * a, dash: [22, 8, 4, 8] });
  line(ctx, x0, cy - r1 - 10, x0, cy + r1 + 10, { w: 2.4, color: col, a: 0.95 * a });
}

/** The same shaft as an orthographic front view, with its hidden cross hole. */
export function shaft2d(ctx, cx, cy, k, a = 1, o = {}) {
  const { col = C.ink, lw = 3.6, hole = true } = o;
  if (a <= 0) return;
  const x0 = cx - 50 * k, x1 = cx + 10 * k, x2 = cx + 50 * k;
  const r1 = 15 * k, r2 = 10 * k;
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, cy - r1); ctx.lineTo(x1, cy - r1); ctx.lineTo(x1, cy - r2);
  ctx.lineTo(x2, cy - r2); ctx.lineTo(x2, cy + r2); ctx.lineTo(x1, cy + r2);
  ctx.lineTo(x1, cy + r1); ctx.lineTo(x0, cy + r1); ctx.closePath();
  ctx.stroke();
  ctx.restore();
  line(ctx, x0 - 18, cy, x2 + 18, cy, { w: 1.6, color: C.cyan, a: 0.38 * a, dash: [26, 7, 4, 7] });
  if (hole) {
    const hx = x0 + 17 * k, hw = 4 * k;
    for (const s of [-1, 1]) {
      line(ctx, hx + s * hw, cy - r1 - 4, hx + s * hw, cy + r1 + 4, {
        w: 1.8, color: C.dim, a: 0.7 * a, dash: [9, 6],
      });
    }
  }
}

/** Digital caliper clamped on a span, jaws up, readout on the beam. */
export function caliper(ctx, x, y, w, a = 1, o = {}) {
  const { col = C.ink, accent = C.amber, readout = '0.00', jaw = 104, span = 0.60 } = o;
  if (a <= 0) return;
  const sx = x + w * span;
  rrect(ctx, x, y, w, 44, 6, { fill: '#16283C', stroke: col, lw: 3, a });
  for (let i = 0; i <= 24; i++) {
    const px = x + 26 + (w - 52) * (i / 24);
    line(ctx, px, y + 7, px, y + (i % 5 ? 14 : 21), { w: 1.4, color: C.dim, a: 0.45 * a });
  }
  for (const [jx, dir] of [[x + 6, 1], [sx, -1]]) {
    rrect(ctx, jx - 11, y - jaw, 22, jaw + 20, 3, { fill: '#1B3149', stroke: col, lw: 3, a });
    rrect(ctx, dir > 0 ? jx - 11 : jx - 37, y - jaw - 16, 48, 18, 3, {
      fill: '#1B3149', stroke: col, lw: 3, a,
    });
  }
  const bx = x + w * 0.16;
  rrect(ctx, bx, y + 56, 252, 62, 5, { fill: '#0B1622', stroke: accent, lw: 2, a: 0.9 * a });
  text(ctx, readout, bx + 126, y + 100, {
    size: 38, family: TECH, weight: 600, color: accent, align: 'center', a, ls: 2,
  });
}

/** Cube in isometric: three visible faces, standard 30° axes. */
export function isoCube(ctx, cx, cy, s, a = 1, o = {}) {
  const { col = C.ink, lw = 3.2 } = o;
  if (a <= 0) return;
  const w = s * 0.866;
  const T = [cx, cy - s], L = [cx - w, cy - s / 2], R = [cx + w, cy - s / 2];
  const Cn = [cx, cy], B = [cx, cy + s], LB = [cx - w, cy + s / 2], RB = [cx + w, cy + s / 2];
  const faces = [
    [[T, R, Cn, L], 'rgba(63,216,242,0.20)'],
    [[L, Cn, B, LB], 'rgba(63,216,242,0.10)'],
    [[Cn, R, RB, B], 'rgba(8,18,30,0.55)'],
  ];
  faces.forEach(([pts, fill]) => {
    ctx.save();
    alpha(ctx, a);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();
  });
}

/* ---------- line conventions ----------
 * ISO 128 line work: one source for every pattern so the same type always
 * looks the same on screen. Thick : thin is 2 : 1.
 */
export const STAFF = {
  thick: 5,
  thin: 2.2,
  hidden: [12, 6],
  center: [32, 6, 7, 6],
  cut: [30, 7, 8, 7],
};

/** Object line: thick, continuous. Visible edges and outlines. */
export function objLine(ctx, x1, y1, x2, y2, a = 1, o = {}) {
  line(ctx, x1, y1, x2, y2, { w: o.w ?? STAFF.thick, color: o.color ?? C.ink, a, cap: 'round' });
}

/** Hidden line: thin, short, evenly spaced dashes. */
export function hidLine(ctx, x1, y1, x2, y2, a = 1, o = {}) {
  line(ctx, x1, y1, x2, y2, {
    w: o.w ?? STAFF.thin, color: o.color ?? C.dim, a, dash: o.dash ?? STAFF.hidden,
  });
}

/** Center line: thin chain, alternating long and short dashes. */
export function cenLine(ctx, x1, y1, x2, y2, a = 1, o = {}) {
  line(ctx, x1, y1, x2, y2, {
    w: o.w ?? STAFF.thin, color: o.color ?? C.cyan, a, dash: o.dash ?? STAFF.center,
  });
}

/** Extension line: thin continuous, a small gap off the part, a short overshoot. */
export function extLine(ctx, x, y, dx, dy, a = 1, o = {}) {
  if (a <= 0) return;
  const gap = o.gap ?? 5, len = Math.hypot(dx, dy);
  if (len <= 0) return;
  const ux = dx / len, uy = dy / len;
  line(ctx, x + ux * gap, y + uy * gap, x + dx, y + dy, {
    w: o.w ?? STAFF.thin, color: o.color ?? C.amber, a,
  });
}

/** Cutting plane line: chain body, heavy ends, arrows for the viewing direction. */
export function cutPlane(ctx, x1, y1, x2, y2, label, a = 1, o = {}) {
  const { col = C.amber, dir = 1, size = 26 } = o;
  if (a <= 0) return;
  const len = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  line(ctx, x1, y1, x2, y2, { w: STAFF.thin + 0.6, color: col, a: 0.85 * a, dash: STAFF.cut });
  for (const [px, py, s] of [[x1, y1, 1], [x2, y2, -1]]) {
    line(ctx, px, py, px + ux * 48 * s, py + uy * 48 * s, { w: STAFF.thick, color: col, a });
  }
  const nx = Math.cos(ang + Math.PI / 2) * dir, ny = Math.sin(ang + Math.PI / 2) * dir;
  for (const [px, py, s] of [[x1, y1, 1], [x2, y2, -1]]) {
    const ax = px + ux * 26 * s, ay = py + uy * 26 * s;
    line(ctx, ax, ay, ax + nx * 44, ay + ny * 44, { w: STAFF.thin + 1, color: col, a });
    arrow(ctx, ax + nx * 48, ay + ny * 48, Math.atan2(ny, nx), 17, col, a);
  }
  if (label) {
    text(ctx, label, x1 - ux * 26 + nx * 12, y1 - uy * 26 + ny * 12 + 9, {
      size, family: TECH, weight: 600, color: col, align: 'center', a, ls: 1,
    });
    text(ctx, label, x2 + ux * 26 + nx * 12, y2 + uy * 26 + ny * 12 + 9, {
      size, family: TECH, weight: 600, color: col, align: 'center', a, ls: 1,
    });
  }
}

/** Section lines: thin parallel hatching at 45 degrees, uniform spacing. */
export function hatchArea(ctx, x, y, w, h, a = 1, o = {}) {
  const { col = C.dim, gap = 14, lw = STAFF.thin, angle = 45 } = o;
  if (a <= 0) return;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const slope = angle === 45 ? 1 : -1;
  for (let d = -h; d < w + h; d += gap) {
    line(ctx, x + d, y + h, x + d + slope * h, y, { w: lw, color: col, a: 0.75 });
  }
  ctx.restore();
}

/** One line-type sample, used by the hook and the reference table. */
export function lineSample(ctx, kind, x, y, len, a = 1, o = {}) {
  const col = o.color ?? C.ink;
  if (a <= 0) return;
  if (kind === 'object') objLine(ctx, x, y, x + len, y, a, { color: col });
  else if (kind === 'hidden') hidLine(ctx, x, y, x + len, y, a, { color: col });
  else if (kind === 'center') cenLine(ctx, x, y, x + len, y, a, { color: col });
  else if (kind === 'dimension') {
    line(ctx, x, y, x + len, y, { w: STAFF.thin, color: col, a });
    arrow(ctx, x + 3, y, Math.PI, 15, col, a);
    arrow(ctx, x + len - 3, y, 0, 15, col, a);
  } else if (kind === 'extension') {
    line(ctx, x, y, x + len, y, { w: STAFF.thin, color: col, a });
    line(ctx, x, y - 12, x, y + 12, { w: STAFF.thin, color: col, a: 0.5 * a });
  } else if (kind === 'cut') {
    line(ctx, x, y, x + len, y, { w: STAFF.thin + 0.6, color: col, a: 0.85 * a, dash: STAFF.cut });
    line(ctx, x, y, x + 40, y, { w: STAFF.thick, color: col, a });
    line(ctx, x + len, y, x + len - 40, y, { w: STAFF.thick, color: col, a });
    line(ctx, x + 46, y, x + 46, y + 26, { w: STAFF.thin + 1, color: col, a });
    arrow(ctx, x + 46, y + 30, Math.PI / 2, 15, col, a);
  } else if (kind === 'section') {
    hatchArea(ctx, x, y - 16, len, 32, a, { col, gap: 13 });
    line(ctx, x, y - 16, x + len, y - 16, { w: STAFF.thin, color: col, a: 0.6 });
    line(ctx, x, y + 16, x + len, y + 16, { w: STAFF.thin, color: col, a: 0.6 });
  }
}

/* ---------- background ---------- */
const noiseTiles = [];
for (let k = 0; k < 4; k++) {
  const nc = createCanvas(220, 220);
  const nx = nc.getContext('2d');
  const img = nx.createImageData(220, 220);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  nx.putImageData(img, 0, 0);
  noiseTiles.push(nc);
}

export function background(ctx, t) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0B1727');
  g.addColorStop(0.42, '#070D18');
  g.addColorStop(1, '#03060B');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  const hb = ctx.createLinearGradient(0, 0, 0, 1200);
  hb.addColorStop(0, 'rgba(40,88,132,0.16)');
  hb.addColorStop(0.45, 'rgba(22,50,80,0.05)');
  hb.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hb; ctx.fillRect(0, 0, W, 1200);

  // blueprint grid (one loop for all four densities)
  const step = 72;
  for (const [every, w, a] of [[1, 1, 0.07], [5, 1, 0.11]]) {
    const color = every === 1 ? '#5C8DBF' : '#7FB6E8';
    for (let x = 0; x <= W; x += step * every) line(ctx, x, 0, x, H, { w, color, a });
    for (let y = 0; y <= H; y += step * every) line(ctx, 0, y, W, y, { w, color, a });
  }

  // slow drifting arcs
  ctx.save();
  ctx.translate(W * 0.5, H * 0.44);
  for (let i = 0; i < 3; i++) {
    const r = 470 + i * 190;
    circle(ctx, 0, 0, r, { stroke: C.cyan, lw: 1, a: 0.10 - i * 0.02, from: t * 0.06 + i * 1.2, to: t * 0.06 + i * 1.2 + Math.PI * 1.35 });
    circle(ctx, 0, 0, r + 8, { stroke: C.cyan, lw: 1, a: 0.05, dash: [2, 14], from: -t * 0.04 + i, to: -t * 0.04 + i + Math.PI * 1.7 });
  }
  ctx.restore();

  const bsh = ctx.createLinearGradient(0, H * 0.82, 0, H);
  bsh.addColorStop(0, 'rgba(0,0,0,0)');
  bsh.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = bsh; ctx.fillRect(0, H * 0.82, W, H * 0.18);
}

/** Frame marks + progress. No small print anywhere. */
export function chrome(ctx, t, DUR, SCENES) {
  const inset = 52, len = 54;
  ctx.save();
  ctx.strokeStyle = C.cyan; ctx.globalAlpha = 0.34; ctx.lineWidth = 2;
  for (const [x, y, sx, sy] of [[inset, inset, 1, 1], [W - inset, inset, -1, 1], [inset, H - inset, 1, -1], [W - inset, H - inset, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, y + sy * len); ctx.lineTo(x, y); ctx.lineTo(x + sx * len, y);
    ctx.stroke();
  }
  ctx.restore();

  const py = H - 78, x0 = 96, x1 = W - 96;
  line(ctx, x0, py, x1, py, { w: 2, color: '#2A3B55', a: 0.9 });
  ctx.save();
  glow(ctx, C.cyan, 20);
  line(ctx, x0, py, lerp(x0, x1, clamp(t / DUR)), py, { w: 3.5, color: C.cyan, a: 0.95 });
  noGlow(ctx);
  ctx.restore();
  SCENES.slice(1).forEach(s => {
    const x = lerp(x0, x1, s.start / DUR);
    line(ctx, x, py - 8, x, py + 8, { w: 2, color: '#7E93AF', a: 0.45 });
  });
}

export function grain(ctx, t) {
  const tile = noiseTiles[Math.floor(t * FPS) % noiseTiles.length];
  ctx.save();
  ctx.globalAlpha = 0.045;
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.translate((t * 97) % 220, (t * 61) % 220);
  ctx.fillRect(-220, -220, W + 440, H + 440);
  ctx.restore();
}

/* ---------- timeline from the narration ---------- */
export function timeline(lines, lead = 0.32, tail = 2.2) {
  const scenes = lines.map((l, i) => ({
    start: i === 0 ? 0 : Math.max(0, l.start - lead),
    end: i + 1 < lines.length
      ? Math.max(l.start - lead + 2.5, lines[i + 1].start - lead)
      : l.start + l.dur + tail,
  }));
  return { scenes, dur: scenes[scenes.length - 1].end };
}

/* ---------- render ---------- */
export function run(opts) {
  const { sceneFns, timingPath, fallback, out = 'video_silent.mp4', tail = 2.2,
    width, height, groupOf, preset = 'medium', crf = 18 } = opts;
  if (width && height) setView(width, height);

  const lines = fs.existsSync(timingPath)
    ? JSON.parse(fs.readFileSync(timingPath, 'utf8')).lines
    : fallback;

  // groupOf maps each narration line to a section; a section is one continuous
  // scene that receives the beat offsets of its own lines as a fourth argument.
  let SCENES, DUR;
  if (groupOf) {
    SCENES = [];
    lines.forEach((l, i) => {
      const g = groupOf[i];
      let s = SCENES[SCENES.length - 1];
      if (!s || s.g !== g) {
        s = { g, start: i === 0 ? 0 : Math.max(0, l.start - 0.32), end: 0, beats: [] };
        SCENES.push(s);
      }
      s.beats.push(Number(Math.max(0, l.start - s.start).toFixed(3)));
    });
    const last = lines[lines.length - 1];
    SCENES.forEach((s, i) => {
      s.end = i + 1 < SCENES.length ? SCENES[i + 1].start : last.start + last.dur + tail;
    });
    DUR = SCENES[SCENES.length - 1].end;
  } else {
    ({ scenes: SCENES, dur: DUR } = timeline(lines, 0.32, tail));
  }

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const reset = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  function sceneAt(t) {
    for (let i = 0; i < SCENES.length; i++) {
      const s = SCENES[i], tl = t - s.start, dur = s.end - s.start;
      if (tl < 0 || tl >= dur) continue;
      const fin = i === 0 ? 1 : clamp(tl / 0.45);
      const fout = i === SCENES.length - 1 ? clamp((dur - tl) / 1.5) : clamp((dur - tl) / 0.4);
      return { i, tl, env: Math.min(fin, fout) };
    }
    return null;
  }

  function drawFrame(t) {
    background(ctx, t);
    chrome(ctx, t, DUR, SCENES);

    const cur = sceneAt(t);
    if (cur) {
      ctx.save();
      sceneFns[cur.i](ctx, cur.tl, cur.env, SCENES[cur.i].beats || []);
      ctx.restore();
    }

    SCENES.slice(1).forEach(s => {
      const d = t - s.start;
      if (Math.abs(d) > 0.5) return;
      const x = lerp(-90, W + 90, clamp((d + 0.5) / 1.0));
      const g = ctx.createLinearGradient(x - 100, 0, x + 100, 0);
      g.addColorStop(0, 'rgba(63,216,242,0)');
      g.addColorStop(0.5, 'rgba(140,240,255,0.16)');
      g.addColorStop(1, 'rgba(63,216,242,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.fillRect(x - 100, 0, 200, H);
      ctx.restore();
    });

    grain(ctx, t);

    const fo = clamp((DUR - t) / 1.2);
    if (fo < 1) {
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${1 - fo})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  if (process.env.MODE === 'dump') {
    const times = (process.env.TIMES || '2.5,5.0,9.0,17.0,26.0').split(',').map(Number);
    const dir = process.env.DUMP || 'frames';
    fs.mkdirSync(dir, { recursive: true });
    for (const t of times) {
      reset();
      ctx.clearRect(0, 0, W, H);
      drawFrame(t);
      fs.writeFileSync(`${dir}/t${t.toFixed(2)}.png`, canvas.toBuffer('image/png'));
    }
    console.log('dumped', times.length, 'frames ->', dir);
    return;
  }

  const total = Math.round(DUR * FPS);
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'format=yuv420p',
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-profile:v', 'high', '-level', '4.2',
    '-movflags', '+faststart', '-y', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const getData = () => Buffer.from(ctx.getImageData(0, 0, W, H).data);

  (async () => {
    console.log(`rendering ${total} frames @ ${FPS}fps (${DUR.toFixed(2)}s) -> ${out}`);
    for (let f = 0; f < total; f++) {
      reset();
      drawFrame(f / FPS);
      if (!ff.stdin.write(getData())) await new Promise(r => ff.stdin.once('drain', r));
      if (f % 150 === 0) process.stdout.write(`frame ${f}/${total}\n`);
    }
    ff.stdin.end();
    ff.on('close', code => { console.log('ffmpeg exit', code); process.exit(code); });
  })();
}

/* ---------- Lesson 03 drawing primitives (extracted from render_ed03.mjs) ---------- */

/** Small spaced label used throughout the course. */
export function tag(ctx, s, x, y, a, o = {}) {
  const { size = 17, col = C.faint, align = 'left', ls = 4 } = o;
  text(ctx, s, x, y, { size, family: TECH, weight: 600, color: col, align, a, ls });
}

/** Short cyan rule that grows with progress p. */
export function rule(ctx, x, y, w, p, col = C.cyan, a = 0.45) {
  if (p <= 0) return;
  line(ctx, x, y, x + w * p, y, { w: 2, color: col, a });
}

/** A circle with a diameter dimension line through its centre. */
export function diaCircle(ctx, cx, cy, r, a, o = {}) {
  const { col = C.ink, val = 'Ø30', dimCol = C.cyan, showR = false } = o;
  if (a <= 0) return;
  circle(ctx, cx, cy, r, { stroke: col, lw: STAFF.thick, a });
  line(ctx, cx - 12, cy, cx + 12, cy, { w: 1.6, color: C.dim, a: 0.6 * a });
  line(ctx, cx, cy - 12, cx, cy + 12, { w: 1.6, color: C.dim, a: 0.6 * a });
  const d = r * Math.SQRT1_2;
  line(ctx, cx - d, cy + d, cx + d, cy - d, { w: STAFF.thin, color: dimCol, a });
  arrow(ctx, cx - d, cy + d, 2.356, 15, dimCol, a);
  arrow(ctx, cx + d, cy - d, -0.785, 15, dimCol, a);
  text(ctx, val, cx, cy + r + 46, { size: 30, family: TECH, weight: 600, color: dimCol, align: 'center', a, ls: 1 });
  if (showR) {
    const ang = -Math.PI / 4;
    line(ctx, cx, cy, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, { w: STAFF.thin, color: C.amber, a });
    arrow(ctx, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, ang, 15, C.amber, a);
    text(ctx, 'R10', cx + Math.cos(ang) * (r + 26), cy + Math.sin(ang) * (r + 26), { size: 26, family: TECH, weight: 600, color: C.amber, a, ls: 1 });
  }
}

/** A chamfered shaft corner with C2 callout. */
export function chamferShaft(ctx, cx, cy, k, a, o = {}) {
  if (a <= 0) return;
  const r = 14 * k, len = 90 * k;
  const x0 = cx - len, x1 = cx + len;
  ctx.save(); alpha(ctx, a);
  ctx.strokeStyle = C.ink; ctx.lineWidth = STAFF.thick; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, cy - r); ctx.lineTo(cx - 18 * k, cy - r);
  ctx.lineTo(cx + 18 * k, cy - r + 18 * k);
  ctx.lineTo(x1, cy - r + 18 * k);
  ctx.lineTo(x1, cy + r - 18 * k);
  ctx.lineTo(cx + 18 * k, cy + r - 18 * k);
  ctx.lineTo(cx - 18 * k, cy + r);
  ctx.lineTo(x0, cy + r);
  ctx.closePath(); ctx.stroke();
  ctx.restore();
  line(ctx, cx - 18 * k, cy - r, cx + 18 * k, cy - r + 18 * k, { w: STAFF.thin, color: C.amber, a: 0.8 * a });
  text(ctx, '45°', cx + 6 * k, cy - r - 26, { size: 24, family: TECH, weight: 600, color: C.amber, align: 'center', a, ls: 1 });
  text(ctx, 'C2', cx + 60 * k, cy - r - 40, { size: 28, family: TECH, weight: 600, color: C.cyan, align: 'left', a, ls: 2 });
}

/** Surface texture symbol (checkmark-like) with Ra value. */
export function surfaceSymbol(ctx, x, y, a, o = {}) {
  const { ra = '3.2', removal = true, size = 44 } = o;
  if (a <= 0) return;
  const s = size;
  ctx.save(); alpha(ctx, a);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.3);
  ctx.lineTo(x + s * 0.35, y - s * 0.1);
  ctx.lineTo(x + s * 0.7, y + s * 0.3);
  ctx.stroke();
  if (removal) {
    line(ctx, x + s * 0.35, y - s * 0.1 - s * 0.35, x + s * 0.35, y - s * 0.1, { w: 3, color: C.ink, a });
  }
  ctx.restore();
  text(ctx, `Ra ${ra} µm`, x + s * 0.9, y + s * 0.15, { size: s * 0.55, family: TECH, weight: 600, color: C.cyan, align: 'left', a, ls: 1 });
}

/** A shaft with tolerance callout. */
export function tolShaft(ctx, cx, cy, k, a, o = {}) {
  if (a <= 0) return;
  const r = 12 * k, len = 80 * k;
  const x0 = cx - len, x1 = cx + len;
  ctx.save(); alpha(ctx, a);
  ctx.strokeStyle = C.ink; ctx.lineWidth = STAFF.thick; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, cy - r); ctx.lineTo(x1, cy - r);
  ctx.lineTo(x1, cy + r); ctx.lineTo(x0, cy + r);
  ctx.closePath(); ctx.stroke();
  ctx.restore();
  dimLine(ctx, x0, x1, cy + r + 70, { label: 'Ø20', color: C.ink, size: 26, a });
  text(ctx, '+0.02', x1 + 30, cy + r + 52, { size: 22, family: TECH, weight: 600, color: C.amber, align: 'left', a, ls: 1 });
  text(ctx, '-0.01', x1 + 30, cy + r + 78, { size: 22, family: TECH, weight: 600, color: C.amber, align: 'left', a, ls: 1 });
  tag(ctx, 'MIN 19.99  MAX 20.02 mm', cx, cy + r + 118, a, { size: 16, col: C.mint, align: 'center', ls: 3 });
}

/** Thread callout on a bolt. */
export function threadBolt(ctx, cx, cy, a, o = {}) {
  if (a <= 0) return;
  const len = 260, r = 22;
  ctx.save(); alpha(ctx, a);
  ctx.strokeStyle = C.ink; ctx.lineWidth = STAFF.thick; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - len / 2, cy - r); ctx.lineTo(cx + len / 2, cy - r);
  ctx.lineTo(cx + len / 2, cy + r); ctx.lineTo(cx - len / 2, cy + r);
  ctx.closePath(); ctx.stroke();
  const pitch = 18;
  for (let x = cx - len / 2 + 8; x < cx + len / 2 - 8; x += pitch) {
    line(ctx, x, cy - r, x + 8, cy + r, { w: 1.6, color: C.cyan, a: 0.7 * a });
  }
  rrect(ctx, cx - len / 2 - 34, cy - r - 12, 34, r * 2 + 24, 4, { stroke: C.ink, lw: STAFF.thick, a, fill: 'rgba(34,52,72,0.6)' });
  ctx.restore();
  text(ctx, 'M10 × 1.5', cx, cy - r - 52, { size: 32, family: TECH, weight: 600, color: C.cyan, align: 'center', a, ls: 2 });
  tag(ctx, 'M = METRIC  ·  10 = NOMINAL Ø  ·  1.5 = PITCH', cx, cy + r + 52, a, { size: 15, col: C.faint, align: 'center', ls: 3 });
}

/** Title block drawing. */
export function titleBlockDraw(ctx, x, y, w, h, a) {
  if (a <= 0) return;
  rrect(ctx, x, y, w, h, 3, { stroke: C.cyan, lw: 2, a: 0.6 * a, fill: 'rgba(6,14,24,0.7)' });
  line(ctx, x, y + 50, x + w, y + 50, { w: 1.6, color: C.cyan, a: 0.35 * a });
  line(ctx, x + w * 0.55, y + 50, x + w * 0.55, y + h, { w: 1.6, color: C.cyan, a: 0.35 * a });
  line(ctx, x + w * 0.55, y + (h + 50) / 2, x + w, y + (h + 50) / 2, { w: 1.6, color: C.cyan, a: 0.35 * a });
  tag(ctx, 'PART NAME', x + 14, y + 28, a, { size: 13, col: C.faint, ls: 3 });
  text(ctx, 'SHAFT', x + 14, y + 46, { size: 20, family: TECH, weight: 600, color: C.ink, a, ls: 2 });
  tag(ctx, 'DRAWING NO.', x + 14, y + 72, a, { size: 13, col: C.faint, ls: 3 });
  text(ctx, 'ED-03-001', x + 14, y + 90, { size: 16, family: TECH, weight: 600, color: C.ink, a, ls: 1 });
  tag(ctx, 'MATERIAL', x + w * 0.55 + 14, y + 70, a, { size: 13, col: C.faint, ls: 3 });
  text(ctx, '42CrMo4', x + w * 0.55 + 14, y + 92, { size: 18, family: TECH, weight: 600, color: C.ink, a, ls: 1 });
  tag(ctx, 'SCALE', x + w * 0.55 + 14, y + (h + 50) / 2 + 20, a, { size: 13, col: C.faint, ls: 3 });
  text(ctx, '1:1', x + w * 0.55 + 14, y + (h + 50) / 2 + 42, { size: 18, family: TECH, weight: 600, color: C.ink, a, ls: 1 });
  tag(ctx, 'UNITS', x + (w * 0.55 + w) / 2 + 14, y + (h + 50) / 2 + 20, a, { size: 13, col: C.faint, ls: 3 });
  text(ctx, 'mm', x + (w * 0.55 + w) / 2 + 14, y + (h + 50) / 2 + 42, { size: 18, family: TECH, weight: 600, color: C.ink, a, ls: 1 });
}

/** Feature control frame (GD&T) simplified. */
export function fcf(ctx, x, y, a) {
  if (a <= 0) return;
  const h = 46, cells = [
    [62, 'sym'], [90, 'tol', '0.5'], [52, 'd', 'A'], [52, 'd', 'B'], [52, 'd', 'C'],
  ];
  let cx = x;
  cells.forEach(([w, kind, txt]) => {
    rrect(ctx, cx, y, w, h, 4, { stroke: C.cyan, lw: 2.6, a: 0.85 * a, fill: 'rgba(6,14,24,0.94)' });
    const mx = cx + w / 2, my = y + h / 2;
    if (kind === 'sym') {
      circle(ctx, mx, my, h * 0.28, { stroke: C.cyan, lw: 3, a });
      line(ctx, mx - h * 0.42, my, mx + h * 0.42, my, { w: 3, color: C.cyan, a });
      line(ctx, mx, my - h * 0.42, mx, my + h * 0.42, { w: 3, color: C.cyan, a });
    } else if (kind === 'tol') {
      text(ctx, '⌖' + (txt || ''), mx, my + h * 0.15, { size: h * 0.42, family: TECH, weight: 600, color: C.ink, align: 'center', a });
    } else {
      text(ctx, txt, mx, my + h * 0.15, { size: h * 0.44, family: TECH, weight: 600, color: C.ink, align: 'center', a });
    }
    cx += w;
  });
  tag(ctx, 'POSITION TOLERANCE  ·  DATUM A | B | C', x, y + h + 26, a, { size: 14, col: C.faint, ls: 3 });
}

export const ED03_GROUP = [0,0,0,0,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,5,5,5,5,5,5,5,6,6,6,6,6,6,7,7,7,7,7,7,7,8,8,8,8,9,9,9,9,9];

/* ---------- Lesson 04: orthographic projection kit ----------
 * A small orthographic camera, the course block, the three standard views and
 * the ISO projection symbols. Everything is drawn from one set of millimetre
 * dimensions, so the views, the 3D part and the labels cannot drift apart.
 */

/** The block every lesson-04 scene projects: 110 x 70 x 60 mm, stepped, one bore. */
export const ED04 = {
  w: 110, d: 70, h: 60, base: 16, low: 36, tallW: 50, holeX: 80, holeR: 10,
};

/** Rotate a point about Y then X; orthographic, so no perspective divide. */
function rot3(p, yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x1 = p[0] * cy - p[2] * sy;
  const z1 = p[0] * sy + p[2] * cy;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [x1, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp];
}

/** Project a millimetre point to the canvas. Depth grows towards the camera. */
export function proj3(p, o) {
  const { cx, cy, k, yaw = 0, pitch = 0 } = o;
  const r = rot3(p, yaw, pitch);
  return [cx + r[0] * k, cy - r[1] * k, r[2]];
}

/** The part as three axis-aligned boxes; y is up from the base plane. */
export function ed04Part() {
  const { w, d, base, tallW, h, low } = ED04;
  const x0 = -w / 2, z0 = -d / 2;
  return [
    { x: x0, y: 0, z: z0, w, h: base, d },
    { x: x0, y: base, z: z0, w: tallW, h: h - base, d },
    { x: x0 + tallW, y: base, z: z0, w: w - tallW, h: low - base, d },
  ];
}

const ED04_LIGHT = (() => {
  const v = [-0.42, 0.80, 0.43], n = Math.hypot(v[0], v[1], v[2]);
  return v.map(x => x / n);
})();

function shadeFace(n) {
  const d = n[0] * ED04_LIGHT[0] + n[1] * ED04_LIGHT[1] + n[2] * ED04_LIGHT[2];
  const s = 0.26 + 0.74 * Math.max(0, d);
  return [Math.round(13 + 58 * s), Math.round(25 + 80 * s), Math.round(39 + 110 * s)];
}

/** Solid stepped block with hidden faces rejected and painter-sorted faces. */
export function part3d(ctx, o = {}) {
  const { cx, cy, k = 3, yaw = 0.5, pitch = 0.3, a = 1, boxes = ed04Part(), ground = true } = o;
  if (a <= 0) return;
  ctx.save();
  alpha(ctx, a);
  if (ground) {
    const gy = cy + 46 * k * 0.62;
    const g = ctx.createRadialGradient(cx, gy, 4, cx, gy, 92 * k);
    g.addColorStop(0, 'rgba(63,216,242,0.13)');
    g.addColorStop(1, 'rgba(63,216,242,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, gy, 86 * k, 26 * k, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const cam = { cx, cy, k, yaw, pitch };
  const faces = [];
  for (const b of boxes) {
    const x1 = b.x + b.w, y1 = b.y + b.h, z1 = b.z + b.d;
    const defs = [
      [[b.x, b.y, b.z], [x1, b.y, b.z], [x1, b.y, z1], [b.x, b.y, z1], [0, -1, 0]],
      [[b.x, y1, b.z], [x1, y1, b.z], [x1, y1, z1], [b.x, y1, z1], [0, 1, 0]],
      [[b.x, b.y, z1], [x1, b.y, z1], [x1, y1, z1], [b.x, y1, z1], [0, 0, 1]],
      [[b.x, b.y, b.z], [x1, b.y, b.z], [x1, y1, b.z], [b.x, y1, b.z], [0, 0, -1]],
      [[x1, b.y, b.z], [x1, b.y, z1], [x1, y1, z1], [x1, y1, b.z], [1, 0, 0]],
      [[b.x, b.y, b.z], [b.x, b.y, z1], [b.x, y1, z1], [b.x, y1, b.z], [-1, 0, 0]],
    ];
    for (const [p0, p1, p2, p3, n] of defs) {
      const rn = rot3(n, yaw, pitch);
      if (rn[2] <= 0.0001) continue;
      const pts = [p0, p1, p2, p3].map(p => proj3(p, cam));
      faces.push({ pts, depth: (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4, n: rn });
    }
  }
  faces.sort((f, g) => f.depth - g.depth);
  for (const f of faces) {
    const [r, g, b] = shadeFace(f.n);
    ctx.beginPath();
    f.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = `rgba(${r},${g},${b},0.97)`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(234,242,255,0.84)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function convexHull(pts) {
  const p = pts.slice().sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = list => {
    const out = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return build(p).concat(build(p.slice().reverse()));
}

/** Truncated cone, axis along x with the small end at +x, shaded like the block. */
export function cone3d(ctx, o = {}) {
  const { cx, cy, k = 3, yaw = 0, pitch = 0.2, r1 = 34, r2 = 18, x0 = -34, x1 = 34, a = 1, seg = 48 } = o;
  if (a <= 0) return;
  const cam = { cx, cy, k, yaw, pitch };
  const slope = (r1 - r2) / Math.max(1e-6, x1 - x0);
  const ring = (x, r, th) => proj3([x, Math.cos(th) * r, Math.sin(th) * r], cam);
  const faces = [];
  for (let i = 0; i < seg; i++) {
    const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2;
    const tm = (t0 + t1) / 2;
    const n = [slope, Math.cos(tm), Math.sin(tm)];
    const nl = Math.hypot(n[0], n[1], n[2]);
    const rn = rot3([n[0] / nl, n[1] / nl, n[2] / nl], yaw, pitch);
    if (rn[2] <= 0.0001) continue;
    const pts = [ring(x0, r1, t0), ring(x0, r1, t1), ring(x1, r2, t1), ring(x1, r2, t0)];
    faces.push({ pts, depth: (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4, n: rn });
  }
  for (const [x, r, nx] of [[x0, r1, -1], [x1, r2, 1]]) {
    const rn = rot3([nx, 0, 0], yaw, pitch);
    if (rn[2] <= 0.0001) continue;
    const pts = [];
    for (let i = 0; i < seg; i++) pts.push(ring(x, r, (i / seg) * Math.PI * 2));
    faces.push({ pts, depth: pts.reduce((s, p) => s + p[2], 0) / seg, n: rn, cap: true });
  }
  faces.sort((f, g) => f.depth - g.depth);
  ctx.save();
  alpha(ctx, a);
  for (const f of faces) {
    const [r, g, b] = shadeFace(f.n);
    ctx.beginPath();
    f.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = `rgba(${Math.min(120, r + 14)},${Math.min(152, g + 16)},${Math.min(186, b + 18)},0.97)`;
    ctx.fill();
    ctx.strokeStyle = f.cap ? 'rgba(234,242,255,0.9)' : 'rgba(234,242,255,0.10)';
    ctx.lineWidth = f.cap ? 2.4 : 1;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  const A = ring(x0, 0, 0), Z = ring(x1, 0, 0);
  line(ctx, A[0] - 24, A[1], Z[0] + 24, Z[1], { w: 1.4, color: C.cyan, a: 0.3 * a, dash: [20, 6, 4, 6] });
  ctx.restore();
}

/** A projection plane in space, drawn as a translucent gridded quad. */
export function planeQuad(ctx, o = {}) {
  const { cx, cy, k, yaw = 0, pitch = 0, w = 150, h = 140, y0 = -12, z = 90, a = 1, label = '' } = o;
  if (a <= 0) return;
  const cam = { cx, cy, k, yaw, pitch };
  const c = [
    proj3([-w / 2, y0, z], cam), proj3([w / 2, y0, z], cam),
    proj3([w / 2, y0 + h, z], cam), proj3([-w / 2, y0 + h, z], cam),
  ];
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  c.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(63,216,242,0.085)';
  ctx.fill();
  ctx.setLineDash([13, 9]);
  ctx.strokeStyle = C.cyan;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(90,140,180,0.30)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    const u = i / 5;
    const xm = -w / 2 + w * u;
    const A = proj3([xm, y0, z], cam), B = proj3([xm, y0 + h, z], cam);
    line(ctx, A[0], A[1], B[0], B[1], { w: 1, color: C.dim, a: 0.18 * a });
    const Cc = proj3([-w / 2, y0 + h * u, z], cam), D = proj3([w / 2, y0 + h * u, z], cam);
    line(ctx, Cc[0], Cc[1], D[0], D[1], { w: 1, color: C.dim, a: 0.18 * a });
  }
  ctx.restore();
  if (label) {
    const base = proj3([-w / 2, y0, z], cam);
    tag(ctx, label, base[0], base[1] + 28, 0.9 * a, { size: 15, col: C.cyan, ls: 4 });
  }
}

/** Front view of the course block: 110 wide, 60 high, step at 50, bore hidden. */
export function frontShape(ctx, x, y, s, a = 1, o = {}) {
  const { w, h, low, tallW, holeX, holeR } = ED04;
  if (a <= 0) return;
  const px = mm => x + mm * s, py = mm => y + (h - mm) * s;
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = o.lw ?? STAFF.thick;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  ctx.lineTo(px(w), py(0));
  ctx.lineTo(px(w), py(low));
  ctx.lineTo(px(tallW), py(low));
  ctx.lineTo(px(tallW), py(h));
  ctx.lineTo(px(0), py(h));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
  for (const mm of [holeX - holeR, holeX + holeR]) {
    line(ctx, px(mm), py(0), px(mm), py(low), {
      w: STAFF.thin, color: C.dim, a: 0.85 * a, dash: STAFF.hidden,
    });
  }
}

/** Top view: 110 wide, 70 deep, step edge at 50, bore in the low block. */
export function topShape(ctx, x, y, s, a = 1, o = {}) {
  const { w, d, tallW, holeX, holeR } = ED04;
  if (a <= 0) return;
  const px = mm => x + mm * s, pz = mm => y + (mm + d / 2) * s;
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = o.lw ?? STAFF.thick;
  ctx.strokeRect(px(0), pz(-d / 2), w * s, d * s);
  ctx.restore();
  line(ctx, px(tallW), pz(-d / 2), px(tallW), pz(d / 2), { w: STAFF.thick, color: C.ink, a });
  circle(ctx, px(holeX), pz(0), holeR * s, { stroke: C.ink, lw: STAFF.thick, a });
  const rr = holeR * s + 15;
  line(ctx, px(holeX) - rr, pz(0), px(holeX) + rr, pz(0), { w: 1.4, color: C.cyan, a: 0.45 * a, dash: [20, 5, 3, 5] });
  line(ctx, px(holeX), pz(0) - rr, px(holeX), pz(0) + rr, { w: 1.4, color: C.cyan, a: 0.45 * a, dash: [20, 5, 3, 5] });
}

/** Right side view: 70 wide, 60 high, step line at 36, bore hidden. */
export function sideShape(ctx, x, y, s, a = 1, o = {}) {
  const { d, h, low, holeR } = ED04;
  if (a <= 0) return;
  const pz = mm => x + (mm + d / 2) * s, py = mm => y + (h - mm) * s;
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = o.lw ?? STAFF.thick;
  ctx.strokeRect(pz(-d / 2), py(h), d * s, h * s);
  ctx.restore();
  line(ctx, pz(-d / 2), py(low), pz(d / 2), py(low), { w: STAFF.thick, color: C.ink, a });
  for (const mm of [-holeR, holeR]) {
    line(ctx, pz(mm), py(0), pz(mm), py(low), { w: STAFF.thin, color: C.dim, a: 0.85 * a, dash: STAFF.hidden });
  }
  line(ctx, pz(0) - 16, py(h) - 6, pz(0) + 16, py(h) - 6, { w: 1.4, color: C.dim, a: 0.5 * a });
}

/**
 * ISO projection symbol: a truncated cone in two views. The trapezoid always
 * has its wide end left and its short end right; only the end view moves, which
 * is the standard's rule: first angle keeps the circles away from the taper,
 * third angle puts them beside the small end.
 */
export function projSymbol(ctx, x, y, s, mode, a = 1) {
  if (a <= 0) return;
  const L = s * 1.35, gap = s * 0.40, R = s * 0.50;
  const big = s, small = s * 0.56;
  const circlesX = mode === 'first' ? x + R : x + L + gap + R;
  const tx = mode === 'first' ? x + 2 * R + gap : x;
  const total = 2 * R + gap + L;

  // centre line through both views
  line(ctx, x - 10, y, x + total + 10, y, {
    w: 1.4, color: C.cyan, a: 0.35 * a, dash: [22, 6, 4, 6],
  });

  // end view: two concentric circles
  circle(ctx, circlesX, y, R, { stroke: C.ink, lw: 2.8, a });
  circle(ctx, circlesX, y, R * 0.56, { stroke: C.ink, lw: 2.8, a });

  // side view: isosceles trapezoid, wide end left
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  ctx.moveTo(tx, y - big / 2);
  ctx.lineTo(tx + L, y - small / 2);
  ctx.lineTo(tx + L, y + small / 2);
  ctx.lineTo(tx, y + big / 2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(34,52,72,0.72)';
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
  return { circlesX, tx, L, R, total };
}

/** Labelled rectangle standing in for one view on a sheet. */
export function viewBox(ctx, x, y, w, h, a, o = {}) {
  const { label = '', col = C.dim, fill = 'rgba(8,17,29,0.45)', lw = 1.6,
    size = 15, labelCol = C.mint, labelBelow = true } = o;
  if (a <= 0) return;
  rrect(ctx, x, y, w, h, 3, { stroke: col, lw, a: 0.5 * a, fill });
  if (label) {
    tag(ctx, label, x + w / 2, labelBelow ? y + h + 24 : y - 14, a, {
      size, col: labelCol, align: 'center', ls: 3,
    });
  }
}

/** View arrangement for a five-view sheet: front, top, bottom, both sides. */
export function fiveSlots(mode, cx, cy, s, gap = 26) {
  const { w, d, h } = ED04;
  const fw = w * s, fh = h * s, tw = w * s, th = d * s, sw = d * s, sh = h * s;
  const front = { x: cx - fw / 2, y: cy - fh / 2, w: fw, h: fh };
  const above = { x: front.x, y: front.y - gap - th, w: tw, h: th };
  const below = { x: front.x, y: front.y + fh + gap, w: tw, h: th };
  const right = { x: front.x + fw + gap, y: cy - sh / 2, w: sw, h: sh };
  const left = { x: front.x - gap - sw, y: cy - sh / 2, w: sw, h: sh };
  if (mode === 'first') {
    return { front, top: below, bottom: above, rightView: left, leftView: right };
  }
  return { front, top: above, bottom: below, rightView: right, leftView: left };
}

const ED04_COUNTS = [5, 9, 10, 8, 9, 8, 6, 8, 5, 7];
export const ED04_GROUP = ED04_COUNTS.flatMap((n, g) => Array(n).fill(g));

/* ========================================================================== *
 * Optional 3D kit (gl-matrix + earcut + d3-ease)
 *
 * Added for videos from here on. Nothing above this banner calls any of it, so
 * every existing lesson still renders exactly as before. Opt in per scene:
 *
 *   const cam = orbitCam({ yaw: 0.7, pitch: 0.3, dist: 6 });
 *   const slab = transformFaces(extrudeShapes(shapes, { depth: 0.12 }), xf3({ pos: [0, 1, 0] }));
 *   mesh3(ctx, cam, slab);
 *   poly3(ctx, cam, [[…], […]], { color: C.cyan });
 *   text3d(ctx, cam, 'GD&T', { em: 1.2, pos: [0, 0, 0], rot: [0, 0.6, 0] });
 *   const g = easing('backOut')(P(t, 1.2, 0.5));
 *
 * Depth convention: cam.project() returns [x, y, d] where d is the distance in
 * front of the eye, so larger d is farther away and painter sorting is a plain
 * descending sort on d — the same shape as the orthographic proj3().
 * ========================================================================== */

export const DEG = Math.PI / 180;

/**
 * Perspective camera orbiting a target, built on gl-matrix.
 * @param {object} o  yaw/pitch/dist/target, screen centre cx/cy, fov (deg),
 *                    near/far, and camera roll (rad).
 * @returns camera with matrices (view, proj, vp), eye and project()/visible().
 */
export function orbitCam(o = {}) {
  const {
    yaw = 0.6, pitch = 0.28, dist = 8, target = [0, 0, 0], roll = 0,
    cx = W / 2, cy = H / 2, fov = 38, near = 0.05, far = 500,
  } = o;
  const eye = [
    target[0] + dist * Math.sin(yaw) * Math.cos(pitch),
    target[1] + dist * Math.sin(pitch),
    target[2] + dist * Math.cos(yaw) * Math.cos(pitch),
  ];
  const view = mat4.lookAt(mat4.create(), eye, target, [0, 1, 0]);
  if (roll) mat4.rotateZ(view, view, roll);
  const proj = mat4.perspective(mat4.create(), fov * DEG, W / H, near, far);
  const focal = H / 2 / Math.tan((fov * DEG) / 2);

  const cam = {
    eye, target, yaw, pitch, dist, fov, near, far, roll, focal, cx, cy,
    view, proj, vp: mat4.multiply(mat4.create(), proj, view),
    /** Millimetre/world point -> [screenX, screenY, distanceFromEye]. */
    project(p) {
      const v = vec3.transformMat4(vec3.create(), p, view);
      const d = -v[2];
      if (!(d > near)) return [NaN, NaN, d];
      return [cx + (v[0] / d) * focal, cy - (v[1] / d) * focal, d];
    },
    /** Cheap frame test, generous by one screen in each direction. */
    visible(p, pad = 0) {
      const [x, y, d] = cam.project(p);
      return d > near && Math.abs(x - cx) < W * (1 + pad) && Math.abs(y - cy) < H * (1 + pad);
    },
  };
  return cam;
}

/** Uniform/axis transform for 3D helpers: translation, then Y-X-Z rotation. */
export function xf3(o = {}) {
  const { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = o;
  const m = mat4.create();
  mat4.translate(m, m, pos);
  if (rot[1]) mat4.rotateY(m, m, rot[1]);
  if (rot[0]) mat4.rotateX(m, m, rot[0]);
  if (rot[2]) mat4.rotateZ(m, m, rot[2]);
  mat4.scale(m, m, Array.isArray(scale) ? scale : [scale, scale, scale]);
  return m;
}

/** Apply an xf3() matrix to one point. */
export function apply3(m, p) {
  const v = vec3.transformMat4(vec3.create(), p, m);
  return [v[0], v[1], v[2]];
}

/* ---------- depth-aware 2D drawing in 3D ---------- */

function newell(pts) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0, z0] = pts[i];
    const [x1, y1, z1] = pts[(i + 1) % pts.length];
    nx += (y0 - y1) * (z0 + z1);
    ny += (z0 - z1) * (x0 + x1);
    nz += (x0 - x1) * (y0 + y1);
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/** Same steel ramp as the lesson-04 block, so 3D work stays on palette. */
function shadeN(n, light = ED04_LIGHT) {
  const d = n[0] * light[0] + n[1] * light[1] + n[2] * light[2];
  const s = 0.26 + 0.74 * clamp(d);
  return [Math.round(13 + 58 * s), Math.round(25 + 80 * s), Math.round(39 + 110 * s)];
}

const unit = n => {
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
};


/**
 * Polyline through 3D points, clipped at the near plane so points behind the
 * eye turn into a clean cut instead of a smear across the frame.
 */
export function poly3(ctx, cam, pts, o = {}) {
  const { a = 1, color = C.ink, w = 2, dash = null, close = false, fill = null } = o;
  if (a <= 0 || !pts || pts.length < 2) return;
  const vs = pts.map(p => {
    const v = vec3.transformMat4(vec3.create(), p, cam.view);
    return [v[0], v[1], -v[2]];
  });
  const toScreen = ([x, y, d]) => [cam.cx + (x / d) * cam.focal, cam.cy - (y / d) * cam.focal];
  const nSeg = close ? vs.length : vs.length - 1;
  const runs = [];
  let clipped = false;
  for (let i = 0; i < nSeg; i++) {
    let A = vs[i], B = vs[(i + 1) % vs.length];
    if (A[2] <= cam.near && B[2] <= cam.near) continue;
    if (A[2] <= cam.near || B[2] <= cam.near) {
      clipped = true;
      const t = (cam.near - A[2]) / (B[2] - A[2]);
      const cut = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, cam.near];
      A = A[2] <= cam.near ? cut : A;
      B = B[2] <= cam.near ? cut : B;
    }
    const pa = toScreen(A), pb = toScreen(B);
    const last = runs[runs.length - 1];
    const tail = last && last[last.length - 1];
    if (tail && Math.hypot(tail[0] - pa[0], tail[1] - pa[1]) < 0.01) last.push(pb);
    else runs.push([pa, pb]);
  }

  ctx.save();
  alpha(ctx, a);
  if (fill && !clipped) {
    const [first] = vs;
    ctx.beginPath();
    const p0 = toScreen(first);
    ctx.moveTo(p0[0], p0[1]);
    for (let i = 1; i < vs.length; i++) {
      const p = toScreen(vs[i]);
      ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.beginPath();
  for (const run of runs) {
    ctx.moveTo(run[0][0], run[0][1]);
    for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0], run[i][1]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.stroke();
  ctx.restore();
}

/**
 * Painter-sorted faces: far to near, optional backface culling, light shading.
 * A face is { pts: [[x,y,z],…], color?, n?, stroke?, fillAlpha? }; color may be
 * a CSS string or an [r,g,b] triple, and stroke=false keeps caps from showing
 * their triangle seams.
 */
export function mesh3(ctx, cam, faces, o = {}) {
  const {
    a = 1, lw = 1.6, stroke = 'rgba(234,242,255,0.80)', light = ED04_LIGHT,
    cull = false, sort = true,
  } = o;
  if (a <= 0) return;
  const back = [], front = [];
  for (const f of faces || []) {
    const pts = f.pts;
    if (!pts || pts.length < 3) continue;
    const sp = pts.map(p => cam.project(p));
    if (sp.some(([x, , d]) => !isFinite(x) || !(d > cam.near))) continue;
    const n = unit(f.n || newell(pts));
    let gx = 0, gy = 0, gz = 0;
    for (const p of pts) { gx += p[0]; gy += p[1]; gz += p[2]; }
    gx /= pts.length; gy /= pts.length; gz /= pts.length;
    const facing = n[0] * (cam.eye[0] - gx) + n[1] * (cam.eye[1] - gy) + n[2] * (cam.eye[2] - gz) > 0;
    if (cull && !facing) continue;
    const depth = sp.reduce((s, p) => s + p[2], 0) / sp.length;
    (facing ? front : back).push({ sp, n, depth, f });
  }
  // Two passes, away-facing faces first: with one flat pass a bottom cap that
  // sits nearer the eye can steal pixels from far top-cap triangles.
  if (sort) {
    back.sort((A, B) => B.depth - A.depth);
    front.sort((A, B) => B.depth - A.depth);
  }
  const items = back.concat(front);

  ctx.save();
  alpha(ctx, a);
  ctx.lineJoin = 'round';
  for (const { sp, n, f } of items) {
    ctx.beginPath();
    sp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    const col = f.color || shadeN(n, light);
    ctx.fillStyle = Array.isArray(col)
      ? `rgba(${col[0]},${col[1]},${col[2]},${f.fillAlpha ?? 1})`
      : col;
    ctx.fill();
    // Sealing each face with its own colour hides the 1px antialias seams that
    // earcut triangle fans leave between coplanar caps (only on opaque fills).
    if (f.seal !== false && ctx.globalAlpha > 0.98) {
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const st = f.stroke === undefined ? stroke : f.stroke;
    if (st) {
      ctx.strokeStyle = st;
      ctx.lineWidth = f.lw ?? lw;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** One face, same pipeline as mesh3 (kept for one-off panels and lids). */
export function face3(ctx, cam, pts, o = {}) {
  const { color, n, stroke, lw, fillAlpha, a } = o;
  mesh3(ctx, cam, [{ pts, color, n, stroke, lw, fillAlpha }], { a, lw, stroke });
}

/* ---------- earcut: polygons with holes, and extruded solids ---------- */

/**
 * Triangulate a 2D contour with optional holes (earcut). Returns triangles as
 * [[x,y],[x,y],[x,y]] triples, all in the input's own coordinate space.
 */
export function triangulate(outer, holes = []) {
  if (!outer || outer.length < 3) return [];
  const flat = [];
  const holeIdx = [];
  for (const [x, y] of outer) flat.push(x, y);
  for (const h of holes) {
    if (!h || h.length < 3) continue;
    holeIdx.push(flat.length / 2);
    for (const [x, y] of h) flat.push(x, y);
  }
  const idx = earcut(flat, holeIdx, 2);
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    tris.push([
      [flat[idx[i] * 2], flat[idx[i] * 2 + 1]],
      [flat[idx[i + 1] * 2], flat[idx[i + 1] * 2 + 1]],
      [flat[idx[i + 2] * 2], flat[idx[i + 2] * 2 + 1]],
    ]);
  }
  return tris;
}

const ringArea2 = ring => ring.reduce((s, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0);

/**
 * Solid slab from 2D shapes: earcut caps front and back, one quad per edge.
 * Shapes are { outer: [[x,y],…], holes?: [[[x,y],…],…] } in a y-up space.
 * Sides get explicit outward normals so shading does not depend on winding.
 */
export function extrudeShapes(shapes, o = {}) {
  const { depth = 0.12 } = o;
  const h = depth / 2;
  const faces = [];
  for (const s of shapes || []) {
    if (!s || !s.outer || s.outer.length < 3) continue;
    const holes = s.holes || [];
    for (const tri of triangulate(s.outer, holes)) {
      faces.push({ pts: [[tri[0][0], tri[0][1], h], [tri[1][0], tri[1][1], h], [tri[2][0], tri[2][1], h]], n: [0, 0, 1], cap: 1, stroke: false });
      faces.push({ pts: [[tri[2][0], tri[2][1], -h], [tri[1][0], tri[1][1], -h], [tri[0][0], tri[0][1], -h]], n: [0, 0, -1], cap: -1, stroke: false });
    }
    // Holes must face the other way than the outer ring, whatever winding the
    // caller (or the font) happened to hand us, or the hole walls light inside
    // out and their quads get painted over the top face.
    const sgnOuter = ringArea2(s.outer) >= 0 ? 1 : -1;
    const rings = [[s.outer, sgnOuter], ...holes.map(h => [h, -sgnOuter])];
    for (const [ring, sgn] of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        faces.push({
          pts: [[a[0], a[1], -h], [b[0], b[1], -h], [b[0], b[1], h], [a[0], a[1], h]],
          n: [sgn * dy, -sgn * dx, 0],
          stroke: false,
        });
      }
    }
  }
  return faces;
}

/**
 * Move a face list into world space, carrying caps' and sides' normals with it.
 * Always use this instead of transforming points by hand: coplanar cap triangles
 * would otherwise be re-shaded from their winding and some of them come out
 * dark, splashed across the top face.
 */
export function transformFaces(faces, m) {
  const o0 = apply3(m, [0, 0, 0]);
  const ax = vec3.sub(vec3.create(), apply3(m, [1, 0, 0]), o0);
  const ay = vec3.sub(vec3.create(), apply3(m, [0, 1, 0]), o0);
  const az = vec3.sub(vec3.create(), apply3(m, [0, 0, 1]), o0);
  const rot = n => unit([
    n[0] * ax[0] + n[1] * ay[0] + n[2] * az[0],
    n[0] * ax[1] + n[1] * ay[1] + n[2] * az[1],
    n[0] * ax[2] + n[1] * ay[2] + n[2] * az[2],
  ]);
  return faces.map(f => ({
    ...f,
    pts: f.pts.map(p => apply3(m, p)),
    n: f.n ? rot(f.n) : undefined,
  }));
}

/* ---------- extruded type: opentype outlines -> earcut caps ---------- */

const FONT_FILES = [
  process.env.FONT_FILE,
  join(FONT_DIR, 'RobotoCondensed-SemiBold.ttf'),
  'C:/Windows/Fonts/FRAMDCN.TTF',
  'C:/Windows/Fonts/framd.ttf',
  'C:/Windows/Fonts/bahnschrift.ttf',
  'C:/Windows/Fonts/segoeuib.ttf',
  'C:/Windows/Fonts/arialbd.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
].filter(Boolean);

const fontCache = new Map();

/** Load (and cache) the outline font used by the 3D type helpers. */
export function loadFont3d(file = null) {
  const path = file || FONT_FILES.find(f => fs.existsSync(f));
  if (!path) throw new Error('no 3D outline font found; set FONT_FILE to a .ttf');
  if (!fontCache.has(path)) {
    const buf = fs.readFileSync(path);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    fontCache.set(path, opentype.parse(ab));
  }
  return fontCache.get(path);
}

function glyphContours(glyph, x, y, size) {
  const contours = [];
  let cur = null;
  for (const c of glyph.getPath(x, y, size).commands) {
    if (c.type === 'M') { cur = [[c.x, c.y]]; contours.push(cur); }
    else if (!cur) continue;
    else if (c.type === 'L') cur.push([c.x, c.y]);
    else if (c.type === 'Q') {
      const [sx, sy] = cur[cur.length - 1];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        cur.push([u * u * sx + 2 * u * t * c.x1 + t * t * c.x, u * u * sy + 2 * u * t * c.y1 + t * t * c.y]);
      }
    } else if (c.type === 'C') {
      const [sx, sy] = cur[cur.length - 1];
      for (let i = 1; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        cur.push([
          u * u * u * sx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * sy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
        ]);
      }
    } else if (c.type === 'Z' && cur) {
      const first = cur[0], last = cur[cur.length - 1];
      if (cur.length > 2 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01) cur.pop();
      cur = null;
    }
  }
  while (cur && cur.length > 2 && Math.hypot(cur[0][0] - cur[cur.length - 1][0], cur[0][1] - cur[cur.length - 1][1]) < 0.01) cur.pop();
  return contours.filter(c => c.length > 2);
}

function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Outer contour + the holes it really encloses (the glyphs' counters). */
function shapesOfContours(contours) {
  const area = c => Math.abs(ringArea2(c)) / 2;
  const parent = contours.map(() => -1);
  contours.forEach((c, i) => {
    for (let j = 0; j < contours.length; j++) {
      if (i === j || area(contours[j]) <= area(c)) continue;
      if (!pointInPoly(c[0], contours[j])) continue;
      if (parent[i] < 0 || area(contours[j]) < area(contours[parent[i]])) parent[i] = j;
    }
  });
  const out = contours.map((c, i) => (parent[i] < 0 ? { outer: c, holes: [] } : null));
  contours.forEach((c, i) => { if (parent[i] >= 0) out[parent[i]].holes.push(c); });
  return out.filter(Boolean);
}

/**
 * Glyph outlines for extruded type: y-down, baseline at 0, size = px per em.
 * @returns {{ shapes: {outer:number[][], holes:number[][][]}[], box: object }}
 */
export function textOutline(str, o = {}) {
  const { size = 100, font = null, tracking = 0, align = 'center' } = o;
  const f = loadFont3d(font);
  const scale = size / f.unitsPerEm;
  const shapes = [];
  let pen = 0, prev = null;
  for (const ch of String(str)) {
    const glyph = f.charToGlyph(ch);
    if (prev) pen += f.getKerningValue(prev, glyph) * scale;
    shapes.push(...shapesOfContours(glyphContours(glyph, pen, 0, size)));
    pen += (glyph.advanceWidth || 0) * scale + tracking;
    prev = glyph;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of shapes) {
    for (const [x, y] of s.outer) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const box = shapes.length
    ? { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, advance: pen }
    : { x0: 0, y0: 0, x1: 0, y1: 0, w: 0, h: 0, advance: 0 };
  const shift = align === 'center' ? (box.w / 2 + box.x0) : align === 'right' ? box.x1 : 0;
  if (shift) {
    for (const s of shapes) {
      s.outer = s.outer.map(([x, y]) => [x - shift, y]);
      s.holes = s.holes.map(h => h.map(([x, y]) => [x - shift, y]));
    }
  }
  return { shapes, box: { ...box, x0: box.x0 - shift, x1: box.x1 - shift } };
}

/**
 * Extruded 3D text: earcut caps, quad sides, centred on `pos` and lit with the
 * lesson palette. `em` is the cap height in world units, `depth` the slab.
 * Returns { faces, box: { w, h } } in world units for layout around it.
 */
export function text3d(ctx, cam, str, o = {}) {
  const {
    em = 1, depth = 0.14, pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, a = 1,
    color = null, stroke = 'rgba(234,242,255,0.78)', outline = true, lw = 1.6,
    font = null, tracking = 0, baseline = false,
  } = o;
  const { shapes, box } = textOutline(str, { size: 100, font, tracking });
  if (!shapes.length || a <= 0) return { faces: [], box: { w: 0, h: 0 } };

  const k = em / 100;
  const cx = (box.x0 + box.x1) / 2;
  const cy = baseline ? 0 : (box.y0 + box.y1) / 2;
  const map = ([x, y]) => [(x - cx) * k, -(y - cy) * k];
  const local = shapes.map(s => ({ outer: s.outer.map(map), holes: s.holes.map(h => h.map(map)) }));
  const m = xf3({ pos, rot, scale });
  const faces = transformFaces(extrudeShapes(local, { depth }), m);
  if (color) for (const f of faces) if (f.cap) f.color = color;

  mesh3(ctx, cam, faces, { a, lw, stroke: null });

  if (outline) {
    const h = depth / 2;
    for (const s of local) {
      for (const ring of [s.outer, ...s.holes]) {
        poly3(ctx, cam, ring.map(([x, y]) => apply3(m, [x, y, h])), { a, color: stroke, w: lw });
      }
    }
  }
  return { faces, box: { w: box.w * k * scale, h: box.h * k * scale } };
}

/* ---------- d3-ease curves ---------- */

const runEase = (f, t) => f(clamp(t));

/**
 * Curated d3-ease set, inputs clamped to 0..1. Back/elastic/bounce overshoot
 * on purpose, so clamp the *output* yourself when feeding opacity or a mask;
 * positions and scales are where the overshoot belongs.
 */
export const EASE = Object.freeze({
  linear: t => runEase(d3ease.easeLinear, t),
  quadIn: t => runEase(d3ease.easeQuadIn, t),
  quadOut: t => runEase(d3ease.easeQuadOut, t),
  quadInOut: t => runEase(d3ease.easeQuadInOut, t),
  cubicIn: t => runEase(d3ease.easeCubicIn, t),
  cubicOut: t => runEase(d3ease.easeCubicOut, t),
  cubicInOut: t => runEase(d3ease.easeCubicInOut, t),
  sinInOut: t => runEase(d3ease.easeSinInOut, t),
  expIn: t => runEase(d3ease.easeExpIn, t),
  expOut: t => runEase(d3ease.easeExpOut, t),
  expInOut: t => runEase(d3ease.easeExpInOut, t),
  circleOut: t => runEase(d3ease.easeCircleOut, t),
  backOut: t => runEase(d3ease.easeBackOut, t),
  backInOut: t => runEase(d3ease.easeBackInOut, t),
  elasticOut: t => runEase(d3ease.easeElasticOut, t),
  bounceOut: t => runEase(d3ease.easeBounceOut, t),
});

/** Named curve from EASE; throws on a typo instead of animating nothing. */
export function easing(name = 'cubicInOut') {
  const f = EASE[name];
  if (!f) throw new Error(`unknown easing "${name}" (have: ${Object.keys(EASE).join(', ')})`);
  return f;
}
