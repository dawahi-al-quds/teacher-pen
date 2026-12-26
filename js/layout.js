// تحليل صفحة PDF النصّية حرفًا حرفًا: الأسطر العربية بترتيبها المنطقي، وخطوط الجداول
import { pdfjs } from './pdfio.js';

const ARABIC = /[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FF]/;
const MARK = /^[\u064B-\u065F\u0670\u06D6-\u06ED]+$/;
const LTR = /[A-Za-z0-9\u00C0-\u024F\u0660-\u0669\u06F0-\u06F9]/;
const LATIN = /[A-Za-z\u00C0-\u024F]/;
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const mul = (a, b) => pdfjs.Util.transform(a, b);
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* الحروف وخطوط الرسم من أوامر الصفحة */
export async function readPage(pg, vp) {
  const list = await pg.getOperatorList(), O = pdfjs.OPS;
  const glyphs = [], hs = [], vs = [], stack = [];
  let ctm = vp.transform.slice();
  let t = { font: null, fm: 0.001, size: 0, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lx: 0, ly: 0 };
  let path = [];
  const fontOf = id => { try { return pg.commonObjs.has(id) ? pg.commonObjs.get(id) : null; } catch { return null; } };
  const move = (x, y) => { t.x = t.lx += x; t.y = t.ly += y; };
  const addLine = (x0, y0, x1, y1) => {
    if (Math.abs(y1 - y0) < 1.2 && Math.abs(x1 - x0) > 6) hs.push({ p: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1) });
    else if (Math.abs(x1 - x0) < 1.2 && Math.abs(y1 - y0) > 6) vs.push({ p: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1) });
  };
  const paint = (stroke, fill) => {
    for (const sub of path) {
      const xs = sub.map(q => q[0]), ys = sub.map(q => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      // مستطيل رفيع معبّأ هو خطّ
      if (fill && y1 - y0 <= 3 && x1 - x0 > 6) addLine(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2);
      else if (fill && x1 - x0 <= 3 && y1 - y0 > 6) addLine((x0 + x1) / 2, y0, (x0 + x1) / 2, y1);
      else if (stroke) for (let i = 1; i < sub.length; i++) addLine(...sub[i - 1], ...sub[i]);
    }
    path = [];
  };
  for (let i = 0; i < list.fnArray.length; i++) {
    const f = list.fnArray[i], a = list.argsArray[i];
    switch (f) {
      case O.save: stack.push([ctm, { ...t }]); break;
      case O.restore: if (stack.length) [ctm, t] = stack.pop(); break;
      case O.transform: ctm = mul(ctm, a); break;
      case O.paintFormXObjectBegin: stack.push([ctm, { ...t }]); if (a[0]) ctm = mul(ctm, a[0]); break;
      case O.paintFormXObjectEnd: if (stack.length) [ctm, t] = stack.pop(); break;
      case O.beginText: t.tm = [1, 0, 0, 1, 0, 0]; t.x = t.y = t.lx = t.ly = 0; break;
      case O.setCharSpacing: t.cs = a[0]; break;
      case O.setWordSpacing: t.ws = a[0]; break;
      case O.setHScale: t.hs = a[0] / 100; break;
      case O.setLeading: t.lead = -a[0]; break;
      case O.setTextRise: t.rise = a[0]; break;
      case O.setFont: { const font = fontOf(a[0]); t.font = font; t.fm = font?.fontMatrix?.[0] || 0.001; t.size = a[1]; break; }
      case O.moveText: move(a[0], a[1]); break;
      case O.setLeadingMoveText: t.lead = a[1]; move(a[0], a[1]); break;
      case O.setTextMatrix: t.tm = Array.from(a.length === 6 ? a : a[0]); t.x = t.y = t.lx = t.ly = 0; break;
      case O.nextLine: move(0, t.lead); break;
      case O.showText: {
        const m = mul(mul(ctm, t.tm), [1, 0, 0, 1, t.x, t.y + t.rise]);
        const unit = Math.hypot(m[0], m[1]) || 1, size = Math.abs(t.size) * (Math.hypot(m[2], m[3]) || 1);
        const flat = Math.abs(m[1]) < unit * 0.1;
        const bold = !!(t.font?.bold || t.font?.black || /bold|black|heavy|semibold/i.test(t.font?.name || ''));
        const dir = Math.sign(t.size) || 1;
        let x = 0;
        for (const g of a[0]) {
          if (typeof g === 'number') { x -= g * t.size / 1000; continue; }
          const w = g.width * t.size * t.fm, adv = w + (g.isSpace ? t.ws : 0) + t.cs * dir;
          const raw = g.unicode || '', s = raw.normalize('NFKC').replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640]/g, '');
          const [px, py] = apply(m, x * t.hs, 0), [qx] = apply(m, (x + w) * t.hs, 0);
          if (s && flat && size > 2) glyphs.push({ s, x: Math.min(px, qx), w: Math.abs(qx - px), base: py, size, bold, raw });
          x += adv;
        }
        t.x += x * t.hs;
        break;
      }
      case O.constructPath: {
        const [ops, c] = a; let k = 0, sub = null;
        const pt = (x, y) => apply(ctm, x, y);
        for (const op of ops) {
          if (op === O.rectangle) { const [x, y, w, h] = c.slice(k, k += 4); path.push([pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)]); sub = null; }
          else if (op === O.moveTo) { sub = [pt(c[k], c[k + 1])]; path.push(sub); k += 2; }
          else if (op === O.lineTo) { sub?.push(pt(c[k], c[k + 1])); k += 2; }
          else if (op === O.curveTo) k += 6;
          else if (op === O.curveTo2 || op === O.curveTo3) k += 4;
          else if (op === O.closePath) sub?.push(sub[0]);
        }
        break;
      }
      case O.stroke: case O.closeStroke: paint(true, false); break;
      case O.fill: case O.eoFill: paint(false, true); break;
      case O.fillStroke: case O.eoFillStroke: case O.closeFillStroke: case O.closeEOFillStroke: paint(true, true); break;
      case O.endPath: path = []; break;
    }
  }
  return { glyphs, hs, vs };
}

/* من الترتيب المرئي (من اليسار) إلى الترتيب المنطقي */
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
function logicalOrder(vis, rtl) {
  if (!rtl) return vis.map(u => u.s).join('');
  const seq = [...vis].reverse().map(u => u.s);
  const strong = s => LTR.test(s) && !ARABIC.test(s);
  for (let i = 0; i < seq.length; i++) {
    if (!strong(seq[i])) continue;
    let end = i, latin = LATIN.test(seq[i]);
    for (let j = i + 1; j < seq.length && !ARABIC.test(seq[j]); j++) {
      const l = latin || LATIN.test(seq[j]);
      // داخل العدد: الفاصلة العشرية والنقطتان؛ وداخل العبارة اللاتينية: كل المحايدات
      if (strong(seq[j]) && (l || j === end + 1 || (j === end + 2 && /^[.,٫٬:\/]$/.test(seq[end + 1])))) { end = j; latin = l; }
    }
    if (end > i) seq.splice(i, end - i + 1, ...seq.slice(i, end + 1).reverse());
    i = end;
  }
  return seq.join('');
}

function makeCell(gs, rtl) {
  const base = gs.filter(g => !MARK.test(g.s)).sort((a, b) => (a.x + a.w / 2) - (b.x + b.w / 2));
  if (!base.length) return null;
  const units = base.map(g => ({ g, s: g.s }));
  // الحركة تُلحق بالحرف الذي تقع فوقه
  for (const m of gs.filter(g => MARK.test(g.s))) {
    const c = m.x + m.w / 2;
    const u = units.filter(u => ARABIC.test(u.s)).sort((a, b) => Math.abs(a.g.x + a.g.w / 2 - c) - Math.abs(b.g.x + b.g.w / 2 - c))[0];
    if (u && !u.s.includes(m.s)) u.s += m.s;
  }
  const size = median(base.map(g => g.size)), vis = [];
  let right = null;
  for (const u of units) {
    if (right !== null && u.g.x - right > size * 0.14) vis.push({ s: ' ' });
    vis.push(u); right = Math.max(right ?? -1e9, u.g.x + u.g.w);
  }
  let text = logicalOrder(vis, rtl).replace(/ +/g, ' ').trim();
  // بعض المولّدات تخزّن شكل القوس المرئي: نعكسه إن جاء القوس الأول مغلقًا
  if (rtl) { const first = text.match(/[()\[\]]/)?.[0]; if (first === ')' || first === ']') text = text.replace(/[()\[\]]/g, c => MIRROR[c]); }
  const x = Math.min(...base.map(g => g.x)), y = Math.min(...base.map(g => g.base - g.size * 0.85));
  return { x, y, w: Math.max(...base.map(g => g.x + g.w)) - x, h: size * 1.15, text, bold: base.filter(g => g.bold).length > base.length / 2 };
}

/* أسطر من الحروف، وكل سطر خلايا تفصلها فراغات واسعة */
export function linesFrom(glyphs) {
  let lost = 0;
  const keep = [];
  for (const g of glyphs) {
    if (!g.s.trim()) continue;
    // حركة خزّنها الملف برمز خاطئ (علامة بلا عرض فوق الحرف): تُترك وتُحصى
    if (g.w < g.size * 0.05 && !MARK.test(g.s) && !ARABIC.test(g.s)) { lost++; continue; }
    keep.push(g);
  }
  const rows = [], marks = keep.filter(g => MARK.test(g.s));
  for (const g of keep.filter(g => !MARK.test(g.s)).sort((a, b) => a.base - b.base)) {
    const r = rows.findLast(r => Math.abs(r.base - g.base) < Math.min(g.size, r.size) * 0.45);
    r ? r.g.push(g) : rows.push({ base: g.base, size: g.size, g: [g] });
  }
  for (const m of marks) {
    const r = rows.filter(r => Math.abs(r.base - m.base) < r.size * 0.9).sort((a, b) => Math.abs(a.base - m.base) - Math.abs(b.base - m.base))[0];
    r?.g.push(m);
  }
  const out = rows.map(r => {
    const rtl = r.g.some(g => ARABIC.test(g.s)) || r.g.every(g => !LATIN.test(g.s) && !/[0-9]/.test(g.s));
    const size = median(r.g.map(g => g.size));
    // إزالة الحروف المرسومة مرتين (عريض مصطنع)
    const sorted = r.g.sort((a, b) => a.x - b.x).filter((g, i, a) => !i || g.s !== a[i - 1].s || g.x - a[i - 1].x > size * 0.08);
    const groups = [[sorted[0]]];
    let right = sorted[0].x + sorted[0].w;
    for (const g of sorted.slice(1)) {
      g.x - right > size * 1.8 ? groups.push([g]) : groups.at(-1).push(g);
      right = Math.max(right, g.x + g.w);
    }
    const cells = groups.map(g => makeCell(g, rtl)).filter(c => c && c.text);
    if (rtl) cells.reverse();
    if (!cells.length) return null;
    const x = Math.min(...cells.map(c => c.x)), y = Math.min(...cells.map(c => c.y));
    return { x, y, w: Math.max(...cells.map(c => c.x + c.w)) - x, h: size * 1.15, base: r.base, size, rtl, cells };
  }).filter(Boolean).sort((a, b) => a.base - b.base);
  return { rows: out, lost };
}

/* هل النص المستخرج تالف؟ */
export function looksBroken(text) {
  const all = text.replace(/\s/g, '').length;
  if (!all) return false;
  const bad = (text.match(/[\uE000-\uF8FF\uFFFD\u0080-\u009F]/g) || []).length;
  const latin1 = (text.match(/[\u00A1-\u00FF]/g) || []).length;
  if (bad > all * 0.05 || latin1 > all * 0.25) return true;
  const words = text.match(/[\u0621-\u065F]+/g) || [];
  if (words.length < 8) return false;
  const odd = words.filter(w => /^[ةىً-ْ]/.test(w) || /.[ة]./.test(w.replace(/[\u064B-\u065F]/g, '')) || /ا[أإآ]ل|[\u066E\u066F\u06A1]/.test(w)).length;
  const single = words.filter(w => w.length === 1 && w !== 'و').length;
  return odd > words.length * 0.06 || single > words.length * 0.3;
}

/* جداول من الخطوط المتقاطعة: hs خطوط أفقية، vs رأسية */
export function findGrids(hs, vs, tol = 3) {
  const lines = [...hs.map(l => ({ ...l, d: 'h' })), ...vs.map(l => ({ ...l, d: 'v' }))];
  if (hs.length < 2 || vs.length < 2 || lines.length > 4000) return [];
  const up = lines.map((_, i) => i), find = i => up[i] === i ? i : (up[i] = find(up[i]));
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j];
    const touch = a.d !== b.d ? a.p >= b.a - tol && a.p <= b.b + tol && b.p >= a.a - tol && b.p <= a.b + tol
      : Math.abs(a.p - b.p) <= tol && a.a <= b.b + tol && b.a <= a.b + tol;
    if (touch) up[find(i)] = find(j);
  }
  const groups = new Map();
  lines.forEach((l, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); });
  const cluster = a => a.sort((x, y) => x - y).reduce((o, v) => { if (!o.length || v - o.at(-1) > tol * 2) o.push(v); return o; }, []);
  const out = [];
  for (const g of groups.values()) {
    const H = g.filter(l => l.d === 'h'), V = g.filter(l => l.d === 'v');
    const xs = cluster(V.map(l => l.p)), ys = cluster(H.map(l => l.p));
    const R = ys.length - 1, C = xs.length - 1;
    if (R < 1 || C < 1 || R * C < 2 || C > 30 || R > 200) continue;
    const covers = (set, p, at) => set.some(l => Math.abs(l.p - p) <= tol * 2 && l.a - tol <= at && l.b + tol >= at);
    const seen = new Set(), cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (seen.has(r * C + c)) continue;
      let cs = 1, rs = 1;
      while (c + cs < C && !seen.has(r * C + c + cs) && !covers(V, xs[c + cs], (ys[r] + ys[r + 1]) / 2)) cs++;
      while (r + rs < R && !covers(H, ys[r + rs], (xs[c] + xs[c + 1]) / 2)) rs++;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) seen.add((r + i) * C + c + j);
      cells.push({ r, c, rs, cs, x: xs[c], y: ys[r], w: xs[c + cs] - xs[c], h: ys[r + rs] - ys[r] });
    }
    out.push({ x: xs[0], y: ys[0], w: xs[C] - xs[0], h: ys[R] - ys[0], xs, ys, cells });
  }
  return out;
}

/* خطوط الجداول في صورة صفحة ممسوحة: تتابع طويل من البكسلات الداكنة (يسمح بميل طفيف) */
export function rasterLines(cv) {
  const k = Math.min(1, 1200 / cv.width), W = Math.round(cv.width * k), H = Math.round(cv.height * k);
  const s = document.createElement('canvas'); s.width = W; s.height = H;
  const c = s.getContext('2d', { willReadFrequently: true }); c.drawImage(cv, 0, 0, W, H);
  const d = c.getImageData(0, 0, W, H).data, dark = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) dark[i] = d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2] < 1700 ? 1 : 0;
  const scan = (n, m, at, min) => {
    const found = [];
    for (let p = 0; p < n; p++) {
      let start = -1, gap = 0;
      for (let q = 0; q <= m; q++) {
        const on = q < m && (at(p, q) || (p > 0 && at(p - 1, q)) || (p < n - 1 && at(p + 1, q)));
        if (on) { if (start < 0) start = q; gap = 0; }
        else if (start >= 0 && (++gap > 3 || q === m)) { const end = q - gap; if (end - start >= min) found.push({ p, a: start, b: end }); start = -1; gap = 0; }
      }
    }
    // الخط السميك أو المائل يظهر في صفوف متجاورة: ندمجها
    const out = [];
    for (const l of found) {
      const o = out.findLast(o => l.p - o.last <= 2 && l.a < o.b && l.b > o.a);
      if (o) { o.last = l.p; o.a = Math.min(o.a, l.a); o.b = Math.max(o.b, l.b); o.p = (o.first + l.p) / 2; }
      else out.push({ ...l, first: l.p, last: l.p });
    }
    return out.filter(l => l.last - l.first < 16).map(l => ({ p: l.p / k, a: l.a / k, b: l.b / k }));
  };
  return { hs: scan(H, W, (y, x) => dark[y * W + x], W * 0.08), vs: scan(W, H, (x, y) => dark[y * W + x], H * 0.025), k };
}
