// قارئ الأرقام الهندية المطبوعة ٠-٩ في الصفحات المصوّرة، لأن محرك التعرّف الضوئي لا يقرؤها
import { loadFonts } from './draw.js';

const GW = 16, GH = 24;
const DIGITS = '٠١٢٣٤٥٦٧٨٩';

// المكوّنات المتصلة في صورة ثنائية
function components(bin, W, H) {
  const seen = new Uint8Array(W * H), out = [], stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!bin[s] || seen[s]) continue;
    let n = 0, top = 0, x0 = W, y0 = H, x1 = 0, y1 = 0; stack[top++] = s; seen[s] = 1; const px = [];
    while (top) {
      const i = stack[--top], x = i % W, y = (i / W) | 0; px.push(i); n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X >= 0 && X < W && Y >= 0 && Y < H && bin[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
      }
    }
    if (n > 8) out.push({ x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, n, px });
  }
  return out;
}

function binarize(data, W, H) {
  const gray = new Uint8Array(W * H), hist = new Array(256).fill(0);
  for (let i = 0; i < W * H; i++) { const g = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10 | 0; gray[i] = g; hist[g]++; }
  // عتبة أوتسو
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let wb = 0, sb = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wb += hist[t]; if (!wb) continue; const wf = W * H - wb; if (!wf) break; sb += t * hist[t];
    const v = wb * wf * (sb / wb - (sum - sb) / wf) ** 2; if (v > best) { best = v; th = t; }
  }
  th = Math.min(200, Math.max(th, 100));
  const bin = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) bin[i] = gray[i] <= th ? 1 : 0;
  return bin;
}

// شكل المكوّن في شبكة ثابتة، مطبّعًا للارتباط
function glyph(c, W) {
  const g = new Float32Array(GW * GH), cnt = new Float32Array(GW * GH), on = new Uint8Array(c.w * c.h);
  for (const i of c.px) on[((i / W | 0) - c.y0) * c.w + (i % W - c.x0)] = 1;
  const SW = GW * 4, SH = GH * 4;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) { const k = (y >> 2) * GW + (x >> 2); cnt[k]++; g[k] += on[(y * c.h / SH | 0) * c.w + (x * c.w / SW | 0)]; }
  for (let k = 0; k < g.length; k++) g[k] /= cnt[k];
  const mean = g.reduce((a, b) => a + b, 0) / g.length; let norm = 0;
  for (let k = 0; k < g.length; k++) { g[k] -= mean; norm += g[k] * g[k]; }
  norm = Math.sqrt(norm) || 1; for (let k = 0; k < g.length; k++) g[k] /= norm;
  return g;
}

let templates = null;
async function buildTemplates() {
  if (templates) return templates;
  const fonts = ['Amiri', 'Noto Naskh Arabic', 'Cairo', 'Tajawal'];
  await Promise.all(fonts.map(loadFonts));
  const size = 120, W = 200, H = 260, base = 180;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const shot = (ch, font, bold) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#000'; c.font = `${bold ? 700 : 400} ${size}px ${font}`; c.textAlign = 'center'; c.fillText(ch, W / 2, base);
    const list = components(binarize(c.getImageData(0, 0, W, H).data, W, H), W, H);
    return list.sort((a, b) => b.n - a.n)[0];
  };
  templates = [];
  // خطوط المشروع وخطوط الجهاز (مثل Arial وTimes) لأنها الأكثر في ملفات المعلمين
  for (const font of [...fonts.map(f => `"${f}"`), 'Arial', '"Times New Roman"', 'serif']) for (const bold of [false, true]) {
    const alef = shot('ا', font, bold); if (!alef) continue;
    for (let d = 1; d < 10; d++) {
      const s = shot(DIGITS[d], font, bold);
      if (s) templates.push({ d: DIGITS[d], g: glyph(s, W), ar: s.w / s.h, h: s.h / alef.h, b: (base - s.y1) / alef.h });
    }
  }
  return templates;
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] || 0; };

function classify(c, W, L, base) {
  const h = c.h / L, b = (base - c.y1) / L, ar = c.w / c.h;
  // الصفر: نقطة مصمتة في وسط السطر، لا على خطه
  if (h < 0.36 && ar > 0.6 && ar < 1.7 && c.n / (c.w * c.h) > 0.6) return b > 0.1 && b < 0.65 ? { d: '٠', score: 0.8, zero: true } : null;
  if (h < 0.45 || h > 1.45) return null;
  const g = glyph(c, W); let best = null;
  for (const t of templates) {
    if (Math.abs(Math.log(ar / t.ar)) > 0.55) continue;
    let dot = 0; for (let k = 0; k < g.length; k++) dot += g[k] * t.g[k];
    const score = dot - 0.3 * Math.abs(Math.log(ar / t.ar)) - 0.25 * Math.abs(h - t.h) - 0.3 * Math.abs(b - t.b);
    if (!best || score > best.score) best = { d: t.d, score };
  }
  return best && best.score > 0.58 ? best : null;
}

/* يعيد الأعداد المكتشفة والرسوم بوحدات بكسل الصورة، ويمحو خطوط الجداول من اللوحة */
export async function findDigits(canvas) {
  await buildTemplates();
  const W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d', { willReadFrequently: true });
  const bin = binarize(ctx.getImageData(0, 0, W, H).data, W, H);
  let comps = components(bin, W, H);
  // ارتفاع النص المرجعي: الأشكال الرفيعة الطويلة (الألف واللام والواحد)
  const tall = comps.filter(c => c.h > c.w * 2.2 && c.h > 14 && c.h < 110);
  const pageL = median(tall.map(c => c.h)) || 34;
  // الرسوم الهندسية والصور: مكوّنات كبيرة أغلبها ليس خطوطًا أفقية أو رأسية، فتُنقل صورًا
  const straight = c => {
    const set = new Set(c.px), min = pageL * 1.2; let n = 0;
    for (const i of c.px) {
      let h = 1, v = 1;
      for (let j = i - 1; set.has(j) && h < min; j--) h++; for (let j = i + 1; set.has(j) && h < min; j++) h++;
      for (let j = i - W; set.has(j) && v < min; j -= W) v++; for (let j = i + W; set.has(j) && v < min; j += W) v++;
      if (h >= min || v >= min) n++;
    }
    return n / c.n;
  };
  const figures = comps.filter(c => c.h > pageL * 2.5 && c.w > pageL * 2.5 && straight(c) < 0.75).map(c => {
    const x = Math.max(0, c.x0 - pageL), y = Math.max(0, c.y0 - pageL), out = document.createElement('canvas');
    out.width = Math.min(W - x, c.w + pageL * 2); out.height = Math.min(H - y, c.h + pageL * 2);
    out.getContext('2d').drawImage(canvas, -x, -y);
    return { x0: x, y0: y, x1: x + out.width, y1: y + out.height, canvas: out, comp: c };
  });
  // خطوط الجداول والرسوم تُمحى حتى لا تشوّش التعرّف
  const rules = comps.filter(c => figures.some(f => f.comp === c) || (c.w > pageL * 8 || c.h > pageL * 5) && c.n / (c.w * c.h) < 0.25 || (c.w > pageL * 8 && c.h < pageL * 0.3) || (c.h > pageL * 3 && c.w < pageL * 0.3));
  if (rules.length) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff';
    for (const c of rules) for (const i of c.px) ctx.fillRect(i % W - 1, (i / W | 0) - 1, 3, 3);
    ctx.restore();
  }
  comps = comps.filter(c => !rules.includes(c) && c.h < pageL * 3.5 && c.w < pageL * 14);
  // الأسطر
  const rows = [];
  for (const c of comps.filter(c => c.h > pageL * 0.5).sort((a, b) => a.y0 - b.y0)) {
    const mid = (c.y0 + c.y1) / 2, r = rows.find(r => mid > r.top && mid < r.bottom);
    if (r) r.items.push(c); else rows.push({ top: c.y0 - pageL * 0.1, bottom: c.y0 + Math.max(c.h, pageL) * 1.05, items: [c] });
  }
  for (const c of comps.filter(c => c.h <= pageL * 0.5)) {
    const mid = (c.y0 + c.y1) / 2;
    const r = rows.find(r => mid > r.top - pageL * 0.3 && mid < r.bottom + pageL * 0.3);
    r?.items.push(c);
  }
  const found = [];
  for (const r of rows) {
    const first = found.length;
    const own = median(r.items.filter(c => c.h > c.w * 2.2 && c.h > pageL * 0.6).map(c => c.h));
    const L = own || pageL;
    const big = r.items.filter(c => c.h > L * 0.45);
    // خط السطر: أكثر الحواف السفلية تكرارًا
    const bins = new Map(); for (const c of big) { const k = Math.round(c.y1 / 4); bins.set(k, (bins.get(k) || 0) + 1); }
    const mode = [...bins].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] * 4 || median(big.map(c => c.y1));
    const near = big.filter(c => Math.abs(c.y1 - mode) <= 5);
    const base = near.length ? median(near.map(c => c.y1)) : mode;
    const sorted = [...r.items].sort((a, b) => a.x0 - b.x0), tokens = [];
    for (const c of sorted) {
      const t = tokens.at(-1);
      if (t && c.x0 - t.x1 < L * 0.27) { t.items.push(c); t.x1 = Math.max(t.x1, c.x1); }
      else tokens.push({ x1: c.x1, items: [c] });
    }
    for (const t of tokens) {
      const parts = t.items.map(c => ({ c, k: classify(c, W, L, base) }));
      const digits = parts.filter(p => p.k);
      if (!digits.length || digits.every(p => p.k.zero) && digits.length !== 1) continue;
      // ما ليس رقمًا داخل القطعة يجب أن يكون علامة ترقيم صغيرة أو قوسًا، وإلا فهي كلمة
      const others = parts.filter(p => !p.k);
      if (others.some(p => !(p.c.h < L * 0.45 && p.c.w < L * 0.55) && !(p.c.w < L * 0.45 && p.c.h > L * 0.9) && !(p.c.h > L * 0.5 && p.c.h < L * 1.1 && p.c.w < L * 0.9 && digits.length >= 2 && p.c.x1 < digits[0].c.x0))) continue;
      let text = digits.map(p => p.k.d).join('');
      // فاصلة عشرية: علامة صغيرة على خط السطر بين رقمين
      const sep = others.find(p => p.c.h < L * 0.5 && digits.some(d => d.c.x1 <= p.c.x0) && digits.some(d => d.c.x0 >= p.c.x1));
      if (sep) { const at = digits.filter(d => d.c.x1 <= sep.c.x0).length; text = text.slice(0, at) + '٫' + text.slice(at); }
      const ds = digits.map(p => p.c);
      found.push({ x0: Math.min(...ds.map(c => c.x0)), y0: Math.min(...ds.map(c => c.y0)), x1: Math.max(...ds.map(c => c.x1)), y1: Math.max(...ds.map(c => c.y1)), text, L, base, score: Math.min(...digits.map(p => p.k.score)), pure: !others.length });
    }
    // خانات العدد الواحد قد تتباعد (خاصةً حول الرقم ١) فتُضم
    for (let i = found.length - 1; i > first; i--) {
      const a = found[i - 1], b = found[i];
      if (a.pure && b.x0 - a.x1 < a.L * 0.55 && a.text !== '٠' && b.pure) {
        Object.assign(a, { x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), text: a.text + b.text, score: Math.min(a.score, b.score) });
        found.splice(i, 1);
      }
    }
  }
  return { digits: found, figures };
}
