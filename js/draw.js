// رسم العناصر: كل عنصر صندوق {x,y (المركز), w, h, rot} بوحدات نقاط PDF
import { S, ar } from './core.js';
import { parse, layout } from './math.js';

const TAU = Math.PI * 2;
const measureCtx = document.createElement('canvas').getContext('2d');
const arabicRe = /[\u0621-\u064A\u0671-\u06D3]/, latinRe = /[A-Za-z]/;
// السطر الإنجليزي الخالص يبقى من اليسار إلى اليمين بأرقامه
const isLtr = l => latinRe.test(l) && !arabicRe.test(l);
const fontStr = o => `${o.bold ? 700 : 400} ${o.size}px "${o.font}", "Noto Naskh Arabic", sans-serif`;
const lines = o => o.text.split('\n').map(l => (o.digits && !isLtr(l) ? ar(l) : l));

export function loadFonts(family) {
  return Promise.all([400, 700].map(w => document.fonts.load(`${w} 20px "${family}"`, 'أبجد abc ١٢٣'))).catch(() => {});
}

// إعادة حساب أبعاد النص والمعادلة والختم
export function fit(o) {
  if (o.type === 'text' || o.type === 'wm') {
    measureCtx.font = fontStr(o);
    o.w = Math.max(...lines(o).map(l => measureCtx.measureText(l).width), o.size) + o.size * 0.4;
    o.h = lines(o).length * o.size * 1.6;
  } else if (o.type === 'eq') {
    const b = layout(measureCtx, parse(o.text), o.size, o.font);
    o.w = b.w + o.size * 0.4; o.h = b.a + b.d + o.size * 0.4;
  }
  return o;
}

function poly(c, pts, close = true) { c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0], p[1])); if (close) c.closePath(); }
function regular(n, w, h, start = -Math.PI / 2) { return Array.from({ length: n }, (_, i) => [Math.cos(start + i * TAU / n) * w / 2, Math.sin(start + i * TAU / n) * h / 2]); }
function paint(c, o) { if (o.fill && o.fill !== 'none') { c.save(); c.globalAlpha *= 0.25; c.fillStyle = o.fill; c.fill(); c.restore(); } c.stroke(); }
function label(c, text, x, y, size, o) { c.save(); c.fillStyle = o.color; c.font = `${size}px "Cairo", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.fillText(text, x, y); c.restore(); }
function arrowHead(c, x, y, ang, s) { c.beginPath(); c.moveTo(x - s * Math.cos(ang - 0.45), y - s * Math.sin(ang - 0.45)); c.lineTo(x, y); c.lineTo(x - s * Math.cos(ang + 0.45), y - s * Math.sin(ang + 0.45)); c.stroke(); }
const seg = (c, a, b, d, e) => { c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); };
function hidden(c, fn) { c.save(); c.setLineDash([5, 4]); fn(); c.restore(); }
const ell = (c, x, y, rx, ry, a0 = 0, a1 = TAU) => { c.beginPath(); c.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, a0, a1); c.stroke(); };

export const SHAPES = {
  line: ['خط مستقيم', (c, o, w) => seg(c, -w / 2, 0, w / 2, 0)],
  arrow: ['سهم', (c, o, w) => { seg(c, -w / 2, 0, w / 2, 0); arrowHead(c, w / 2, 0, 0, 8 + o.width * 2); }],
  rect: ['مستطيل', (c, o, w, h) => { c.beginPath(); c.rect(-w / 2, -h / 2, w, h); paint(c, o); }],
  square: ['مربع', (c, o, w, h) => { c.beginPath(); c.rect(-w / 2, -h / 2, w, h); paint(c, o); }],
  circle: ['دائرة', (c, o, w, h) => { c.beginPath(); c.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); paint(c, o); c.fillStyle = o.color; c.beginPath(); c.arc(0, 0, o.width, 0, TAU); c.fill(); }],
  ellipse: ['قطع ناقص', (c, o, w, h) => { c.beginPath(); c.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); paint(c, o); }],
  triangle: ['مثلث', (c, o, w, h) => { poly(c, [[w * 0.15, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]); paint(c, o); }],
  polygon: ['مضلع منتظم', (c, o, w, h) => { poly(c, regular(o.sides || 5, w, h)); paint(c, o); }],
  star: ['نجمة', (c, o, w, h) => { poly(c, Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.21 : 0.5, a = -Math.PI / 2 + i * Math.PI / 5; return [Math.cos(a) * w * r, Math.sin(a) * h * r]; })); paint(c, o); }],
  heart: ['قلب', (c, o, w, h) => { c.beginPath(); c.moveTo(0, h / 2); c.bezierCurveTo(-w * 0.75, h * 0.02, -w * 0.45, -h * 0.75, 0, -h * 0.22); c.bezierCurveTo(w * 0.45, -h * 0.75, w * 0.75, h * 0.02, 0, h / 2); paint(c, o); }],
  rtri: ['مثلث قائم الزاوية', (c, o, w, h) => { poly(c, [[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]); paint(c, o); const s = Math.min(w, h) * 0.14; poly(c, [[w / 2 - s, h / 2], [w / 2 - s, h / 2 - s], [w / 2, h / 2 - s]], false); c.stroke(); }],
  isosceles: ['مثلث متساوي الساقين', (c, o, w, h) => { poly(c, [[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]); paint(c, o); for (const s of [-1, 1]) seg(c, s * w / 4 - 5, -3 * s, s * w / 4 + 5, 3 * s); }],
  parallelogram: ['متوازي أضلاع', (c, o, w, h) => { poly(c, [[-w * 0.28, -h / 2], [w / 2, -h / 2], [w * 0.28, h / 2], [-w / 2, h / 2]]); paint(c, o); }],
  trapezoid: ['شبه منحرف', (c, o, w, h) => { poly(c, [[-w * 0.28, -h / 2], [w * 0.28, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]); paint(c, o); }],
  rhombus: ['معين', (c, o, w, h) => { poly(c, [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]]); paint(c, o); }],
  hexagon: ['سداسي منتظم', (c, o, w, h) => { poly(c, regular(6, w, h, 0)); paint(c, o); }],
  axes: ['محورا الإحداثيات', (c, o, w, h) => {
    const u = Math.max(8, Math.min(w, h) / 12), nx = Math.floor((w / 2 - 6) / u), ny = Math.floor((h / 2 - 6) / u), f = Math.min(u * 0.55, 12);
    c.save(); c.globalAlpha *= 0.18; c.lineWidth = 0.7;
    for (let i = -nx; i <= nx; i++) seg(c, i * u, -ny * u, i * u, ny * u);
    for (let j = -ny; j <= ny; j++) seg(c, -nx * u, j * u, nx * u, j * u);
    c.restore();
    seg(c, -w / 2, 0, w / 2, 0); seg(c, 0, h / 2, 0, -h / 2);
    arrowHead(c, w / 2, 0, 0, 7); arrowHead(c, -w / 2, 0, Math.PI, 7); arrowHead(c, 0, -h / 2, -Math.PI / 2, 7); arrowHead(c, 0, h / 2, Math.PI / 2, 7);
    for (let i = -nx; i <= nx; i++) if (i) { seg(c, i * u, -2, i * u, 2); label(c, ar(i), i * u, f * 0.9, f, o); }
    for (let j = -ny; j <= ny; j++) if (j) { seg(c, -2, j * u, 2, j * u); label(c, ar(-j), -f, j * u, f, o); }
    label(c, 'س', w / 2 - 5, -f, f * 1.3, o); label(c, 'ص', f, -h / 2 + 6, f * 1.3, o); label(c, 'و', -f * 0.7, f * 0.8, f, o);
  }],
  numberline: ['خط الأعداد', (c, o, w) => {
    const n = o.n || 5, u = (w - 24) / (2 * n), f = Math.min(13, u * 0.6);
    seg(c, -w / 2, 0, w / 2, 0); arrowHead(c, w / 2, 0, 0, 8); arrowHead(c, -w / 2, 0, Math.PI, 8);
    for (let i = -n; i <= n; i++) { seg(c, i * u, -5, i * u, 5); label(c, ar(i), i * u, 16, f, o); }
  }],
  protractor: ['منقلة', (c, o, w, h) => {
    const r = Math.min(w / 2, h), cy = h / 2;
    c.beginPath(); c.arc(0, cy, r, Math.PI, 0); c.closePath(); c.save(); c.fillStyle = '#bae6fd'; c.globalAlpha *= 0.3; c.fill(); c.restore(); c.stroke();
    c.save(); c.lineWidth = Math.max(0.5, r / 300);
    for (let d = 0; d <= 180; d++) {
      const a = -d * Math.PI / 180, len = d % 10 === 0 ? r * 0.1 : d % 5 === 0 ? r * 0.07 : r * 0.04;
      seg(c, Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len));
      if (d % 10 === 0 && r > 70) label(c, ar(d), Math.cos(a) * r * 0.81, cy + Math.sin(a) * r * 0.81 - (d === 0 || d === 180 ? r * 0.04 : 0), r * 0.055, o);
    }
    c.restore(); seg(c, -8, cy, 8, cy); seg(c, 0, cy, 0, cy - 10);
  }],
  ruler: ['مسطرة', (c, o, w, h) => {
    c.beginPath(); c.rect(-w / 2, -h / 2, w, h); c.save(); c.fillStyle = '#fde68a'; c.globalAlpha *= 0.45; c.fill(); c.restore(); c.stroke();
    const mm = 72 / 25.4, x0 = w / 2 - 8; c.save(); c.lineWidth = 0.6;
    for (let i = 0; i * mm <= w - 16; i++) {
      const x = x0 - i * mm; seg(c, x, -h / 2, x, -h / 2 + (i % 10 === 0 ? h * 0.35 : i % 5 === 0 ? h * 0.25 : h * 0.15));
      if (i % 10 === 0) label(c, ar(i / 10), x, -h / 2 + h * 0.55, Math.min(11, h * 0.25), o);
    }
    c.restore(); label(c, 'سم', -w / 2 + 14, h / 2 - 8, 9, o);
  }],
  compass: ['فرجار', (c, o, w, h) => {
    const top = [0, -h / 2], l = [w / 2, h / 2], p = [-w / 2, h / 2];
    seg(c, ...top, ...l); seg(c, ...top, ...p); c.beginPath(); c.arc(top[0], top[1], 5, 0, TAU); c.stroke(); seg(c, 0, -h / 2 - 14, 0, -h / 2 - 5);
    hidden(c, () => seg(c, ...p, ...l));
    c.fillStyle = o.color; c.beginPath(); c.arc(p[0], p[1], 3, 0, TAU); c.fill(); label(c, '✎', l[0], l[1] + 8, 14, o);
    label(c, `نق = ${ar((w / 72 * 2.54).toFixed(1))} سم`, 0, h / 2 + 14, 11, o);
  }],
  angle: ['زاوية مع قياسها', (c, o, w, h) => {
    const a = (o.angle ?? 60) * Math.PI / 180, r = Math.min(w, h * 2) / 2, x = 0, y = h / 2;
    const e = [x + r * Math.cos(-a), y + r * Math.sin(-a)];
    seg(c, x, y, x + r, y); seg(c, x, y, ...e); arrowHead(c, x + r, y, 0, 7); arrowHead(c, ...e, -a, 7);
    const ra = r * 0.25;
    if (Math.round(o.angle) === 90) { poly(c, [[ra * 0.7, y], [ra * 0.7, y - ra * 0.7], [0, y - ra * 0.7]], false); c.stroke(); }
    else { c.beginPath(); c.arc(x, y, ra, -a, 0); c.stroke(); }
    label(c, `${ar(Math.round(o.angle ?? 60))}°`, x + Math.cos(-a / 2) * ra * 1.8, y + Math.sin(-a / 2) * ra * 1.8, Math.max(10, r * 0.11), o);
  }],
  arc: ['قوس', (c, o, w) => { const a = (o.angle ?? 120) * Math.PI / 180; c.beginPath(); c.arc(0, 0, w / 2, -Math.PI / 2 - a / 2, -Math.PI / 2 + a / 2); c.stroke(); }],
  sector: ['قطاع دائري', (c, o, w) => { const a = (o.angle ?? 90) * Math.PI / 180; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, w / 2, -Math.PI / 2 - a / 2, -Math.PI / 2 + a / 2); c.closePath(); paint(c, o); label(c, `${ar(Math.round(o.angle ?? 90))}°`, 0, -w * 0.18, Math.max(10, w * 0.07), o); }],
  grid: ['شبكة مربعات', (c, o, w, h) => { const u = 20; c.save(); c.lineWidth = 0.7; for (let x = -w / 2; x <= w / 2 + 0.1; x += u) seg(c, x, -h / 2, x, h / 2); for (let y = -h / 2; y <= h / 2 + 0.1; y += u) seg(c, -w / 2, y, w / 2, y); c.restore(); }],
  cube: ['مكعب', (c, o, w, h) => box3d(c, o, w, h)],
  cuboid: ['متوازي مستطيلات', (c, o, w, h) => box3d(c, o, w, h)],
  cylinder: ['أسطوانة', (c, o, w, h) => { const ry = Math.min(h * 0.14, w * 0.2), t = -h / 2 + ry, b = h / 2 - ry; ell(c, 0, t, w / 2, ry); ell(c, 0, b, w / 2, ry, 0, Math.PI); hidden(c, () => ell(c, 0, b, w / 2, ry, Math.PI, TAU)); seg(c, -w / 2, t, -w / 2, b); seg(c, w / 2, t, w / 2, b); }],
  cone: ['مخروط', (c, o, w, h) => { const ry = Math.min(h * 0.14, w * 0.2), b = h / 2 - ry; ell(c, 0, b, w / 2, ry, 0, Math.PI); hidden(c, () => { ell(c, 0, b, w / 2, ry, Math.PI, TAU); seg(c, 0, -h / 2, 0, b); seg(c, 0, b, w / 2, b); }); seg(c, -w / 2, b, 0, -h / 2); seg(c, w / 2, b, 0, -h / 2); }],
  pyramid: ['هرم رباعي', (c, o, w, h) => { const A = [-w / 2, h / 2], B = [w * 0.22, h / 2], C = [w / 2, h * 0.22], D = [-w * 0.22, h * 0.22], T = [0, -h / 2]; poly(c, [A, B, C], false); c.stroke(); for (const P of [A, B, C]) seg(c, ...T, ...P); hidden(c, () => { poly(c, [A, D, C], false); c.stroke(); seg(c, ...T, ...D); }); }],
  sphere: ['كرة', (c, o, w, h) => { c.beginPath(); c.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); paint(c, o); ell(c, 0, 0, w / 2, h * 0.15, 0, Math.PI); hidden(c, () => ell(c, 0, 0, w / 2, h * 0.15, Math.PI, TAU)); c.fillStyle = o.color; c.beginPath(); c.arc(0, 0, o.width, 0, TAU); c.fill(); }],
};
function box3d(c, o, w, h) {
  const dx = w * 0.26, dy = h * 0.26;
  const F = [[-w / 2, -h / 2 + dy], [w / 2 - dx, -h / 2 + dy], [w / 2 - dx, h / 2], [-w / 2, h / 2]];
  const B = F.map(p => [p[0] + dx, p[1] - dy]);
  poly(c, F); c.stroke();
  poly(c, [F[0], B[0], B[1], B[2], F[2]], false); c.stroke(); seg(c, ...F[1], ...B[1]);
  hidden(c, () => { poly(c, [B[0], B[3], B[2]], false); c.stroke(); seg(c, ...F[3], ...B[3]); });
}

export const squareLike = ['square', 'circle', 'cube', 'sphere', 'hexagon'];
export const defaultSize = k => ({ line: [160, 20], arrow: [160, 20], axes: [260, 260], numberline: [320, 44], protractor: [260, 130], ruler: [15 * 72 / 2.54 + 16, 42], compass: [90, 130], angle: [160, 90], arc: [160, 160], sector: [160, 160], grid: [200, 200], cuboid: [180, 110], cylinder: [100, 150], cone: [110, 140], parallelogram: [170, 100], trapezoid: [170, 100], rtri: [150, 110] }[k] || [120, 120]);

export function drawObject(c, o) {
  c.save();
  c.translate(o.x, o.y); c.rotate(o.rot || 0);
  c.globalAlpha = o.opacity ?? 1;
  c.strokeStyle = c.fillStyle = o.color || '#111';
  c.lineWidth = o.width || 2; c.lineCap = c.lineJoin = 'round';
  const w = o.w, h = o.h;
  if (o.type === 'path') {
    if (o.hl) { c.globalAlpha = 0.38; c.globalCompositeOperation = 'multiply'; if (o.dark) c.globalCompositeOperation = 'source-over'; }
    const P = o.pts.map(p => [p[0] * w - w / 2, p[1] * h - h / 2]);
    c.beginPath(); c.moveTo(...P[0]);
    for (let i = 1; i < P.length - 1; i++) c.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    c.lineTo(P[P.length - 1][0] + 0.01, P[P.length - 1][1]); c.stroke();
    for (const s of o.more || []) { c.beginPath(); s.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0] * w - w / 2, p[1] * h - h / 2)); c.stroke(); }
  } else if (o.type === 'shape') SHAPES[o.kind][1](c, o, w, h);
  else if (o.type === 'erase' || o.type === 'cover') {
    c.fillRect(-w / 2, -h / 2, w, h);
    if (o.type === 'cover') { c.strokeStyle = '#94a3b8'; c.lineWidth = 1.5; c.strokeRect(-w / 2, -h / 2, w, h); label(c, 'اضغط للكشف', 0, 0, Math.min(16, h * 0.5, w / 7), { color: '#475569' }); }
  } else if (o.type === 'text' || o.type === 'wm') {
    if (o.bg && o.bg !== 'none') { c.save(); c.fillStyle = o.bg; c.fillRect(-w / 2, -h / 2, w, h); c.restore(); }
    c.font = fontStr(o); c.textBaseline = 'middle'; c.textAlign = o.align;
    const x = o.align === 'right' ? w / 2 - o.size * 0.2 : o.align === 'left' ? -w / 2 + o.size * 0.2 : 0;
    lines(o).forEach((l, i) => { c.direction = isLtr(l) ? 'ltr' : 'rtl'; c.fillText(l, x, -h / 2 + o.size * 1.6 * (i + 0.5)); });
  } else if (o.type === 'eq') {
    const b = layout(c, parse(o.text), o.size, o.font);
    b.draw(c, -b.w / 2, -h / 2 + o.size * 0.2 + b.a);
  } else if (o.type === 'image') {
    const a = S.assets.get(o.asset); if (a?.img) c.drawImage(a.img, -w / 2, -h / 2, w, h);
  } else if (o.type === 'stamp') {
    const s = Math.min(w, h); c.lineWidth = s * 0.035; c.globalAlpha = 0.85;
    c.beginPath(); c.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); c.stroke(); c.lineWidth = s * 0.012; c.beginPath(); c.ellipse(0, 0, w / 2 - s * 0.07, h / 2 - s * 0.07, 0, 0, TAU); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
    const rows = ar(o.text).split('\n'), fs = Math.min(h / (rows.length + 2.2), h * 0.2);
    rows.forEach((t, i) => { c.font = `700 ${fs}px "Cairo", sans-serif`; c.fillText(t, 0, (i - (rows.length - 1) / 2) * fs * 1.5, w * 0.76); });
  }
  c.restore();
}

export function drawObjects(c, objects, { covers = true } = {}) {
  for (const o of objects) if (!(o.type === 'cover' && (!covers || o.open))) drawObject(c, o);
}
