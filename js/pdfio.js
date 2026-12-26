// فتح الملفات وعرضها وحفظها — كل المعالجة داخل المتصفح
import * as pdfjs from '../vendor/pdf.min.mjs';
import * as PDFLib from '../vendor/pdf-lib.esm.min.js';
import { S, uid, dialog, clamp } from './core.js';
import { drawObjects, loadFonts, fit } from './draw.js';

export { pdfjs, PDFLib };
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
const asset = p => new URL('../vendor/' + p, import.meta.url).href;

export async function openDoc(bytes, id = uid(), password) {
  let asked = password;
  const task = pdfjs.getDocument({ data: bytes.slice(), password, cMapUrl: asset('cmaps/'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts/'), isEvalSupported: false });
  task.onPassword = async (update, reason) => {
    const r = await dialog({ title: reason === 2 ? 'كلمة السر غير صحيحة' : 'الملف محميّ بكلمة سر', fields: [{ id: 'p', label: 'كلمة السر', type: 'password' }] });
    if (!r) return task.destroy();
    asked = r.p; update(r.p);
  };
  const pdf = await task.promise;
  S.docs.set(id, { bytes, pdf, password: asked });
  return id;
}

export async function pagesFromDoc(id) {
  const { pdf } = S.docs.get(id), out = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const p = await pdf.getPage(i + 1), v = p.getViewport({ scale: 1 });
    out.push({ id: uid(), doc: id, idx: i, rot: 0, w: v.width, h: v.height, crop: null, objects: [], filter: null });
  }
  return out;
}

export const blankPage = (bg = '#ffffff', w = 595, h = 842, grid = 'none') => ({ id: uid(), doc: null, bg, grid, rot: 0, w, h, crop: null, objects: [], filter: null });
export const cropOf = p => p.crop || { x: 0, y: 0, w: p.w, h: p.h };
export const isDark = hex => { const n = parseInt((hex || '#ffffff').slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 130; };

async function viewportOf(pg, scale) {
  const p = await S.docs.get(pg.doc).pdf.getPage(pg.idx + 1);
  return { p, vp: p.getViewport({ scale, rotation: (p.rotate + pg.rot) % 360 }) };
}

// رسم خلفية الصفحة كاملةً (دون قص) على لوحة
export async function renderBase(pg, scale, canvas = document.createElement('canvas'), holder) {
  canvas.width = Math.max(1, Math.round(pg.w * scale)); canvas.height = Math.max(1, Math.round(pg.h * scale));
  const c = canvas.getContext('2d', { willReadFrequently: !!pg.filter });
  if (pg.doc) {
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
    const { p, vp } = await viewportOf(pg, scale);
    const task = p.render({ canvasContext: c, viewport: vp, intent: holder ? 'display' : 'print' });
    if (holder) holder.task = task;
    await task.promise;
  } else {
    c.fillStyle = pg.bg; c.fillRect(0, 0, canvas.width, canvas.height);
    const u = 24 * scale, line = isDark(pg.bg) ? 'rgba(255,255,255,.22)' : 'rgba(30,64,175,.2)';
    c.strokeStyle = c.fillStyle = line; c.lineWidth = Math.max(1, scale * 0.6);
    if (pg.grid === 'squares') { c.beginPath(); for (let x = u; x < canvas.width; x += u) { c.moveTo(x, 0); c.lineTo(x, canvas.height); } for (let y = u; y < canvas.height; y += u) { c.moveTo(0, y); c.lineTo(canvas.width, y); } c.stroke(); }
    if (pg.grid === 'dots') for (let x = u; x < canvas.width; x += u) for (let y = u; y < canvas.height; y += u) { c.beginPath(); c.arc(x, y, 1.3 * scale, 0, 7); c.fill(); }
  }
  if (pg.filter) applyFilter(c, pg.filter);
  return canvas;
}

// إزالة لون العلامة المائية: كل بكسل قريب من اللون يصير بلون الخلفية
export function applyFilter(c, f) {
  const img = c.getImageData(0, 0, c.canvas.width, c.canvas.height), d = img.data;
  const [r, g, b] = f.color, [R, G, B] = f.bg, t = f.tol * f.tol * 3;
  for (let i = 0; i < d.length; i += 4) {
    const x = d[i] - r, y = d[i + 1] - g, z = d[i + 2] - b;
    if (x * x + y * y + z * z <= t) { d[i] = R; d[i + 1] = G; d[i + 2] = B; }
  }
  c.putImageData(img, 0, 0);
}

export async function ensureFonts(pages) {
  const set = new Set(['Cairo']);
  pages.forEach(p => p.objects.forEach(o => o.font && set.add(o.font)));
  await Promise.all([...set].map(loadFonts));
}

export const safeScale = (w, h, s, max = 16e6) => Math.min(s, Math.sqrt(max / (w * h)));

// الصفحة كاملة كما ستُحفظ (مقصوصة ومعها العناصر)
export async function renderFull(pg, scale, opts = {}) {
  await ensureFonts([pg]);
  scale = safeScale(pg.w, pg.h, scale);
  const base = await renderBase(pg, scale);
  const layer = document.createElement('canvas'); layer.width = base.width; layer.height = base.height;
  const lc = layer.getContext('2d'); lc.scale(scale, scale); drawObjects(lc, pg.objects, opts);
  const c = base.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(layer, 0, 0);
  if (!pg.crop) return base;
  const k = pg.crop, out = document.createElement('canvas');
  out.width = Math.round(k.w * scale); out.height = Math.round(k.h * scale);
  out.getContext('2d').drawImage(base, -Math.round(k.x * scale), -Math.round(k.y * scale));
  return out;
}

export const canvasBytes = (cv, type = 'image/png', q) => new Promise((res, rej) => cv.toBlob(b => b ? b.arrayBuffer().then(a => res(new Uint8Array(a))) : rej(new Error('تعذّر إنشاء الصورة')), type, q));

/* بناء ملف PDF
   opts: secure (تسطيح الصفحات التي فيها مسح أو قص), flattenAll, dpi, quality, covers, password */
export async function buildPdf(pages = S.pages, opts = {}, progress = () => {}) {
  const { PDFDocument, degrees } = PDFLib;
  const o = { secure: true, flattenAll: false, dpi: 200, quality: 0.92, covers: false, ...opts };
  await ensureFonts(pages);
  const out = await PDFDocument.create();
  const sources = new Map();
  const needsRaster = p => o.flattenAll || !p.doc || p.filter || (o.secure && (p.crop || p.objects.some(x => x.type === 'erase' || x.erase)));
  const source = async id => {
    if (!sources.has(id)) {
      const d = S.docs.get(id);
      try { sources.set(id, await PDFDocument.load(d.bytes.slice(), { password: d.password, ignoreEncryption: !d.password, updateMetadata: false })); } catch { sources.set(id, null); }
    }
    return sources.get(id);
  };
  // نسخ صفحات كل ملف دفعة واحدة حتى لا تتكرر الخطوط والصور
  const copies = new Map(), want = new Map();
  for (const p of pages) if (!needsRaster(p)) { if (!want.has(p.doc)) want.set(p.doc, new Set()); want.get(p.doc).add(p.idx); }
  for (const [id, set] of want) {
    const src = await source(id); if (!src) continue;
    const idx = [...set];
    try { (await out.copyPages(src, idx)).forEach((pg, i) => copies.set(id + ':' + idx[i], pg)); } catch (e) { console.warn(e); }
  }
  const used = new Set();
  for (let n = 0; n < pages.length; n++) {
    const p = pages[n]; progress(n + 1, pages.length);
    const key = p.doc + ':' + p.idx;
    let copy = !needsRaster(p) && copies.get(key);
    if (copy && used.has(key)) [copy] = await out.copyPages(await source(p.doc), [p.idx]);
    if (!copy) {
      const cv = await renderFull(p, o.dpi / 72, { covers: o.covers });
      const lossless = !o.flattenAll && !p.doc;
      const img = lossless ? await out.embedPng(await canvasBytes(cv)) : await out.embedJpg(await canvasBytes(cv, 'image/jpeg', o.quality));
      const k = cropOf(p);
      out.addPage([k.w, k.h]).drawImage(img, { x: 0, y: 0, width: k.w, height: k.h });
      continue;
    }
    used.add(key);
    const page = out.addPage(copy);
    const { p: src, vp } = await viewportOf(p, 1);
    const total = (src.rotate + p.rot) % 360;
    page.setRotation(degrees(total));
    const visible = p.objects.filter(x => !(x.type === 'cover' && (!o.covers || x.open)));
    if (visible.length) {
      const s = safeScale(p.w, p.h, 3.2, 12e6);
      const layer = document.createElement('canvas'); layer.width = Math.round(p.w * s); layer.height = Math.round(p.h * s);
      const c = layer.getContext('2d'); c.scale(s, s); drawObjects(c, visible, { covers: true });
      const img = await out.embedPng(await canvasBytes(layer));
      const [x, y] = vp.convertToPdfPoint(0, p.h);
      page.drawImage(img, { x, y, width: p.w, height: p.h, rotate: degrees(total) });
    }
    if (p.crop) {
      const k = p.crop, a = vp.convertToPdfPoint(k.x, k.y), b = vp.convertToPdfPoint(k.x + k.w, k.y + k.h);
      page.setCropBox(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    }
  }
  out.setProducer('محرّر PDF للمعلم'); out.setCreator('محرّر PDF للمعلم — أ. عبد عمار');
  if (o.password) out.encrypt({ userPassword: o.password, ownerPassword: o.password, permissions: { printing: 'highResolution', modifying: false, copying: false } });
  return out.save();
}

export async function imageToAsset(file, maxSide = 2400) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return addAsset(cv.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92));
  } finally { URL.revokeObjectURL(url); }
}
export async function addAsset(dataUrl, id = uid()) {
  const img = new Image(); img.src = dataUrl; await img.decode();
  S.assets.set(id, { img, dataUrl });
  return { id, w: img.naturalWidth, h: img.naturalHeight };
}

export async function imageDocBytes(file) {
  const a = await imageToAsset(file, 3000);
  const doc = await PDFLib.PDFDocument.create();
  const url = S.assets.get(a.id).dataUrl;
  const img = url.startsWith('data:image/jpeg') ? await doc.embedJpg(url) : await doc.embedPng(url);
  const land = a.w > a.h, W = land ? 842 : 595, H = land ? 595 : 842, k = Math.min(W / a.w, H / a.h);
  doc.addPage([W, H]).drawImage(img, { x: (W - a.w * k) / 2, y: (H - a.h * k) / 2, width: a.w * k, height: a.h * k });
  S.assets.delete(a.id);
  return doc.save();
}

// تدوير الصفحة ٩٠° مع نقل العناصر والقص معها
export function rotatePage(p, dir = 1) {
  const { w, h } = p;
  const map = (x, y) => dir > 0 ? [h - y, x] : [y, w - x];
  p.objects.forEach(o => { [o.x, o.y] = map(o.x, o.y); o.rot = (o.rot || 0) + dir * Math.PI / 2; });
  if (p.crop) { const k = p.crop, a = map(k.x, k.y), b = map(k.x + k.w, k.y + k.h); p.crop = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: k.h, h: k.w }; }
  p.w = h; p.h = w; p.rot = (p.rot + dir * 90 + 360) % 360;
}
