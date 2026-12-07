/**
 * Creative motion layer for the Engineering Drawing studio.
 *
 * `engine.mjs` draws the drawing; this module moves it. Everything here is
 * deterministic (no Math.random in a render path), so frame N is always the
 * same frame, and every scene stays inside the locked 1920x1080 look.
 *
 *   2D      camera, kinetic ease curves, springs, staggered reveals
 *   3D      perspective camera, extruded and revolved solids, shaded faces
 *   light   key + fill + rim shading with a metal sheen, contact shadows,
 *           bloom, god rays, lens flare, flash, vignette
 *   cuts    whip pan, zoom-through, luminous wipe, glitch, iris
 *   air     drifting particles, speed lines, grain (from engine.mjs)
 *   type    auto-fitted headlines and per-word masked reveals
 *
 * Type helpers use engine.mjs so a headline is measured by exactly the same
 * rules as the course text; engine.mjs never imports this module.
 */
import { createCanvas } from '@napi-rs/canvas';
import { mat4, vec3, vec4 } from 'gl-matrix';
import earcut from 'earcut';
import { C, TECH, text as drawText, measure } from './engine.mjs';

const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const fract = v => v - Math.floor(v);

/* ---------- curves ---------- */

export const ease = {
  inQuad: t => t * t,
  inOutQuad: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: t => 1 - Math.pow(1 - t, 3),
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: t => 1 - Math.pow(1 - t, 4),
  inOutQuint: t => (t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2),
  outExpo: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

/** Under-damped spring from 0 to 1, settles by ~1 s at the defaults. */
export function spring(t, { freq = 1.6, damp = 6.5 } = {}) {
  if (t <= 0) return 0;
  const w = TAU * freq;
  return 1 - Math.exp(-damp * t) * (Math.cos(w * t) + (damp / w) * Math.sin(w * t));
}

/**
 * Ordered motion: item i starts `gap` seconds after item i-1 and eases out.
 * Returns 0..1, so a row of labels, teeth or letters lands as a sequence.
 */
export function stagger(t, i, { start = 0, gap = 0.08, dur = 0.6, curve = ease.outCubic } = {}) {
  return curve(clamp((t - start - i * gap) / dur));
}

/* ---------- deterministic noise ---------- */

const hash = (a, b, seed) => fract(Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453);

/** Value noise in -1..1, seeded, smooth — for shake, drift, hand-held feel. */
export function noise2(x, y, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = smoothstep(x - i), fy = smoothstep(y - j);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed);
  const c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return (lerp(lerp(a, b, fx), lerp(c, d, fx), fy) * 2 - 1);
}

/* ---------- colour ---------- */

const rgbCache = new Map();
function rgb(hex) {
  let v = rgbCache.get(hex);
  if (v) return v;
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, v);
  return v;
}

/** A hex colour multiplied by k, for face lighting. */
function shade(hex, k, lift = 0) {
  const [r, g, b] = rgb(hex);
  const f = v => Math.round(clamp(v * k + lift, 0, 255));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/* ---------- 2D camera ---------- */

/** Run `draw` inside a translated / zoomed / rotated / shaken frame. */
export function cam2d(ctx, W, H, o, draw) {
  const { x = 0, y = 0, zoom = 1, rot = 0, shake: amp = 0, t = 0, seed = 3 } = o;
  const sx = amp ? noise2(t * 7.3, seed, 11) * amp : 0;
  const sy = amp ? noise2(t * 7.9, seed + 5, 13) * amp : 0;
  const sr = amp ? noise2(t * 3.1, seed + 9, 17) * amp * 0.0006 : 0;
  ctx.save();
  ctx.translate(W / 2 + x + sx, H / 2 + y + sy);
  ctx.rotate(rot + sr);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);
  draw();
  ctx.restore();
}

/* ---------- 3D camera and meshes ---------- */

/** Orbit camera. Yaw/pitch in radians, distance in world units. */
export function camera(o = {}) {
  const {
    target = [0, 0, 0], yaw = 0.6, pitch = 0.34, dist = 9,
    fov = 0.92, near = 0.1, far = 200, roll = 0,
  } = o;
  const eye = [
    target[0] + dist * Math.cos(pitch) * Math.sin(yaw),
    target[1] + dist * Math.sin(pitch),
    target[2] + dist * Math.cos(pitch) * Math.cos(yaw),
  ];
  const view = mat4.lookAt(mat4.create(), eye, target, [0, 1, 0]);
  if (roll) mat4.rotateZ(view, view, roll);
  return { eye, target, view, fov, near, far };
}

/**
 * Perspective projector: project(worldPoint) -> { x, y, d, s, vis }.
 * `d` is view depth (sort key, px-per-unit `s` for sprite scaling).
 */
export function projector(cam, W, H) {
  const proj = mat4.perspective(mat4.create(), cam.fov, W / H, cam.near, cam.far);
  const mvp = mat4.multiply(mat4.create(), proj, cam.view);
  const tanHalf = Math.tan(cam.fov / 2);
  const out = vec4.create();
  const f = pt => {
    vec4.transformMat4(out, [pt[0], pt[1], pt[2], 1], mvp);
    const w = out[3];
    return {
      x: (out[0] / w * 0.5 + 0.5) * W,
      y: (0.5 - out[1] / w * 0.5) * H,
      d: w,
      s: (H / 2) / (Math.max(tanHalf * w, 1e-6)),
      vis: w > cam.near,
    };
  };
  f.cam = cam;
  f.W = W;
  f.H = H;
  return f;
}

/**
 * A camera move, not a camera: ease between two orbit settings so a push-in
 * or an arc starts and stops instead of running at a constant rate.
 *
 *   camRig({ yaw: .9, dist: 11 }, { yaw: .5, dist: 8 }, ease.outCubic(p(t, 0, 5)))
 */
export function camRig(from, to, u) {
  const e = ease.inOutCubic(clamp(u));
  const A = { yaw: 0.6, pitch: 0.34, dist: 9, fov: 0.92, target: [0, 0, 0], ...from };
  const B = { ...A, ...to };
  const m = (a, b) => lerp(a, b, e);
  return camera({
    yaw: m(A.yaw, B.yaw),
    pitch: m(A.pitch, B.pitch),
    dist: m(A.dist, B.dist),
    fov: m(A.fov, B.fov),
    target: A.target.map((v, i) => m(v, B.target[i])),
  });
}

/** Model matrix from position / rotation (radians) / uniform scale. */
export function model({ pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
  const m = mat4.create();
  mat4.translate(m, m, pos);
  if (rot[2]) mat4.rotateZ(m, m, rot[2]);
  if (rot[0]) mat4.rotateX(m, m, rot[0]);
  if (rot[1]) mat4.rotateY(m, m, rot[1]);
  mat4.scale(m, m, [scale, scale, scale]);
  return m;
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function faceNormal(a, b, c) {
  const u = sub3(b, a), v = sub3(c, a);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** A closed solid: triangles (for shading) plus feature edges (for ink). */
function mesh(tris, edges = [], o = {}) {
  return { tris, edges, color: o.color || '#2F5476', alpha: o.alpha ?? 1, model: null };
}

/** Ring of points, the polygon a cylinder or a bore is cut from. */
export function circlePoints(r, seg = 40, phase = 0) {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = phase + (i / seg) * TAU;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

/**
 * Extrude a 2D outline along z, centred on z = 0. `holes` are outlines too;
 * earcut keeps them open, so a bore is a real hole with a real inner wall.
 */
export function extrude(points, depth, o = {}) {
  const holes = o.holes || [];
  const flat = [];
  points.forEach(p => flat.push(p[0], p[1]));
  const holeStarts = [];
  holes.forEach(h => {
    holeStarts.push(flat.length / 2);
    h.forEach(p => flat.push(p[0], p[1]));
  });
  const idx = earcut(flat, holeStarts, 2);
  const z0 = -depth / 2, z1 = depth / 2;
  const P = (k, z) => [flat[k * 2], flat[k * 2 + 1], z];
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    let a = idx[i], b = idx[i + 1], c = idx[i + 2];
    // earcut does not promise a winding once a hole is involved; without this,
    // back-face culling drops bridging triangles and the solid shows holes.
    const pa = P(a, z1), pb = P(b, z1), pc = P(c, z1);
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (area < 0) { const t = b; b = c; c = t; }
    tris.push([P(a, z1), P(b, z1), P(c, z1)]);
    tris.push([P(a, z0), P(c, z0), P(b, z0)]);
  }
  const edges = [];
  const wall = (loop) => {
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i], q = loop[(i + 1) % loop.length];
      const p0 = [p[0], p[1], z0], p1 = [q[0], q[1], z0];
      const p2 = [q[0], q[1], z1], p3 = [p[0], p[1], z1];
      tris.push([p0, p1, p2], [p0, p2, p3]);
      edges.push([p3, p2]);
    }
  };
  wall(points);
  holes.forEach(h => { wall(h); edges.push(...h.map((p, i) => [p, h[(i + 1) % h.length]])); });
  return mesh(tris, edges, o);
}

/** Gear silhouette as a polygon: trapezoid teeth on a root circle. */
function gearOutline({ teeth = 18, r = 2, tooth = 0.2, root = null, phase = 0, twist = 0 } = {}) {
  const rRoot = root ?? r * (1 - tooth);
  const step = TAU / teeth;
  const prof = [[0, rRoot], [0.24, rRoot], [0.36, r], [0.64, r], [0.76, rRoot]];
  const pts = [];
  for (let i = 0; i < teeth; i++) {
    for (const [f, rr] of prof) {
      const a = phase + i * step + f * step + twist * ((rr - rRoot) / Math.max(1e-6, r - rRoot));
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  }
  return pts;
}

/** A gear solid, bore included, thickness along z. */
export function gear(o = {}) {
  const { teeth = 18, r = 2, depth = 0.42, bore = 0.34, tooth = 0.2, color } = o;
  const outline = gearOutline({ teeth, r, tooth });
  const hole = bore > 0 ? [circlePoints(r * bore, 36)] : [];
  return extrude(outline, depth, { holes: hole, color });
}

/** Perspective floor grid, edges only — the cheapest way to sell depth. */
export function grid({ size = 7, step = 0.7, y = -2.2, color = '#3FD8F2', alpha = 0.16 } = {}) {
  const edges = [];
  for (let v = -size; v <= size + 1e-6; v += step) {
    edges.push([[-size, y, v], [size, y, v]], [[v, y, -size], [v, y, size]]);
  }
  return { tris: [], edges, color, alpha, model: null };
}

/**
 * A surfaced solid: `profile` is [[radius, y], ...] from bottom to top and is
 * revolved around the Y axis. This is how a real machined part is modelled —
 * stepped diameters, chamfers and collars come out of one short profile, and
 * the ring edges draw themselves as the machined witness lines.
 */
export function lathe(profile, o = {}) {
  const { seg = 64, color, alpha } = o;
  const ring = (r, y) => {
    const pts = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU;
      pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return pts;
  };
  const rings = profile.map(([r, y]) => ring(r, y));
  const tris = [], edges = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      tris.push([A[i], B[j], A[j]], [A[i], B[i], B[j]]);
    }
  }
  const meridian = Math.max(1, Math.round(seg / 8));
  for (let k = 0; k < rings.length; k++) {
    const R = rings[k];
    for (let i = 0; i < seg; i++) edges.push([R[i], R[(i + 1) % seg]]);
    for (let i = 0; i < seg; i += meridian) if (k + 1 < rings.length) edges.push([R[i], rings[k + 1][i]]);
  }
  return mesh(tris, edges, { color, alpha });
}

const LIGHT = (() => {
  const l = [-0.35, 0.86, 0.5], n = Math.hypot(...l);
  return l.map(v => v / n);
})();

/** Cool fill from camera-left, low, keeps the shaded side readable. */
const FILL = (() => {
  const l = [-0.78, 0.16, 0.60], n = Math.hypot(...l);
  return l.map(v => v / n);
})();

/** A rim from behind separates the solid from the background. */
const RIM = (() => {
  const l = [0.45, -0.2, -0.85], n = Math.hypot(...l);
  return l.map(v => v / n);
})();

const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * Painter's-algorithm render of solids: faces sorted far to near, each lit by
 * one key light, back faces culled, edges drawn with the shape.
 */
export function draw3d(ctx, proj, meshes, o = {}) {
  const {
    ambient = 0.28, light = LIGHT, stroke = '#DCEBFF', lw = 1.5,
    edgeAlpha = 0.34, fog = null, alpha = 1, glow = 0,
    specular = 0.30, specPow = 20,
  } = o;
  const eye = proj.cam ? proj.cam.eye : [0, 0, 10];
  const items = [];

  const fogK = d => (fog ? clamp(1 - (d - fog[0]) / (fog[1] - fog[0])) : 1);

  for (const m of meshes) {
    const base = m.color || '#2F5476';
    const ma = (m.alpha ?? 1) * alpha;
    const tf = m.model ? p => vec3.transformMat4([0, 0, 0], p, m.model) : p => p;
    // Fog belongs to the solid, not the triangle: a per-face fog factor bands a
    // flat face that is tilted away from the camera.
    let meshFog = null;
    if (fog && m.tris.length) {
      let n = 0, sx = 0, sy = 0, sz = 0;
      for (let i = 0; i < m.tris.length; i += 3) {
        for (const p of m.tris[i]) { const q = tf(p); sx += q[0]; sy += q[1]; sz += q[2]; n++; }
      }
      if (n) meshFog = fogK(proj([sx / n, sy / n, sz / n]).d);
    }
    for (const tri of m.tris) {
      const p0 = tf(tri[0]), p1 = tf(tri[1]), p2 = tf(tri[2]);
      const cx = (p0[0] + p1[0] + p2[0]) / 3;
      const cy = (p0[1] + p1[1] + p2[1]) / 3;
      const cz = (p0[2] + p1[2] + p2[2]) / 3;
      const n = faceNormal(p0, p1, p2);
      if (dot3(n, sub3([cx, cy, cz], eye)) >= 0) continue;
      const a = proj(p0), b = proj(p1), c = proj(p2);
      if (!a.vis || !b.vis || !c.vis) continue;
      const d = (a.d + b.d + c.d) / 3;
      const key = Math.max(0, dot3(n, light));
      const fillL = Math.max(0, dot3(n, FILL));
      const rim = Math.max(0, dot3(n, RIM));
      const lit = ambient + (1 - ambient) * (0.62 * key + 0.20 * fillL + 0.18 * rim);
      // Half-vector sheen: a machined face catches a tight highlight, which is
      // what separates a metal part from a flat-shaded polygon.
      const half = norm3([
        light[0] + (eye[0] - cx), light[1] + (eye[1] - cy), light[2] + (eye[2] - cz),
      ]);
      const spec = Math.pow(Math.max(0, dot3(n, half)), specPow) * specular;
      const f = meshFog ?? fogK(d);
      items.push({
        d, kind: 0, alpha: ma,
        fill: shade(base, lit * (0.25 + 0.75 * f) + (1 - f) * 0.02, spec * 190 * f),
        pts: [[a.x, a.y], [b.x, b.y], [c.x, c.y]],
      });
    }
    for (const [p, q] of m.edges) {
      const a = proj(tf(p)), b = proj(tf(q));
      if (!a.vis || !b.vis) continue;
      items.push({ d: (a.d + b.d) / 2, kind: 1, alpha: ma, pts: [[a.x, a.y], [b.x, b.y]] });
    }
  }

  items.sort((p, q) => q.d - p.d);

  ctx.save();
  for (const it of items) {
    if (it.kind === 0) {
      // No shadow on faces: the blurred seam of every triangle shows through
      // as a radial fan on a flat face. Glow belongs to the edges.
      ctx.shadowBlur = 0;
      ctx.globalAlpha = clamp(it.alpha);
      ctx.fillStyle = it.fill;
      ctx.beginPath();
      ctx.moveTo(it.pts[0][0], it.pts[0][1]);
      ctx.lineTo(it.pts[1][0], it.pts[1][1]);
      ctx.lineTo(it.pts[2][0], it.pts[2][1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = it.fill;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 18; } else ctx.shadowBlur = 0;
      ctx.globalAlpha = clamp(it.alpha * (edgeAlpha + 0.4 * (1 - clamp(it.d / 12))));
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(it.pts[0][0], it.pts[0][1]);
      ctx.lineTo(it.pts[1][0], it.pts[1][1]);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/**
 * A soft pool of shade where a solid meets the floor. Drawn before the solids,
 * it is what stops a floating part from looking pasted on the background.
 */
export function contactShadow(ctx, proj, { pos = [0, 0, 0], r = 2.4, alpha = 0.5, squash = 0.32, color = '0,0,0' } = {}) {
  const p = proj(pos);
  if (!p.vis || alpha <= 0) return;
  const rx = Math.max(2, r * p.s);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(1, squash);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(${color},${clamp(alpha)})`);
  g.addColorStop(0.55, `rgba(${color},${clamp(alpha * 0.45)})`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/* ---------- layers and cuts ---------- */

export function layer(w, h) {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext('2d') };
}

function blit(ctx, src, { x = 0, y = 0, w, h, alpha = 1, scale = 1, cx, cy, rot = 0 } = {}) {
  const W = w ?? src.width, H = h ?? src.height;
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  const px = cx ?? (x + W / 2), py = cy ?? (y + H / 2);
  ctx.translate(px, py);
  if (rot) ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.drawImage(src, -W / 2, -H / 2, W, H);
  ctx.restore();
}

/** Additive band of light across a frame, used on cuts and reveals. */
export function streak(ctx, W, H, x, { w = 220, color = 'rgba(150,245,255,', alpha = 0.35, vertical = true } = {}) {
  const g = vertical
    ? ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
    : ctx.createLinearGradient(0, x - w / 2, 0, x + w / 2);
  g.addColorStop(0, color + '0)');
  g.addColorStop(0.5, color + alpha + ')');
  g.addColorStop(1, color + '0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  if (vertical) ctx.fillRect(x - w / 2, 0, w, H);
  else ctx.fillRect(0, x - w / 2, W, w);
  ctx.restore();
}

/**
 * Composite a cut between two rendered layers.
 * kind: whip | zoom | wipe | glitch | iris | dissolve
 */
export function transition(ctx, W, H, kind, p, A, B, dir = 1) {
  const u = clamp(p);
  if (u <= 0) { ctx.drawImage(A, 0, 0); return; }
  if (u >= 1) { ctx.drawImage(B, 0, 0); return; }

  if (kind === 'whip') {
    const e = ease.inOutQuint(u);
    const out = -dir * e * W * 1.02;
    const inn = dir * (W - e * W * 1.02) - dir * W * 0.02;
    ctx.save();
    for (let k = 3; k >= 1; k--) {
      ctx.globalAlpha = 0.16 * (4 - k);
      ctx.drawImage(A, out + dir * k * 70, 0);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(A, out, 0);
    for (let k = 1; k <= 3; k++) {
      ctx.globalAlpha = 0.16 * k;
      ctx.drawImage(B, inn - dir * k * 70, 0);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(B, inn, 0);
    ctx.restore();
    streak(ctx, W, H, dir > 0 ? W * (1 - e) : W * e, { w: 260, alpha: 0.30 * Math.sin(Math.PI * u) });
    return;
  }

  if (kind === 'zoom') {
    const e = ease.inOutQuint(u);
    blit(ctx, A, { cx: W / 2, cy: H / 2, scale: 1 + 0.85 * e, alpha: 1 - ease.inQuad(u) });
    blit(ctx, B, { cx: W / 2, cy: H / 2, scale: lerp(0.58, 1, ease.outQuart(u)), alpha: ease.inOutQuad(u) });
    const a = 0.22 * Math.sin(Math.PI * u);
    if (a > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(150,240,255,${a})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    return;
  }

  if (kind === 'wipe') {
    ctx.drawImage(A, 0, 0);
    const e = ease.inOutCubic(u);
    const edge = W * (1 + 0.35) * e - W * 0.18;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(edge, 0);
    ctx.lineTo(edge - H * 0.30, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(B, 0, 0);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(edge - 120, 0, edge + 40, 0);
    g.addColorStop(0, 'rgba(63,216,242,0)');
    g.addColorStop(0.7, `rgba(160,246,255,${0.45 * Math.sin(Math.PI * u)})`);
    g.addColorStop(1, 'rgba(63,216,242,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(edge - 120, 0);
    ctx.lineTo(edge + 40, 0);
    ctx.lineTo(edge + 40 - H * 0.30, H);
    ctx.lineTo(edge - 120 - H * 0.30, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  if (kind === 'glitch') {
    ctx.drawImage(A, 0, 0);
    const slices = 14;
    const step = 1 / 22;
    const seed = Math.floor(u / step);
    for (let i = 0; i < slices; i++) {
      const y = (i / slices) * H;
      const h = H / slices + 2;
      const off = (noise2(i * 3.1, seed * 0.7, 21) * 190 + noise2(seed * 0.3, i, 5) * 60) * Math.sin(Math.PI * u);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y, W, h);
      ctx.clip();
      ctx.globalAlpha = 0.25 + 0.75 * u;
      ctx.drawImage(B, off, 0);
      ctx.restore();
    }
    for (let k = 0; k < 5; k++) {
      const y = fract(noise2(k, seed, 31) * 0.5 + 0.5) * H;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = k % 2 ? 'rgba(63,216,242,0.16)' : 'rgba(255,180,58,0.10)';
      ctx.fillRect(0, y, W, 2 + (k % 3) * 5);
      ctx.restore();
    }
    return;
  }

  if (kind === 'iris') {
    ctx.drawImage(A, 0, 0);
    const maxR = Math.hypot(W, H) * 0.62;
    const r = maxR * ease.inOutCubic(u);
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r, 0, TAU);
    ctx.clip();
    ctx.drawImage(B, 0, 0);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.max(0, r - 90), W / 2, H / 2, r + 6);
    g.addColorStop(0, 'rgba(120,240,255,0)');
    g.addColorStop(0.8, `rgba(150,245,255,${0.30 * Math.sin(Math.PI * u)})`);
    g.addColorStop(1, 'rgba(63,216,242,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r + 8, 0, TAU);
    ctx.fill();
    ctx.restore();
    return;
  }

  // dissolve
  ctx.drawImage(A, 0, 0);
  ctx.save();
  ctx.globalAlpha = ease.inOutQuad(u);
  ctx.drawImage(B, 0, 0);
  ctx.restore();
}

/* ---------- light and air ---------- */

const bloomPads = new Map();
/** Cheap high-pass bloom: downscale, add back with 'lighter'. */
export function bloomFrom(ctx, src, { strength = 0.3, size = 0.16 } = {}) {
  const W = src.width, H = src.height;
  const sw = Math.max(16, Math.round(W * size)), sh = Math.max(9, Math.round(H * size));
  const key = sw + 'x' + sh;
  let pad = bloomPads.get(key);
  if (!pad) {
    pad = { a: createCanvas(sw, sh), b: createCanvas(Math.max(8, sw >> 1), Math.max(5, sh >> 1)) };
    bloomPads.set(key, pad);
  }
  const a = pad.a.getContext('2d'), b = pad.b.getContext('2d');
  a.clearRect(0, 0, pad.a.width, pad.a.height);
  a.drawImage(src, 0, 0, pad.a.width, pad.a.height);
  b.clearRect(0, 0, pad.b.width, pad.b.height);
  b.drawImage(pad.a, 0, 0, pad.b.width, pad.b.height);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = strength;
  ctx.drawImage(pad.b, 0, 0, W, H);
  ctx.globalAlpha = strength * 0.55;
  ctx.drawImage(pad.a, 0, 0, W, H);
  ctx.restore();
}

export function vignette(ctx, W, H, amount = 0.55, inner = 0.42) {
  if (amount <= 0) return;
  const g = ctx.createRadialGradient(W / 2, H * 0.48, H * inner, W / 2, H * 0.5, Math.hypot(W, H) * 0.62);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.7, `rgba(0,0,0,${amount * 0.35})`);
  g.addColorStop(1, `rgba(0,0,0,${amount})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

export function flash(ctx, W, H, a, color = '200,245,255') {
  if (a <= 0.002) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(${color},${clamp(a)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** Volumetric god rays fanning out of a point. */
export function lightRays(ctx, W, H, o = {}) {
  const {
    x = W * 0.5, y = H * 0.1, count = 9, len = H * 1.5,
    angle = Math.PI / 2, spread = 0.9, color = '120,235,255', alpha = 0.10, t = 0,
  } = o;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const a = angle + (i / (count - 1) - 0.5) * spread + Math.sin(t * 0.35 + i * 1.7) * 0.02;
    const w = 8 + 6 * (0.5 + 0.5 * Math.sin(t * 0.8 + i * 2.1));
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    const nx = Math.cos(a + Math.PI / 2) * w, ny = Math.sin(a + Math.PI / 2) * w;
    const g = ctx.createLinearGradient(x, y, ex, ey);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.45, `rgba(${color},${alpha * 0.35})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - nx, y - ny);
    ctx.lineTo(x + nx, y + ny);
    ctx.lineTo(ex + nx * 3.2, ey + ny * 3.2);
    ctx.lineTo(ex - nx * 3.2, ey - ny * 3.2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Anamorphic flare: horizontal bar plus a soft core. */
export function flare(ctx, x, y, size = 200, color = '150,240,255', a = 0.5) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(x - size, y, x + size, y);
  g.addColorStop(0, `rgba(${color},0)`);
  g.addColorStop(0.45, `rgba(${color},${a * 0.55})`);
  g.addColorStop(0.5, `rgba(255,255,255,${a})`);
  g.addColorStop(0.55, `rgba(${color},${a * 0.55})`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - size, y - size * 0.014, size * 2, size * 0.028);
  const rg = ctx.createRadialGradient(x, y, 0, x, y, size * 0.22);
  rg.addColorStop(0, `rgba(255,255,255,${a * 0.85})`);
  rg.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.22, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Deterministic drifting dust, drawn additively. */
export function particles(ctx, W, H, t, o = {}) {
  const {
    n = 48, seed = 1, size = 2.4, color = '#B6EEFF', alpha = 0.45,
    drift = 0.5, rise = 26, span = 1,
  } = o;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const rx = noise2(i * 1.7, seed, 2) * 0.5 + 0.5;
    const ry = noise2(i * 2.9, seed + 3, 4) * 0.5 + 0.5;
    const px = ((rx * W + t * drift * 40 + Math.sin(t * 0.6 + i) * 18) % W + W) % W;
    const py = (((ry * H - t * rise * (0.4 + 0.6 * (ry))) % (H * span)) + H * span) % (H * span)
      - (H * span - H) * 0.5;
    const s = size * (0.35 + 0.9 * (noise2(i * 1.1, seed + 7, 6) * 0.5 + 0.5));
    const a = alpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.6 + i * 1.3)));
    ctx.globalAlpha = clamp(a);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.4, s), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Speed lines converging on the centre — motion at the edge of the frame. */
export function speedLines(ctx, W, H, t, o = {}) {
  const { n = 34, seed = 2, inner = 0.36, color = '#9FD8F0', alpha = 0.22, cx = W / 2, cy = H / 2 } = o;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + noise2(i, seed, 3) * 0.2 + t * 0.12;
    const r0 = Math.min(W, H) * (inner + 0.16 * (noise2(i * 3, seed, 5) * 0.5 + 0.5));
    const r1 = r0 + 120 + 220 * (noise2(i * 1.7, seed + 2, 7) * 0.5 + 0.5);
    const a2 = alpha * (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 3 + i)));
    ctx.globalAlpha = clamp(a2);
    ctx.lineWidth = 1.4 + 1.6 * (0.5 + 0.5 * noise2(i, seed + 9, 9));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();
}


/* ---------- type ---------- */

/**
 * One big line, auto-fitted: `maxW` shrinks the type instead of letting a
 * headline run out of frame. `ghost` leaves a dim echo behind it.
 * Returns the size actually used, so a caller can place a rule under it.
 */
export function headline(ctx, str, x, y, o = {}) {
  const {
    size = 96, family = TECH, weight = 600, color = C.ink, ls = 0,
    align = 'left', maxW = 0, a = 1, ghost = null, ghostDx = 7,
  } = o;
  let s = size;
  if (maxW > 0) {
    const w = measure(ctx, str, s, weight, family, ls);
    if (w > maxW) s = Math.max(16, Math.floor((s * maxW) / w));
  }
  if (a <= 0) return s;
  if (ghost) {
    drawText(ctx, str, x + ghostDx, y, { size: s, family, weight, color: ghost, align, ls, a: 0.20 * a });
  }
  drawText(ctx, str, x, y, { size: s, family, weight, color, align, ls, a });
  return s;
}

/**
 * Per-word reveal: word i rises into place `gap` seconds after word i-1 and
 * fades in. `t` is seconds into the shot, so a re-render is frame-identical.
 */
export function reveal(ctx, str, x, y, o = {}) {
  const {
    t = 0, start = 0, gap = 0.08, dur = 0.6, size = 96, family = TECH,
    weight = 600, color = C.ink, ls = 0, align = 'left', a = 1, rise = 0.42,
  } = o;
  const words = str.split(/\s+/).filter(Boolean);
  if (!words.length) return;
  const space = measure(ctx, ' ', size, weight, family, 0) + ls;
  const widths = words.map(w => measure(ctx, w, size, weight, family, ls));
  const total = widths.reduce((s, v) => s + v, 0) + space * (words.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  words.forEach((w, i) => {
    const u = stagger(t, i, { start, gap, dur });
    if (u > 0) {
      drawText(ctx, w, cx, y + (1 - u) * size * rise, {
        size, family, weight, color, ls, a: a * clamp(u * 1.8),
      });
    }
    cx += widths[i] + space;
  });
}
