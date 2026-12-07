/**
 * Engineering Drawing — Lesson 13 (final):
 * How to Read a Complete Mechanical Drawing.
 *
 * Same engine, palette, narrator and mix as Lessons 01–12. The teaching surface
 * is a real 2D drawing sheet; everything else is annotation kept off the sheet.
 */
import {
  C, TECH, text, tag, line, circle, rrect, arrow, measure, clamp, lerp, P,
  easeOut, easeOutExpo, run, alpha,
} from './engine.mjs';
import * as D from './drawing13.mjs';

const W = 1920, H = 1080;
const b = (B, i) => B[i] ?? 1e6;
const rev = (t, B, i, off = 0.18, dur = 0.6) => easeOut(P(t, b(B, i) + off, dur));

const SK = 3.3, SX = 500, SY = 55;
const SV = D.view(SX, SY, SK);
const sp = (x, y) => [SX + x * SK, SY + y * SK];

/* ============================== scene kit ============================== */

function kick(ctx, s, x, y, a, col = C.mint, size = 15, ls = 5) {
  tag(ctx, s, x, y, a, { size, col, align: 'left', ls });
}

function hdr(ctx, kicker, main, a, o = {}) {
  const { x = 100, y = 96, size = 38, lines = null } = o;
  kick(ctx, kicker, x, y, a);
  const arr = lines || [main];
  arr.forEach((s, i) => {
    text(ctx, s, x, y + 54 + i * 42, {
      size, family: TECH, weight: 600, color: C.ink, align: 'left', a, ls: 0.6,
    });
  });
  const ry = y + 54 + (arr.length - 1) * 42 + 18;
  line(ctx, x, ry, x + 190 * a, ry, { w: 2.4, color: C.cyan, a: 0.45 * a });
}

function panel(ctx, x, y, w, h, a, label, col = C.dim, fill = 'rgba(7,15,26,0.5)') {
  if (a <= 0) return;
  rrect(ctx, x, y, w, h, 6, { stroke: col, lw: 1.6, a: 0.34 * a, fill });
  if (label) tag(ctx, label, x + 16, y - 12, 0.8 * a, { size: 13, col: C.faint, ls: 4 });
}

function paperPanel(ctx, x, y, w, h, a, label) {
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = D.PAPER;
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 8;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(63,216,242,0.34)';
  ctx.globalAlpha = a;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
  if (label) tag(ctx, label, x + 18, y - 12, 0.82 * a, { size: 13, col: C.faint, ls: 4 });
}

function chip(ctx, s, x, y, a, col = C.cyan, size = 18) {
  if (a <= 0 || s === '') return 0;
  const w = measure(ctx, s, size, 600, TECH);
  rrect(ctx, x, y - size - 4, w + 24, size + 13, (size + 13) / 2, {
    stroke: col, lw: 1.3, a: 0.5 * a, fill: 'rgba(7,15,26,0.72)',
  });
  text(ctx, s, x + 12, y + 1, { size, family: TECH, weight: 600, color: col, align: 'left', a, ls: 1.2 });
  return w + 24;
}

function ringBox(ctx, x, y, w, h, a, col = C.amber) {
  if (a <= 0) return;
  ctx.save();
  ctx.strokeStyle = col;
  ctx.globalAlpha = clamp(a);
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

/* ============================== 0 · hook =============================== */

function secHook(ctx, t, env, B) {
  alpha(ctx, env);
  const sa = easeOut(P(t, 0.15, 1.1));
  D.drawSheet(ctx, SV, sa);

  // scan across the whole sheet, once
  const sp0 = P(t, 0.35, 1.5);
  if (sp0 > 0 && sp0 < 1) {
    const y = lerp(SY - 30, SY + 297 * SK + 30, easeOut(sp0));
    line(ctx, SX, y, SX + 420 * SK, y, { w: 2, color: '#BFF6FF', a: 0.35 * (1 - sp0) });
  }

  const ka = rev(t, B, 0, 0.1, 0.7);
  kick(ctx, 'FINAL LESSON \u00b7 ED-13', 100, 130, ka, C.mint, 14, 5);
  const ta = rev(t, B, 0, 0.25, 0.9);
  ['How to Read', 'a Complete', 'Mechanical Drawing'].forEach((s, i) => {
    text(ctx, s, 100, 200 + i * 42, {
      size: 38, family: TECH, weight: 600, color: C.ink, align: 'left',
      a: ta * clamp((t - b(B, 0) - 0.25 - i * 0.12) / 0.45), ls: 0.4,
    });
  });
  line(ctx, 100, 330, 100 + 300 * easeOut(P(t, b(B, 0) + 0.7, 0.9)), 330, {
    w: 2.5, color: C.cyan, a: 0.5 * ta,
  });

  const sub = rev(t, B, 1, 0.15, 0.8);
  text(ctx, 'One sheet. Five layers of information.', 100, 372, {
    size: 20, family: TECH, weight: 500, color: C.dim, a: sub, ls: 1,
  });

  // the five layers, lit as the narration names them
  const items = [
    ['01', 'GEOMETRY', 'the shape'],
    ['02', 'DIMENSIONS', 'the size'],
    ['03', 'TOLERANCES', 'the permitted variation'],
    ['04', 'MATERIAL', 'what it is made from'],
    ['05', 'MANUFACTURING', 'how to make it and check it'],
  ];
  const la = rev(t, B, 4, 0.1, 0.7);
  items.forEach(([n, s, sub2], i) => {
    const a = la * clamp(P(t, b(B, 4) + 0.1 + i * 0.34, 0.5));
    if (a <= 0) return;
    const y = 438 + i * 62;
    line(ctx, 100, y - 20, 100, y + 6, { w: 2.4, color: i % 2 ? C.mint : C.cyan, a: 0.8 * a });
    text(ctx, n, 116, y, { size: 18, family: TECH, weight: 600, color: C.mint, a, ls: 2 });
    text(ctx, s, 164, y, { size: 20, family: TECH, weight: 600, color: C.ink, a, ls: 1.2 });
    text(ctx, sub2, 164, y + 20, { size: 14, family: TECH, weight: 500, color: C.faint, a: a * 0.9, ls: 0.8 });
  });

  const ea = rev(t, B, 7, 0.2, 0.9);
  if (ea > 0) {
    chip(ctx, 'READ THE LAYERS, NOT THE LINES', 100, 800, ea * 0.9, C.cyan, 16);
  }
  const fa = rev(t, B, 6, 0.3, 0.9);
  if (fa > 0) {
    text(ctx, 'ED-13-001  \u00b7  REV C  \u00b7  1:1', 100, 862, {
      size: 17, family: TECH, weight: 600, color: C.dim, a: fa * 0.9, ls: 2,
    });
  }
}

/* =========================== 1 · title block =========================== */

const TB_ROWS = [
  ['01', 'DRAWING TITLE', D.TBF.title],
  ['02', 'DRAWING NUMBER', D.TBF.dwg],
  ['03', 'REVISION', D.TBF.rev],
  ['04', 'MATERIAL', D.TBF.mat],
  ['05', 'SCALE', D.TBF.scale],
  ['06', 'UNITS', D.TBF.units],
  ['07', 'PROJECTION', D.TBF.proj],
  ['08', 'DATE \u00b7 DRAWN \u00b7 CHECKED', D.TBF.meta],
  ['09', 'SHEET NUMBER', D.TBF.sheet],
];

function secTitleBlock(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '02 \u00b7 TITLE BLOCK', 'The identity of the drawing', rev(t, B, 0, 0.1, 0.7), {
    lines: ['The identity of', 'the drawing'],
    size: 36,
  });

  // the block itself, enlarged 6.2:1, nothing else of the sheet
  const k = 6.2;
  const bx = 690, by = 330;
  paperPanel(ctx, bx - 30, by - 30, 180 * k + 60, 52 * k + 60, easeOut(P(t, 0.2, 0.8)), 'TITLE BLOCK \u00b7 DETAIL');
  const V = D.view(bx - 230 * k, by - 235 * k, k);
  D.titleBlock(ctx, V, 1);

  // the nine fields, named off the sheet
  const active = [2, 3, 4, 5, 5, 5, 5, 6, 7];
  TB_ROWS.forEach(([n, label, rect], i) => {
    const on = rev(t, B, active[i], 0.1, 0.55);
    const still = rev(t, B, 0, 0.2, 0.6) * (1 - clamp(P(t, b(B, 8) + 0.1, 0.5)));
    const a = Math.max(on, still * (i === 0 ? 1 : 0));
    if (a <= 0) return;
    const y = 238 + i * 55;
    if (on > 0) {
      line(ctx, 100, y - 18, 100, y + 4, { w: 2.6, color: C.amber, a: on });
      ringBox(ctx, 100, y - 18, 330, 44, on * 0.5);
    }
    text(ctx, n, 116, y, { size: 15, family: TECH, weight: 600, color: on > 0.2 ? C.amber : C.faint, a: Math.max(a, 0.28), ls: 2 });
    text(ctx, label, 154, y, {
      size: 16, family: TECH, weight: 600,
      color: on > 0.2 ? C.ink : C.dim, a: Math.max(a, 0.3), ls: 1,
    });
    if (on > 0) {
      D.fieldBox(ctx, V, rect, on, C.amber);
    }
  });

  // the block is not decoration: a small caption under it
  const ca = rev(t, B, 8, 0.3, 0.8);
  if (ca > 0) {
    text(ctx, 'EVERY FIELD CHANGES HOW YOU READ THE SHEET', 690, 246, {
      size: 14, family: TECH, weight: 600, color: C.faint, a: 0.8 * ca, ls: 2.4,
    });
  }
}

/* ================= 2 · number, revision, scale, units ================== */

function secNumberScale(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '03 \u00b7 NUMBER \u00b7 REVISION \u00b7 SCALE \u00b7 UNITS', 'What the numbers control', rev(t, B, 0, 0.1, 0.7), {
    lines: ['What the numbers', 'control'],
    size: 36,
  });

  // the number itself, before the table
  const na = rev(t, B, 0, 0.15, 0.8);
  if (na > 0) {
    panel(ctx, 100, 528, 640, 132, na, '');
    text(ctx, 'ED-13-001', 126, 590, {
      size: 46, family: TECH, weight: 600, color: C.ink, a: na, ls: 2,
    });
    text(ctx, 'UNIQUE  \u00b7  CONTROLLED  \u00b7  TRACEABLE', 126, 626, {
      size: 14, family: TECH, weight: 600, color: C.dim, a: na * 0.9, ls: 2.2,
    });
  }

  // revision table, enlarged
  const ra = rev(t, B, 2, 0.15, 0.7);
  if (ra > 0) {
    const x = 100, y = 250, w = 640, rh = 62;
    panel(ctx, x, y, w, rh * 4 + 12, ra, 'REVISION HISTORY');
    const cols = [x + 20, x + 120, x + 470];
    const heads = ['REV', 'DESCRIPTION', 'DATE'];
    heads.forEach((s, i) => tag(ctx, s, cols[i], y + 40, ra, { size: 13, col: C.mint, align: 'left', ls: 3 }));
    line(ctx, x + 14, y + 52, x + w - 14, y + 52, { w: 1.4, color: C.cyan, a: 0.4 * ra });
    const rows = [
      ['A', 'INITIAL RELEASE', '2026-09-12'],
      ['B', 'BORE TOLERANCE', '2026-10-24'],
      ['C', 'HOLE PATTERN', '2026-12-01'],
    ];
    rows.forEach(([r, d, dt], i) => {
      const cy = y + 96 + i * rh;
      const cur = r === 'C';
      const ca = ra * clamp(P(t, b(B, 2) + 0.2 + i * 0.16, 0.4));
      if (cur && rev(t, B, 3, 0.1, 0.7) > 0.1) {
        ctx.save();
        ctx.globalAlpha = 0.12 * ra;
        ctx.fillStyle = C.mint;
        ctx.fillRect(x + 10, cy - 28, w - 20, 44);
        ctx.restore();
      }
      text(ctx, r, cols[0], cy, { size: 26, family: TECH, weight: 600, color: cur ? C.mint : C.ink, a: ca });
      text(ctx, d, cols[1], cy, { size: 20, family: TECH, weight: 600, color: cur ? C.mint : C.dim, a: ca, ls: 1.2 });
      text(ctx, dt, cols[2], cy, { size: 18, family: TECH, weight: 500, color: cur ? C.mint : C.faint, a: ca, ls: 0.8 });
      if (i < 2) line(ctx, x + 14, cy + 26, x + w - 14, cy + 26, { w: 1, color: C.dim, a: 0.16 * ca });
    });
  }

  // scale comparison: same number, different paper size
  const sa = rev(t, B, 5, 0.1, 0.8);
  if (sa > 0) {
    tag(ctx, 'SAME PART AT THREE SCALES', 800, 236, sa * 0.9, { size: 13, col: C.faint, ls: 3 });
    const cases = [
      [0.95, 850, '1:2'], [1.9, 1110, '1:1'], [3.8, 1540, '2:1'],
    ];
    cases.forEach(([k, cx, lab], i) => {
      const a = sa * clamp(P(t, b(B, 4) + 0.1 + i * 0.25, 0.6));
      if (a <= 0) return;
      const V = D.viewT(cx, 436, k);
      D.topView(ctx, V, a, {});
      text(ctx, lab, cx, 610, {
        size: 30, family: TECH, weight: 600, color: C.ink, align: 'center', a, ls: 2,
      });
      line(ctx, cx - 26, 626, cx + 26, 626, { w: 2, color: C.cyan, a: 0.4 * a });
      text(ctx, '110', cx, 656, {
        size: 22, family: TECH, weight: 600, color: C.amber, align: 'center', a, ls: 1,
      });
    });
    const na = rev(t, B, 6, 0.2, 0.8);
    if (na > 0) {
      chip(ctx, 'THE DIMENSION NEVER SCALES', 800, 694, na * 0.9, C.mint, 17);
    }
  }

  // units
  const ua = rev(t, B, 8, 0.1, 0.8);
  if (ua > 0) {
    panel(ctx, 100, 730, 1720, 170, ua, 'UNITS ARE NOT OPTIONAL');
    const drawUnit = (x, label, val, sub, col) => {
      text(ctx, label, x, 786, { size: 14, family: TECH, weight: 600, color: C.faint, a: ua, ls: 3 });
      text(ctx, val, x, 850, { size: 54, family: TECH, weight: 600, color: col, a: ua, ls: 1 });
      text(ctx, sub, x + (label === 'MILLIMETRES' ? 300 : 250), 850, {
        size: 18, family: TECH, weight: 500, color: C.dim, a: ua * 0.9, ls: 1,
      });
    };
    drawUnit(130, 'MILLIMETRES', '110 mm', '\u00b1 0.2', C.cyan);
    drawUnit(620, 'INCHES', '4.33 in', '\u00b1 0.008', C.mint);
    text(ctx, '1 in = 25.4 mm', 1160, 810, { size: 18, family: TECH, weight: 600, color: C.dim, a: ua * 0.9, ls: 1 });
    text(ctx, 'THE TITLE BLOCK MUST SAY WHICH', 1160, 858, {
      size: 17, family: TECH, weight: 600, color: C.ink, a: ua * 0.9, ls: 1.4,
    });
    text(ctx, '4.33 in = 110.0 mm', 1160, 756, { size: 15, family: TECH, weight: 500, color: C.faint, a: ua * 0.9, ls: 1 });
  }
}

/* ===================== 3 · tolerances and views ======================== */

function secViews(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '04 \u00b7 TOLERANCES & VIEWS', 'One view is never enough', rev(t, B, 0, 0.1, 0.7), {
    lines: ['One view is', 'never enough'],
    size: 36,
  });

  // general tolerance note, enlarged
  const ga = rev(t, B, 1, 0.1, 0.8);
  if (ga > 0) {
    panel(ctx, 90, 250, 390, 214, ga, 'GENERAL NOTE');
    text(ctx, 'UNLESS OTHERWISE SPECIFIED', 114, 300, {
      size: 15, family: TECH, weight: 600, color: C.mint, a: ga, ls: 2.4,
    });
    text(ctx, 'LINEAR', 114, 350, { size: 13, family: TECH, weight: 600, color: C.faint, a: ga, ls: 2 });
    text(ctx, '\u00b1 0.2', 208, 356, { size: 40, family: TECH, weight: 600, color: C.ink, a: ga, ls: 1 });
    text(ctx, 'ANGULAR', 114, 404, { size: 13, family: TECH, weight: 600, color: C.faint, a: ga, ls: 2 });
    text(ctx, '\u00b1 0.5\u00b0', 208, 410, { size: 40, family: TECH, weight: 600, color: C.ink, a: ga, ls: 1 });
    text(ctx, 'applies to every dimension without its own tolerance', 114, 444, {
      size: 13, family: TECH, weight: 500, color: C.dim, a: ga * 0.85, ls: 0.6,
    });
  }

  const oa = rev(t, B, 3, 0.2, 0.8);
  if (oa > 0) {
    panel(ctx, 90, 500, 390, 170, oa, 'SPECIFIC CALLOUT');
    text(ctx, '\u2300 20 H7', 114, 566, { size: 40, family: TECH, weight: 600, color: C.amber, a: oa, ls: 1 });
    text(ctx, '+ 0.021  /  0', 114, 604, { size: 22, family: TECH, weight: 600, color: C.dim, a: oa, ls: 1 });
    text(ctx, 'THIS VALUE WINS', 114, 646, { size: 15, family: TECH, weight: 600, color: C.mint, a: oa, ls: 2 });
    const da = rev(t, B, 4, 0.2, 0.8);
    if (da > 0) chip(ctx, 'GENERAL IS THE DEFAULT', 90, 726, da * 0.9, C.cyan, 15);
  }

  // third-angle layout
  const va = rev(t, B, 1, 0.2, 1.2);
  if (va > 0) {
    paperPanel(ctx, 520, 230, 1330, 700, va, 'THIRD-ANGLE PROJECTION');
    const k = 4.0;
    const cx = 1050, cyF = 790;
    const Vf = D.viewF(cx, cyF, k);
    const Vt = D.viewT(cx, cyF - 95 * k, k);
    const Vs = D.viewF(cx + 110 * k, cyF, k);

    // projection lines first
    const pa = rev(t, B, 10, 0.2, 0.8);
    if (pa > 0) {
      for (const x of [cx - 55 * k, cx + 55 * k]) {
        line(ctx, x, Vt.fy(35), x, Vf.fy(36), { w: 1, color: C.cyan, a: 0.28 * pa, dash: [8, 8] });
      }
      for (const y of [Vf.fy(36), Vf.fy(0)]) {
        line(ctx, cx + 55 * k, y, Vs.fx(-35), y, { w: 1, color: C.cyan, a: 0.28 * pa, dash: [8, 8] });
      }
    }

    D.topView(ctx, Vt, va, {});
    D.frontView(ctx, Vf, va);
    D.sideView(ctx, Vs, va);

    const labels = [
      ['TOP VIEW', cx, Vt.fy(-35) - 26],
      ['FRONT VIEW', cx, Vf.fy(0) + 42],
      ['RIGHT SIDE VIEW', cx + 110 * k, Vf.fy(0) + 42],
    ];
    labels.forEach(([s, x, y]) => {
      text(ctx, s, x, y, {
        size: 19, family: TECH, weight: 600, color: C.ink, align: 'center', a: va, ls: 2.2,
      });
    });

    // per-view highlights, each on its own line
    const hv = [
      [3, cx - 55 * k - 20, Vt.fy(-35) - 18, 110 * k + 40, 70 * k + 36],
      [6, cx - 55 * k - 20, Vf.fy(36) - 16, 110 * k + 40, 36 * k + 32],
      [9, Vs.fx(-35) - 16, Vf.fy(36) - 16, 70 * k + 32, 36 * k + 32],
    ];
    hv.forEach(([i, x, y, w, h]) => {
      const a = rev(t, B, i, 0.2, 0.8) * 0.9;
      ringBox(ctx, x, y, w, h, a, i === 6 ? C.mint : C.amber);
    });

    // projection method, with the symbol
    const pra = rev(t, B, 8, 0.3, 0.8);
    if (pra > 0) {
      const V = D.view(0, 0, k);
      D.projectionSymbol(ctx, V, 150, 75, 10, pra);
      text(ctx, '3RD ANGLE', 690, 372, { size: 15, family: TECH, weight: 600, color: C.mint, a: pra, ls: 2 });
    }
  }
}

/* ======================= 4 · dimensions & notes ======================= */

function dimIcon(ctx, kind, cx, cy, a) {
  if (a <= 0) return;
  const col = C.amber;
  if (kind === 'linear') {
    line(ctx, cx - 34, cy + 6, cx + 34, cy + 6, { w: 1.4, color: col, a });
    arrow(ctx, cx - 34, cy + 6, Math.PI, 9, col, a);
    arrow(ctx, cx + 34, cy + 6, 0, 9, col, a);
    line(ctx, cx - 34, cy - 4, cx - 34, cy + 16, { w: 1, color: col, a: 0.7 * a });
    line(ctx, cx + 34, cy - 4, cx + 34, cy + 16, { w: 1, color: col, a: 0.7 * a });
  } else if (kind === 'diameter') {
    circle(ctx, cx, cy, 28, { stroke: col, lw: 2, a });
    line(ctx, cx - 20, cy + 20, cx + 20, cy - 20, { w: 1.4, color: C.cyan, a });
  } else if (kind === 'radius') {
    circle(ctx, cx - 14, cy + 18, 44, { stroke: col, lw: 2, a, from: -Math.PI / 2, to: 0 });
    line(ctx, cx - 14, cy + 18, cx + 24, cy + 18, { w: 1, color: C.cyan, a: 0.7 * a });
  } else if (kind === 'angle') {
    line(ctx, cx - 30, cy + 22, cx + 26, cy + 22, { w: 2, color: C.ink, a });
    line(ctx, cx - 30, cy + 22, cx - 30, cy - 26, { w: 2, color: C.ink, a });
    line(ctx, cx - 30, cy + 22, cx + 18, cy - 18, { w: 2, color: col, a });
    text(ctx, '45\u00b0', cx + 2, cy - 2, { size: 16, family: TECH, weight: 600, color: col, align: 'center', a });
  } else if (kind === 'note') {
    for (let i = 0; i < 3; i++) {
      line(ctx, cx - 32, cy - 12 + i * 14, cx + (i === 2 ? 8 : 32), cy - 12 + i * 14, {
        w: 2, color: i === 0 ? col : C.dim, a: i === 0 ? a : 0.6 * a,
      });
    }
  } else if (kind === 'material') {
    rrect(ctx, cx - 30, cy - 24, 60, 48, 4, { stroke: col, lw: 1.6, a, fill: 'rgba(255,180,58,0.08)' });
    text(ctx, 'AL', cx, cy + 7, { size: 22, family: TECH, weight: 600, color: col, align: 'center', a, ls: 1 });
  }
}

function secDims(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '05 \u00b7 DIMENSIONS & NOTES', 'Every dimension has a form', rev(t, B, 0, 0.1, 0.7), {
    lines: ['Every dimension', 'has a form'],
    size: 36,
  });

  paperPanel(ctx, 100, 235, 1010, 675, 1, '');
  const k = 4.0;
  const Vf = D.viewF(600, 836, k);
  const Vt = D.viewT(600, 416, k);
  D.topView(ctx, Vt, 1, {});
  D.frontView(ctx, Vf, 1);
  D.dimTop(ctx, Vt, 1, { holes: false });
  D.dimFront(ctx, Vf, 1);
  D.chamferNote(ctx, Vf, 1);

  // the six forms, named off the sheet
  const rows = [
    ['linear', 'LINEAR', '110', 'a distance between two features'],
    ['diameter', 'DIAMETER', '\u2300 44', 'belongs to a round feature'],
    ['radius', 'RADIUS', 'R 10', 'belongs to an arc or a corner'],
    ['angle', 'ANGULAR', '2 \u00d7 45\u00b0', 'an angle, in degrees'],
    ['note', 'NOTE', 'DEBURR ALL EDGES', 'what a dimension cannot say'],
    ['material', 'MATERIAL', 'AL 6061-T6', 'what the part is made from'],
  ];
  rows.forEach(([kind, label, val, sub], i) => {
    const on = rev(t, B, i + 1, 0.1, 0.5);
    const a = Math.max(on, 0.35);
    const y = 240 + i * 118;
    if (on > 0) {
      rrect(ctx, 1130, y - 34, 700, 100, 5, {
        stroke: C.amber, lw: 1.4, a: 0.55 * on, fill: 'rgba(255,180,58,0.05)',
      });
    }
    dimIcon(ctx, kind, 1190, y + 16, a);
    text(ctx, label, 1250, y - 2, {
      size: 16, family: TECH, weight: 600, color: on > 0.2 ? C.mint : C.faint, a, ls: 2,
    });
    text(ctx, val, 1250, y + 30, {
      size: 24, family: TECH, weight: 600, color: on > 0.2 ? C.ink : C.dim, a, ls: 0.8,
    });
    text(ctx, sub, 1250, y + 52, { size: 12.5, family: TECH, weight: 500, color: C.faint, a: a * 0.9, ls: 0.4 });
  });

  // highlight the matching feature on the drawing
  const marks = [
    [1, 540, 858, 120, 32],
    [2, 412, 226, 124, 36],
    [3, 772, 216, 124, 36],
    [4, 350, 606, 142, 36],
  ];
  marks.forEach(([i, x, y, w, h]) => {
    const a = rev(t, B, i, 0.2, 0.7) * (1 - clamp(P(t, b(B, i) + 2.6, 0.6)));
    ringBox(ctx, x, y, w, h, a * 0.9);
  });

}

/* ==================== 5 · manufacturing & inspection =================== */

function fcfRow(ctx, x, y, h, cells, a, col = C.amber) {
  let cx = x;
  cells.forEach(([w, kind, s]) => {
    rrect(ctx, cx, y, w, h, 3, { stroke: col, lw: 1.5, a: 0.9 * a, fill: 'rgba(10,20,36,0.72)' });
    if (kind === 'sym') {
      circle(ctx, cx + w / 2, y + h / 2, h * 0.28, { stroke: col, lw: 1.6, a });
      line(ctx, cx + w / 2 - h * 0.42, y + h / 2, cx + w / 2 + h * 0.42, y + h / 2, { w: 1.6, color: col, a });
      line(ctx, cx + w / 2, y + h / 2 - h * 0.42, cx + w / 2, y + h / 2 + h * 0.42, { w: 1.6, color: col, a });
    } else {
      text(ctx, s, cx + w / 2, y + h * 0.67, {
        size: h * 0.4, family: TECH, weight: 600, color: col, align: 'center', a,
      });
    }
    cx += w;
  });
}

function secInspect(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '06 \u00b7 MANUFACTURING & INSPECTION', 'From drawing to inspection', rev(t, B, 0, 0.1, 0.7), {
    lines: ['From drawing', 'to inspection'],
    size: 36,
  });

  paperPanel(ctx, 100, 230, 860, 670, 1, '');
  const k = 6.4;
  const cx = 510, top = 430, th = 14 * k, half = 55 * k;
  const hole = 20 * k, hp = 8 * k, hx = 40 * k;

  // material either side of the hole
  ctx.save();
  ctx.fillStyle = 'rgba(34,52,72,0.55)';
  ctx.fillRect(cx - half, top, half - hole / 2, th);
  ctx.fillRect(cx + hole / 2, top, half - hole / 2, th);
  ctx.restore();
  for (const [x0, x1] of [[cx - half, cx - hole / 2], [cx + hole / 2, cx + half]]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, top, x1 - x0, th);
    ctx.clip();
    for (let d = -th; d < x1 - x0 + th; d += 12) {
      line(ctx, x0 + d, top + th, x0 + d + th, top, { w: 1.2, color: C.dim, a: 0.55 });
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 3.2; ctx.globalAlpha = 1;
    ctx.strokeRect(x0, top, x1 - x0, th);
    ctx.restore();
  }
  // the mounting holes sit behind the cut plane: hidden edges
  [-hx, hx].forEach((dx) => {
    line(ctx, cx + dx - hp / 2, top, cx + dx - hp / 2, top + th, { w: 1.6, color: C.dim, a: 0.75, dash: [7, 5] });
    line(ctx, cx + dx + hp / 2, top, cx + dx + hp / 2, top + th, { w: 1.6, color: C.dim, a: 0.75, dash: [7, 5] });
    line(ctx, cx + dx, top - 14, cx + dx, top + th + 14, { w: 1, color: C.cyan, a: 0.45, dash: [14, 4, 3, 4] });
  });

  // hole edges and centre line
  line(ctx, cx - hole / 2, top - 22, cx - hole / 2, top + th + 22, { w: 3.2, color: C.ink });
  line(ctx, cx + hole / 2, top - 22, cx + hole / 2, top + th + 22, { w: 3.2, color: C.ink });
  line(ctx, cx, top - 40, cx, top + th + 40, { w: 1.2, color: C.cyan, a: 0.5, dash: [14, 4, 3, 4] });
  line(ctx, cx - half - 26, top, cx + half + 26, top, { w: 1, color: C.cyan, a: 0.18 });

  // callout
  const ca = rev(t, B, 1, 0.15, 0.7);
  if (ca > 0) {
    line(ctx, cx + hx, 374, cx + hx, top - 8, { w: 1.6, color: C.amber, a: 0.8 * ca });
    arrow(ctx, cx + hx, top - 2, Math.PI / 2, 11, C.amber, ca);
    text(ctx, '4\u00d7 \u2300 8 THRU', cx + hx, 340, {
      size: 26, family: TECH, weight: 600, color: C.amber, a: ca, ls: 1, align: 'center',
    });
    text(ctx, 'ONE LINE: COUNT, SIZE, DEPTH', cx + hx, 366, {
      size: 13, family: TECH, weight: 600, color: C.faint, a: ca * 0.85, ls: 1.6, align: 'center',
    });
  }

  // position callout
  const pa = rev(t, B, 3, 0.2, 0.8);
  if (pa > 0) {
    tag(ctx, 'POSITION \u00b7 WHERE THE HOLES MAY SIT', 150, 650, pa, { size: 13, col: C.faint, ls: 2 });
    fcfRow(ctx, 150, 668, 54, [
      [62, 'sym'], [106, 'txt', '\u2300 0.3'], [44, 'txt', 'A'], [44, 'txt', 'B'], [44, 'txt', 'C'],
    ], pa);
  }

  // surface finish, on the face and in the bore
  const fa = rev(t, B, 4, 0.2, 0.8);
  if (fa > 0) {
    const sym = (x, y, s, a2, rot = 0) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = C.mint; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, s * 0.35);
      ctx.lineTo(0, -s * 0.15);
      ctx.lineTo(s * 0.55, s * 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.15);
      ctx.lineTo(s * 0.9, -s * 0.15);
      ctx.stroke();
      ctx.restore();
    };
    sym(210, 410, 40, fa);
    text(ctx, 'Ra 3.2', 232, 372, { size: 22, family: TECH, weight: 600, color: C.mint, a: fa, ls: 1 });
    text(ctx, 'MOUNTING FACE', 232, 394, { size: 12, family: TECH, weight: 600, color: C.faint, a: fa * 0.9, ls: 2 });
    line(ctx, cx + hole / 2, top + th - 6, cx + hole / 2, top + th + 42, { w: 1.4, color: C.mint, a: 0.7 * fa });
    line(ctx, cx + hole / 2, top + th + 42, cx + 250, 690, { w: 1.4, color: C.mint, a: 0.7 * fa });
    sym(cx + 250, 700, 34, fa);
    text(ctx, 'Ra 1.6', cx + 288, 692, { size: 22, family: TECH, weight: 600, color: C.mint, a: fa, ls: 1 });
    text(ctx, 'INSIDE THE BORE', cx + 288, 716, { size: 12, family: TECH, weight: 600, color: C.faint, a: fa * 0.9, ls: 2 });
  }

  // inspection table
  const ta = rev(t, B, 1, 0.2, 0.8);
  if (ta > 0) {
    panel(ctx, 1010, 220, 810, 640, ta, 'INSPECTION PLAN');
    const x = 1030, w = 770, top2 = 280, rh = 100;
    const heads = ['FEATURE', 'REQUIREMENT', 'METHOD'];
    heads.forEach((s, i) => tag(ctx, s, x + [10, 250, 560][i], top2 - 14, ta, { size: 12, col: C.mint, ls: 2.6 }));
    line(ctx, x, top2, x + w, top2, { w: 1.4, color: C.cyan, a: 0.35 * ta });
    const rows = [
      ['BORE', '\u2300 20 H7', 'BORE GAUGE'],
      ['4 HOLES', '\u2300 8 THRU \u00b7 \u2316 0.3', 'CMM'],
      ['THICKNESS', '14 \u00b1 0.2', 'MICROMETER'],
      ['FACE FINISH', 'Ra 3.2', 'SURFACE TESTER'],
      ['MATERIAL', 'AL 6061-T6', 'CERTIFICATE'],
    ];
    rows.forEach(([f, r, m], i) => {
      const y = top2 + 40 + i * rh;
      const ra = ta * clamp(P(t, b(B, 1) + 0.8 + i * 1.3, 0.5));
      text(ctx, f, x + 10, y, { size: 18, family: TECH, weight: 600, color: C.ink, a: ra, ls: 1.2 });
      text(ctx, r, x + 250, y, { size: 20, family: TECH, weight: 600, color: C.amber, a: ra, ls: 0.6 });
      text(ctx, m, x + 560, y, { size: 16, family: TECH, weight: 600, color: C.dim, a: ra, ls: 1 });
      line(ctx, x, y + 34, x + w, y + 34, { w: 1, color: C.dim, a: 0.16 * ra });
    });
    const aa = rev(t, B, 7, 0.2, 0.8);
    if (aa > 0) chip(ctx, 'INSIDE \u2192 ACCEPT   \u00b7   OUTSIDE \u2192 REJECT', 1030, 920, aa * 0.9, C.mint, 15);
  }
}

/* ======================= 6 · the whole exercise ======================== */

const STEPS = [
  'TITLE BLOCK',
  'MATERIAL',
  'PROJECTION',
  'THREE VIEWS',
  'DIMENSIONS',
  'TOLERANCES',
  'NOTES',
  'SECTION A\u2013A',
];
const STEP_BEAT = [2, 3, 4, 5, 9, 12, 15, 16];

function secExercise(ctx, t, env, B) {
  alpha(ctx, env);
  hdr(ctx, '07 \u00b7 THE COMPLETE DRAWING', 'Read it, step by step', rev(t, B, 0, 0.1, 0.7), {
    lines: ['Read it,', 'step by step'],
    size: 36,
    x: 90,
  });

  D.drawSheet(ctx, SV, 1);

  // the spec card, while the part is introduced
  const ca = rev(t, B, 1, 0.2, 0.7) * (1 - clamp(P(t, b(B, 2) + 0.3, 0.7)));
  if (ca > 0) {
    panel(ctx, 90, 758, 380, 232, ca, 'THE PART');
    D.topView(ctx, D.viewT(185, 812, 0.9), ca * 0.95, {});
    D.frontView(ctx, D.viewF(185, 968, 1.1), ca * 0.95);
    text(ctx, 'MOUNTING BRACKET', 272, 812, { size: 15, family: TECH, weight: 600, color: C.ink, a: ca, ls: 1.4 });
    text(ctx, '110 \u00d7 70 \u00d7 36', 272, 842, { size: 20, family: TECH, weight: 600, color: C.amber, a: ca, ls: 1 });
    text(ctx, 'AL 6061-T6', 272, 872, { size: 15, family: TECH, weight: 500, color: C.dim, a: ca, ls: 1 });
    text(ctx, '4 \u00d7 \u2300 8 THRU', 272, 898, { size: 15, family: TECH, weight: 500, color: C.dim, a: ca, ls: 1 });
  }

  // the eight steps
  const la = rev(t, B, 0, 0.3, 0.8);
  STEPS.forEach((s, i) => {
    const on = rev(t, B, STEP_BEAT[i], 0.1, 0.6);
    const past = i > 0 ? rev(t, B, STEP_BEAT[i - 1], 0.2, 0.6) : 0;
    const y = 248 + i * 60;
    const a = la * (0.42 + 0.58 * Math.max(on, past * 0.4));
    const col = on > 0.15 ? C.amber : past > 0.2 ? C.mint : C.faint;
    circle(ctx, 106, y - 8, 15, { stroke: col, lw: 1.8, a, fill: on > 0.15 ? 'rgba(255,180,58,0.12)' : 'rgba(7,15,26,0.7)' });
    text(ctx, String(i + 1), 106, y + 1, { size: 15, family: TECH, weight: 600, color: col, align: 'center', a });
    text(ctx, s, 132, y + 1, { size: 15.5, family: TECH, weight: 600, color: on > 0.15 ? C.ink : C.dim, a, ls: 1.6 });
    if (i < 7) line(ctx, 106, y + 8, 106, y + 44, { w: 1, color: C.dim, a: 0.16 * la });
  });

  // one zone at a time, always around the drawing, never over it
  const H = {
    1: [[226, 231, 190, 60]],
    2: [[340, 258, 74, 18], [10, 12, 60, 16]],
    3: [[352, 271, 60, 18]],
    4: [],
    5: [[30, 118, 34, 40], [152, 104, 34, 48], [80, 150, 148, 22]],
    6: [[140, 100, 54, 18], [10, 104, 54, 22], [14, 252, 152, 12]],
    7: [[14, 246, 216, 44]],
    8: [[42, 164, 130, 70]],
  };
  Object.entries(H).forEach(([k, rects]) => {
    const a = rev(t, B, STEP_BEAT[Number(k) - 1], 0.15, 0.7) * (1 - clamp(P(t, b(B, STEP_BEAT[Number(k) - 1]) + 3.4, 0.7)));
    if (a <= 0) return;
    rects.forEach(([x, y, w, h]) => D.hl(ctx, SV, x, y, w, h, a * 0.95));
  });

  // step 4 names each view, then yields to the dimensions
  const vf = rev(t, B, 6, 0.2, 0.8) * 0.9 * (1 - clamp(P(t, b(B, 9) - 0.2, 0.7)));
  if (vf > 0) {
    D.hl(ctx, SV, 42, 108, 124, 60, vf);
    D.hl(ctx, SV, 40, 18, 132, 90, vf);
    D.hl(ctx, SV, 178, 108, 84, 60, vf);
  }
}

/* ======================== 7 · recap & closing ========================== */

const RECAP = [
  'VIEWS & PROJECTION',
  'DIMENSIONS & SCALE',
  'GENERAL TOLERANCES',
  'SYMBOLS & NOTES',
  'TITLE BLOCK & REVISION',
  'A COMPLETE DRAWING',
];

function secOutro(ctx, t, env, B) {
  alpha(ctx, env);

  // the sheet stays, dimmed: the whole course in one object
  D.drawSheet(ctx, D.view(700, 170, 2.75), 0.55);

  const ka = rev(t, B, 0, 0.05, 0.7);
  kick(ctx, 'COURSE COMPLETE \u00b7 ENGINEERING DRAWING', 100, 130, ka, C.mint, 15, 5);
  const ta = rev(t, B, 0, 0.2, 0.9);
  ['You can read', 'the drawing', 'now.'].forEach((s, i) => {
    text(ctx, s, 100, 198 + i * 42, {
      size: 38, family: TECH, weight: 600, color: C.ink, align: 'left',
      a: ta * clamp((t - b(B, 0) - 0.2 - i * 0.1) / 0.4), ls: 0.4,
    });
  });
  line(ctx, 100, 330, 100 + 250 * easeOut(P(t, b(B, 0) + 0.6, 0.9)), 330, {
    w: 2.4, color: C.cyan, a: 0.45 * ta,
  });

  RECAP.forEach((s, i) => {
    const a = ta * clamp(P(t, b(B, 0) + 0.8 + i * 0.35, 0.5));
    if (a <= 0) return;
    const y = 380 + i * 46;
    text(ctx, String(i + 1).padStart(2, '0'), 100, y, { size: 13, family: TECH, weight: 600, color: C.mint, a: a * 0.7, ls: 2 });
    text(ctx, s, 150, y, { size: 19, family: TECH, weight: 600, color: C.ink, a, ls: 1.6 });
  });

  // GD&T, the next course
  const ga = rev(t, B, 1, 0.2, 0.8);
  if (ga > 0) {
    panel(ctx, 100, 676, 480, 130, ga, 'NEXT COURSE');
    text(ctx, 'GD&T', 124, 736, { size: 40, family: TECH, weight: 600, color: C.mint, a: ga, ls: 3 });
    text(ctx, 'GEOMETRIC DIMENSIONING', 124, 770, { size: 15, family: TECH, weight: 600, color: C.ink, a: ga, ls: 1.2 });
    text(ctx, 'AND TOLERANCING \u00b7 ON THIS CHANNEL', 124, 792, { size: 12.5, family: TECH, weight: 500, color: C.dim, a: ga * 0.9, ls: 1.4 });
  }

  const sa = rev(t, B, 2, 0.2, 0.8);
  if (sa > 0) {
    text(ctx, 'MISTER IDRISS', 100, 872, { size: 26, family: TECH, weight: 600, color: C.ink, a: sa, ls: 3 });
    text(ctx, 'LIKE  \u00b7  SUBSCRIBE  \u00b7  NOTIFICATIONS', 100, 906, {
      size: 15, family: TECH, weight: 600, color: C.amber, a: sa, ls: 2.2,
    });
    chip(ctx, 'ED-13-001 \u00b7 REV C \u00b7 COMPLETE', 100, 956, sa * 0.9, C.mint, 14);
  }

  // a completion mark, kept in the margin beside the sheet
  const ca = rev(t, B, 2, 0.5, 0.8);
  if (ca > 0) {
    const x = 640, y = 90;
    circle(ctx, x, y, 26, { stroke: C.mint, lw: 2, a: ca, fill: 'rgba(7,15,26,0.8)' });
    line(ctx, x - 11, y + 1, x - 3, y + 10, { w: 4, color: C.mint, a: ca, cap: 'round' });
    line(ctx, x - 3, y + 10, x + 12, y - 9, { w: 4, color: C.mint, a: ca, cap: 'round' });
    text(ctx, 'ALL EIGHT SECTIONS', x, y + 50, {
      size: 12, family: TECH, weight: 600, color: C.faint, align: 'center', a: ca * 0.9, ls: 2,
    });
  }
}

/* ====================================================================== */

const scenes = [secHook, secTitleBlock, secNumberScale, secViews, secDims, secInspect, secExercise, secOutro];
const COUNTS = [8, 9, 9, 12, 12, 10, 18, 3];
const GROUP = COUNTS.flatMap((n, g) => Array(n).fill(g));

run({
  sceneFns: scenes,
  timingPath: process.env.TIMING || 'voed13/timing.json',
  groupOf: GROUP,
  tail: 3.0,
  width: W,
  height: H,
  preset: 'fast',
  crf: 19,
  out: process.env.OUT || 'ed13_silent.mp4',
});
