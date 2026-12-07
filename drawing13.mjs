/**
 * Lesson 13 — the drawing itself.
 *
 * One part, modelled once in millimetres (a 110 x 70 x 36 mounting bracket),
 * then drawn as a real sheet: third-angle views, a section, dimensions,
 * title block, notes and revision table.
 *
 * Everything here is 2D linework on sheet millimetres, so the same model can be
 * shown as a whole A3 sheet or enlarged on one field without redrawing it.
 */
import { C, TECH, text, line, circle, rrect, arrow, measure, alpha, clamp } from './engine.mjs';

export const SHEET = { w: 420, h: 297 };
export const TB = { x: 230, y: 235, w: 180, h: 52 };
export const PART = {
  L: 110, W: 70, T: 14, bossD: 44, bossH: 22, bore: 20,
  hole: 8, patX: 80, patZ: 30, R: 10, ch: 2,
};
export const HGT = PART.T + PART.bossH;
export const PAPER = '#0A1424';

/* title-block fields, in sheet millimetres, for the zoom highlight */
export const TBF = {
  title: [230, 247, 100, 14],
  dwg: [230, 261, 70, 13],
  rev: [330, 247, 30, 14],
  sheet: [360, 247, 50, 14],
  scale: [300, 261, 22, 13],
  units: [322, 261, 22, 13],
  mat: [344, 261, 66, 13],
  proj: [356, 274, 54, 13],
  meta: [230, 274, 126, 13],
};

/* ---------- frames ---------- */

/** sheet millimetres -> pixels */
export const view = (x0, y0, k) => ({ k, X: mm => x0 + mm * k, Y: mm => y0 + mm * k });

/** part views: y up (front/section/side) */
export const viewF = (ox, oy, k) => ({ ox, oy, k, fx: x => ox + x * k, fy: y => oy - y * k });
/** plan view: z down the page */
export const viewT = (cx, cy, k) => ({ ox: cx, oy: cy, k, fx: x => cx + x * k, fy: z => cy + z * k });

const dashMM = (d, k) => (d ? d.map(v => v * k) : null);

function L(ctx, V, x1, y1, x2, y2, o = {}) {
  const { w = 0.32, col = C.ink, a = 1, dash = null } = o;
  line(ctx, V.fx(x1), V.fy(y1), V.fx(x2), V.fy(y2), {
    w: Math.max(1, w * V.k), color: col, a, dash: dashMM(dash, V.k),
  });
}

function T(ctx, V, s, x, y, o = {}) {
  const {
    mm = 5, col = C.ink, align = 'left', a = 1, ls = 0, weight = 600,
  } = o;
  text(ctx, s, V.fx(x), V.fy(y), {
    size: mm * V.k, family: TECH, weight, color: col, align, a, ls: ls * V.k,
  });
}

/** label with a paper-coloured gap behind it, so it can sit on a line */
function TM(ctx, V, s, x, y, o = {}) {
  const { mm = 5, col = C.ink, a = 1, align = 'center', pad = 1.0 } = o;
  const px = mm * V.k;
  const w = measure(ctx, s, px, 600, TECH);
  const cx = V.fx(x), cy = V.fy(y);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = PAPER;
  const bx = align === 'center' ? cx - w / 2 - pad * V.k
    : align === 'right' ? cx - w - pad * V.k : cx - pad * V.k;
  ctx.fillRect(bx, cy - px * 0.92, w + pad * 2 * V.k, px * 1.22);
  ctx.restore();
  T(ctx, V, s, x, y, { mm, col, a, align });
}

/* ---------- views ---------- */

const FRONT_PATH = [
  [-55, 0], [55, 0], [55, 14], [22, 14], [22, 34], [20, 36],
  [-20, 36], [-22, 34], [-22, 14], [-55, 14],
];
const SIDE_PATH = [
  [-35, 0], [35, 0], [35, 14], [22, 14], [22, 34], [20, 36],
  [-20, 36], [-22, 34], [-22, 14], [-35, 14],
];

function outline(ctx, V, pts, lw = 0.72, a = 1) {
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(V.fx(x), V.fy(y)) : ctx.moveTo(V.fx(x), V.fy(y))));
  ctx.closePath();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = Math.max(1, lw * V.k);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

const CEN = [8, 2, 1.4, 2];
const HID = [3.2, 2.1];

export function frontView(ctx, V, a, o = {}) {
  if (a <= 0) return;
  const { hidden = true, holes = true } = o;
  outline(ctx, V, FRONT_PATH, 0.72, a);
  if (hidden) {
    for (const x of [-10, 10]) L(ctx, V, x, 0, x, 36, { w: 0.3, col: C.dim, dash: HID, a: 0.8 * a });
    if (holes) for (const x of [-44, -36, 36, 44]) {
      L(ctx, V, x, 0, x, 14, { w: 0.3, col: C.dim, dash: HID, a: 0.75 * a });
    }
  }
  L(ctx, V, 0, -4, 0, 40, { w: 0.24, col: C.cyan, dash: CEN, a: 0.55 * a });
  if (holes) for (const x of [-40, 40]) {
    L(ctx, V, x, -4, x, 18, { w: 0.24, col: C.cyan, dash: CEN, a: 0.5 * a });
  }
}

export function topView(ctx, V, a, o = {}) {
  if (a <= 0) return;
  const { cut = false } = o;
  const w = 110 * V.k, h = 70 * V.k;
  rrect(ctx, V.fx(-55), V.fy(-35), w, h, 10 * V.k, {
    stroke: C.ink, lw: Math.max(1, 0.72 * V.k), a,
  });
  circle(ctx, V.fx(0), V.fy(0), 22 * V.k, { stroke: C.ink, lw: Math.max(1, 0.72 * V.k), a });
  circle(ctx, V.fx(0), V.fy(0), 20 * V.k, { stroke: C.ink, lw: Math.max(1, 0.3 * V.k), a: 0.9 * a });
  circle(ctx, V.fx(0), V.fy(0), 10 * V.k, { stroke: C.ink, lw: Math.max(1, 0.72 * V.k), a });
  for (const x of [-40, 40]) for (const z of [-15, 15]) {
    circle(ctx, V.fx(x), V.fy(z), 4 * V.k, { stroke: C.ink, lw: Math.max(1, 0.55 * V.k), a });
    L(ctx, V, x - 6, z, x + 6, z, { w: 0.24, col: C.cyan, dash: CEN, a: 0.5 * a });
    L(ctx, V, x, z - 6, x, z + 6, { w: 0.24, col: C.cyan, dash: CEN, a: 0.5 * a });
  }
  L(ctx, V, -62, 0, 62, 0, { w: 0.24, col: C.cyan, dash: CEN, a: 0.5 * a });
  L(ctx, V, 0, -42, 0, 42, { w: 0.24, col: C.cyan, dash: CEN, a: 0.5 * a });
  if (cut) {
    L(ctx, V, -62, 0, 62, 0, { w: 0.38, col: C.amber, dash: [14, 2.4, 4, 2.4], a: 0.95 * a });
    for (const x of [-62, 62]) {
      L(ctx, V, x, 0, x, 2.6, { w: 0.9, col: C.amber, a });
      arrow(ctx, V.fx(x), V.fy(6.2), Math.PI / 2, 3.4 * V.k, C.amber, a);
      L(ctx, V, x, 2.6, x, 6.2, { w: 0.35, col: C.amber, a });
      T(ctx, V, 'A', x, -3.2, { mm: 5.6, col: C.amber, align: 'center', a });
    }
  }
}

export function sideView(ctx, V, a) {
  if (a <= 0) return;
  outline(ctx, V, SIDE_PATH, 0.72, a);
  for (const x of [-10, 10]) L(ctx, V, x, 0, x, 36, { w: 0.3, col: C.dim, dash: HID, a: 0.8 * a });
  for (const x of [-19, -11, 11, 19]) L(ctx, V, x, 0, x, 14, { w: 0.3, col: C.dim, dash: HID, a: 0.7 * a });
  L(ctx, V, 0, -4, 0, 40, { w: 0.24, col: C.cyan, dash: CEN, a: 0.55 * a });
}

function hatch(ctx, V, pts, a, o = {}) {
  const { gap = 1.9, col = C.dim, dir = 1 } = o;
  if (a <= 0) return;
  ctx.save();
  alpha(ctx, a);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(V.fx(x), V.fy(y)) : ctx.moveTo(V.fx(x), V.fy(y))));
  ctx.closePath();
  ctx.clip();
  const xs = pts.map(p => V.fx(p[0])), ys = pts.map(p => V.fy(p[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const g = gap * V.k, h = y1 - y0;
  for (let d = -h; d < x1 - x0 + h; d += g) {
    if (dir > 0) line(ctx, x0 + d, y1, x0 + d + h, y0, { w: Math.max(0.8, 0.2 * V.k), color: col, a: 0.55 });
    else line(ctx, x0 + d, y0, x0 + d + h, y1, { w: Math.max(0.8, 0.2 * V.k), color: col, a: 0.55 });
  }
  ctx.restore();
}

export function sectionView(ctx, V, a) {
  if (a <= 0) return;
  const left = [[-55, 0], [-10, 0], [-10, 36], [-20, 36], [-22, 34], [-22, 14], [-55, 14]];
  const right = [[55, 0], [10, 0], [10, 36], [20, 36], [22, 34], [22, 14], [55, 14]];
  for (const poly of [left, right]) {
    hatch(ctx, V, poly, a);
    outline(ctx, V, poly, 0.72, a);
  }
  L(ctx, V, 0, -4, 0, 40, { w: 0.24, col: C.cyan, dash: CEN, a: 0.55 * a });
}

/* ---------- dimensions ---------- */

function dimH(ctx, V, x1, x2, y, s, a, o = {}) {
  const { col = C.cyan, mm = 5.2, ty = y - 6.4, align = 'center' } = o;
  L(ctx, V, x1, y, x2, y, { w: 0.3, col, a: 0.92 * a });
  arrow(ctx, V.fx(x1), V.fy(y), Math.PI, 3.1 * V.k, col, a);
  arrow(ctx, V.fx(x2), V.fy(y), 0, 3.1 * V.k, col, a);
  L(ctx, V, x1, y - 1.1, x1, y + 1.1, { w: 0.3, col, a: 0.65 * a });
  L(ctx, V, x2, y - 1.1, x2, y + 1.1, { w: 0.3, col, a: 0.65 * a });
  TM(ctx, V, s, (x1 + x2) / 2, ty, { mm, col, a, align });
}

function dimV(ctx, V, x, y1, y2, s, a, o = {}) {
  const { col = C.cyan, mm = 5.2, tx = x + 2.2, align = 'left' } = o;
  L(ctx, V, x, y1, x, y2, { w: 0.3, col, a: 0.92 * a });
  arrow(ctx, V.fx(x), V.fy(y1), -Math.PI / 2, 3.1 * V.k, col, a);
  arrow(ctx, V.fx(x), V.fy(y2), Math.PI / 2, 3.1 * V.k, col, a);
  L(ctx, V, x - 1.1, y1, x + 1.1, y1, { w: 0.3, col, a: 0.65 * a });
  L(ctx, V, x - 1.1, y2, x + 1.1, y2, { w: 0.3, col, a: 0.65 * a });
  TM(ctx, V, s, tx, (y1 + y2) / 2 + 1.7, { mm, col, a, align });
}

function leader(ctx, V, x1, y1, x2, y2, a, col = C.amber) {
  L(ctx, V, x1, y1, x2, y2, { w: 0.28, col, a: 0.85 * a });
  arrow(ctx, V.fx(x1), V.fy(y1), Math.atan2(V.fy(y2) - V.fy(y1), V.fx(x2) - V.fx(x1)) + Math.PI, 2.6 * V.k, col, a);
}

function datumSym(ctx, V, x, y, letter, a, dir = [0, -1], col = C.amber) {
  const [dx, dy] = dir;
  const px = -dy, py = dx;
  const tipX = V.fx(x), tipY = V.fy(y);
  const bx = V.fx(x + dx * 3.2), by = V.fy(y + dy * 3.2);
  ctx.save();
  alpha(ctx, a);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(bx + px * 1.7 * V.k, by + py * 1.7 * V.k);
  ctx.lineTo(bx - px * 1.7 * V.k, by - py * 1.7 * V.k);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const cx = V.fx(x + dx * 7.2), cy = V.fy(y + dy * 7.2);
  const s = 4.8 * V.k;
  rrect(ctx, cx - s / 2, cy - s / 2, s, s, 0.4 * V.k, { stroke: col, lw: Math.max(1, 0.3 * V.k), a });
  text(ctx, letter, cx, cy + s * 0.34, {
    size: 3.6 * V.k, family: TECH, weight: 600, color: col, align: 'center', a,
  });
}

function fcf(ctx, V, x, y, h, cells, a, col = C.amber) {
  if (a <= 0) return;
  let cx = x;
  for (const c of cells) {
    const w = c.w;
    rrect(ctx, V.fx(cx), V.fy(y), w * V.k, h * V.k, 0.3 * V.k, {
      stroke: col, lw: Math.max(1, 0.26 * V.k), a: 0.9 * a, fill: 'rgba(10,20,36,0.72)',
    });
    const mx = cx + w / 2, my = y + h / 2;
    if (c.sym) {
      circle(ctx, V.fx(mx), V.fy(my), 1.5 * V.k, { stroke: col, lw: Math.max(1, 0.26 * V.k), a });
      L(ctx, V, mx - 2.3, my, mx + 2.3, my, { w: 0.24, col, a });
      L(ctx, V, mx, my - 2.3, mx, my + 2.3, { w: 0.24, col, a });
    } else {
      text(ctx, c.s, V.fx(c.m ? mx - 1.9 : mx), V.fy(my) + 1.7 * V.k, {
        size: 3.4 * V.k, family: TECH, weight: 600, color: col, align: 'center', a,
      });
      if (c.m) {
        circle(ctx, V.fx(cx + w - 2.3), V.fy(my), 1.1 * V.k, { stroke: col, lw: Math.max(1, 0.22 * V.k), a });
        text(ctx, 'M', V.fx(cx + w - 2.3), V.fy(my) + 1.05 * V.k, {
          size: 2.2 * V.k, family: TECH, weight: 600, color: col, align: 'center', a,
        });
      }
    }
    cx += w;
  }
}

/* ---------- dimension sets ---------- */

export function dimFront(ctx, V, a, o = {}) {
  const { len = true, thick = true, height = true } = o;
  if (len) {
    L(ctx, V, -55, 0, -55, -9.6, { w: 0.26, col: C.amber, a: 0.7 * a });
    L(ctx, V, 55, 0, 55, -9.6, { w: 0.26, col: C.amber, a: 0.7 * a });
    dimH(ctx, V, -55, 55, -8, '110', a, { ty: -14.4 });
  }
  if (thick) {
    L(ctx, V, -56, 0, -69, 0, { w: 0.26, col: C.amber, a: 0.7 * a });
    L(ctx, V, -56, 14, -69, 14, { w: 0.26, col: C.amber, a: 0.7 * a });
    dimV(ctx, V, -67, 0, 14, '14', a, { tx: -69.2, align: 'right' });
  }
  if (height) {
    L(ctx, V, 22, 36, 63.6, 36, { w: 0.26, col: C.amber, a: 0.7 * a });
    L(ctx, V, 56, 0, 63.6, 0, { w: 0.26, col: C.amber, a: 0.7 * a });
    dimV(ctx, V, 62, 0, 36, '36', a, { tx: 64.4 });
  }
}

export function dimTop(ctx, V, a, o = {}) {
  const { width = true, boss = true, bore = true, corner = true, holes = true } = o;
  if (width) {
    L(ctx, V, 56, -35, 67.6, -35, { w: 0.26, col: C.amber, a: 0.7 * a });
    L(ctx, V, 56, 35, 67.6, 35, { w: 0.26, col: C.amber, a: 0.7 * a });
    dimV(ctx, V, 66, -35, 35, '70', a, { tx: 68.2 });
  }
  if (boss) {
    leader(ctx, V, -16.4, -14.6, -30, -33, a, C.amber);
    T(ctx, V, '\u2300 44', -31, -37, { mm: 5.2, col: C.amber, align: 'right', a });
  }
  if (bore) {
    leader(ctx, V, 7.4, 7.4, 41, 47, a, C.amber);
    T(ctx, V, '\u2300 20 H7', 42, 49, { mm: 5.2, col: C.amber, a });
  }
  if (corner) {
    leader(ctx, V, 47.1, -25, 53, -39, a, C.amber);
    T(ctx, V, '4\u00d7 R10', 53, -40, { mm: 4.6, col: C.amber, a });
  }
  if (holes) {
    leader(ctx, V, -42.8, 17.8, -58, 40, a, C.amber);
    T(ctx, V, '4\u00d7 \u2300 8 THRU', -90, 40, { mm: 4.8, col: C.amber, a });
    T(ctx, V, 'ON 80 \u00d7 30', -90, 46.6, { mm: 4.4, col: C.dim, a, ls: 0.4 });
    fcf(ctx, V, -90, 55, 7.2, [
      { w: 7.0, sym: true }, { w: 14.5, s: '\u2300 0.3', m: true },
      { w: 4.2, s: 'A' }, { w: 4.2, s: 'B' }, { w: 4.2, s: 'C' },
    ], a);
  }
}

export function dimSide(ctx, V, a) {
  for (const x of [-15, 15]) L(ctx, V, x, 0, x, -11.6, { w: 0.26, col: C.amber, a: 0.7 * a });
  dimH(ctx, V, -15, 15, -10, '30', a, { ty: -16.2 });
}

export function sectionNotes(ctx, V, a) {
  leader(ctx, V, -21, 35, -42, 42, a, C.amber);
  T(ctx, V, '2\u00d7 45\u00b0', -56, 42.5, { mm: 4.8, col: C.amber, a });
  datumSym(ctx, V, -30, 0, 'A', a, [0, -1]);
  T(ctx, V, 'SECTION A\u2013A', 0, -16, { mm: 5.2, col: C.mint, align: 'center', a });
}

export function chamferNote(ctx, V, a) {
  leader(ctx, V, -20, 36, -37, 47, a, C.amber);
  T(ctx, V, '2\u00d7 45\u00b0', -39, 47.5, { mm: 4.8, col: C.amber, align: 'right', a });
}

export function datumsBC(ctx, Vt, Vs, a) {
  datumSym(ctx, Vt, -55, 7, 'B', a, [-1, 0]);
  datumSym(ctx, Vs, 35, 7, 'C', a, [1, 0]);
}

/* ---------- sheet ---------- */

export function paper(ctx, V, a = 1) {
  const x = V.X(0), y = V.Y(0);
  const w = SHEET.w * V.k, h = SHEET.h * V.k;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = PAPER;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  // sheet edge + drawing frame
  line(ctx, x, y, x + w, y, { w: 1.4, color: C.cyan, a: 0.30 * a });
  line(ctx, x, y + h, x + w, y + h, { w: 1.4, color: C.cyan, a: 0.30 * a });
  line(ctx, x, y, x, y + h, { w: 1.4, color: C.cyan, a: 0.30 * a });
  line(ctx, x + w, y, x + w, y + h, { w: 1.4, color: C.cyan, a: 0.30 * a });
  const f = 10;
  const fx = V.X(f), fy = V.Y(f), fw = V.X(SHEET.w - f), fh = V.Y(SHEET.h - f);
  ctx.save();
  ctx.strokeStyle = C.ink;
  ctx.globalAlpha = 0.5 * a;
  ctx.lineWidth = Math.max(1, 0.5 * V.k);
  ctx.strokeRect(fx, fy, fw - fx, fh - fy);
  ctx.restore();
}

function ruleV(ctx, V, x, y0, y1, a, w = 0.3, col = C.dim) {
  line(ctx, V.X(x), V.Y(y0), V.X(x), V.Y(y1), { w: Math.max(1, w * V.k), color: col, a });
}
function ruleH(ctx, V, y, x0, x1, a, w = 0.3, col = C.dim) {
  line(ctx, V.X(x0), V.Y(y), V.X(x1), V.Y(y), { w: Math.max(1, w * V.k), color: col, a });
}
function st(ctx, V, s, x, y, o = {}) {
  const { mm = 4, col = C.ink, align = 'left', a = 1, ls = 0, weight = 600 } = o;
  text(ctx, s, V.X(x), V.Y(y), {
    size: mm * V.k, family: TECH, weight, color: col, align, a, ls: ls * V.k,
  });
}

export function projectionSymbol(ctx, V, x, y, h, a) {
  if (a <= 0) return;
  const col = C.ink;
  const w = Math.max(1, 0.3 * V.k);
  // trapezoid: narrow end faces the circles (third angle)
  ctx.save();
  alpha(ctx, a);
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(V.X(x), V.Y(y - h));
  ctx.lineTo(V.X(x + 2 * h), V.Y(y - h * 0.5));
  ctx.lineTo(V.X(x + 2 * h), V.Y(y + h * 0.5));
  ctx.lineTo(V.X(x), V.Y(y + h));
  ctx.closePath();
  ctx.stroke();
  const cx = x + 2 * h + h * 1.4;
  circle(ctx, V.X(cx), V.Y(y), h, { stroke: col, lw: w, a });
  circle(ctx, V.X(cx), V.Y(y), h * 0.5, { stroke: col, lw: w, a });
  ctx.restore();
}

export function revisionBlock(ctx, V, a, o = {}) {
  if (a <= 0) return;
  const x = 330, y = 14, w = 80, h = 30;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(9,18,30,0.6)';
  ctx.fillRect(V.X(x), V.Y(y), w * V.k, h * V.k);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = C.dim;
  ctx.globalAlpha = 0.42 * a;
  ctx.lineWidth = Math.max(1, 0.28 * V.k);
  ctx.strokeRect(V.X(x), V.Y(y), w * V.k, h * V.k);
  ctx.restore();
  ruleH(ctx, V, y + 7, x, x + w, a * 0.4);
  for (const yy of [y + 14, y + 22]) ruleH(ctx, V, yy, x, x + w, a * 0.3);
  for (const xx of [x + 10, x + 56]) ruleV(ctx, V, xx, y, y + h, a * 0.3);
  st(ctx, V, 'REV', x + 2.4, y + 5, { mm: 3.0, col: C.mint, a, ls: 1 });
  st(ctx, V, 'DESCRIPTION', x + 13, y + 5, { mm: 3.0, col: C.mint, a, ls: 1 });
  st(ctx, V, 'DATE', x + 59, y + 5, { mm: 3.0, col: C.mint, a, ls: 1 });
  const rows = [
    ['A', 'INITIAL RELEASE', '2026-09-12'],
    ['B', 'BORE TOLERANCE', '2026-10-24'],
    ['C', 'HOLE PATTERN', '2026-12-01'],
  ];
  rows.forEach(([r, d, dt], i) => {
    const ry = y + 7 + i * 7.6;
    const cur = r === 'C' && o.current;
    st(ctx, V, r, x + 2.4, ry + 5.3, { mm: 3.6, col: cur ? C.mint : C.ink, a });
    st(ctx, V, d, x + 13, ry + 5.3, { mm: 3.2, col: cur ? C.mint : C.dim, a, ls: 0.6 });
    st(ctx, V, dt, x + 59, ry + 5.3, { mm: 3.1, col: cur ? C.mint : C.faint, a });
  });
  if (o.current) {
    line(ctx, V.X(x), V.Y(y + 22.2), V.X(x), V.Y(y + 29.8), {
      w: Math.max(2, 0.9 * V.k), color: C.mint, a: 0.9 * a,
    });
  }
}

export function titleBlock(ctx, V, a, o = {}) {
  if (a <= 0) return;
  const { x, y, w, h } = TB;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(9,18,30,0.72)';
  ctx.fillRect(V.X(x), V.Y(y), w * V.k, h * V.k);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = C.ink;
  ctx.globalAlpha = 0.62 * a;
  ctx.lineWidth = Math.max(1.2, 0.55 * V.k);
  ctx.strokeRect(V.X(x), V.Y(y), w * V.k, h * V.k);
  ctx.restore();

  ruleH(ctx, V, 247, x, x + w, a * 0.5);
  ruleH(ctx, V, 261, x, x + w, a * 0.5);
  ruleH(ctx, V, 274, x, x + w, a * 0.5);
  for (const xx of [330, 360]) ruleV(ctx, V, xx, 247, 261, a * 0.45);
  for (const xx of [300, 322, 344]) ruleV(ctx, V, xx, 261, 274, a * 0.45);
  for (const xx of [268, 312, 356, 382]) ruleV(ctx, V, xx, 274, 287, a * 0.45);

  st(ctx, V, 'MISTER IDRISS', 234, 243.6, { mm: 5.6, a, ls: 0.5 });
  st(ctx, V, 'ENGINEERING DRAWING', 406, 243.2, { mm: 3.0, col: C.dim, a, align: 'right', ls: 0.8 });

  st(ctx, V, 'TITLE', 234, 251.8, { mm: 2.8, col: C.faint, a, ls: 1.2 });
  st(ctx, V, 'MOUNTING BRACKET', 234, 259.4, { mm: 6.8, a, ls: 0.4 });
  st(ctx, V, 'REV', 332, 251.8, { mm: 2.8, col: C.faint, a, ls: 1.2 });
  st(ctx, V, 'C', 332, 259.6, { mm: 7.4, col: C.mint, a });
  st(ctx, V, 'SHEET', 362, 251.8, { mm: 2.8, col: C.faint, a, ls: 1.2 });
  st(ctx, V, '1 / 1', 362, 259.2, { mm: 4.6, a });

  const field = (label, val, fx, vy, mm = 4.4) => {
    st(ctx, V, label, fx, 265.4, { mm: 2.6, col: C.faint, a, ls: 1 });
    st(ctx, V, val, fx, 272.0, { mm, a, ls: 0.2 });
  };
  field('DRG NO', 'ED-13-001', 233.4, 272, 4.8);
  field('SCALE', '1 : 1', 303, 272, 4.8);
  field('UNITS', 'mm', 325, 272, 4.8);
  field('MATERIAL', 'AL 6061-T6', 347, 272, 4.2);

  st(ctx, V, 'DATE', 233.4, 278.4, { mm: 2.6, col: C.faint, a, ls: 1 });
  st(ctx, V, '2026-12-05', 233.4, 284.6, { mm: 3.6, a });
  st(ctx, V, 'DRAWN', 271.4, 278.4, { mm: 2.6, col: C.faint, a, ls: 1 });
  st(ctx, V, 'M. IDRISS', 271.4, 284.6, { mm: 3.6, a });
  st(ctx, V, 'CHECKED', 315.4, 278.4, { mm: 2.6, col: C.faint, a, ls: 1 });
  st(ctx, V, '\u2014', 315.4, 284.6, { mm: 3.6, col: C.dim, a });
  st(ctx, V, 'PROJECTION', 359.4, 278.4, { mm: 2.5, col: C.faint, a, ls: 0.8 });
  projectionSymbol(ctx, V, 360.6, 282.4, 2.3, a);
  st(ctx, V, '3RD ANGLE', 383, 284.4, { mm: 2.5, col: C.dim, a, ls: 0.4 });
}

export function notesBlock(ctx, V, a) {
  if (a <= 0) return;
  st(ctx, V, 'NOTES:', 18, 252, { mm: 4.4, col: C.mint, a, ls: 1.4 });
  const lines = [
    '1. UNLESS OTHERWISE SPECIFIED: LINEAR \u00b10.2, ANGULAR \u00b10.5\u00b0.',
    '2. SURFACE FINISH Ra 3.2 UNLESS OTHERWISE STATED.',
    '3. DEBURR ALL EDGES. BREAK SHARP EDGES 0.3\u20130.5.',
    '4. DO NOT SCALE DRAWING.',
  ];
  lines.forEach((s, i) => {
    st(ctx, V, s, 18, 259 + i * 7.2, { mm: 3.7, col: C.dim, a, ls: 0.2, weight: 500 });
  });
}

export function drawSheet(ctx, V, a, o = {}) {
  if (a <= 0) return;
  paper(ctx, V, a);
  const Vf = viewF(V.X(105), V.Y(148), V.k);
  const Vt = viewT(V.X(105), V.Y(60), V.k);
  const Vs = viewF(V.X(220), V.Y(148), V.k);
  const Vc = viewF(V.X(105), V.Y(208), V.k);

  frontView(ctx, Vf, a * 0.95);
  topView(ctx, Vt, a * 0.95, { cut: true });
  sideView(ctx, Vs, a * 0.95);
  sectionView(ctx, Vc, a * 0.95);

  dimFront(ctx, Vf, a);
  dimTop(ctx, Vt, a);
  sectionNotes(ctx, Vc, a);
  datumSym(ctx, Vc, -55, 7, 'B', a, [-1, 0]);
  datumSym(ctx, Vs, 35, 7, 'C', a, [1, 0]);

  notesBlock(ctx, V, a);
  revisionBlock(ctx, V, a, { current: true });
  titleBlock(ctx, V, a);
}

/** dashed attention box drawn in sheet millimetres, around (never over) a zone */
export function hl(ctx, V, x, y, w, h, a, col = C.amber) {
  if (a <= 0) return;
  const d = [5 * V.k, 3 * V.k];
  const ww = Math.max(1.6, 0.55 * V.k);
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  ctx.save();
  ctx.strokeStyle = col;
  ctx.globalAlpha = clamp(a * 0.9);
  ctx.lineWidth = ww;
  ctx.setLineDash(d);
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(V.X(px), V.Y(py)) : ctx.moveTo(V.X(px), V.Y(py))));
  ctx.stroke();
  ctx.restore();
}

export function fieldBox(ctx, V, rect, a, col = C.amber) {
  if (a <= 0) return;
  const [x, y, w, h] = rect;
  ctx.save();
  ctx.strokeStyle = col;
  ctx.globalAlpha = clamp(a * 0.95);
  ctx.lineWidth = Math.max(1.6, 0.5 * V.k);
  ctx.strokeRect(V.X(x), V.Y(y), w * V.k, h * V.k);
  ctx.restore();
}
