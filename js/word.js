// تحويل PDF إلى Word بنص قابل للتحرير، مع تعرّف ضوئي للصفحات المصوّرة
import { S, ar, en, busy, toast } from './core.js';
import { drawObject } from './draw.js';
import { findDigits } from './digits.js';
import { pdfjs, renderFull, renderBase, cropOf, canvasBytes, safeScale, ensureFonts } from './pdfio.js';

const AR = /[\u0621-\u064A\u066E-\u06D3\uFB50-\uFDFF\uFE70-\uFEFC]/;
const LATIN = /[A-Za-z]/;
const esc = t => t.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const union = items => { const x = Math.min(...items.map(i => i.x)), y = Math.min(...items.map(i => i.y)); return { x, y, w: Math.max(...items.map(i => i.x + i.w)) - x, h: Math.max(...items.map(i => i.y + i.h)) - y }; };
export const convertDigits = (t, mode) => mode === 'hindi' ? ar(t) : mode === 'latin' ? en(t) : t;

/* إصلاح «لا» المقلوبة: بعض الملفات تخزّنها رمزًا واحدًا من حرفين فينعكس ترتيبهما عند الاستخراج.
   نعرف كل رمز من أوامر الرسم، فنصحّح الكلمة التي تحويه دون تخمين */
const LETTERS = /^[\u0621-\u065F\u0670-\u06D3]+$/, WORD = /[\u0621-\u065F\u0670-\u06D3]+/g;
async function ligatureFixes(pg) {
  const list = await pg.getOperatorList(), fixes = new Map();
  let run = [], all = [];
  const flush = units => {
    if (!units.some(u => u.lig)) return;
    const broken = [...units.map(u => u.s).join('')].reverse().join(''), right = units.map(u => u.s).reverse().join('');
    if (broken !== right) fixes.set(broken, right);
  };
  const feed = (buf, unit) => { if (unit) buf.push(unit); else { flush(buf); buf.length = 0; } };
  for (let i = 0; i < list.fnArray.length; i++) {
    if (list.fnArray[i] !== pdfjs.OPS.showText) continue;
    for (const g of list.argsArray[i][0]) {
      if (typeof g === 'number') continue;
      const raw = (g.unicode || '').replace(/[\u0000-\u001F]/g, ''); if (!raw) continue;
      const s = raw.normalize('NFKC'), unit = LETTERS.test(s) ? { s, lig: raw.length > 1 && /^\u0644[\u0627\u0623\u0625\u0622]$/.test(s) } : null;
      feed(run, unit); feed(all, unit);
    }
    feed(run, null);
  }
  flush(all);
  return fixes;
}

/* استخراج قطع النص من صفحة PDF */
export async function pageItems(p) {
  if (!p.doc) return [];
  const pg = await S.docs.get(p.doc).pdf.getPage(p.idx + 1), vp = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
  const tc = await pg.getTextContent(), fixes = await ligatureFixes(pg);
  const clean = t => t.normalize('NFKC').replace(/[\u0000-\u001F]/g, '')
    .replace(/(^|\s)([\u064B-\u0652]+)([\u0621-\u064A])/g, '$1$3$2') // حركة سبقت حرفها
    .replace(WORD, x => fixes.get(x) ?? x);
  const items = tc.items.filter(it => it.str).map(it => {
    const m = pdfjs.Util.transform(vp.transform, it.transform), h = Math.hypot(m[2], m[3]) || 10, len = Math.hypot(m[0], m[1]) || 1;
    const dx = m[0] / len, dy = m[1] / len;
    const xs = [m[4], m[4] + dx * it.width, m[4] + dy * h, m[4] + dx * it.width + dy * h], ys = [m[5], m[5] + dy * it.width, m[5] - dx * h, m[5] + dy * it.width - dx * h];
    return { junk: (it.str.match(/[\u0000-\u0008\u000B-\u001F\uE000-\uF8FF\uFFFD]/g) || []).length, str: clean(it.str), x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), base: m[5], font: it.fontName };
  });
  // الحرف المنوَّن يأتي أحيانًا قطعةً بلا عرض: عرضه حتى القطعة التالية
  for (const z of items.filter(i => i.w < 0.5 && i.str.trim())) {
    const next = items.filter(i => i !== z && i.str.trim() && Math.abs(i.base - z.base) < 2 && i.x > z.x).sort((a, b) => a.x - b.x)[0];
    z.w = next && next.x - z.x < z.h ? next.x - z.x : z.h * 0.3;
  }
  return items;
}

// ترتيب القطع ترتيبًا منطقيًا: من اليمين في السطر العربي، مع إبقاء الأعداد والعبارات اللاتينية من اليسار
function logical(items, rtl) {
  const s = [...items].sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
  if (!rtl) return s;
  const strong = i => /[A-Za-z0-9\u0660-\u0669\u06F0-\u06F9]/.test(i.str) && !AR.test(i.str);
  const neutral = i => !AR.test(i.str) && !strong(i);
  for (let i = 0; i < s.length; i++) {
    if (!strong(s[i])) continue;
    let end = i, latin = false;
    for (let j = i; j < s.length && !AR.test(s[j].str); j++) {
      latin ||= LATIN.test(s[j].str);
      // المحايدات (+ = .) تدخل المقطع اللاتيني، أو الفاصلة العشرية بين رقمين
      if (strong(s[j]) && (j === end || latin || j === end + 1 || (j === end + 2 && neutral(s[end + 1]) && /^[.,٫٬:\/]$/.test(s[end + 1].str)))) end = j;
    }
    if (end > i) s.splice(i, end - i + 1, ...s.slice(i, end + 1).reverse());
    i = end;
  }
  return s;
}

// أسطر الصفحة، وكل سطر مقسوم إلى خلايا عند الفراغات الكبيرة
export function buildRows(items) {
  const rows = [];
  for (const it of items.filter(i => i.w > 0 && i.str.trim()).sort((a, b) => a.base - b.base)) {
    const l = rows.findLast(l => Math.abs(l.base - it.base) < Math.min(it.h, l.h) * 0.5);
    l ? l.items.push(it) : rows.push({ base: it.base, h: it.h, items: [it] });
  }
  return rows.map(r => {
    const rtl = r.items.some(i => AR.test(i.str)), size = median(r.items.map(i => i.h));
    const sorted = [...r.items].sort((a, b) => a.x - b.x), groups = [[sorted[0]]];
    for (const it of sorted.slice(1)) {
      const g = groups.at(-1), right = Math.max(...g.map(i => i.x + i.w));
      it.x - right > size * 1.8 ? groups.push([it]) : g.push(it);
    }
    const cells = groups.map(g => {
      let text = ''; const map = [];
      const line = logical(g, rtl);
      line.forEach((it, k) => {
        const prev = line[k - 1];
        if (prev && Math.max(it.x - (prev.x + prev.w), prev.x - (it.x + it.w)) > size * 0.18 && !text.endsWith(' ') && !it.str.startsWith(' ')) { text += ' '; map.push(it); }
        for (const ch of it.str) { if (ch === ' ' && (text.endsWith(' ') || !text)) continue; text += ch; for (let n = 0; n < ch.length; n++) map.push(it); }
      });
      return { ...union(g), text, map };
    }).filter(c => c.text.trim());
    if (rtl) cells.reverse();
    return { ...union(r.items), base: r.base, size, rtl, cells };
  }).filter(r => r.cells.length).sort((a, b) => a.y - b.y);
}

/* ما أُخفي بالممحاة أو القص لا يدخل في النص */
function isHidden(p, it) {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  if (p.crop && (cx < p.crop.x || cy < p.crop.y || cx > p.crop.x + p.crop.w || cy > p.crop.y + p.crop.h)) return true;
  return p.objects.some(o => {
    if (o.type === 'erase') return Math.abs(cx - o.x) <= o.w / 2 && Math.abs(cy - o.y) <= o.h / 2;
    if (!o.erase) return false;
    return o.pts.some(([px, py]) => { const x = o.x - o.w / 2 + px * o.w, y = o.y - o.h / 2 + py * o.h; return x > it.x - o.width / 2 && x < it.x + it.w + o.width / 2 && y > it.y - o.width / 2 && y < it.y + it.h + o.width / 2; });
  });
}

// لون الحبر داخل الصندوق، و null إن لم يظهر شيء (نص أزيل مع العلامة المائية مثلًا)
function inkColor(ctx, k, b) {
  const x = Math.max(0, Math.floor(b.x * k)), y = Math.max(0, Math.floor(b.y * k));
  const w = Math.min(ctx.canvas.width - x, Math.ceil(b.w * k)), h = Math.min(ctx.canvas.height - y, Math.ceil(b.h * k));
  if (w < 1 || h < 1) return '000000';
  const d = ctx.getImageData(x, y, w, h).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) { const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); bins.set(key, (bins.get(key) || 0) + 1); }
  const rgb = key => [(key >> 8) * 17, ((key >> 4) & 15) * 17, (key & 15) * 17];
  const bg = rgb([...bins].sort((a, z) => z[1] - a[1])[0][0]);
  let best = null, score = 0;
  for (const [key, n] of bins) { const c = rgb(key), dist = Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]); if (dist > 60 && dist * Math.sqrt(n) > score) { score = dist * Math.sqrt(n); best = c; } }
  if (!best) return null;
  if (best[0] > 220 && best[1] > 220 && best[2] > 220) return '000000'; // نص فاتح على خلفية داكنة
  return best.map(v => v.toString(16).padStart(2, '0')).join('');
}

// صور الصفحة المضمّنة: مواضعها من أوامر الرسم
async function imageBoxes(p) {
  const pg = await S.docs.get(p.doc).pdf.getPage(p.idx + 1), vp = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
  const list = await pg.getOperatorList(), O = pdfjs.OPS, out = [], stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  for (let i = 0; i < list.fnArray.length; i++) {
    const f = list.fnArray[i], a = list.argsArray[i];
    if (f === O.save) stack.push(m);
    else if (f === O.restore) m = stack.pop() || m;
    else if (f === O.transform) m = pdfjs.Util.transform(m, a);
    else if (f === O.paintFormXObjectBegin) { stack.push(m); if (a[0]) m = pdfjs.Util.transform(m, a[0]); }
    else if (f === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if (f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject) {
      const t = pdfjs.Util.transform(vp.transform, m);
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]);
      const x = Math.max(0, Math.min(...pts.map(q => q[0]))), y = Math.max(0, Math.min(...pts.map(q => q[1])));
      out.push({ x, y, w: Math.min(p.w, Math.max(...pts.map(q => q[0]))) - x, h: Math.min(p.h, Math.max(...pts.map(q => q[1]))) - y });
    }
  }
  const fonts = name => { try { return pg.commonObjs.has(name) ? pg.commonObjs.get(name)?.name || '' : ''; } catch { return ''; } };
  return { boxes: out.filter(b => b.w > 1 && b.h > 1), fontName: fonts };
}

async function crop(cv, k, b) {
  const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(b.w * k)); out.height = Math.max(1, Math.round(b.h * k));
  out.getContext('2d').drawImage(cv, -Math.round(b.x * k), -Math.round(b.y * k));
  return canvasBytes(out);
}

/* التعرّف الضوئي (Tesseract) — ملفاته محلية داخل المشروع */
let onProgress = null;
const workers = new Map();
const OCR = p => new URL('../vendor/ocr/' + p, import.meta.url).href;
async function getWorker(lang) {
  if (workers.has(lang)) return workers.get(lang);
  const { default: T } = await import('../vendor/ocr/tesseract.esm.min.js');
  const worker = await T.createWorker(lang.split('+'), 1, {
    workerPath: OCR('worker.min.js'), corePath: OCR('').replace(/\/$/, ''), langPath: OCR('lang'), workerBlobURL: false,
    logger: m => m.status === 'recognizing text' && onProgress?.(m.progress),
  });
  await worker.setParameters({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '1', user_defined_dpi: '300' });
  workers.set(lang, worker);
  return worker;
}
export const releaseOcr = async () => { const all = [...workers.values()]; workers.clear(); await Promise.all(all.map(w => w.terminate())); };

// خلط اللغتين يُقرئ أحيانًا كلمةً عربية حروفًا لاتينية، ويخطئ في السطر الإنجليزي: نعيد قراءة الموضع بلغته وحدها
async function reread(cv, lines) {
  const read = async (lang, b, psm) => {
    const w = await getWorker(lang); await w.setParameters({ tessedit_pageseg_mode: psm });
    const x = Math.max(0, b.x0 - 8), y = Math.max(0, b.y0 - 8);
    const { data } = await w.recognize(cv, { rectangle: { left: x, top: y, width: Math.min(cv.width - x, b.x1 - b.x0 + 16), height: Math.min(cv.height - y, b.y1 - b.y0 + 16) } });
    return { text: data.text.trim(), confidence: data.confidence };
  };
  const odd = w => !w.digit && LATIN.test(w.text) && w.confidence < 85;
  for (const l of lines) {
    const arabic = l.words.some(w => AR.test(w.text));
    if (english(l)) {
      const r = await read('eng', l.bbox, '7');
      const avg = l.words.reduce((a, w) => a + w.confidence, 0) / l.words.length;
      if (r.text && r.confidence >= avg - 12) l.words = [{ text: r.text, confidence: r.confidence, bbox: l.bbox }];
    } else if ((arabic || l.words.some(w => w.digit)) && l.words.some(odd)) {
      const w = await getWorker('ara'); await w.setParameters({ tessedit_pageseg_mode: '7' });
      const x = Math.max(0, l.bbox.x0 - 8), y = Math.max(0, l.bbox.y0 - 8);
      const { data } = await w.recognize(cv, { rectangle: { left: x, top: y, width: Math.min(cv.width - x, l.bbox.x1 - l.bbox.x0 + 16), height: Math.min(cv.height - y, l.bbox.y1 - l.bbox.y0 + 16) } }, { blocks: true, text: false });
      const again = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
      for (const word of l.words.filter(odd)) {
        const same = again.filter(a => { const c = (a.bbox.x0 + a.bbox.x1) / 2; return c > word.bbox.x0 && c < word.bbox.x1 && AR.test(a.text); });
        if (same.length) { word.text = same.map(a => a.text).join(' '); word.confidence = Math.min(...same.map(a => a.confidence)); continue; }
        // محاولة ثانية على الكلمة وحدها
        await w.setParameters({ tessedit_pageseg_mode: '8' });
        const bx = Math.max(0, word.bbox.x0 - 14), by = Math.max(0, word.bbox.y0 - 14);
        const { data: one } = await w.recognize(cv, { rectangle: { left: bx, top: by, width: Math.min(cv.width - bx, word.bbox.x1 - word.bbox.x0 + 28), height: Math.min(cv.height - by, word.bbox.y1 - word.bbox.y0 + 28) } });
        if (AR.test(one.text)) { word.text = one.text.trim(); word.confidence = one.confidence; }
      }
    }
  }
  return lines;
}

// السطر الإنجليزي: كلمتان لاتينيتان واضحتان على الأقل ولا عربية فيه
const english = l => !l.words.some(w => w.confidence > 60 && AR.test(w.text)) && l.words.filter(w => w.confidence > 70 && /[A-Za-z]{3}/.test(w.text)).length >= 2;

// وضع الأعداد المكتشفة مكان ما قرأه المحرك خطأً في موضعها
function mergeDigits(lines, found) {
  const overlap = (a, d) => Math.max(0, Math.min(a.x1, d.x1) - Math.max(a.x0, d.x0)) * Math.max(0, Math.min(a.y1, d.y1) - Math.max(a.y0, d.y0));
  const area = a => Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
  const out = lines.map(l => ({ bbox: l.bbox, rowAttributes: l.rowAttributes, words: l.words.map(w => ({ text: w.text, confidence: w.confidence, bbox: w.bbox })) }));
  // السطر الإنجليزي لا تُستبدل أرقامه
  for (const d of found) {
    const inLine = l => { const cy = (d.y0 + d.y1) / 2; return cy > l.bbox.y0 - d.L * 0.2 && cy < l.bbox.y1 + d.L * 0.2; };
    let line = out.filter(inLine).sort((a, b) => Math.abs((a.bbox.y0 + a.bbox.y1) - (d.y0 + d.y1)) - Math.abs((b.bbox.y0 + b.bbox.y1) - (d.y0 + d.y1)))[0];
    if (line && english(line)) continue;
    // كلمة إنجليزية واثقة داخل سطر عربي تبقى كما هي
    if (line?.words.some(w => w.confidence > 55 && /[A-Za-z]{3}/.test(w.text) && overlap(w.bbox, d) > area(d) * 0.5)) continue;
    const hit = line?.words.filter(w => !w.digit && overlap(w.bbox, d) > Math.min(area(w.bbox), area(d)) * 0.35) || [];
    // كلمة عربية واثقة أكبر بكثير من موضع الرقم: لا نمسّها
    if (hit.some(w => AR.test(w.text) && w.text.replace(/[^\u0621-\u064A]/g, '').length > 2 && area(w.bbox) > area(d) * 2.5)) continue;
    const punct = hit.map(w => w.text.replace(/[^()\[\].:،؛؟!%٪+=\-\/×÷]/g, '')).join('');
    const word = { // قوس بعد رقم البند يُكتب «١)»
      text: d.text + [...new Set(punct.replace('(', ')'))].join(''), confidence: Math.round(d.score * 100), digit: true, bbox: { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 } };
    if (!line) { out.push({ bbox: { x0: d.x0, y0: d.base - d.L, x1: d.x1, y1: d.base + d.L * 0.3 }, words: [word] }); continue; }
    line.words = line.words.filter(w => !hit.includes(w));
    const rtl = line.words.some(w => AR.test(w.text)) || !line.words.some(w => LATIN.test(w.text));
    const mid = w => (w.bbox.x0 + w.bbox.x1) / 2;
    const at = line.words.findIndex(w => rtl ? mid(w) < mid(word) : mid(w) > mid(word));
    at < 0 ? line.words.push(word) : line.words.splice(at, 0, word);
    line.bbox = { x0: Math.min(line.bbox.x0, d.x0), y0: line.bbox.y0, x1: Math.max(line.bbox.x1, d.x1), y1: line.bbox.y1 };
  }
  return out.filter(l => l.words.length);
}

async function ocrRows(p, lang, label) {
  // صورة الصفحة بعد المسح وإزالة العلامة، دون العناصر المضافة حتى لا تتكرر
  const view = { ...p, objects: p.objects.filter(o => o.type === 'erase' || o.erase) };
  const cv = await renderFull(view, 300 / 72, { covers: false }), box = cropOf(p), k = cv.width / box.w;
  onProgress = v => ($('#busy span').textContent = `${label}: التعرّف على النص ${ar(Math.round(v * 100))}٪`);
  // قراءة الأرقام الهندية مستقلةً (وتُمحى خطوط الجداول من اللوحة أيضًا)
  const { digits: found, figures } = lang.includes('ara') ? await findDigits(cv) : { digits: [], figures: [] };
  const w = await getWorker(lang);
  await w.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await w.recognize(cv, {}, { blocks: true, text: false });
  let lines = mergeDigits((data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)), found);
  if (lang === 'ara+eng') { onProgress = null; lines = await reread(cv, lines); }
  const rows = [], confs = [];
  const at = b => ({ x: box.x + b.x0 / k, y: box.y + b.y0 / k, w: (b.x1 - b.x0) / k, h: (b.y1 - b.y0) / k });
  for (const line of lines) {
    const words = line.words.filter(w => w.text.trim() && w.confidence > 25);
    if (!words.length) continue;
    const rtl = words.some(w => AR.test(w.text));
    const size = Math.max(7, Math.min(48, (line.bbox.y1 - line.bbox.y0) / k * (rtl ? 0.9 : 1)));
    const vis = words.map(w => ({ ...at(w.bbox), str: w.text })).sort((a, b) => a.x - b.x), groups = [[vis[0]]];
    for (const it of vis.slice(1)) { const g = groups.at(-1); it.x - Math.max(...g.map(i => i.x + i.w)) > size * 2.2 ? groups.push([it]) : g.push(it); }
    // ترتيب الكلمات من المحرك منطقي، فنحافظ عليه داخل الخلية
    const order = words.map(w => at(w.bbox));
    const cells = groups.map(g => {
      const idx = g.map(it => order.findIndex(o => o.x === it.x && o.y === it.y)).sort((a, b) => a - b);
      return { ...union(g), text: idx.map(i => words[i].text).join(' ') };
    });
    if (rtl) cells.reverse();
    confs.push(...words.map(w => w.confidence));
    const r = union(vis);
    rows.push({ ...r, base: r.y + r.h, size: Math.round(size), rtl, cells });
  }
  // توحيد حجم خط المتن، وإبقاء العناوين الأكبر بوضوح
  const body = median(rows.map(r => r.size));
  rows.forEach(r => { if (r.size < body * 1.3) r.size = body; });
  // لون العناوين الملوّنة (الرمادي والأسود يبقيان أسود)
  const ink = cv.getContext('2d', { willReadFrequently: true });
  for (const r of rows) for (const c of r.cells) {
    const hex = inkColor(ink, k, { x: c.x - box.x, y: c.y - box.y, w: c.w, h: c.h });
    const v = hex ? [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) : [0, 0, 0];
    if (Math.max(...v) - Math.min(...v) > 80) c.color = hex;
  }
  const images = [];
  for (const f of figures) images.push({ type: 'image', ...at(f), bytes: await canvasBytes(f.canvas) });
  return { images, rows: rows.sort((a, b) => a.y - b.y), canvas: cv, k, box, confidence: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0 };
}
const $ = s => document.querySelector(s);

/* تحليل الصفحة إلى كتل: فقرات وجداول وصور */
async function analyze(p, opt, label) {
  const box = cropOf(p);
  let images = [], info = null, items = [];
  if (p.doc) {
    info = await imageBoxes(p);
    items = (await pageItems(p)).filter(i => !isHidden(p, i));
  }
  const chars = items.reduce((n, i) => n + i.str.replace(/\s/g, '').length, 0);
  const junk = items.reduce((n, i) => n + i.junk, 0);
  const covered = (info?.boxes || []).some(b => b.w * b.h > p.w * p.h * 0.6);
  // «األ» أو حروف بلا نقاط: دليل على أن الملف خزّن نصه مشوّهًا
  const broken = /ا[أإآ]ل|[\u066E\u066F\u06A1]|(^|\s)[\u064B-\u0655]/.test(items.map(i => i.str).join(' ').replace(/ +/g, ' '));
  const scanned = p.doc && (broken || chars < 10 || junk > chars * 0.2 || (covered && chars < 60));
  let rows, cv, k, ocr = false, confidence = null;
  if (p.doc && (opt.mode === 'ocr' || scanned)) {
    const r = await ocrRows(p, opt.lang, label);
    ({ rows, confidence } = r); ocr = true;
    images.push(...r.images);
  } else {
    await ensureFonts([p]);
    const s = safeScale(p.w, p.h, 2, 6e6); const base = await renderBase(p, s), ctx = base.getContext('2d', { willReadFrequently: true });
    k = base.width / p.w; cv = base;
    items = items.filter(i => { if (!i.str.trim()) return true; i.color = inkColor(ctx, k, i); return i.color !== null; });
    rows = buildRows(items);
    for (const r of rows) for (const c of r.cells) {
      const src = (c.map || []).find(i => i.str.trim());
      c.color = src?.color; c.bold = /bold|black|heavy|semibold/i.test(info?.fontName(src?.font) || '');
    }
    if (info) for (const b of info.boxes) {
      if (b.w < 16 || b.h < 16 || b.w * b.h > p.w * p.h * 0.85 || isHidden(p, b)) continue;
      images.push({ type: 'image', ...b, bytes: await crop(cv, k, b) });
    }
  }
  // العناصر التي أضافها المعلم
  const added = [];
  for (const o of p.objects) {
    if (o.type === 'text') {
      const text = o.digits && (AR.test(o.text) || !LATIN.test(o.text)) ? ar(o.text) : o.text;
      text.split('\n').forEach((line, i) => {
        if (!line.trim()) return;
        const y = o.y - o.h / 2 + o.size * 1.6 * i, x = o.x - o.w / 2;
        added.push({ x, y, w: o.w, h: o.size * 1.4, base: y + o.size, size: o.size, rtl: AR.test(line) || !LATIN.test(line), added: true, cells: [{ x, y, w: o.w, h: o.size * 1.4, text: line, color: (o.color || '#000000').slice(1), bold: o.bold }] });
      });
    } else if (!['erase', 'cover', 'wm'].includes(o.type) && !o.erase && o.tag !== 'num') {
      // المعادلات والأشكال والصور المضافة تدخل صورًا في موضعها
      const c = Math.abs(Math.cos(o.rot || 0)), s = Math.abs(Math.sin(o.rot || 0)), pad = 6;
      const w = o.w * c + o.h * s + pad, h = o.w * s + o.h * c + pad, cvs = document.createElement('canvas');
      cvs.width = Math.round(w * 3); cvs.height = Math.round(h * 3);
      const g = cvs.getContext('2d'); g.scale(3, 3); drawObject(g, { ...o, x: w / 2, y: h / 2 });
      images.push({ type: 'image', x: o.x - w / 2, y: o.y - h / 2, w, h, bytes: await canvasBytes(cvs) });
    }
  }
  const all = [...(rows || []), ...added].sort((a, b) => a.y - b.y);
  const left = all.length ? Math.max(box.x, Math.min(...all.map(r => r.x))) : box.x + 36, right = all.length ? Math.min(box.x + box.w, Math.max(...all.map(r => r.x + r.w))) : box.x + box.w - 36;
  return { box, rows: all, images, ocr, broken, confidence, left, right, empty: !all.length && !images.length };
}

// صفوف متتالية متعددة الخلايا ومتحاذية الأعمدة تصير جدولًا
function tableAt(rows, i) {
  if (rows[i].cells.length < 2) return null;
  const run = [rows[i]];
  let cols = rows[i].cells.map(c => ({ x: c.x, r: c.x + c.w }));
  for (let j = i + 1; j < rows.length; j++) {
    const r = rows[j], prev = run.at(-1);
    if (r.cells.length < 2 || r.y - (prev.y + prev.h) > r.size * 2.5) break;
    const next = cols.map(c => ({ ...c })); let ok = true;
    for (const cell of r.cells) {
      const hits = next.filter(c => cell.x < c.r && cell.x + cell.w > c.x);
      if (hits.length === 1) { hits[0].x = Math.min(hits[0].x, cell.x); hits[0].r = Math.max(hits[0].r, cell.x + cell.w); }
      else if (!hits.length) next.push({ x: cell.x, r: cell.x + cell.w });
      else ok = false;
    }
    if (!ok || next.length > Math.max(cols.length + 1, 8)) break;
    cols = next; run.push(r);
  }
  return run.length < 2 ? null : { rows: run, cols: cols.sort((a, b) => a.x - b.x) };
}

function alignOf(r, pg) {
  const l = r.x - pg.left, right = pg.right - (r.x + r.w), width = pg.right - pg.left;
  if (l > width * 0.08 && right > width * 0.08 && Math.abs(l - right) < width * 0.08) return 'center';
  const start = r.rtl ? right : l, end = r.rtl ? l : right;
  return start > width * 0.2 && end < width * 0.06 ? 'end' : 'start';
}

/* كتابة ملف Word */
const tw = v => Math.max(0, Math.round(v * 20));
function runs(text, { size, color, bold, rtl }, digits) {
  // تنوين الفتح لا يقع إلا قبل الألف: بعض الملفات تلصقه بالحرف خطأً
  text = convertDigits(text.replace(/(?<![ةءاأ])\u064B(?![اى])/g, ''), digits);
  // فصل المقاطع اللاتينية عن العربية حتى يبقى اتجاه كل منها سليمًا
  const parts = rtl ? text.split(/([A-Za-z][A-Za-z0-9 .,'’+\-=()<>\/*^:]*[A-Za-z0-9)]|[A-Za-z])/).filter(Boolean) : [text];
  const hp = Math.max(12, Math.round(size * 2));
  return parts.map(t => {
    const isRtl = rtl && !LATIN.test(t);
    return `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? '<w:b/><w:bCs/>' : ''}${color && color !== '000000' ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>${isRtl ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  }).join('');
}
const paraXml = (content, { rtl, align, before = 0, indent = 0 }) => `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${tw(before)}" w:after="0"/>${indent > 6 ? `<w:ind w:start="${tw(indent)}"/>` : ''}${align === 'center' ? '<w:jc w:val="center"/>' : align === 'end' ? '<w:jc w:val="end"/>' : align === 'both' ? '<w:jc w:val="both"/>' : ''}</w:pPr>${content}</w:p>`;

function tableXml(t, digits) {
  const rtl = t.rows.some(r => r.rtl);
  const cols = rtl ? [...t.cols].reverse() : t.cols;
  const edges = t.cols.map((c, i) => i ? (t.cols[i - 1].r + c.x) / 2 : c.x - 4).concat(t.cols.at(-1).r + 4);
  const widths = t.cols.map((_, i) => tw(edges[i + 1] - edges[i])); if (rtl) widths.reverse();
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:color="808080"/>`).join('');
  return `<w:tbl><w:tblPr>${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${t.rows.map(r => `<w:tr>${cols.map((col, i) => {
    const cell = r.cells.filter(c => c.x < col.r && c.x + c.w > col.x);
    const text = cell.map(c => c.text).join(' '), dir = AR.test(text) || (!LATIN.test(text) && rtl);
    return `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${paraXml(text ? runs(text, { size: r.size, color: cell[0].color, bold: cell[0].bold, rtl: dir }, digits) : '', { rtl: dir, align: 'start' })}</w:tc>`;
  }).join('')}</w:tr>`).join('')}</w:tbl>`;
}

function bodyOf(pg, opt, media) {
  const out = [], images = [...pg.images].sort((a, b) => a.y - b.y);
  let bottom = null;
  const gap = y => bottom === null ? Math.max(0, y - pg.top) : Math.max(0, Math.min(40, y - bottom));
  const image = im => {
    const id = media.length + 1, max = pg.right - pg.left, f = Math.min(1, Math.max(max, 100) / im.w), cx = Math.round(im.w * f * 12700), cy = Math.round(im.h * f * 12700);
    media.push(im.bytes);
    const mid = im.x + im.w / 2, c = (pg.left + pg.right) / 2;
    const align = Math.abs(mid - c) < (pg.right - pg.left) * 0.12 ? 'center' : mid < c ? 'end' : 'start';
    out.push(paraXml(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="img${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="img${id}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, { rtl: true, align, before: gap(im.y) }));
    bottom = Math.max(bottom ?? 0, im.y + im.h);
  };
  const rows = pg.rows;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    while (images.length && images[0].y <= r.y) image(images.shift());
    const t = tableAt(rows, i);
    if (t) {
      if (gap(r.y) > 4) out.push(paraXml('', { rtl: true, before: gap(r.y) - 4 }));
      out.push(tableXml(t, opt.digits), '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>');
      const last = t.rows.at(-1); bottom = last.y + last.h; i += t.rows.length - 1; continue;
    }
    const align = alignOf(r, pg), before = gap(r.y);
    const styled = c => ({ size: r.size, color: c.color, bold: c.bold, rtl: r.rtl });
    let content = r.cells.map((c, n) => (n ? '<w:r><w:tab/></w:r>' : '') + runs(c.text, styled(c), opt.digits)).join('');
    // ضم أسطر الفقرة الملتفّة
    let last = r, wrapped = false;
    const full = l => (l.rtl ? l.x - pg.left : pg.right - (l.x + l.w)) < (pg.right - pg.left) * 0.07;
    while (r.cells.length === 1 && align !== 'center' && !r.added && full(last) && last.w > (pg.right - pg.left) * 0.7) {
      const n = rows[i + 1];
      if (!n || n.added || n.cells.length !== 1 || n.rtl !== r.rtl || Math.abs(n.size - r.size) > 1 || n.y - (last.y + last.h) > r.size * 0.9 || n.cells[0].bold !== r.cells[0].bold || /^\s*([•\-–*▪]|[0-9٠-٩]+\s*[.)\-]|\(?[أ-ي]\))/.test(n.cells[0].text)) break;
      content += runs(' ', styled(n.cells[0]), 'keep') + runs(n.cells[0].text, styled(n.cells[0]), opt.digits);
      last = n; i++; wrapped = true;
    }
    const indent = align === 'start' ? (r.rtl ? pg.right - (r.x + r.w) : r.x - pg.left) : 0;
    out.push(paraXml(content, { rtl: r.rtl, align: wrapped ? 'both' : align, before, indent }));
    bottom = last.y + last.h;
  }
  images.forEach(image);
  return out.join('');
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function sectPr(pg) {
  const b = pg.box, m = { l: Math.max(18, Math.min(90, pg.left - b.x - 2)), r: Math.max(18, Math.min(90, b.x + b.w - pg.right - 2)), t: Math.max(18, Math.min(72, pg.top - b.y)) };
  return `<w:sectPr><w:pgSz w:w="${tw(b.w)}" w:h="${tw(b.h)}"${b.w > b.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(m.t)}" w:right="${tw(m.r)}" w:bottom="360" w:left="${tw(m.l)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
}

/* opt: { mode: 'auto'|'ocr', lang: 'ara+eng'|'ara'|'eng', digits: 'keep'|'hindi'|'latin' } */
export async function buildEditableDocx(pages, opt, progress = () => {}) {
  opt = { mode: 'auto', lang: 'ara+eng', digits: 'keep', ...opt };
  const zip = new window.JSZip(), media = [], body = [], report = { ocr: 0, empty: 0, low: [] };
  for (let i = 0; i < pages.length; i++) {
    const label = `صفحة ${ar(i + 1)} من ${ar(pages.length)}`; progress(label);
    const pg = await analyze(pages[i], opt, label);
    pg.top = Math.min(...pg.rows.map(r => r.y), ...pg.images.map(r => r.y), pg.box.y + pg.box.h * 0.1);
    pg.left = Math.min(pg.left, pg.box.x + 72); pg.right = Math.max(pg.right, pg.box.x + pg.box.w - 72);
    // هوامش متماثلة حتى يبقى التوسيط في موضعه
    const margin = Math.max(18, Math.min(pg.left - pg.box.x, pg.box.x + pg.box.w - pg.right));
    pg.left = pg.box.x + margin; pg.right = pg.box.x + pg.box.w - margin;
    if (pg.broken && pg.ocr) report.broken = (report.broken || 0) + 1;
    if (pg.ocr) { report.ocr++; if (pg.confidence < 70) report.low.push(i + 1); }
    if (pg.empty) report.empty++;
    let xml = bodyOf(pg, opt, media) || '<w:p/>';
    // كل صفحة قسم مستقل بمقاسها
    if (i < pages.length - 1) xml += `<w:p><w:pPr><w:spacing w:after="0" w:line="20" w:lineRule="exact"/>${sectPr(pg)}</w:pPr></w:p>`;
    else xml += sectPr(pg);
    body.push(xml);
  }
  media.forEach((m, i) => zip.file(`word/media/img${i + 1}.png`, m));
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map((_, i) => `<Relationship Id="img${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${i + 1}.png"/>`).join('')}</Relationships>`);
  zip.file('word/styles.xml', `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
  zip.file('word/document.xml', `${XML}<w:document ${NS}><w:body>${body.join('')}</w:body></w:document>`);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { blob, report };
}
