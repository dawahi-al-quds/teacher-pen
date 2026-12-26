// محرك معادلات عربية: يُكتب من اليمين إلى اليسار
// الصيغة: كسر{..}{..}  جذر{..}  جذر[٣]{..}  ^{..}  _{..}  نها{..}  مج{من}{إلى}  تكامل{من}{إلى}  متجه{..}  ( )  [ ]  | |
import { ar } from './core.js';

const KEYWORDS = ['كسر', 'جذر', 'نها', 'مج', 'تكامل', 'متجه'];
const OPS = { '-': '−', '*': '×', '/': '÷', '=': '=', '+': '+', '×': '×', '÷': '÷', '±': '±', '≤': '≤', '≥': '≥', '<': '<', '>': '>', '≠': '≠', '≈': '≈', '←': '←', '∈': '∈', '∪': '∪', '∩': '∩', '⊂': '⊂', '∥': '∥', '⊥': '⊥', '−': '−', '⇒': '⇐', '⇔': '⇔' };
// رموز تنعكس في الكتابة من اليمين إلى اليسار
const MIRROR = { '<': '>', '>': '<', '≤': '≥', '≥': '≤', '∈': '∋', '⊂': '⊃' };

export function parse(src) {
  let i = 0;
  const s = src.replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').replace(/->/g, '←');
  const group = () => {
    while (s[i] === ' ') i++;
    if (s[i] === '{') { i++; const r = seq('}'); i++; return r; }
    const a = atom(); return { t: 'row', items: a ? [a] : [] };
  };
  function atom() {
    const c = s[i];
    if (c === undefined) return null;
    for (const k of KEYWORDS) if (s.startsWith(k, i) && /[{\[]/.test(s[i + k.length] || '')) {
      i += k.length;
      if (k === 'كسر') { const n = group(); return { t: 'frac', n, d: group() }; }
      if (k === 'جذر') { let idx = null; if (s[i] === '[') { i++; idx = seq(']'); i++; } return { t: 'root', idx, x: group() }; }
      if (k === 'نها') return { t: 'under', op: 'نها', lo: group(), hi: null };
      if (k === 'مج' || k === 'تكامل') { const lo = group(); return { t: 'under', op: k === 'مج' ? 'مجـ' : '∫', lo, hi: group() }; }
      if (k === 'متجه') return { t: 'vec', x: group() };
    }
    if (c === '(' || c === '[' || c === '|') {
      i++; const close = c === '(' ? ')' : c === '[' ? ']' : '|';
      const x = seq(close); const closed = s[i] === close; if (closed) i++;
      return { t: 'fence', open: c, x, closed };
    }
    if (c === '{') { i++; const r = seq('}'); i++; return r; }
    const n = /^[0-9٠-٩]+([.,٫][0-9٠-٩]+)?/.exec(s.slice(i));
    if (n) { i += n[0].length; return { t: 'txt', v: ar(n[0]).replace(',', '٫'), num: true }; }
    if (OPS[c]) { i++; return { t: 'op', v: OPS[c] }; }
    if (/[\u0621-\u065F\u0671-\u06D3A-Za-z]/.test(c)) {
      let j = i + 1;
      while (j < s.length && /[\u0621-\u065F\u0671-\u06D3A-Za-z]/.test(s[j]) && !KEYWORDS.some(k => s.startsWith(k, j) && s[j + k.length] === '{')) j++;
      const v = s.slice(i, j); i = j; return { t: 'txt', v };
    }
    i++; return { t: 'txt', v: c };
  }
  function seq(end) {
    const items = [];
    while (i < s.length && s[i] !== end) {
      const c = s[i];
      if (c === ' ') { i++; continue; }
      if (c === '}' || c === ')' || c === ']') { i++; items.push({ t: 'txt', v: c }); continue; }
      if (c === '^' || c === '_') {
        i++; const arg = group();
        let base = items.pop() || { t: 'row', items: [] };
        if (base.t !== 'script') base = { t: 'script', base, sup: null, sub: null };
        base[c === '^' ? 'sup' : 'sub'] = arg; items.push(base); continue;
      }
      const a = atom(); if (a) items.push(a);
    }
    return { t: 'row', items };
  }
  return seq();
}

// يعيد {w, a (فوق خط الأساس), d (تحته), draw(ctx, x, y)} حيث x الحافة اليسرى
export function layout(ctx, node, size, family) {
  const font = s => `${s}px "${family}", "Noto Naskh Arabic", "Amiri", serif`;
  const lw = Math.max(0.8, size / 16);
  const text = (v, s = size, mirrorX = false) => {
    ctx.font = font(s); ctx.direction = 'rtl';
    const w = ctx.measureText(v).width;
    return { w, a: s * 0.78, d: s * 0.32, draw(c, x, y) {
      c.save(); c.font = font(s); c.direction = /[\u0600-\u06FF]/.test(v) ? 'rtl' : 'ltr'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      if (mirrorX) { c.translate(x + w, y); c.scale(-1, 1); c.fillText(v, 0, 0); } else c.fillText(v, x, y);
      c.restore();
    } };
  };
  const row = boxes => {
    const w = boxes.reduce((t, b) => t + b.w, 0);
    return { w, a: Math.max(size * 0.7, ...boxes.map(b => b.a)), d: Math.max(size * 0.25, ...boxes.map(b => b.d)),
      draw(c, x, y) { let r = x + w; for (const b of boxes) { r -= b.w; b.draw(c, r, y); } } };
  };
  const pad = (b, p) => ({ w: b.w + 2 * p, a: b.a, d: b.d, draw: (c, x, y) => b.draw(c, x + p, y) });
  const L = (n, s = size) => layout(ctx, n, s, family);
  const line = (c, pts) => { c.save(); c.strokeStyle = c.fillStyle; c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); pts.forEach((p, k) => c[k ? 'lineTo' : 'moveTo'](...p)); c.stroke(); c.restore(); };

  switch (node.t) {
    case 'row': return row(node.items.map(n => L(n)));
    case 'txt': return pad(text(node.v), node.num ? size * 0.03 : size * 0.06);
    case 'op': return pad(text(MIRROR[node.v] || node.v), size * 0.22);
    case 'frac': {
      const n = L(node.n, size * 0.92), d = L(node.d, size * 0.92);
      const w = Math.max(n.w, d.w) + size * 0.4, axis = size * 0.3, gap = size * 0.12;
      return { w: w + size * 0.12, a: axis + gap + n.d + n.a, d: -axis + gap + d.a + d.d, draw(c, x, y) {
        x += size * 0.06;
        n.draw(c, x + (w - n.w) / 2, y - axis - gap - n.d);
        d.draw(c, x + (w - d.w) / 2, y - axis + gap + d.a);
        line(c, [[x, y - axis], [x + w, y - axis]]);
      } };
    }
    case 'root': {
      const b = L(node.x), idx = node.idx ? L(node.idx, size * 0.55) : null;
      const hook = size * 0.6, top = b.a + size * 0.18, iw = idx ? Math.max(0, idx.w - hook * 0.3) : 0;
      const w = b.w + hook + size * 0.16 + iw;
      return { w, a: Math.max(top + lw, idx ? top * 0.5 + idx.a + idx.d : 0), d: b.d, draw(c, x, y) {
        const bx = x + size * 0.08; b.draw(c, bx, y);
        const r = bx + b.w;
        line(c, [[bx - size * 0.05, y - top], [r + size * 0.04, y - top], [r + hook * 0.45, y + b.d * 0.8], [r + hook * 0.7, y - top * 0.3], [r + hook, y - top * 0.22]]);
        idx?.draw(c, r + hook * 0.62, y - top * 0.45 - idx.d);
      } };
    }
    case 'script': {
      const b = L(node.base);
      const sup = node.sup && L(node.sup, size * 0.62), sub = node.sub && L(node.sub, size * 0.62);
      const sw = Math.max(sup ? sup.w : 0, sub ? sub.w : 0);
      const up = Math.max(size * 0.4, b.a - size * 0.3), down = size * 0.2;
      // الأس والدليل يسار الأساس
      return { w: b.w + sw, a: Math.max(b.a, sup ? up + sup.a : 0), d: Math.max(b.d, sub ? down + sub.d : 0), draw(c, x, y) {
        b.draw(c, x + sw, y);
        sup?.draw(c, x + sw - sup.w, y - up);
        sub?.draw(c, x + sw - sub.w, y + down);
      } };
    }
    case 'fence': {
      const b = L(node.x), bw = size * (node.open === '|' ? 0.18 : 0.28);
      const a = b.a + size * 0.04, d = b.d + size * 0.04;
      const paren = (c, x, y, right) => { // right: القوس على الجهة اليمنى
        const inner = right ? x + bw * 0.25 : x + bw * 0.75, outer = right ? x + bw * 0.75 : x + bw * 0.25;
        if (node.open === '|') line(c, [[x + bw / 2, y - a], [x + bw / 2, y + d]]);
        else if (node.open === '[') line(c, [[inner, y - a], [outer, y - a], [outer, y + d], [inner, y + d]]);
        else { c.save(); c.strokeStyle = c.fillStyle; c.lineWidth = lw; c.lineCap = 'round'; c.beginPath(); c.moveTo(inner, y - a); c.quadraticCurveTo(outer + (outer - inner) * 0.8, y + (d - a) / 2, inner, y + d); c.stroke(); c.restore(); }
      };
      return { w: b.w + 2 * bw, a, d, draw(c, x, y) { paren(c, x + bw + b.w, y, true); b.draw(c, x + bw, y); if (node.closed) paren(c, x, y, false); } };
    }
    case 'under': {
      const integral = node.op === '∫';
      const op = text(node.op, integral ? size * 1.6 : size, integral);
      const lo = L(node.lo, size * 0.6), hi = node.hi && L(node.hi, size * 0.6);
      const w = Math.max(op.w, lo.w, hi ? hi.w : 0) + size * 0.2;
      const opA = integral ? size * 1.15 : size * 0.7, opD = integral ? size * 0.45 : size * 0.3;
      return { w, a: opA + (hi ? hi.a + hi.d : 0), d: opD + lo.a + lo.d, draw(c, x, y) {
        op.draw(c, x + (w - op.w) / 2, y);
        lo.draw(c, x + (w - lo.w) / 2, y + opD + lo.a);
        hi?.draw(c, x + (w - hi.w) / 2, y - opA - hi.d);
      } };
    }
    case 'vec': {
      const b = L(node.x), h = size * 0.22;
      return { w: b.w, a: b.a + h, d: b.d, draw(c, x, y) {
        b.draw(c, x, y); const t = y - b.a - h * 0.3;
        line(c, [[x + b.w, t], [x, t]]); line(c, [[x + h, t - h * 0.6], [x, t], [x + h, t + h * 0.6]]);
      } };
    }
  }
  return text('');
}
