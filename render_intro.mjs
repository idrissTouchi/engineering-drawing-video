/**
 * Engineering Drawing — Course Introduction & Roadmap.
 * 1920x1080, 30fps, ~70s. Same engine/palette/narrator as the lessons.
 */
import {
  C, TECH, SANS, text, tag, line, circle, rrect, measure, clamp, P,
  easeOut, easeOutExpo, run, posSym, concSym, dimLine, vdim,
} from './engine.mjs';
import * as D from './drawing13.mjs';

const W = 1920, H = 1080;

/* ============================== helpers ============================== */

function kick(ctx, s, x, y, a, col = C.faint, size = 20, ls = 5) {
  tag(ctx, s, x, y, a, { size, col, align: 'left', ls });
}

function title(ctx, lines, x, y, size = 62, a = 1, color = C.ink) {
  lines.forEach((ln, i) => {
    text(ctx, ln, x, y + i * (size + 8), {
      size, family: TECH, weight: 600, color, align: 'left', a, ls: 2,
    });
  });
}

function lessons(ctx, list, x, y, a, size = 30) {
  list.forEach((ln, i) => {
    // bullet dot
    circle(ctx, x - 18, y + i * 46 + size * 0.32, 5, { fill: C.cyan, a: 0.9 * a });
    text(ctx, ln, x, y + i * 46, {
      size, family: SANS, weight: 500, color: C.dim, align: 'left', a,
    });
  });
}

function panel(ctx, x, y, w, h, a) {
  rrect(ctx, x, y, w, h, 14, { stroke: C.cyan, lw: 2, a: 0.5 * a, fill: 'rgba(6,14,24,0.55)' });
}

function fade(ctx, env) {
  ctx.globalAlpha = clamp(env);
}

/* ============================== scene 0 : hook ============================== */

function scene0(ctx, t, env) {
  fade(ctx, env);
  // sheet on the right, fading in
  const sa = easeOut(P(t, 0.2, 1.2));
  if (sa > 0) {
    ctx.save();
    const k = 1.45;
    const V = D.view(1175, 310, k);
    D.drawSheet(ctx, V, sa * 0.95);
    ctx.restore();
  }
  // course title on the left
  const ta = easeOutExpo(P(t, 3.0, 1.0));
  if (ta > 0) {
    kick(ctx, 'ENGINEERING DRAWING', 120, 300, ta, C.cyan, 26, 6);
    title(ctx, ['COMPLETE COURSE'], 120, 360, 74, ta, C.ink);
    title(ctx, ['BEGINNER TO PRACTICAL APPLICATION'], 120, 450, 40, ta, C.dim);
    line(ctx, 120, 520, 120 + 520 * easeOut(P(t, 3.4, 0.8)), 520, { w: 2.5, color: C.cyan, a: 0.6 * ta });
  }
  // hook subtitle
  const ha = easeOut(P(t, 0.6, 0.9));
  if (ha > 0 && t < 3.4) {
    text(ctx, 'Read mechanical drawings with confidence.', 120, 900, {
      size: 34, family: SANS, weight: 500, color: C.dim, align: 'left', a: 0.85 * ha,
    });
  }
  ctx.globalAlpha = 1;
}

/* ============================== module scenes ============================== */

function moduleScene(ctx, t, env, kicker, titleLines, lessonList, visual) {
  fade(ctx, env);
  // kicker
  kick(ctx, kicker, 120, 110, easeOutExpo(P(t, 0.05, 0.7)), C.cyan, 24, 6);
  // title
  title(ctx, titleLines, 120, 170, 56, easeOutExpo(P(t, 0.2, 0.8)), C.ink);
  // rule under title
  const rw = measure(ctx, titleLines[0], 56, 600, TECH);
  line(ctx, 120, 170 + titleLines.length * 64 + 6,
       120 + rw * easeOut(P(t, 0.5, 0.7)), 170 + titleLines.length * 64 + 6,
       { w: 2, color: C.cyan, a: 0.5 });
  // lessons
  const la = easeOut(P(t, 0.55, 0.7));
  if (la > 0) lessons(ctx, lessonList, 158, 360, la, 30);
  // visual panel on the right
  const va = easeOut(P(t, 0.35, 0.9));
  if (va > 0 && visual) {
    ctx.save();
    ctx.globalAlpha = va;
    panel(ctx, 980, 150, 820, 720, 1);
    visual(ctx, va);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function visLines(ctx, a) {
  // line types
  const x0 = 1030, y0 = 230;
  kick(ctx, 'LINE TYPES', x0, y0, a, C.faint, 18, 5);
  const types = [
    ['Continuous', null],
    ['Dashed', [16, 10]],
    ['Chain', [30, 8, 6, 8]],
    ['Center', [40, 8, 6, 8, 6, 8]],
  ];
  types.forEach((tp, i) => {
    const y = y0 + 40 + i * 52;
    text(ctx, tp[0], x0, y, { size: 24, family: SANS, weight: 500, color: C.dim, align: 'left', a });
    line(ctx, x0 + 170, y - 8, x0 + 760, y - 8, { w: 3, color: C.ink, a, dash: tp[1] });
  });
  // symbols
  kick(ctx, 'SYMBOLS', x0, y0 + 260, a, C.faint, 18, 5);
  // draw a few symbols manually
  const sy = y0 + 300;
  posSym(ctx, x0 + 40, sy, 26, a, C.cyan);
  text(ctx, 'Position', x0 + 80, sy + 8, { size: 22, family: SANS, weight: 500, color: C.dim, align: 'left', a });
  concSym(ctx, x0 + 260, sy, 26, a, C.cyan);
  text(ctx, 'Concentricity', x0 + 300, sy + 8, { size: 22, family: SANS, weight: 500, color: C.dim, align: 'left', a });
  circle(ctx, x0 + 500, sy, 22, { stroke: C.amber, lw: 3, a });
  text(ctx, 'Diameter', x0 + 540, sy + 8, { size: 22, family: SANS, weight: 500, color: C.dim, align: 'left', a });
  // small sheet thumbnail
  ctx.save();
  ctx.translate(x0 + 60, y0 + 400);
  ctx.scale(0.38, 0.38);
  D.drawSheet(ctx, D.view(0, 0, 1), a * 0.85);
  ctx.restore();
}

function visProj(ctx, a) {
  const x0 = 1030, y0 = 200;
  // top view
  kick(ctx, 'TOP VIEW', x0 + 180, y0, a, C.faint, 16, 5);
  rrect(ctx, x0 + 60, y0 + 30, 360, 200, 14, { stroke: C.ink, lw: 3, a });
  circle(ctx, x0 + 140, y0 + 80, 16, { stroke: C.ink, lw: 2, a });
  circle(ctx, x0 + 340, y0 + 80, 16, { stroke: C.ink, lw: 2, a });
  circle(ctx, x0 + 140, y0 + 180, 16, { stroke: C.ink, lw: 2, a });
  circle(ctx, x0 + 340, y0 + 180, 16, { stroke: C.ink, lw: 2, a });
  circle(ctx, x0 + 240, y0 + 130, 34, { stroke: C.cyan, lw: 2, a });
  // front view
  kick(ctx, 'FRONT VIEW', x0 + 180, y0 + 260, a, C.faint, 16, 5);
  // stepped profile
  ctx.beginPath();
  ctx.moveTo(x0 + 60, y0 + 460);
  ctx.lineTo(x0 + 60, y0 + 300);
  ctx.lineTo(x0 + 160, y0 + 300);
  ctx.lineTo(x0 + 160, y0 + 340);
  ctx.lineTo(x0 + 340, y0 + 340);
  ctx.lineTo(x0 + 340, y0 + 300);
  ctx.lineTo(x0 + 420, y0 + 300);
  ctx.lineTo(x0 + 420, y0 + 460);
  ctx.closePath();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.globalAlpha = a; ctx.stroke();
  // side view
  kick(ctx, 'RIGHT SIDE', x0 + 500, y0 + 260, a, C.faint, 16, 5);
  ctx.beginPath();
  ctx.moveTo(x0 + 460, y0 + 460);
  ctx.lineTo(x0 + 460, y0 + 300);
  ctx.lineTo(x0 + 560, y0 + 300);
  ctx.lineTo(x0 + 560, y0 + 340);
  ctx.lineTo(x0 + 660, y0 + 340);
  ctx.lineTo(x0 + 660, y0 + 300);
  ctx.lineTo(x0 + 760, y0 + 300);
  ctx.lineTo(x0 + 760, y0 + 460);
  ctx.closePath();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.globalAlpha = a; ctx.stroke();
  // isometric cube
  kick(ctx, 'ISOMETRIC', x0 + 180, y0 + 490, a, C.faint, 16, 5);
  const cx = x0 + 240, cy = y0 + 640;
  // simple isometric box
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = C.cyan; ctx.lineWidth = 2.5;
  // front face
  ctx.beginPath();
  ctx.moveTo(cx, cy); ctx.lineTo(cx + 120, cy); ctx.lineTo(cx + 120, cy - 100); ctx.lineTo(cx, cy - 100); ctx.closePath(); ctx.stroke();
  // top
  ctx.beginPath();
  ctx.moveTo(cx, cy - 100); ctx.lineTo(cx + 60, cy - 140); ctx.lineTo(cx + 180, cy - 140); ctx.lineTo(cx + 120, cy - 100); ctx.stroke();
  // side
  ctx.beginPath();
  ctx.moveTo(cx + 120, cy); ctx.lineTo(cx + 180, cy - 40); ctx.lineTo(cx + 180, cy - 140); ctx.stroke();
  ctx.restore();
  // section hatching
  kick(ctx, 'SECTION', x0 + 460, y0 + 490, a, C.faint, 16, 5);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.rect(x0 + 460, y0 + 520, 260, 120);
  ctx.clip();
  for (let d = -120; d < 260; d += 14) {
    line(ctx, x0 + 460 + d, y0 + 520, x0 + 460 + d + 120, y0 + 640, { w: 1.4, color: C.cyan, a: 0.5 });
  }
  ctx.restore();
  rrect(ctx, x0 + 460, y0 + 520, 260, 120, 8, { stroke: C.ink, lw: 2.5, a, fill: null });
}

function visDims(ctx, a) {
  const x0 = 1030, y0 = 220;
  // dimension line example
  kick(ctx, 'DIMENSIONS', x0, y0, a, C.faint, 18, 5);
  // horizontal dim
  dimLine(ctx, x0 + 40, x0 + 700, y0 + 80, { label: '110', a, size: 34 });
  // vertical dim
  vdim(ctx, x0 + 720, y0 + 120, y0 + 360, '36', a, C.amber, 34);
  // tolerance box
  kick(ctx, 'TOLERANCES', x0, y0 + 420, a, C.faint, 18, 5);
  rrect(ctx, x0 + 40, y0 + 460, 260, 70, 10, { stroke: C.cyan, lw: 2.5, a, fill: 'rgba(6,14,24,0.9)' });
  text(ctx, '± 0.2', x0 + 170, y0 + 505, { size: 30, family: TECH, weight: 600, color: C.ink, align: 'center', a });
  rrect(ctx, x0 + 320, y0 + 460, 260, 70, 10, { stroke: C.cyan, lw: 2.5, a, fill: 'rgba(6,14,24,0.9)' });
  text(ctx, '± 0.5°', x0 + 450, y0 + 505, { size: 30, family: TECH, weight: 600, color: C.ink, align: 'center', a });
  // fit
  kick(ctx, 'FIT', x0, y0 + 560, a, C.faint, 18, 5);
  text(ctx, '⌀ 20 H7', x0 + 40, y0 + 610, { size: 34, family: TECH, weight: 600, color: C.amber, align: 'left', a });
  // surface texture
  kick(ctx, 'SURFACE FINISH', x0 + 400, y0 + 560, a, C.faint, 18, 5);
  text(ctx, 'Ra 3.2', x0 + 400, y0 + 610, { size: 34, family: TECH, weight: 600, color: C.mint, align: 'left', a });
  // small sheet (below panel, inside frame)
  ctx.save();
  ctx.translate(1080, 885);
  ctx.scale(0.24, 0.24);
  D.drawSheet(ctx, D.view(0, 0, 1), a * 0.8);
  ctx.restore();
}

function visAdvanced(ctx, a) {
  const x0 = 1030, y0 = 220;
  kick(ctx, 'THREADS', x0, y0, a, C.faint, 18, 5);
  // threaded hole representation
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5;
  // circle with hatching
  circle(ctx, x0 + 120, y0 + 110, 55, { stroke: C.ink, lw: 2.5, a });
  for (let d = -55; d <= 55; d += 9) {
    line(ctx, x0 + 120 + d, y0 + 110 - Math.sqrt(55 * 55 - d * d),
         x0 + 120 + d + 14, y0 + 110 - Math.sqrt(55 * 55 - d * d) + 14,
         { w: 1.2, color: C.cyan, a: 0.5 });
  }
  text(ctx, 'M8', x0 + 120, y0 + 118, { size: 22, family: TECH, weight: 600, color: C.ink, align: 'center', a });
  // hole
  kick(ctx, 'HOLES', x0 + 260, y0, a, C.faint, 18, 5);
  circle(ctx, x0 + 360, y0 + 110, 40, { stroke: C.amber, lw: 2.5, a });
  circle(ctx, x0 + 360, y0 + 110, 18, { stroke: C.amber, lw: 2.5, a, dash: [6, 4] });
  text(ctx, 'THRU', x0 + 360, y0 + 175, { size: 20, family: TECH, weight: 600, color: C.dim, align: 'center', a });
  // spring (left column)
  kick(ctx, 'SPRING', x0, y0 + 260, a, C.faint, 18, 5);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  let sx = x0 + 30, sy = y0 + 320;
  ctx.moveTo(sx, sy);
  for (let i = 0; i < 4; i++) {
    ctx.quadraticCurveTo(sx + 25, sy - 30, sx + 50, sy);
    ctx.quadraticCurveTo(sx + 75, sy + 30, sx + 100, sy);
    sx += 100;
  }
  ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.restore();
  // gear (right column)
  kick(ctx, 'GEAR', x0 + 440, y0 + 260, a, C.faint, 18, 5);
  circle(ctx, x0 + 540, y0 + 330, 55, { stroke: C.cyan, lw: 2.5, a });
  circle(ctx, x0 + 540, y0 + 330, 22, { stroke: C.cyan, lw: 2, a });
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    line(ctx, x0 + 540 + Math.cos(ang) * 55, y0 + 330 + Math.sin(ang) * 55,
         x0 + 540 + Math.cos(ang) * 72, y0 + 330 + Math.sin(ang) * 72,
         { w: 6, color: C.cyan, a, cap: 'round' });
  }
  // sheet thumbnail (bottom, full width)
  ctx.save();
  ctx.translate(x0 + 200, y0 + 500);
  ctx.scale(0.30, 0.30);
  D.drawSheet(ctx, D.view(0, 0, 1), a * 0.8);
  ctx.restore();
  ctx.globalAlpha = 1;
}

function visAssembly(ctx, a) {
  const x0 = 1030, y0 = 220;
  kick(ctx, 'ASSEMBLY', x0, y0, a, C.faint, 18, 5);
  // exploded blocks
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5;
  // base
  rrect(ctx, x0 + 60, y0 + 320, 300, 60, 8, { stroke: C.ink, lw: 2.5, a, fill: 'rgba(34,52,72,0.8)' });
  // middle
  rrect(ctx, x0 + 120, y0 + 200, 180, 60, 8, { stroke: C.cyan, lw: 2.5, a, fill: 'rgba(34,52,72,0.8)' });
  // top
  rrect(ctx, x0 + 150, y0 + 80, 120, 50, 8, { stroke: C.amber, lw: 2.5, a, fill: 'rgba(34,52,72,0.8)' });
  // leader lines
  line(ctx, x0 + 210, y0 + 80, x0 + 210, y0 + 60, { w: 1.5, color: C.dim, a, dash: [4, 4] });
  line(ctx, x0 + 210, y0 + 200, x0 + 210, y0 + 180, { w: 1.5, color: C.dim, a, dash: [4, 4] });
  ctx.restore();
  // BOM table
  kick(ctx, 'BILL OF MATERIALS', x0 + 420, y0, a, C.faint, 18, 5);
  const bx = x0 + 420, by = y0 + 40;
  rrect(ctx, bx, by, 320, 260, 10, { stroke: C.cyan, lw: 2, a, fill: 'rgba(6,14,24,0.7)' });
  // header
  text(ctx, 'ITEM  PART       QTY', bx + 20, by + 32, { size: 20, family: TECH, weight: 600, color: C.cyan, align: 'left', a });
  line(ctx, bx + 10, by + 42, bx + 310, by + 42, { w: 1.5, color: C.cyan, a: 0.5 });
  const rows = [
    '1     Base plate            1',
    '2     Bracket                1',
    '3     Bolt M8                4',
    '4     Washer                 4',
  ];
  rows.forEach((r, i) => {
    text(ctx, r, bx + 20, by + 78 + i * 40, { size: 18, family: SANS, weight: 400, color: C.dim, align: 'left', a });
  });
  // complete drawing thumbnail
  kick(ctx, 'COMPLETE DRAWING', x0, y0 + 470, a, C.faint, 18, 5);
  ctx.save();
  ctx.translate(x0 + 40, y0 + 500);
  ctx.scale(0.42, 0.42);
  D.drawSheet(ctx, D.view(0, 0, 1), a * 0.9);
  ctx.restore();
  ctx.globalAlpha = 1;
}

/* ============================== scene 6 : closing ============================== */

function scene6(ctx, t, env) {
  fade(ctx, env);
  // roadmap list
  kick(ctx, 'COURSE ROADMAP', 120, 90, easeOutExpo(P(t, 0.05, 0.6)), C.cyan, 24, 6);
  const mods = [
    'MODULE 1  Fundamentals of Engineering Drawing',
    'MODULE 2  Projection Methods',
    'MODULE 3  Dimensions and Geometrical Details',
    'MODULE 4  Advanced Drawing Interpretation',
    'MODULE 5  Real-World Engineering Drawings',
  ];
  mods.forEach((m, i) => {
    const a = easeOut(P(t, 0.25 + i * 0.12, 0.5));
    if (a <= 0) return;
    circle(ctx, 138, 200 + i * 62, 6, { fill: C.cyan, a });
    text(ctx, m, 160, 200 + i * 62 + 6, { size: 30, family: TECH, weight: 600, color: C.ink, align: 'left', a, ls: 1 });
  });
  // big statement
  const sa = easeOutExpo(P(t, 2.6, 0.9));
  if (sa > 0) {
    text(ctx, '13 LESSONS  –  5 MODULES  –  ONE COMPLETE LEARNING JOURNEY',
         960, 620, { size: 40, family: TECH, weight: 600, color: C.amber, align: 'center', a: sa, ls: 2 });
  }
  const sb = easeOutExpo(P(t, 3.6, 0.8));
  if (sb > 0) {
    text(ctx, "Let's Get Started!", 960, 720, { size: 62, family: TECH, weight: 600, color: C.ink, align: 'center', a: sb, ls: 2 });
  }
  const sc = easeOutExpo(P(t, 4.6, 0.8));
  if (sc > 0) {
    text(ctx, 'Welcome to Mister Idriss!', 960, 820, { size: 44, family: TECH, weight: 600, color: C.cyan, align: 'center', a: sc, ls: 2 });
  }
  ctx.globalAlpha = 1;
}

/* ============================== scene wrappers ============================== */

const sceneFns = [
  (ctx, t, env) => scene0(ctx, t, env),
  (ctx, t, env) => moduleScene(ctx, t, env, 'MODULE 1 – FUNDAMENTALS OF ENGINEERING DRAWING',
    ['FUNDAMENTALS OF', 'ENGINEERING DRAWING'],
    ['Lesson 01 – Introduction to Engineering Drawing',
     'Lesson 02 – Lines',
     'Lesson 03 – Symbols and Drawing Conventions'],
    visLines),
  (ctx, t, env) => moduleScene(ctx, t, env, 'MODULE 2 – PROJECTION METHODS',
    ['PROJECTION', 'METHODS'],
    ['Lesson 04 – Orthographic Projection',
     'Lesson 05 – Isometric and Axonometric Drawing',
     'Lesson 06 – Sectional Views'],
    visProj),
  (ctx, t, env) => moduleScene(ctx, t, env, 'MODULE 3 – DIMENSIONS AND GEOMETRICAL DETAILS',
    ['DIMENSIONS AND', 'GEOMETRICAL DETAILS'],
    ['Lesson 07 – Dimensioning Fundamentals',
     'Lesson 08 – Fits, Limits and Tolerances',
     'Lesson 09 – Surface Texture and Surface Finish'],
    visDims),
  (ctx, t, env) => moduleScene(ctx, t, env, 'MODULE 4 – ADVANCED DRAWING INTERPRETATION',
    ['ADVANCED DRAWING', 'INTERPRETATION'],
    ['Lesson 10 – Threads, Holes and Standard Features',
     'Lesson 11 – Geometric Features and Special Representations'],
    visAdvanced),
  (ctx, t, env) => moduleScene(ctx, t, env, 'MODULE 5 – REAL-WORLD ENGINEERING DRAWINGS',
    ['REAL-WORLD', 'ENGINEERING DRAWINGS'],
    ['Lesson 12 – Assembly Drawings and Bill of Materials (BOM)',
     'Lesson 13 – How to Read a Complete Mechanical Drawing'],
    visAssembly),
  (ctx, t, env) => scene6(ctx, t, env),
];

run({
  sceneFns,
  timingPath: 'introvo/timing.json',
  out: 'intro_silent.mp4',
  width: W, height: H,
  preset: 'medium', crf: 18,
});
