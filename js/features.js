// المعادلات، الصفحات، التصدير، البحث، والتوقيع والختم وغيرها
import { $, $$, S, page, ar, en, num, clamp, uid, commit, emit, resetHistory, toast, busy, download, dialog } from './core.js';
import { drawObject, fit, SHAPES, loadFonts } from './draw.js';
import { pdfjs, PDFLib, buildPdf, renderFull, renderBase, rotatePage, blankPage, cropOf, canvasBytes, safeScale, addAsset, imageToAsset, openDoc } from './pdfio.js';
import * as A from './app.js';
import { GLOSSARY } from './glossary.js';

const need = () => page() || (toast('افتح ملفًا أو أنشئ صفحة أولًا'), null);
const clone = o => JSON.parse(JSON.stringify(o));
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeName = () => (S.name || 'ملف').replace(/[\\/:*?"<>|]/g, '-');

export function menu(title, items) {
  dialog({ title, ok: null, cancel: 'إغلاق', html: `<div class="grid">${items.map((it, i) => `<button type="button" data-i="${i}">${it[2] || ''}<span>${it[0]}</span></button>`).join('')}</div>`,
    onOpen: d => $$('[data-i]', d).forEach(b => b.onclick = () => { d.close(); items[b.dataset.i][1](); }) });
}

/* المعادلات */
const TEMPLATES = [['كسر', 'كسر{ }{ }'], ['جذر', 'جذر{ }'], ['جذر تكعيبي', 'جذر[٣]{ }'], ['أس', '^{ }'], ['دليل', '_{ }'], ['أقواس', '( )'], ['قيمة مطلقة', '| |'], ['نهاية', 'نها{س←٠}'], ['مجموع', 'مج{ر=١}{ن}'], ['تكامل', 'تكامل{أ}{ب}'], ['متجه', 'متجه{أ ب}']];
const SYMBOLS = ['س', 'ص', 'ع', 'ن', '+', '−', '×', '÷', '=', '≠', '≤', '≥', '<', '>', '±', 'π', '∞', '°', '∠', '△', '∥', '⊥', '←', '⇒', '∈', '∪', '∩', 'θ', 'Δ', '√', 'جا', 'جتا', 'ظا', 'لو', '٪'];
export async function equationDialog(obj) {
  if (!need()) return;
  await loadFonts('Amiri'); await loadFonts('Cairo');
  let out = obj?.text ?? 'كسر{س^٢ − ٤}{س − ٢} = س + ٢', font = obj?.font || 'Amiri';
  const r = await dialog({ title: 'محرّر المعادلات', ok: obj ? 'حفظ التعديل' : 'إدراج في الصفحة', html: `
    <canvas id="eqPrev"></canvas>
    <textarea id="eqSrc" rows="2" dir="rtl"></textarea>
    <div class="chips">${TEMPLATES.map((t, i) => `<button type="button" data-t="${i}">${t[0]}</button>`).join('')}</div>
    <div class="chips sym">${SYMBOLS.map(t => `<button type="button" data-s="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <label>الخط<select id="eqFont">${['Amiri', 'Noto Naskh Arabic', 'Cairo', 'Tajawal'].map(f => `<option ${f === font ? 'selected' : ''}>${f}</option>`).join('')}</select></label>`,
    onOpen: d => {
      const src = $('#eqSrc', d), cv = $('#eqPrev', d);
      const show = async () => {
        out = src.value; font = $('#eqFont', d).value; await loadFonts(font);
        const o = fit({ type: 'eq', text: out, size: 30, font, color: '#0f172a', x: 0, y: 0 });
        const W = 320, H = 120, k = Math.min(1, W / (o.w + 10), H / (o.h + 10));
        cv.width = W * 2; cv.height = H * 2; const c = cv.getContext('2d'); c.scale(2 * k, 2 * k); o.x = W / k / 2; o.y = H / k / 2; drawObject(c, o);
      };
      const insert = t => { const a = src.selectionStart, b = src.selectionEnd; src.setRangeText(t, a, b, 'end'); const hole = t.indexOf('{ }') >= 0 ? t.indexOf('{ }') + 1 : t === '( )' || t === '| |' ? 1 : -1; if (hole >= 0) src.setSelectionRange(a + hole, a + hole + 1); src.focus(); show(); };
      src.value = out; src.oninput = show; $('#eqFont', d).onchange = show;
      $$('[data-t]', d).forEach(b => b.onclick = () => insert(TEMPLATES[b.dataset.t][1]));
      $$('[data-s]', d).forEach(b => b.onclick = () => insert(b.dataset.s));
      show();
    } });
  if (!r || !out.trim()) return;
  await loadFonts(font);
  if (obj) { Object.assign(obj, { text: out, font }); fit(obj); return commit(); }
  const c = A.viewCenter();
  A.addObject(fit({ type: 'eq', text: out, font, size: Math.max(S.style.size, 20), color: S.style.color, ...c }));
}

/* الأشكال */
const GROUPS = { shapes: ['line', 'arrow', 'rect', 'square', 'circle', 'ellipse', 'triangle', 'polygon', 'star', 'heart'], math: ['rtri', 'isosceles', 'parallelogram', 'trapezoid', 'rhombus', 'hexagon', 'axes', 'numberline', 'protractor', 'ruler', 'compass', 'angle', 'arc', 'sector', 'grid', 'cube', 'cuboid', 'cylinder', 'cone', 'pyramid', 'sphere'] };
export function shapeMenu(group) {
  if (!need()) return;
  menu(group === 'shapes' ? 'الأشكال' : 'الأدوات الهندسية', GROUPS[group].map(k => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 96; const c = cv.getContext('2d');
    let w = 72, h = 72; if (k === 'ruler') h = 24; if (k === 'numberline') { w = 84; h = 30; } if (k === 'protractor' || k === 'angle') h = 40; if (['cylinder', 'cone', 'compass'].includes(k)) w = 50; if (['cuboid', 'parallelogram', 'trapezoid', 'rtri'].includes(k)) h = 50;
    c.scale(1, 1); drawObject(c, { type: 'shape', kind: k, x: 48, y: k === 'compass' ? 42 : 48, w, h: k === 'compass' ? 56 : h, color: '#1e3a8a', width: 2, sides: 5, n: 2 });
    return [SHAPES[k][0], () => A.setTool('shape', k), `<img alt="" src="${cv.toDataURL()}">`];
  }));
}

/* التوقيع والختم والصورة وQR */
export async function signature() {
  if (!need()) return;
  let strokes = [], saved = null; try { saved = JSON.parse(localStorage.getItem('sig')); } catch {}
  const r = await dialog({ title: 'التوقيع اليدوي', ok: 'إدراج', html: `<canvas id="sig" width="640" height="260"></canvas><div class="chips"><button type="button" id="sigClear">مسح</button>${saved ? '<button type="button" id="sigOld">توقيعي المحفوظ</button>' : ''}</div><label class="chk"><input type="checkbox" id="sigKeep" checked> احفظ التوقيع على هذا الجهاز</label>`,
    onOpen: d => {
      const cv = $('#sig', d), c = cv.getContext('2d'); let cur = null;
      const paint = () => { c.clearRect(0, 0, 640, 260); c.lineWidth = 4; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#1e3a8a'; strokes.forEach(s => { c.beginPath(); s.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...p)); c.stroke(); }); };
      const at = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * 640 / b.width, (e.clientY - b.top) * 260 / b.height]; };
      cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); cur = [at(e)]; strokes.push(cur); };
      cv.onpointermove = e => { if (cur) { cur.push(at(e)); paint(); } };
      cv.onpointerup = cv.onpointercancel = () => (cur = null);
      $('#sigClear', d).onclick = () => { strokes = []; paint(); };
      if (saved) $('#sigOld', d).onclick = () => { strokes = clone(saved); paint(); };
      d.addEventListener('close', () => { if (d.returnValue === 'ok' && $('#sigKeep', d).checked && strokes.length) try { localStorage.setItem('sig', JSON.stringify(strokes)); } catch {} });
    } });
  if (!r || !strokes.length) return;
  const all = strokes.flat(), x0 = Math.min(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), W = Math.max(10, Math.max(...all.map(p => p[0])) - x0), H = Math.max(10, Math.max(...all.map(p => p[1])) - y0);
  const norm = s => (s.length < 2 ? [s[0], s[0]] : s).map(p => [(p[0] - x0) / W, (p[1] - y0) / H]);
  const w = Math.min(180, page().w * 0.4);
  A.addObject({ type: 'path', ...A.viewCenter(), w, h: w * H / W, pts: norm(strokes[0]), more: strokes.slice(1).map(norm), color: '#1e3a8a', width: 2 });
}
export async function stamp() {
  if (!need()) return;
  const r = await dialog({ title: 'ختم', fields: [{ id: 't', label: 'نص الختم (سطر أو أكثر)', type: 'area', value: 'تمّ التصحيح\nأ. عبد عمار' }, { id: 'c', label: 'اللون', type: 'select', value: '#b91c1c', options: [['#b91c1c', 'أحمر'], ['#1d4ed8', 'أزرق'], ['#15803d', 'أخضر']] }] });
  if (r?.t.trim()) A.addObject({ type: 'stamp', ...A.viewCenter(), w: 150, h: 110, text: r.t.trim(), color: r.c });
}
export function insertImage() {
  if (!need()) return;
  A.pickFile('image/*', false, async f => {
    if (!f[0]) return;
    try { const a = await imageToAsset(f[0]); const k = Math.min(page().w * 0.6 / a.w, page().h * 0.6 / a.h, 1); A.addObject({ type: 'image', asset: a.id, ...A.viewCenter(), w: a.w * k, h: a.h * k }); }
    catch { toast('تعذّرت قراءة الصورة'); }
  });
}
export async function qr() {
  if (!need()) return;
  const r = await dialog({ title: 'إدراج رمز QR', fields: [{ id: 't', label: 'الرابط أو النص', type: 'area' }] });
  if (!r?.t.trim()) return;
  try {
    window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
    const q = window.qrcode(0, 'M'); q.addData(r.t.trim()); q.make();
    const n = q.getModuleCount(), m = 10, cv = document.createElement('canvas'); cv.width = cv.height = (n + 8) * m;
    const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) c.fillRect((x + 4) * m, (y + 4) * m, m, m);
    const a = await addAsset(cv.toDataURL());
    A.addObject({ type: 'image', asset: a.id, ...A.viewCenter(), w: 110, h: 110 });
  } catch { toast('النص طويل جدًا على رمز QR'); }
}

/* ترقيم الصفحات والعلامة المائية */
export async function numbering() {
  if (!need()) return;
  const r = await dialog({ title: 'ترقيم الصفحات', fields: [
    { id: 'f', label: 'الصيغة', type: 'select', value: 'of', options: [['n', '٣'], ['of', '٣ من ١٠'], ['page', 'صفحة ٣']] },
    { id: 'p', label: 'الموضع', type: 'select', value: 'bc', options: [['bc', 'أسفل الوسط'], ['bl', 'أسفل اليسار'], ['br', 'أسفل اليمين'], ['tc', 'أعلى الوسط'], ['off', 'إزالة الترقيم']] },
    { id: 's', label: 'يبدأ من', type: 'num', value: 1 }] });
  if (!r) return;
  await loadFonts('Cairo');
  const start = Math.round(num(r.s, 1)), last = start + S.pages.length - 1;
  S.pages.forEach((p, i) => {
    p.objects = p.objects.filter(o => o.tag !== 'num'); if (r.p === 'off') return;
    const n = start + i, k = cropOf(p), text = r.f === 'n' ? `${n}` : r.f === 'of' ? `${n} من ${last}` : `صفحة ${n}`;
    const o = fit({ id: uid(), tag: 'num', type: 'text', text, size: 12, font: 'Cairo', align: 'center', color: '#334155', digits: true, rot: 0 });
    o.x = k.x + (r.p === 'bl' ? 30 + o.w / 2 : r.p === 'br' ? k.w - 30 - o.w / 2 : k.w / 2); o.y = k.y + (r.p === 'tc' ? 24 : k.h - 24);
    p.objects.push(o);
  });
  commit();
}
export async function ownWatermark() {
  if (!need()) return;
  const r = await dialog({ title: 'علامة مائية خاصة بك', fields: [{ id: 't', label: 'النص (اتركه فارغًا لإزالة علامتك)', value: 'أ. عبد عمار' }, { id: 'o', label: 'الشفافية', type: 'select', value: '0.15', options: [['0.08', 'خفيفة جدًا'], ['0.15', 'خفيفة'], ['0.3', 'متوسطة']] }] });
  if (!r) return;
  await loadFonts('Cairo');
  for (const p of S.pages) {
    p.objects = p.objects.filter(o => o.tag !== 'wm'); if (!r.t.trim()) continue;
    const k = cropOf(p), o = fit({ id: uid(), tag: 'wm', type: 'wm', text: r.t.trim(), size: 60, font: 'Cairo', bold: true, align: 'center', color: '#475569', digits: true });
    const f = Math.min(1, k.w * 0.9 / o.w); o.size *= f; fit(o);
    Object.assign(o, { x: k.x + k.w / 2, y: k.y + k.h / 2, rot: -Math.atan2(k.h, k.w) * 0.8, opacity: +r.o });
    p.objects.push(o);
  }
  commit();
}
export function copyToAll(o) {
  const src = page();
  for (const p of S.pages) if (p !== src) p.objects.push({ ...clone(o), id: uid(), x: o.x / src.w * p.w, y: o.y / src.h * p.h, w: o.w / src.w * p.w, h: o.h / src.h * p.h });
  commit(); toast('طُبّق المسح على كل الصفحات. راجع كل صفحة قبل الحفظ.');
}

/* إزالة العلامة المائية باللون مع معاينة */
export async function watermarkColor(hex) {
  const p = page(), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  let tol = 30, small = null;
  const src = await renderBase({ ...p, filter: null }, Math.min(1.2, 700 / p.w));
  const r = await dialog({ title: 'معاينة إزالة العلامة المائية', ok: 'تطبيق', html: `<canvas id="wmPrev"></canvas><label>قوة الإزالة: <b id="tolOut"></b><input type="range" id="tol" min="5" max="110" value="30"></label><label>الصفحات<select id="wmAll"><option value="one">هذه الصفحة</option><option value="all">كل الصفحات</option></select></label><p class="note">استخدمها في ملفاتك الخاصة فقط. قد تتأثر الكتابة التي لونها قريب من لون العلامة، فراجع المعاينة.</p>`,
    onOpen: d => {
      const cv = $('#wmPrev', d); cv.width = src.width; cv.height = src.height;
      const show = async () => {
        tol = +$('#tol', d).value; $('#tolOut', d).textContent = ar(tol);
        const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(src, 0, 0);
        const { applyFilter } = await import('./pdfio.js'); applyFilter(c, { color: rgb(hex), bg: [255, 255, 255], tol });
      };
      $('#tol', d).oninput = show; show();
      d.addEventListener('close', () => (small = $('#wmAll', d).value));
    } });
  A.setTool('select');
  if (!r) return;
  for (const q of small === 'all' ? S.pages : [p]) q.filter = { color: rgb(hex), bg: [255, 255, 255], tol };
  commit();
}
export function watermarkMenu() {
  if (!need()) return;
  menu('إزالة العلامة المائية من ملفك', [
    ['إزالة بحسب اللون', () => A.setTool('wmcolor'), '🎯'],
    ['تغطية مستطيلة', () => { A.setTool('erase'); $('#allPages').checked = S.style.allPages = confirm('هل تريد تطبيق التغطية على الموضع نفسه في كل الصفحات؟'); }, '▭'],
    ['إلغاء الإزالة اللونية', () => { S.pages.forEach(p => (p.filter = null)); commit(); }, '↩'],
  ]);
}

/* القص والكشف */
export async function applyCrop(r) {
  const res = await dialog({ title: 'قصّ الصفحة', fields: [{ id: 'a', label: 'طبّق على', type: 'select', value: 'one', options: [['one', 'هذه الصفحة'], ['all', 'كل الصفحات']] }] });
  A.setTool('select'); if (!res) return;
  const src = page();
  for (const p of res.a === 'all' ? S.pages : [src]) {
    const x = clamp(r.x / src.w * p.w, 0, p.w - 10), y = clamp(r.y / src.h * p.h, 0, p.h - 10);
    p.crop = { x, y, w: clamp(r.w / src.w * p.w, 10, p.w - x), h: clamp(r.h / src.h * p.h, 10, p.h - y) };
  }
  commit(); A.fitZoom();
}
export async function splitCover() {
  const p = page(), o = p.objects.find(x => x.id === S.sel); if (o?.type !== 'cover') return;
  const r = await dialog({ title: 'كشف تدريجي', fields: [{ id: 'n', label: 'عدد الأسطر (الأجزاء)', type: 'num', value: 4 }] });
  if (!r) return;
  const n = clamp(Math.round(num(r.n, 4)), 2, 20), h = o.h / n;
  p.objects.splice(p.objects.indexOf(o), 1, ...Array.from({ length: n }, (_, i) => ({ ...clone(o), id: uid(), y: o.y - o.h / 2 + h * (i + 0.5), h })));
  S.sel = null; commit();
}

/* الصفحات */
function thumbKey(p) { return [p.id, p.rot, p.bg, p.grid, JSON.stringify(p.filter), JSON.stringify(p.crop), JSON.stringify(p.objects)].join('|'); }
const cache = new Map();
async function thumb(p) {
  const key = thumbKey(p);
  if (!cache.has(key)) { if (cache.size > 300) cache.clear(); cache.set(key, renderFull(p, 150 / p.w).then(c => c.toDataURL('image/jpeg', 0.7))); }
  return cache.get(key);
}
let thumbTimer;
export function thumbs() {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => {
    const box = $('#thumbs');
    while (box.children.length > S.pages.length) box.lastChild.remove();
    S.pages.forEach((p, i) => {
      let b = box.children[i];
      if (!b) { b = document.createElement('button'); b.innerHTML = '<img alt=""><span></span>'; box.append(b); b.onclick = () => { A.go([...box.children].indexOf(b)); box.parentElement.classList.remove('show'); }; }
      b.querySelector('span').textContent = ar(i + 1); b.classList.toggle('on', i === S.cur);
      const key = thumbKey(p);
      if (b.dataset.key !== key) { b.dataset.key = key; new IntersectionObserver((es, ob) => { if (es[0].isIntersecting) { ob.disconnect(); thumb(p).then(u => (b.querySelector('img').src = u)); } }).observe(b); }
    });
  }, 200);
  [...$('#thumbs').children].forEach((b, i) => b.classList.toggle('on', i === S.cur));
}

function parseRanges(text, n) {
  const out = [];
  for (const part of en(text).split(/[,،]/)) {
    const m = part.trim().match(/^(\d+)\s*(?:-|–|إلى)?\s*(\d+)?$/); if (!m) continue;
    for (let i = +m[1]; i <= +(m[2] || m[1]); i++) if (i >= 1 && i <= n) out.push(i - 1);
  }
  return out;
}
export function organize() {
  if (!need()) return;
  dialog({ title: 'ترتيب الصفحات', ok: null, cancel: 'تم', html: '<div class="pages"></div>', onOpen: d => {
    d.classList.add('wide'); const box = $('.pages', d);
    const paint = () => {
      box.innerHTML = '';
      S.pages.forEach((p, i) => {
        const el = document.createElement('div');
        el.innerHTML = `<img alt=""><b>${ar(i + 1)}</b><div><button type="button" title="قبل">▶</button><button type="button" title="بعد">◀</button><button type="button" title="تدوير">⟳</button><button type="button" title="تكرار">⧉</button><button type="button" title="حذف">🗑</button></div>`;
        thumb(p).then(u => (el.querySelector('img').src = u));
        const [a, b, r, c, x] = $$('button', el);
        const done = () => { S.cur = clamp(S.cur, 0, S.pages.length - 1); commit(); paint(); };
        const move = j => { if (j < 0 || j >= S.pages.length) return; [S.pages[i], S.pages[j]] = [S.pages[j], S.pages[i]]; done(); };
        a.onclick = () => move(i - 1); b.onclick = () => move(i + 1);
        r.onclick = () => { rotatePage(p); done(); };
        c.onclick = () => { const q = clone(p); q.id = uid(); q.objects.forEach(o => (o.id = uid())); S.pages.splice(i + 1, 0, q); done(); };
        x.onclick = () => { if (S.pages.length === 1) return toast('لا يمكن حذف الصفحة الوحيدة'); S.pages.splice(i, 1); done(); };
        box.append(el);
      });
    };
    paint();
  } });
}
export function rotateCurrent() { if (need()) { rotatePage(page()); commit(); A.fitZoom(); } }
export function insertBlank(bg = '#ffffff', grid = 'none', board = false) {
  const ref = page(), p = board ? blankPage(bg, 960, 600, grid) : blankPage(bg, ref?.w || 595, ref?.h || 842, grid);
  if (!ref) { S.pages = [p]; S.cur = 0; resetHistory(); } else { S.pages.splice(S.cur + 1, 0, p); S.cur++; S.sel = null; }
  commit(); A.fitZoom();
}
export function merge() { A.pickFile('application/pdf,.pdf,image/*', true, f => A.openFiles(f, true)); }
export async function split() {
  if (!need()) return;
  const r = await dialog({ title: 'تقسيم الملف', fields: [{ id: 'm', label: 'الطريقة', type: 'select', value: 'range', options: [['range', 'استخراج صفحات محددة'], ['each', 'كل صفحة في ملف (ملف مضغوط)']] }, { id: 'p', label: `أرقام الصفحات، مثل: ١-٣، ٥ (العدد ${ar(S.pages.length)})`, value: '١' }] });
  if (!r) return;
  await busy('جارٍ التقسيم…');
  try {
    if (r.m === 'range') {
      const idx = parseRanges(r.p, S.pages.length); if (!idx.length) throw new Error('range');
      download(new Blob([await buildPdf(idx.map(i => S.pages[i]))], { type: 'application/pdf' }), `${safeName()} - جزء.pdf`);
    } else {
      const zip = new window.JSZip();
      for (let i = 0; i < S.pages.length; i++) { await busy(`صفحة ${ar(i + 1)} من ${ar(S.pages.length)}`); zip.file(`page-${String(i + 1).padStart(3, '0')}.pdf`, await buildPdf([S.pages[i]])); }
      download(await zip.generateAsync({ type: 'blob' }), `${safeName()} - صفحات.zip`);
    }
  } catch (e) { console.error(e); toast(e.message === 'range' ? 'أرقام الصفحات غير صحيحة' : 'تعذّر التقسيم'); }
  busy();
}

/* الحفظ والتصدير */
export async function save() {
  if (!need()) return;
  const r = await dialog({ title: 'حفظ PDF', ok: 'حفظ', fields: [
    { id: 'n', label: 'اسم الملف', value: `${S.name} - معدّل` },
    { id: 's', label: 'احذف المحتوى الممسوح والمقصوص نهائيًا (تتحول تلك الصفحات إلى صور)', type: 'check', value: true },
    { id: 'c', label: 'أظهر أغطية الحل في الملف', type: 'check' },
    { id: 'p', label: 'كلمة سر للملف (اختيارية)', type: 'password' }] });
  if (!r) return;
  await busy('جارٍ إنشاء الملف…');
  try {
    const bytes = await buildPdf(S.pages, { secure: r.s, covers: r.c, password: r.p || undefined }, (i, n) => ($('#busy span').textContent = `صفحة ${ar(i)} من ${ar(n)}`));
    download(new Blob([bytes], { type: 'application/pdf' }), (r.n || 'ملف').replace(/[\\/:*?"<>|]/g, '-') + '.pdf');
    toast('حُفظ الملف');
  } catch (e) { console.error(e); toast('تعذّر الحفظ: ' + e.message, 5000); }
  busy();
}
export async function compress() {
  if (!need()) return;
  const r = await dialog({ title: 'ضغط PDF', ok: 'ضغط وحفظ', html: '<p class="note">يحوّل الضغطُ الصفحاتِ إلى صور، فلا يبقى نصها قابلًا للتحديد. وهو مفيد للملفات المصوّرة خاصة.</p>', fields: [{ id: 'l', label: 'المستوى', type: 'select', value: 'mid', options: [['low', 'حجم صغير جدًا'], ['mid', 'متوازن'], ['high', 'جودة أعلى']] }] });
  if (!r) return;
  await busy('جارٍ الضغط…');
  try {
    const [dpi, quality] = { low: [80, 0.5], mid: [115, 0.68], high: [150, 0.8] }[r.l];
    const bytes = await buildPdf(S.pages, { flattenAll: true, dpi, quality });
    const before = [...new Set(S.pages.map(p => p.doc))].reduce((t, d) => t + (S.docs.get(d)?.bytes.length || 0), 0);
    download(new Blob([bytes], { type: 'application/pdf' }), `${safeName()} - مضغوط.pdf`);
    const mb = b => ar((b / 1048576).toFixed(2)) + ' م.ب';
    toast(before && bytes.length >= before ? `الناتج (${mb(bytes.length)}) ليس أصغر من الأصل (${mb(before)})؛ احتفظ بالأصل.` : `حجم الناتج ${mb(bytes.length)}`, 6000);
  } catch (e) { console.error(e); toast('تعذّر الضغط'); }
  busy();
}
export async function toImages() {
  if (!need()) return;
  await busy('جارٍ التحويل إلى صور…');
  try {
    const zip = S.pages.length > 1 ? new window.JSZip() : null;
    for (let i = 0; i < S.pages.length; i++) {
      const bytes = await canvasBytes(await renderFull(S.pages[i], 200 / 72, { covers: false }));
      if (zip) zip.file(`page-${String(i + 1).padStart(3, '0')}.png`, bytes); else download(new Blob([bytes], { type: 'image/png' }), `${safeName()}.png`);
    }
    if (zip) download(await zip.generateAsync({ type: 'blob' }), `${safeName()} - صور.zip`);
  } catch (e) { console.error(e); toast('تعذّر التحويل'); }
  busy();
}

async function pageItems(p) {
  if (!p.doc) return [];
  const pg = await S.docs.get(p.doc).pdf.getPage(p.idx + 1), vp = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
  const tc = await pg.getTextContent();
  return tc.items.filter(it => it.str).map(it => {
    const m = pdfjs.Util.transform(vp.transform, it.transform), h = Math.hypot(m[2], m[3]) || 10;
    const dx = m[0] / (Math.hypot(m[0], m[1]) || 1), dy = m[1] / (Math.hypot(m[0], m[1]) || 1);
    const xs = [m[4], m[4] + dx * it.width, m[4] + dy * h, m[4] + dx * it.width + dy * h], ys = [m[5], m[5] + dy * it.width, m[5] - dx * h, m[5] + dy * it.width - dx * h];
    return { str: it.str.normalize('NFKC'), x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), base: m[5] };
  });
}
// بعض الملفات تخزّن العربية حرفًا حرفًا، فنعيد تركيب الأسطر بترتيبها المنطقي
async function pageLines(p) {
  const rows = [];
  for (const it of (await pageItems(p)).filter(i => i.w > 0).sort((a, b) => a.base - b.base)) {
    const l = rows.find(l => Math.abs(l.base - it.base) < it.h * 0.5);
    l ? l.items.push(it) : rows.push({ base: it.base, items: [it] });
  }
  return rows.map(({ items }) => {
    const rtl = items.some(i => /[\u0621-\u064A]/.test(i.str));
    items.sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
    if (rtl) { // الأرقام والكلمات اللاتينية داخل السطر العربي تُقرأ من اليسار
      const ltr = i => /[A-Za-z0-9٠-٩]/.test(i.str) && !/[\u0621-\u064A]/.test(i.str);
      for (let i = 0; i < items.length; i++) { let j = i; while (j < items.length && ltr(items[j])) j++; if (j - i > 1) items.splice(i, j - i, ...items.slice(i, j).reverse()); if (j > i) i = j - 1; }
    }
    let text = ''; const map = [];
    items.forEach((it, k) => {
      const prev = items[k - 1];
      if (prev && Math.max(it.x - (prev.x + prev.w), prev.x - (it.x + it.w)) > it.h * 0.25 && !text.endsWith(' ')) { text += ' '; map.push(it); }
      for (const ch of it.str) { if (ch === ' ' && text.endsWith(' ')) continue; text += ch; for (let n = 0; n < ch.length; n++) map.push(it); }
    });
    return { rtl, text, map };
  }).filter(l => l.text.trim());
}
const unite = items => { const x = Math.min(...items.map(i => i.x)), y = Math.min(...items.map(i => i.y)); return { x, y, w: Math.max(...items.map(i => i.x + i.w)) - x, h: Math.max(...items.map(i => i.y + i.h)) - y }; };

async function docx(mode) {
  const zip = new window.JSZip(), body = [], rels = [];
  const para = (t, rtl) => `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}</w:pPr><w:r><w:rPr>${rtl ? '<w:rtl/>' : ''}<w:rFonts w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="28"/></w:rPr><w:t xml:space="preserve">${esc(t.replace(/[\u0000-\u0008\u000B-\u001F]/g, ''))}</w:t></w:r></w:p>`;
  for (let i = 0; i < S.pages.length; i++) {
    const p = S.pages[i]; await busy(`صفحة ${ar(i + 1)} من ${ar(S.pages.length)}`);
    if (i) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    if (mode === 'img') {
      const cv = await renderFull(p, 170 / 72, { covers: false }), k = cropOf(p), f = Math.min(1, 560 / k.w, 790 / k.h), cx = Math.round(k.w * f * 12700), cy = Math.round(k.h * f * 12700);
      zip.file(`word/media/p${i}.jpg`, await canvasBytes(cv, 'image/jpeg', 0.9));
      rels.push(`<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p${i}.jpg"/>`);
      body.push(`<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${i + 1}" name="p${i}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${i + 1}" name="p${i}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
    } else {
      (await pageLines(p)).forEach(l => body.push(para(l.text, l.rtl)));
      p.objects.filter(o => o.type === 'text' || o.type === 'eq').sort((a, b) => a.y - b.y).forEach(o => body.push(para(o.digits ? ar(o.text) : o.text, true)));
    }
  }
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="340" w:bottom="340" w:left="340" w:right="340" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
export async function toWord() {
  if (!need()) return;
  const r = await dialog({ title: 'تحويل إلى Word', ok: 'تحويل', fields: [{ id: 'm', label: 'الطريقة', type: 'select', value: 'img', options: [['img', 'صور الصفحات (مطابق للشكل)'], ['text', 'نص قابل للتعديل (تقريبي)']] }] });
  if (!r) return;
  await busy('جارٍ التحويل…');
  try { download(await docx(r.m), `${safeName()}.docx`); } catch (e) { console.error(e); toast('تعذّر التحويل'); }
  busy();
}
export async function print() {
  if (!need()) return;
  await busy('جارٍ تجهيز الطباعة…');
  const area = $('#print'); area.innerHTML = '';
  for (const p of S.pages) { const img = new Image(); img.src = (await renderFull(p, 180 / 72, { covers: false })).toDataURL('image/jpeg', 0.92); await img.decode(); area.append(img); }
  await busy(); window.print();
}

/* البحث والترجمة والقراءة */
let found = [];
export const marks = p => found.filter(f => f.page === p.id);
const norm = t => t.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[٠-٩]/g, d => en(d)).toLowerCase();
export async function search() {
  if (!need()) return;
  const r = await dialog({ title: 'البحث داخل النص', ok: 'بحث', fields: [{ id: 'q', label: 'الكلمة (اتركها فارغة لإزالة التظليل)', value: '' }] });
  if (!r) return;
  found = []; const q = norm(r.q.trim()); if (!q) return A.paintLive();
  await busy('جارٍ البحث…');
  let any = false;
  for (const p of S.pages) {
    const lines = await pageLines(p); if (lines.length) any = true;
    for (const l of lines) {
      let hay = ''; const map = [];
      for (let i = 0; i < l.text.length; i++) for (const c of norm(l.text[i])) { hay += c; map.push(l.map[i]); }
      for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + q.length)) found.push({ page: p.id, ...unite(map.slice(at, at + q.length)) });
    }
    for (const o of p.objects) if ((o.type === 'text' || o.type === 'eq') && norm(o.text).includes(q)) found.push({ page: p.id, x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h });
  }
  await busy();
  if (!found.length) { A.paintLive(); return toast(any ? 'لا توجد نتائج' : 'لا يحتوي الملف على نص قابل للبحث (صفحات مصوّرة)', 4000); }
  const pages = [...new Set(found.map(f => f.page))].map(id => S.pages.findIndex(p => p.id === id));
  menu(`النتائج: ${ar(found.length)}`, pages.map(i => [`صفحة ${ar(i + 1)}`, () => A.go(i)]));
}
export function speak(text) {
  if (!('speechSynthesis' in window)) return toast('القراءة الصوتية غير متاحة في هذا المتصفح');
  speechSynthesis.cancel();
  if (!text?.trim()) return;
  const lang = /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en';
  const voice = speechSynthesis.getVoices().find(v => v.lang.startsWith(lang));
  if (speechSynthesis.getVoices().length && !voice) toast('لا يوجد صوت لهذه اللغة على الجهاز. أضفه من إعدادات النظام.', 4000);
  for (const part of text.match(/[\s\S]{1,180}(\s|$)|[\s\S]{1,180}/g)) { const u = new SpeechSynthesisUtterance(part); u.lang = lang === 'ar' ? 'ar-SA' : 'en-US'; if (voice) u.voice = voice; u.rate = 0.9; speechSynthesis.speak(u); }
}
export async function readAloud() {
  if (!need()) return;
  const o = page().objects.find(x => x.id === S.sel);
  if (o?.text) return speak(o.text);
  const text = (await pageLines(page())).map(l => l.text).join('. ') || page().objects.filter(x => x.type === 'text').map(x => x.text).join('. ');
  menu('القراءة الصوتية', [['قراءة نص الصفحة', () => text ? speak(text) : toast('لا يوجد نص في الصفحة'), '🔊'], ['إيقاف', () => speechSynthesis.cancel(), '⏹'], ['كلمة أكتبها', () => translate(), '⌨']]);
}
export async function pickWord(pt) {
  let word = '';
  for (const l of await pageLines(page())) for (const m of l.text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const items = l.map.slice(m.index, m.index + m[0].length), r = unite(items);
    if (pt.x < r.x || pt.x > r.x + r.w || pt.y < r.y || pt.y > r.y + r.h) continue;
    // إن كان السطر قطعة واحدة نقدّر موضع الكلمة داخلها
    if (items[0].str.trim().includes(' ')) { const it = items[0], words = it.str.split(/\s+/).filter(Boolean); let pos = (l.rtl ? 1 - (pt.x - it.x) / it.w : (pt.x - it.x) / it.w) * it.str.length; word = words[0]; for (const w of words) { word = w; pos -= w.length + 1; if (pos < 0) break; } }
    else word = m[0];
  }
  A.setTool('select');
  translate(word.replace(/[^\p{L}\p{N}]/gu, ''));
}
export function translate(word = '') {
  dialog({ title: 'ترجمة كلمة', ok: null, cancel: 'إغلاق', html: `<label>الكلمة<input id="trIn" dir="auto"></label><div id="trOut" class="note"></div><div class="chips"><button type="button" id="trSay">🔊 استمع</button><button type="button" id="trWeb">ترجمة عبر الإنترنت ↗</button><button type="button" id="trPick">التقط من الصفحة</button></div><p class="note">المعجم المدمج للمصطلحات الرياضية ويعمل دون إنترنت. زر «ترجمة عبر الإنترنت» يرسل الكلمة وحدها إلى ترجمة Google.</p>`,
    onOpen: d => {
      const inp = $('#trIn', d), out = $('#trOut', d);
      const show = () => {
        const q = norm(inp.value.trim()).replace(/^ال/, ''); if (q.length < 2) return (out.textContent = '');
        const hits = GLOSSARY.filter(([a, b]) => norm(a).includes(q) || b.toLowerCase().includes(q)).slice(0, 6);
        out.innerHTML = hits.length ? hits.map(([a, b]) => `<div><b>${a}</b> — <span dir="ltr">${b}</span></div>`).join('') : 'غير موجودة في المعجم المدمج';
      };
      inp.value = word; inp.oninput = show; show();
      $('#trSay', d).onclick = () => speak(inp.value);
      $('#trWeb', d).onclick = () => { const t = inp.value.trim(); if (t) window.open(`https://translate.google.com/?sl=auto&tl=${/[\u0600-\u06FF]/.test(t) ? 'en' : 'ar'}&text=${encodeURIComponent(t)}`, '_blank', 'noopener'); };
      $('#trPick', d).onclick = () => { d.close(); A.setTool('pick'); };
    } });
}

/* الحفظ التلقائي على الجهاز */
const db = () => new Promise((res, rej) => { const r = indexedDB.open('pdfteacher', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idb = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('s', mode), r = fn(t.objectStore('s')); t.oncomplete = () => { d.close(); res(r.result); }; t.onerror = () => rej(t.error); }); };
let saveTimer;
export function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!S.pages.length) return;
    try {
      const ids = new Set(S.pages.map(p => p.doc).filter(Boolean));
      // لا نحفظ الملفات المحمية حتى لا تُخزَّن كلمة السر
      if ([...ids].some(id => S.docs.get(id).password)) return await idb('readwrite', s => s.delete('session'));
      await idb('readwrite', s => s.put({ name: S.name, pages: S.pages, cur: S.cur, docs: [...ids].map(id => [id, S.docs.get(id).bytes]), assets: [...S.assets].map(([id, a]) => [id, a.dataUrl]) }, 'session'));
    } catch (e) { console.warn(e); }
  }, 1500);
}
export async function restoreSession() {
  try {
    const s = await idb('readonly', st => st.get('session'));
    if (!s?.pages?.length || S.pages.length) return;
    const btn = $('#emptyRestore'); btn.hidden = false; btn.textContent = `متابعة العمل السابق: ${s.name}`;
    btn.onclick = async () => {
      await busy('جارٍ الاستعادة…');
      try {
        for (const [id, b] of s.docs) await openDoc(b, id);
        for (const [id, u] of s.assets) await addAsset(u, id);
        S.pages = s.pages; S.name = s.name; S.cur = s.cur; resetHistory(); emit(); A.fitZoom();
      } catch { toast('تعذّرت استعادة العمل السابق'); }
      busy();
    };
  } catch (e) { console.warn(e); }
}
export async function clearSession() {
  if (!confirm('سيُغلق الملف ويُحذف العمل المحفوظ على هذا الجهاز. هل تريد المتابعة؟')) return;
  clearTimeout(saveTimer); await idb('readwrite', s => s.delete('session')).catch(() => {}); location.reload();
}

export function init() {
  $('#shapesB').onclick = () => shapeMenu('shapes'); $('#mathB').onclick = () => shapeMenu('math');
  $('#eqB').onclick = () => equationDialog(); $('#imgB').onclick = insertImage; $('#signB').onclick = signature; $('#wmB').onclick = watermarkMenu;
  $('#save').onclick = save; $('#printB').onclick = print; $('#pagesB').onclick = () => $('aside').classList.toggle('show');
  $('#insertB').onclick = () => menu('إدراج', [['ختم', stamp, '🔖'], ['ترقيم الصفحات', numbering, '🔢'], ['علامتي المائية', ownWatermark, '💧'], ['رمز QR', qr, '🔳'], ['تغطية للكشف', () => need() && A.setTool('cover'), '🙈'],
    ['صفحة بيضاء', () => insertBlank(), '📄'], ['ورقة مربعات', () => insertBlank('#ffffff', 'squares'), '▦'], ['ورقة منقّطة', () => insertBlank('#ffffff', 'dots'), '⠿']]);
  $('#fileB').onclick = () => menu('الملف والصفحات', [['ترتيب وحذف الصفحات', organize, '🗂'], ['تدوير الصفحة', rotateCurrent, '⟳'], ['قصّ الصفحة', () => need() && A.setTool('crop'), '✂'], ['إلغاء القص', () => { if (need()) { page().crop = null; commit(); A.fitZoom(); } }, '↩'],
    ['دمج ملفات', merge, '➕'], ['تقسيم', split, '➗'], ['ضغط', compress, '🗜'], ['حفظ بكلمة سر', save, '🔒'], ['تحويل إلى صور', toImages, '🖼'], ['تحويل إلى Word', toWord, '📝'], ['طباعة', print, '🖨'], ['إغلاق ومسح المحفوظ', clearSession, '✖']]);
  $('#searchB').onclick = () => menu('البحث والترجمة', [['بحث في النص', search, '🔍'], ['ترجمة كلمة', () => translate(), '🌐'], ['قراءة صوتية', readAloud, '🔊']]);
}
