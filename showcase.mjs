/**
 * ANIMATION LAB — the studio reel.
 *
 * A short film (29 s) that exercises the whole creative stack on the same
 * palette, fonts and score as the course: kinetic type, a 3D exploded assembly,
 * a 3D gear train, a 2D tolerance-zone diagram, and a lockup — cut together with
 * whip pans, zoom-throughs, a luminous wipe, a glitch and an iris, over bloom,
 * god rays, particles, lens flare and procedural SFX.
 *
 * It is the visual test-bed for `motion.mjs`: if a new effect works here, it can
 * go into a lesson. Nothing in the lessons themselves is touched.
 *
 *   node showcase.mjs                       -> showcase_silent.mp4
 *   MODE=dump TIMES=1,6,14 DUMP=frames node showcase.mjs
 */
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import * as E from './engine.mjs';
import * as M from './motion.mjs';

const W = 1920, H = 1080, FPS = 30;
E.setView(W, H);

const beats = JSON.parse(fs.readFileSync(process.env.BEATS || 'showcase_beats.json', 'utf8'));
const CUT = beats.cutDur ?? 0.55;
const p = (t, s, d) => M.clamp((t - s) / d);
const { C, TECH } = E;

/* ============================== the solids ============================== */

const floorGrid = () => M.grid({ size: 8, step: 0.7, y: -2.6, alpha: 0.13 });

const bigGear = M.gear({ teeth: 22, r: 2.0, depth: 0.44, bore: 0.34, color: '#224B69' });
const smGear = M.gear({ teeth: 14, r: 1.26, depth: 0.40, bore: 0.30, color: '#1F425C' });
// a real machined shaft: turned body, chamfered ends, a collar at each end
const shaft = M.lathe([
  [0, -2.10], [0.46, -2.10], [0.46, -1.98], [0.40, -1.90],
  [0.40, -1.34], [0.44, -1.26], [0.44, 1.26], [0.40, 1.34],
  [0.40, 1.90], [0.46, 1.98], [0.46, 2.10], [0, 2.10],
], { seg: 64, color: '#2A5C82' });
const wireGear = (() => { const g = M.gear({ teeth: 20, r: 2.0, depth: 0.4 }); g.tris = []; return g; })();

const trainA = M.gear({ teeth: 24, r: 1.8, depth: 0.50, bore: 0.36, color: '#24506F' });
const trainB = M.gear({ teeth: 16, r: 1.2, depth: 0.46, bore: 0.34, color: '#21495F' });
const trainC = M.gear({ teeth: 13, r: 0.98, depth: 0.44, bore: 0.32, color: '#1F4560' });

/* ============================== 01 · title ============================== */

function shotType(ctx, t) {
  const z = 1 + 0.035 * M.ease.outCubic(t / 5);
  M.cam2d(ctx, W, H, { zoom: z, x: -16 * (t / 5), y: 5 * Math.sin(t * 0.6), shake: 0.7, t }, () => {
    // the drawing still in the air behind the type
    E.circle(ctx, 1430, 470, 300, { stroke: C.cyan, lw: 1.4, a: 0.16, dash: [4, 14], from: -t * 0.4, to: -t * 0.4 + Math.PI * 1.55 });
    E.circle(ctx, 1430, 470, 372, {
      stroke: C.cyan, lw: 1, a: 0.09, from: t * 0.26, to: t * 0.26 + Math.PI * 1.1,
    });

    // 3D wireframe gear as the title mark
    const cam = M.camera({ yaw: 0.5 + t * 0.3, pitch: 0.34, dist: 7.6, fov: 0.95 });
    const proj = M.projector(cam, W, H);
    wireGear.model = M.model({ rot: [0.30, 0, 0] });
    ctx.save();
    ctx.translate(470, -60);
    M.draw3d(ctx, proj, [wireGear], { edgeAlpha: 0.55, stroke: '#7FE7FA', lw: 1.5, alpha: 0.45 });
    ctx.restore();

    // kicker
    const ka = E.easeOut(p(t, 0.1, 0.8));
    E.line(ctx, 150, 252, 150 + 78 * E.easeOut(p(t, 0.15, 0.7)), 252, { w: 2.5, color: C.cyan, a: 0.7 * ka });
    E.tag(ctx, 'ENGINEERING DRAWING  ·  STUDIO', 150, 296, ka, { size: 26, col: C.mint, ls: 8 });

    // ANIMATION — per-letter spring, cyan ghost behind
    const size = 172, ls = 5, baseY = 596;
    let x = 152;
    [...'ANIMATION'].forEach((ch, i) => {
      const a = p(t, 0.30 + i * 0.05, 0.9);
      if (a <= 0) return;
      const e = M.spring(a, { freq: 1.5, damp: 7.2 });
      const w = E.measure(ctx, ch, size, 600, TECH, 0);
      const dy = (1 - e) * 104;
      const s = 0.88 + 0.12 * e;
      ctx.save();
      ctx.translate(x + w / 2, baseY + dy);
      ctx.scale(s, s);
      E.text(ctx, ch, -w / 2 + 7, 0, { size, family: TECH, weight: 600, color: C.cyan, align: 'left', a: 0.20 * a });
      E.text(ctx, ch, -w / 2, 0, { size, family: TECH, weight: 600, color: C.ink, align: 'left', a: Math.min(1, a * 1.6) });
      ctx.restore();
      x += w + ls;
    });

    // LAB — a rule of light wipes the word on
    const lp = p(t, 1.45, 0.85);
    if (lp > 0) {
      const e = M.ease.outExpo(lp);
      ctx.save();
      ctx.beginPath();
      ctx.rect(150, 640, 640 * e, 210);
      ctx.clip();
      E.text(ctx, 'LAB', 156, 806, { size: 158, family: TECH, weight: 600, color: C.cyan, ls: 12, a: 1 });
      ctx.restore();
      M.streak(ctx, W, H, 150 + 640 * e, { w: 120, alpha: 0.4 * (1 - lp) });
    }

    // deck line
    const da = E.easeOut(p(t, 2.1, 0.9));
    E.line(ctx, 152, 872, 152 + 520 * da, 872, { w: 2, color: C.cyan, a: 0.34 * da });
    const words = ['2D', '3D', 'FX', 'MOTION'];
    let wx = 152;
    words.forEach((w, i) => {
      const a = p(t, 2.2 + i * 0.09, 0.5);
      E.text(ctx, w, wx, 934, { size: 36, family: TECH, weight: 600, color: C.dim, align: 'left', a, ls: 6 });
      wx += E.measure(ctx, w, 36, 600, TECH, 6) + 34;
      if (i < words.length - 1) {
        E.text(ctx, '·', wx - 22, 934, { size: 36, family: TECH, weight: 600, color: C.faint, align: 'left', a, ls: 0 });
      }
    });

    // one light pass across the type
    const sp = p(t, 2.55, 0.95);
    if (sp > 0 && sp < 1) M.streak(ctx, W, H, M.lerp(-140, W + 140, M.ease.inOutCubic(sp)), { w: 300, alpha: 0.30 });
  });
  E.glitchBands(ctx, t);
}

/* ============================== 02 · assembly ============================== */

function shotAssembly(ctx, t) {
  const ex = M.ease.outCubic(p(t, 0.35, 1.7));
  const spin = t * 0.55;
  // One ordered move instead of a wobble: a slow crane in from wide and low,
  // easing to rest on the exploded part.
  const cam = M.camRig(
    { yaw: 0.92, pitch: 0.22, dist: 11.6, target: [-0.5, -0.35, 0] },
    { yaw: 0.62, pitch: 0.32, dist: 9.0, target: [0, 0.15, 0] },
    M.ease.outCubic(p(t, 0, 6.4)),
  );
  const proj = M.projector(cam, W, H);

  bigGear.model = M.model({ pos: [0, 0.3, -1.0 + 0.55 * ex], rot: [0, 0, spin] });
  smGear.model = M.model({ pos: [0, 0.3, 0.95 + 1.35 * ex], rot: [0, 0, -spin * 1.65] });
  shaft.model = M.model({ pos: [0, 0.3, -0.1], rot: [Math.PI / 2, 0, 0] });

  // shade on the floor under each part: what makes them sit in a space
  const ground = -2.58;
  M.contactShadow(ctx, proj, { pos: [0, ground, -1.0 + 0.55 * ex], r: 2.5, alpha: 0.40 });
  M.contactShadow(ctx, proj, { pos: [0, ground, 0.95 + 1.35 * ex], r: 1.8, alpha: 0.36 });

  M.draw3d(ctx, proj, [floorGrid(), shaft, bigGear, smGear], {
    fog: [6, 16], edgeAlpha: 0.4, stroke: '#D7EBFF', lw: 1.5,
    glow: 'rgba(63,216,242,0.22)', specular: 0.34,
  });

  // callout anchored to a point on the big gear's rim — 3D tracked, 2D drawn
  const rimA = spin - 0.7, rr = 2.0;
  const anchor = proj([
    Math.cos(rimA) * rr, 0.3 + Math.sin(rimA) * rr, -1.0 + 0.55 * ex + 0.22,
  ]);
  const la = E.easeOut(p(t, 1.1, 0.6));
  if (la > 0) {
    const lx = 1420, ly = 320;
    E.line(ctx, anchor.x, anchor.y, lx - 26, ly + 18, { w: 1.6, color: C.cyan, a: 0.6 * la });
    E.line(ctx, lx - 26, ly + 18, lx, ly + 18, { w: 1.6, color: C.cyan, a: 0.6 * la });
    E.circle(ctx, anchor.x, anchor.y, 7, { stroke: C.cyan, lw: 2, a: la });
    E.circle(ctx, anchor.x, anchor.y, 2.6, { fill: C.cyan, a: la });
    E.text(ctx, 'MODULE 2.0', lx + 4, ly, { size: 40, family: TECH, weight: 600, color: C.cyan, a: la, ls: 2 });
    E.tag(ctx, '22 TEETH', lx + 4, ly + 52, la, { size: 24, col: C.faint, ls: 6 });
  }

  E.tag(ctx, '03 / PERSPECTIVE', 132, 142, E.easeOut(p(t, 0.9, 0.8)), { size: 22, col: C.faint, ls: 8 });
  M.reveal(ctx, 'EXPLODED', 128, 260, {
    t, start: 1.0, gap: 0.1, size: 96, family: TECH, weight: 600, color: C.ink, ls: 2,
    a: E.easeOut(p(t, 1.0, 0.6)),
  });
  M.reveal(ctx, 'ASSEMBLY', 128, 362, {
    t, start: 1.08, gap: 0.1, size: 96, family: TECH, weight: 600, color: C.cyan, ls: 2,
    a: E.easeOut(p(t, 1.0, 0.6)),
  });
  E.line(ctx, 132, 396, 132 + 300 * E.easeOut(p(t, 1.3, 0.8)), 396, { w: 2.5, color: C.cyan, a: 0.4 });

  // a light sweep across the solids
  const sp = p(t, 2.6, 1.5);
  if (sp > 0 && sp < 1) {
    M.streak(ctx, W, H, M.lerp(-200, H + 200, M.ease.inOutCubic(sp)), {
      w: 420, vertical: false, alpha: 0.10,
    });
  }
  M.particles(ctx, W, H, t, { n: 26, seed: 4, alpha: 0.3, rise: 14, color: '#8FE6FF' });
}

/* ============================== 03 · gear train ============================== */

function shotTrain(ctx, t) {
  const spin = t * 0.85;
  const cam = M.camRig(
    { yaw: 0.06, pitch: 0.50, dist: 10.6, target: [1.4, -0.7, 0] },
    { yaw: 0.62, pitch: 0.40, dist: 9.6, target: [1.4, -0.55, 0] },
    M.ease.inOutCubic(p(t, 0, 7)),
  );
  const proj = M.projector(cam, W, H);

  trainA.model = M.model({ pos: [0, 0.6, 0], rot: [0, 0, spin] });
  trainB.model = M.model({ pos: [3.0, 0.6, 0], rot: [0, 0, -spin * (1.8 / 1.2) + Math.PI / 16] });
  trainC.model = M.model({ pos: [0, -2.18, 0], rot: [0, 0, -spin * (1.8 / 0.98) + Math.PI / 13] });

  M.draw3d(ctx, proj, [M.grid({ size: 9, step: 0.8, y: -4.4, alpha: 0.10 }), trainA, trainB, trainC], {
    fog: [7, 19], edgeAlpha: 0.36, stroke: '#CFE6FF', lw: 1.4,
    glow: 'rgba(63,216,242,0.20)', specular: 0.34,
  });

  M.lightRays(ctx, W, H, {
    x: W * 0.62, y: -80, t, count: 7, len: H * 1.3, alpha: 0.038, spread: 1.0,
  });
  M.particles(ctx, W, H, t, { n: 40, seed: 9, alpha: 0.35, rise: 22, color: '#9FE9FF' });

  const a = E.easeOut(p(t, 0.6, 0.8));
  E.tag(ctx, '04 / 3D + LIGHT', 132, 142, a, { size: 22, col: C.faint, ls: 8 });
  M.reveal(ctx, 'GEAR', 128, 262, {
    t, start: 0.7, gap: 0.1, size: 104, family: TECH, weight: 600, color: C.ink, ls: 2, a,
  });
  M.reveal(ctx, 'TRAIN', 128, 368, {
    t, start: 0.78, gap: 0.1, size: 104, family: TECH, weight: 600, color: C.cyan, ls: 2, a,
  });
  E.tag(ctx, '24 : 16 : 13 TEETH', 132, 414, a, { size: 22, col: C.mint, ls: 4 });
  E.tag(ctx, '1 : 1.5 : 1.83', 132, 448, a, { size: 22, col: C.dim, ls: 4 });
  E.line(ctx, 132, 476, 132 + 360 * E.easeOut(p(t, 0.8, 0.9)), 476, { w: 2.5, color: C.cyan, a: 0.35 });
}

/* ============================== 04 · tolerance zone ============================== */

function shotZone(ctx, t) {
  M.flash(ctx, W, H, 0.16 * Math.exp(-t * 7));
  M.speedLines(ctx, W, H, t, { alpha: 0.16 * (1 - p(t, 0, 1.4)) });
  const z = 1 + 0.07 * M.ease.outCubic(t / 5);
  M.cam2d(ctx, W, H, { zoom: z, shake: 0.9, t }, () => {
    const cx = 960, cy = 540;
    const reveal = E.easeInOut(p(t, 0.15, 1.1));
    const zc = [cx + 26, cy - 30];
    const zoneR = 156 + 7 * Math.sin(t * 1.6);

    // motion trails of the zone boundary
    for (let k = 3; k >= 1; k--) {
      E.circle(ctx, zc[0], zc[1], zoneR + k * 12 * (1 - reveal * 0.4), {
        stroke: C.amber, lw: 1.4, a: 0.10 * reveal * (1 - k / 4), dash: [8, 16],
      });
    }

    // part ring, then bore
    E.circle(ctx, cx, cy, 250, { fill: 'rgba(24,44,66,0.75)', stroke: C.ink, lw: 4, a: reveal });
    E.circle(ctx, cx, cy, 250, { stroke: C.cyan, lw: 5, a: 0.85 * reveal, from: -Math.PI / 2, to: -Math.PI / 2 + Math.PI * 2 * reveal });

    // true position: where the bore is supposed to be
    E.line(ctx, cx - 52, cy, cx + 52, cy, { w: 1.6, color: C.amber, a: 0.6 * reveal, dash: [10, 8] });
    E.line(ctx, cx, cy - 52, cx, cy + 52, { w: 1.6, color: C.amber, a: 0.6 * reveal, dash: [10, 8] });

    // the zone itself, around the true position — the bore sits inside it, off centre
    E.circle(ctx, zc[0], zc[1], zoneR, { stroke: C.amber, lw: 3, a: 0.9 * reveal, dash: [12, 10] });

    // hatch inside the zone, clipped to the zone circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(zc[0], zc[1], zoneR, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = 0.12 * reveal;
    ctx.strokeStyle = C.amber;
    ctx.lineWidth = 1.4;
    for (let d = -zoneR; d < zoneR; d += 16) {
      ctx.beginPath();
      ctx.moveTo(cx + d - 120, cy - 120);
      ctx.lineTo(cx + d + 120, cy + 120);
      ctx.stroke();
    }
    ctx.restore();

    // the bore again, on top of the hatch: the zone is the space around it
    E.circle(ctx, cx, cy, 92, { fill: '#070C14', stroke: C.ink, lw: 3.4, a: reveal });
    E.line(ctx, cx - 26, cy, cx + 26, cy, { w: 1.6, color: C.dim, a: 0.7 * reveal });
    E.line(ctx, cx, cy - 26, cx, cy + 26, { w: 1.6, color: C.dim, a: 0.7 * reveal });

    // dimension across the part
    const dy = cy + 372;
    const da = E.easeOut(p(t, 0.9, 0.8));
    if (da > 0) {
      E.line(ctx, cx - 250, cy + 262, cx - 250, dy - 14, { w: 1.4, color: C.cyan, a: 0.5 * da });
      E.line(ctx, cx + 250, cy + 262, cx + 250, dy - 14, { w: 1.4, color: C.cyan, a: 0.5 * da });
      E.line(ctx, cx - 250, dy, cx + 250, dy, { w: 2, color: C.cyan, a: 0.6 * da });
      E.arrow(ctx, cx - 250, dy, Math.PI, 18, C.cyan, da);
      E.arrow(ctx, cx + 250, dy, 0, 18, C.cyan, da);
      ctx.save();
      ctx.fillStyle = C.bg;
      ctx.globalAlpha = da;
      ctx.fillRect(cx - 118, dy - 48, 236, 48);
      ctx.restore();
      E.text(ctx, 'Ø60.00', cx, dy - 14, { size: 44, family: TECH, weight: 600, color: C.cyan, align: 'center', a: da, ls: 2 });
    }

    // labels
    const la = E.easeOut(p(t, 1.5, 0.7));
    M.reveal(ctx, 'TOLERANCE', 146, 230, {
      t, start: 1.5, size: 84, family: TECH, weight: 600, color: C.ink, ls: 2, a: la,
    });
    M.reveal(ctx, 'ZONE', 146, 322, {
      t, start: 1.58, size: 84, family: TECH, weight: 600, color: C.amber, ls: 2, a: la,
    });
    E.tag(ctx, 'THE PART MAY DRIFT — NOT LEAVE', 150, 366, la, { size: 20, col: C.dim, ls: 4 });
    E.line(ctx, 150, 390, 470, 390, { w: 2.5, color: C.cyan, a: 0.35 * la });
    E.text(ctx, 'Ø0.05', 1770, 268, { size: 72, family: TECH, weight: 600, color: C.amber, align: 'right', a: la, ls: 2 });
    E.tag(ctx, 'ZONE', 1770, 310, la, { size: 22, col: C.amber, align: 'right', ls: 6 });
    E.line(ctx, 1500, 254, zc[0] + zoneR * 0.99, zc[1] + zoneR * 0.10, { w: 1.4, color: C.amber, a: 0.45 * la });
  });
}

/* ============================== 05 · lockup ============================== */

function shotEnd(ctx, t) {
  M.lightRays(ctx, W, H, { x: W / 2, y: H * 0.42, count: 6, len: H * 0.9, alpha: 0.045, spread: 1.6, t });
  M.cam2d(ctx, W, H, { zoom: 1 + 0.03 * M.ease.outCubic(t / 5), shake: 0.4, t }, () => {
    const a = E.easeOut(p(t, 0.15, 0.9));
    E.text(ctx, 'ENGINEERING DRAWING', W / 2, 384, {
      size: 34, family: TECH, weight: 600, color: C.mint, align: 'center', a, ls: 12,
    });

    const w1 = 'ANIMATION', w2 = 'LAB';
    const size = 132;
    const total = E.measure(ctx, w1 + w2, size, 600, TECH, 4) + 28;
    let x = W / 2 - total / 2;
    [...w1].forEach(ch => {
      const cw = E.measure(ctx, ch, size, 600, TECH, 0);
      E.text(ctx, ch, x, 560, { size, family: TECH, weight: 600, color: C.ink, align: 'left', a, ls: 0 });
      x += cw + 4;
    });
    E.text(ctx, w2, x + 28, 560, { size, family: TECH, weight: 600, color: C.cyan, align: 'left', a, ls: 4 });

    const ra = E.easeOut(p(t, 0.7, 1.0));
    E.line(ctx, W / 2 - 300 * ra, 614, W / 2 + 300 * ra, 614, { w: 2.5, color: C.cyan, a: 0.5 * ra });

    const sa = E.easeOut(p(t, 1.0, 0.8));
    E.text(ctx, '2D  ·  3D  ·  FX  ·  MOTION', W / 2, 700, {
      size: 40, family: TECH, weight: 600, color: C.dim, align: 'center', a: sa, ls: 10,
    });
    E.tag(ctx, 'RENDERED IN THE CLOUD', W / 2, 812, E.easeOut(p(t, 1.6, 0.8)), {
      size: 24, col: C.faint, align: 'center', ls: 10,
    });
  });

  const fa = E.easeInOut(p(t, 1.1, 1.2));
  if (fa > 0) M.flare(ctx, W / 2, 560, 620 * fa, '150,240,255', 0.20 * fa);
  M.particles(ctx, W, H, t, { n: 42, seed: 3, alpha: 0.32, rise: 20, color: '#A8ECFF' });
}

/* ============================== cut list ============================== */

const SHOT_FN = {
  type: shotType, assembly: shotAssembly, train: shotTrain, zone: shotZone, end: shotEnd,
};

const shots = [];
{
  let cursor = 0;
  for (const b of beats.shots) {
    shots.push({ ...b, start: cursor, end: cursor + b.dur, dur: b.dur, draw: SHOT_FN[b.id] });
    cursor += b.dur;
  }
}
const DUR = shots[shots.length - 1].end;
const TOTAL = Math.round(DUR * FPS);

/* ============================== compositor ============================== */

const main = createCanvas(W, H);
const ctx = main.getContext('2d');
const layA = M.layer(W, H);
const layB = M.layer(W, H);

function cutAt(t) {
  for (let i = 1; i < shots.length; i++) {
    const T = shots[i].start;
    if (t >= T - CUT / 2 && t <= T + CUT / 2) {
      return { i, kind: shots[i].in || 'dissolve', p: (t - (T - CUT / 2)) / CUT };
    }
  }
  return null;
}

function shotAt(t) {
  for (let i = shots.length - 1; i >= 0; i--) if (t >= shots[i].start) return i;
  return 0;
}

function paint(layerCtx, i, t) {
  const l = layerCtx;
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalAlpha = 1;
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, W, H);
  E.background(l, t);
  const sh = shots[i];
  sh.draw(l, t - sh.start, sh.dur);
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
    const i = shotAt(t);
    paint(layA.ctx, i, t);
    ctx.drawImage(layA.canvas, 0, 0);
  }

  E.chrome(ctx, t, DUR, shots);
  if (!cut) M.bloomFrom(ctx, layA.canvas, { strength: 0.18, size: 0.25 });
  M.vignette(ctx, W, H, 0.5);
  E.grain(ctx, t);

  const fade = Math.min(M.clamp(t / 0.6), M.clamp((DUR - t) / 1.5));
  if (fade < 1) {
    ctx.fillStyle = `rgba(3,6,11,${1 - fade})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ============================== run ============================== */

if (process.env.MODE === 'dump') {
  const times = (process.env.TIMES || '1,6.5,14,21,26').split(',').map(Number);
  const dir = process.env.DUMP || 'frames';
  fs.mkdirSync(dir, { recursive: true });
  for (const t of times) {
    drawFrame(t);
    fs.writeFileSync(`${dir}/t${t.toFixed(2)}.png`, main.toBuffer('image/png'));
  }
  console.log('dumped', times.length, 'frames ->', dir);
} else {
  const out = process.env.OUT || 'videos/showcase_silent.mp4';
  fs.mkdirSync(out.replace(/[^/]+$/, '') || '.', { recursive: true });
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'format=yuv420p',
    '-c:v', 'libx264', '-preset', process.env.PRESET || 'medium', '-crf', process.env.CRF || '18',
    '-profile:v', 'high', '-level', '4.2',
    '-movflags', '+faststart', '-y', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  (async () => {
    console.log(`rendering ${TOTAL} frames @ ${FPS}fps (${DUR.toFixed(2)}s) -> ${out}`);
    for (let f = 0; f < TOTAL; f++) {
      drawFrame(f / FPS);
      const buf = Buffer.from(ctx.getImageData(0, 0, W, H).data);
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if (f % 150 === 0) process.stdout.write(`frame ${f}/${TOTAL}\n`);
    }
    ff.stdin.end();
    ff.on('close', code => { console.log('ffmpeg exit', code); process.exit(code); });
  })();
}
