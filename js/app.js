// الواجهة: العرض والأدوات والتحرير المباشر
import { $, $$, S, page, selected, ar, num, clamp, uid, commit, undo, redo, resetHistory, onChange, emit, toast, busy, dialog } from './core.js';
import { drawObjects, drawObject, fit, SHAPES, squareLike, defaultSize, loadFonts } from './draw.js';
import { renderBase, renderFull, safeScale, cropOf, isDark, imageToAsset, openDoc, pagesFromDoc, imageDocBytes, blankPage, ensureFonts } from './pdfio.js';
import * as F from './features.js';
import * as P from './present.js';

const stage = $('#stage'), sheet = $('#sheet'), full = $('#full'), base = $('#base'), ink = $('#ink'), live = $('#live');
export const lc = live.getContext('2d');
const DPR = Math.min(window.devicePixelRatio || 1, 2.5);
let baseKey = '', renderHolder = {}, renderQueue = Promise.resolve();

export const inkScale = () => safeScale(page().w, page().h, S.zoom * DPR, 14e6);
function sizeCanvas(cv, p, s) {
  const w = Math.round(p.w * s), h = Math.round(p.h * s);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
}

export function paintInk() {
  const p = page(); if (!p) return;
  const s = inkScale(); sizeCanvas(ink, p, s);
  const c = ink.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, ink.width, ink.height); c.scale(s, s);
  drawObjects(c, p.objects);
}

export function paintLive(extra) {
  const p = page(); if (!p) return;
  const s = inkScale(); sizeCanvas(live, p, s);
  lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, live.width, live.height); lc.setTransform(s, 0, 0, s, 0, 0);
  for (const m of F.marks(p)) { lc.fillStyle = 'rgba(250,204,21,.45)'; lc.fillRect(m.x, m.y, m.w, m.h); }
  extra?.(lc);
  const o = selected();
  if (o && S.tool === 'select') drawHandles(o);
  P.paintInstruments(lc);
}

const R = o => ({ cos: Math.cos(o.rot || 0), sin: Math.sin(o.rot || 0) });
const toWorld = (o, x, y) => { const { cos, sin } = R(o); return { x: o.x + x * cos - y * sin, y: o.y + x * sin + y * cos }; };
const toLocal = (o, pt) => { const { cos, sin } = R(o), dx = pt.x - o.x, dy = pt.y - o.y; return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos }; };
const isLine = o => o.type === 'shape' && (o.kind === 'line' || o.kind === 'arrow');
function handles(o) {
  if (isLine(o)) return { a: toWorld(o, -o.w / 2, 0), b: toWorld(o, o.w / 2, 0) };
  return { size: toWorld(o, o.w / 2, o.h / 2), rot: toWorld(o, 0, -o.h / 2 - 28 / S.zoom) };
}
function drawHandles(o) {
  const z = S.zoom;
  lc.save(); lc.translate(o.x, o.y); lc.rotate(o.rot || 0); lc.strokeStyle = '#0ea5e9'; lc.lineWidth = 1.5 / z; lc.setLineDash([6 / z, 4 / z]);
  if (!isLine(o)) { lc.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h); lc.beginPath(); lc.moveTo(0, -o.h / 2); lc.lineTo(0, -o.h / 2 - 28 / z); lc.stroke(); }
  lc.restore();
  for (const [k, h] of Object.entries(handles(o))) {
    lc.beginPath(); lc.arc(h.x, h.y, 9 / z, 0, 7); lc.fillStyle = k === 'rot' ? '#f59e0b' : '#0ea5e9'; lc.fill(); lc.strokeStyle = '#fff'; lc.lineWidth = 2 / z; lc.stroke();
  }
}

export function renderView(force) {
  const p = page();
  $('#empty').hidden = !!p; sheet.hidden = !p;
  if (!p) { $('#pageInfo').textContent = '—'; return; }
  const k = cropOf(p), z = S.zoom;
  sheet.style.width = k.w * z + 'px'; sheet.style.height = k.h * z + 'px';
  Object.assign(full.style, { width: p.w * z + 'px', height: p.h * z + 'px', left: -k.x * z + 'px', top: -k.y * z + 'px' });
  $('#pageInfo').textContent = `${ar(S.cur + 1)} / ${ar(S.pages.length)}`;
  $('#zoomInfo').textContent = ar(Math.round(z * 100)) + '٪';
  const key = [p.id, p.rot, p.bg, p.grid, JSON.stringify(p.filter), z].join('|');
  if (force || key !== baseKey) {
    baseKey = key;
    renderHolder.task?.cancel();
    renderQueue = renderQueue.then(async () => {
      if (baseKey !== key) return;
      const tmp = document.createElement('canvas'); renderHolder = {};
      try {
        await renderBase(p, inkScale(), tmp, renderHolder);
        if (baseKey !== key) return;
        base.width = tmp.width; base.height = tmp.height; base.getContext('2d').drawImage(tmp, 0, 0);
      } catch (e) { if (e?.name !== 'RenderingCancelledException') { console.error(e); baseKey = ''; } }
    });
  }
  paintInk(); paintLive();
}

export function setZoom(z, center) {
  if (!page()) return;
  const old = S.zoom; S.zoom = clamp(z, 0.2, 5);
  const r = stage.getBoundingClientRect(), cx = center ? center.x - r.left : r.width / 2, cy = center ? center.y - r.top : r.height / 2;
  const sx = stage.scrollLeft, sy = stage.scrollTop;
  renderView();
  stage.scrollLeft = (sx + cx) * (S.zoom / old) - cx; stage.scrollTop = (sy + cy) * (S.zoom / old) - cy;
}
export function fitZoom(whole = S.present) {
  const p = page(); if (!p) return;
  const k = cropOf(p), w = (stage.clientWidth - 24) / k.w, h = (stage.clientHeight - 24) / k.h;
  S.zoom = clamp(whole ? Math.min(w, h) : Math.min(w, 1.8), 0.2, 5);
  renderView();
}
export function go(i) {
  if (!S.pages.length) return;
  i = clamp(i, 0, S.pages.length - 1);
  S.cur = i; S.sel = null; stage.scrollTo(0, 0); renderView(); syncUi();
}

// الملفات
export async function openFiles(files, append) {
  files = [...files]; if (!files.length) return;
  await busy('جارٍ فتح الملف…');
  try {
    const add = [];
    for (const f of files) {
      let bytes;
      if (f.type.startsWith('image/')) bytes = await imageDocBytes(f);
      else bytes = new Uint8Array(await f.arrayBuffer());
      add.push(...await pagesFromDoc(await openDoc(bytes)));
    }
    if (append && S.pages.length) { S.pages.push(...add); commit(); toast(`أُضيفت ${ar(add.length)} صفحة`); }
    else {
      S.pages = add; S.cur = 0; S.sel = null; S.name = files[0].name.replace(/\.[^.]+$/, ''); resetHistory(); emit(); fitZoom();
    }
  } catch (e) { console.error(e); toast('تعذّر فتح الملف. تأكّد أنه PDF أو صورة سليمة.'); }
  busy();
}
export function pickFile(accept, multiple, cb) {
  const i = $('#filePick'); i.accept = accept; i.multiple = multiple; i.value = '';
  i.onchange = () => cb(i.files); i.click();
}

// العناصر
const s = () => S.style;
export function addObject(o, select = true) {
  const p = page(); if (!p) return;
  o.id = uid(); o.rot ??= 0; p.objects.push(o);
  if (select) { S.sel = o.id; setTool('select'); }
  commit(); return o;
}
export function viewCenter() {
  const r = stage.getBoundingClientRect(), f = full.getBoundingClientRect(), p = page(), k = cropOf(p);
  return { x: clamp((r.left + r.width / 2 - f.left) / S.zoom, k.x + 20, k.x + k.w - 20), y: clamp((r.top + r.height / 2 - f.top) / S.zoom, k.y + 20, k.y + k.h - 20) };
}

export async function textDialog(obj, at) {
  const r = await dialog({ title: obj ? 'تعديل النص' : 'كتابة نص', fields: [
    { id: 't', label: 'النص', type: 'area', value: obj?.text || '' },
    { id: 'bg', label: 'لون خلفية النص', type: 'select', value: obj?.bg || 'none', options: [['none', 'دون خلفية'], ['#ffffff', 'أبيض'], ['#fef9c3', 'أصفر فاتح'], ['#dbeafe', 'أزرق فاتح']] },
  ] });
  if (!r || !r.t.trim()) return;
  await loadFonts(s().font);
  if (obj) { obj.text = r.t; obj.bg = r.bg; fit(obj); return commit(); }
  const o = fit({ type: 'text', text: r.t, bg: r.bg, color: s().color, font: s().font, size: s().size, align: s().align, bold: s().bold, digits: s().digits });
  o.x = at.x; o.y = at.y;
  // يثبت طرف السطر عند موضع اللمس حسب المحاذاة
  if (o.align === 'right') o.x -= o.w / 2; if (o.align === 'left') o.x += o.w / 2;
  o.x = clamp(o.x, o.w / 2, Math.max(o.w / 2, page().w - o.w / 2));
  addObject(o);
}

export function editSelected() {
  const o = selected(); if (!o) return;
  if (o.type === 'text' || o.type === 'wm') textDialog(o);
  else if (o.type === 'eq') F.equationDialog(o);
  else if (o.type === 'shape' && ['angle', 'arc', 'sector', 'polygon', 'numberline'].includes(o.kind)) {
    const key = o.kind === 'polygon' ? 'sides' : o.kind === 'numberline' ? 'n' : 'angle';
    const [lbl, def, a, b] = key === 'sides' ? ['عدد الأضلاع', 5, 3, 20] : key === 'n' ? ['أكبر عدد على الخط', 5, 1, 20] : ['قياس الزاوية بالدرجات', 60, 1, 359];
    dialog({ title: SHAPES[o.kind][0], fields: [{ id: 'v', label: lbl, type: 'num', value: o[key] ?? def }] }).then(r => { if (r) { o[key] = clamp(Math.round(num(r.v, def)), a, b); commit(); } });
  }
}
let clip = null;
export function copySel() { const o = selected(); if (o) { clip = JSON.stringify(o); toast('نُسخ العنصر'); syncUi(); } }
export function paste(shift = 16) { if (!clip || !page()) return; const o = JSON.parse(clip); o.x += shift; o.y += shift; addObject(o); }
export function removeSel() { const p = page(), i = p?.objects.findIndex(o => o.id === S.sel); if (i >= 0) { p.objects.splice(i, 1); S.sel = null; commit(); } }
export function duplicate() { const o = selected(); if (o) { const c = JSON.parse(JSON.stringify(o)); c.x += 18; c.y += 18; addObject(c); } }
export function order(front) { const p = page(), i = p.objects.findIndex(o => o.id === S.sel); if (i < 0) return; const [o] = p.objects.splice(i, 1); front ? p.objects.push(o) : p.objects.unshift(o); commit(); }

// لون الخلفية حول المستطيل (أكثر الألوان تكرارًا)
export function sampleColor(pts) {
  const k = base.width / page().w, c = base.getContext('2d'), bins = new Map();
  for (const [x, y] of pts) {
    const d = c.getImageData(clamp(Math.round(x * k), 0, base.width - 1), clamp(Math.round(y * k), 0, base.height - 1), 1, 1).data;
    const key = (d[0] >> 3) + ',' + (d[1] >> 3) + ',' + (d[2] >> 3), b = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += d[0]; b.g += d[1]; b.b += d[2]; bins.set(key, b);
  }
  const b = [...bins.values()].sort((a, z) => z.n - a.n)[0];
  return '#' + [b.r, b.g, b.b].map(v => Math.round(v / b.n).toString(16).padStart(2, '0')).join('');
}
const ring = (x, y, w, h) => { const out = []; for (let i = 0; i <= 24; i++) { const t = i / 24; out.push([x + w * t, y - 2], [x + w * t, y + h + 2], [x - 2, y + h * t], [x + w + 2, y + h * t]); } return out; };

function pathObject(pts, extra) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0);
  return { type: 'path', x: x0 + w / 2, y: y0 + h / 2, w, h, pts: pts.map(p => [(p.x - x0) / w, (p.y - y0) / h]), ...extra };
}
export const addPath = (pts, extra) => addObject(pathObject(pts, extra), false);

function hit(pt, pad = 6 / S.zoom) {
  const p = page();
  for (let i = p.objects.length - 1; i >= 0; i--) {
    const o = p.objects[i]; if (o.type === 'cover' && o.open) continue;
    const l = toLocal(o, pt);
    if (Math.abs(l.x) <= o.w / 2 + pad && Math.abs(l.y) <= Math.max(o.h / 2, isLine(o) ? 10 / S.zoom : 0) + pad) {
      if (o.type === 'path') { // القلم: يجب أن تكون اللمسة قريبة من الخط
        const near = [o.pts, ...(o.more || [])].some(st => st.some((q, j) => { const a = { x: q[0] * o.w - o.w / 2, y: q[1] * o.h - o.h / 2 }, n = st[j + 1] || q, b = { x: n[0] * o.w - o.w / 2, y: n[1] * o.h - o.h / 2 }; const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((l.x - a.x) * dx + (l.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(l.x - a.x - t * dx, l.y - a.y - t * dy) < o.width / 2 + 10 / S.zoom; }));
        if (!near) continue;
      }
      return o;
    }
  }
}

// الإيماءات
const pointers = new Map();
let act = null, pinch = null;
export const pointOf = e => { const f = full.getBoundingClientRect(); return { x: (e.clientX - f.left) / S.zoom, y: (e.clientY - f.top) / S.zoom }; };

stage.addEventListener('pointerdown', e => {
  if (!page() || e.target.closest('button') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { stage.setPointerCapture(e.pointerId); } catch {}
  if (pointers.size === 2) {
    act = null; const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.zoom, scale: 1, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; paintInk(); paintLive(); return;
  }
  if (pointers.size > 2) return;
  const pt = pointOf(e), tool = S.tool;
  act = P.instrumentDown(pt, e) || start(tool, pt, e);
});
stage.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()]; pinch.scale = Math.hypot(a.x - b.x, a.y - b.y) / pinch.d;
    sheet.style.transform = `scale(${pinch.scale})`; return;
  }
  act?.move?.(pointOf(e), e);
});
function end(e) {
  if (!pointers.delete(e.pointerId)) return;
  if (pinch) { if (!pointers.size) { sheet.style.transform = ''; setZoom(pinch.z * pinch.scale, pinch.c); pinch = null; } return; }
  const a = act; act = null; if (e.type === 'pointercancel') { renderView(); return; }
  a?.up?.(pointOf(e), e);
}
stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
stage.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setZoom(S.zoom * Math.exp(-e.deltaY / 300), { x: e.clientX, y: e.clientY }); } }, { passive: false });
stage.addEventListener('dblclick', e => { if (S.tool === 'select' && page()) { const o = hit(pointOf(e)); if (o) { S.sel = o.id; editSelected(); } } });

function pan(e, tap) {
  const x = e.clientX, y = e.clientY, l = stage.scrollLeft, t = stage.scrollTop; let moved = false;
  return { move: (_, ev) => { if (Math.hypot(ev.clientX - x, ev.clientY - y) > 6) moved = true; stage.scrollLeft = l - (ev.clientX - x); stage.scrollTop = t - (ev.clientY - y); },
    up: (pt, ev) => { if (!moved) return tap?.(); if (S.present && stage.scrollWidth <= stage.clientWidth + 2 && Math.abs(ev.clientX - x) > 80) go(S.cur + (ev.clientX > x ? 1 : -1)); } };
}

function start(tool, pt, e) {
  const p = page();
  if (tool === 'laser') return P.laser(pt);
  if (tool === 'lens') return P.lens(pt);
  if (S.present && tool === 'select') { const c = hit(pt); if (c?.type === 'cover') { c.open = true; commit(); return null; } return pan(e); }
  if (tool === 'select') {
    const o = selected();
    if (o) for (const [k, h] of Object.entries(handles(o))) if (Math.hypot(h.x - pt.x, h.y - pt.y) < 18 / S.zoom) return dragHandle(o, k);
    const t = hit(pt);
    if (!t) return pan(e, () => { S.sel = null; paintLive(); syncUi(); });
    S.sel = t.id; syncUi(); paintLive();
    const dx = t.x - pt.x, dy = t.y - pt.y; let moved = false;
    return { move: q => { if (!moved && Math.hypot(q.x - pt.x, q.y - pt.y) < 3 / S.zoom) return; moved = true; t.x = q.x + dx; t.y = q.y + dy; paintInk(); paintLive(); }, up: () => moved && commit() };
  }
  if (tool === 'text') return { up: () => textDialog(null, pt) };
  if (tool === 'pen' || tool === 'highlighter' || tool === 'brush') {
    const snap = P.rulerSnap(pt), pts = [snap ? snap(pt) : pt];
    const extra = tool === 'pen' ? { color: s().color, width: s().width } : tool === 'highlighter' ? { color: s().hlColor || '#facc15', width: Math.max(14, s().width * 5), hl: true, dark: !p.doc && isDark(p.bg) }
      : { color: sampleColor([[pt.x, pt.y], ...ring(pt.x - 8, pt.y - 8, 16, 16)]), width: Math.max(8, s().width * 4), erase: true };
    return {
      move: (q, ev) => { pts.push(snap ? snap(q) : q); paintLive(c => drawObject(c, pathObject(pts, extra))); },
      up: () => { if (pts.length === 1) pts.push({ x: pts[0].x + 0.1, y: pts[0].y }); addPath(pts, extra); },
    };
  }
  if (tool === 'rubber') {
    let n = 0; const rub = q => { const o = hit(q); if (o && (o.type === 'path' || o.type === 'shape')) { p.objects.splice(p.objects.indexOf(o), 1); n++; paintInk(); } };
    rub(pt); return { move: rub, up: () => n && commit() };
  }
  if (tool === 'wmcolor') return { up: () => F.watermarkColor(sampleColor([[pt.x, pt.y]])) };
  if (tool === 'pick') return { up: () => F.pickWord(pt) };
  // أدوات السحب: ممحاة المستطيل، التغطية، القص، الأشكال
  let q = pt;
  const rect = () => ({ x: Math.min(pt.x, q.x), y: Math.min(pt.y, q.y), w: Math.abs(q.x - pt.x), h: Math.abs(q.y - pt.y) });
  const shape = () => {
    const kind = S.shape, o = { type: 'shape', kind, color: s().color, fill: s().fill, width: s().width, sides: s().sides, rot: 0 };
    let { w, h } = rect();
    if (kind === 'line' || kind === 'arrow') { w = Math.hypot(q.x - pt.x, q.y - pt.y); if (w < 8) w = 160, q = { x: pt.x + 160, y: pt.y }; return { ...o, x: (pt.x + q.x) / 2, y: (pt.y + q.y) / 2, w, h: 20, rot: Math.atan2(q.y - pt.y, q.x - pt.x) }; }
    if (w < 8 || h < 8) { [w, h] = defaultSize(kind); return { ...o, x: pt.x, y: pt.y, w, h }; }
    if (squareLike.includes(kind)) w = h = Math.max(w, h);
    return { ...o, x: pt.x + Math.sign(q.x - pt.x) * w / 2, y: pt.y + Math.sign(q.y - pt.y) * h / 2, w, h };
  };
  return {
    move: n => { q = n; paintLive(c => {
      if (tool === 'shape') drawObject(c, shape());
      else { const r = rect(); c.strokeStyle = '#0ea5e9'; c.lineWidth = 1.5 / S.zoom; c.setLineDash([6, 4]); c.strokeRect(r.x, r.y, r.w, r.h); c.setLineDash([]); }
    }); },
    up: n => {
      q = n; const r = rect();
      if (tool === 'shape') return addObject(shape());
      if (r.w < 4 || r.h < 4) return paintLive();
      const box = { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w, h: r.h };
      if (tool === 'erase') { const o = { type: 'erase', ...box, color: s().eraseColor || sampleColor(ring(r.x, r.y, r.w, r.h)) }; addObject(o, false); if (s().allPages) F.copyToAll(o); }
      else if (tool === 'cover') addObject({ type: 'cover', ...box, color: '#e2e8f0' }, false);
      else if (tool === 'crop') F.applyCrop(r);
    },
  };
}

function dragHandle(o, k) {
  const h0 = { ...o }, ends = isLine(o) ? handles(o) : null;
  return {
    move: q => {
      if (ends) {
        const a = k === 'a' ? q : ends.a, b = k === 'b' ? q : ends.b;
        Object.assign(o, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), rot: Math.atan2(b.y - a.y, b.x - a.x) });
      } else if (k === 'rot') {
        let a = Math.atan2(q.y - o.y, q.x - o.x) + Math.PI / 2; const step = Math.PI / 12;
        if (Math.abs(a - Math.round(a / step) * step) < 0.05) a = Math.round(a / step) * step;
        o.rot = a;
      } else {
        const anchor = toWorld(h0, -h0.w / 2, -h0.h / 2), l = toLocal({ ...h0, x: anchor.x, y: anchor.y }, q);
        let w = Math.max(12, l.x), h = Math.max(12, l.y);
        if (['text', 'wm', 'eq', 'image', 'stamp'].includes(o.type) || squareLike.includes(o.kind)) {
          const f = Math.max(w / h0.w, h / h0.h); w = h0.w * f; h = h0.h * f;
          if (o.size) o.size = h0.size * f;
        }
        o.w = w; o.h = h; Object.assign(o, toWorld({ ...h0, x: anchor.x, y: anchor.y }, w / 2, h / 2));
      }
      paintInk(); paintLive();
    },
    up: () => commit(),
  };
}

// أشرطة الأدوات
const HINTS = { erase: 'اسحب مستطيلًا فوق ما تريد مسحه', brush: 'مرّر إصبعك فوق ما تريد مسحه', text: 'المس الموضع الذي تريد الكتابة فيه', shape: 'اسحب لرسم الشكل، أو المس لإدراجه', crop: 'اسحب مستطيل الجزء الذي تريد إبقاءه', cover: 'اسحب فوق الحل لتغطيته', wmcolor: 'المس لون العلامة المائية في الصفحة', pick: 'المس الكلمة المطلوبة', rubber: 'مرّر فوق الرسم لحذفه' };
export function setTool(t, shape) {
  S.tool = t; if (shape) S.shape = shape;
  if (t !== 'select') S.sel = null;
  $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  const h = $('#hint'); h.textContent = HINTS[t] || ''; h.hidden = !HINTS[t];
  clearTimeout(h._t); h._t = setTimeout(() => (h.hidden = true), 3500);
  paintLive(); syncUi();
}

export function syncUi() {
  const o = selected(), t = S.tool;
  $('#selBar').hidden = !o || t !== 'select' || S.present;
  $('#bEdit').hidden = !o || !(o.type === 'text' || o.type === 'wm' || o.type === 'eq' || ['angle', 'arc', 'sector', 'polygon', 'numberline'].includes(o.kind));
  $('#bSplit').hidden = o?.type !== 'cover';
  const textual = t === 'text' || (o && ['text', 'wm', 'eq'].includes(o.type));
  $$('.p-text').forEach(el => (el.hidden = !textual));
  $$('.p-line').forEach(el => (el.hidden = !(['pen', 'brush', 'shape', 'highlighter'].includes(t) || o?.type === 'shape' || o?.type === 'path')));
  $$('.p-fill').forEach(el => (el.hidden = !(t === 'shape' || o?.type === 'shape')));
  $$('.p-erase').forEach(el => (el.hidden = t !== 'erase'));
  const src = o || S.style;
  if (src.color) $('#color').value = src.color;
  $('#widthOut').textContent = ar(src.width || S.style.width);
  $('#sizeOut').textContent = ar(Math.round(src.size || S.style.size));
  $('#font').value = src.font || S.style.font; $('#align').value = src.align || S.style.align;
  $('#undo').disabled = S.hi <= 0; $('#redo').disabled = S.hi >= S.hist.length - 1;
}

async function setStyle(key, v) {
  S.style[key] = v;
  const o = selected();
  if (o && !(o.type === 'erase' && key !== 'color')) {
    if (key === 'font') await loadFonts(v);
    o[key] = v; if (['font', 'size', 'bold', 'digits'].includes(key)) fit(o);
    commit();
  } else syncUi();
}

// ربط الأزرار
export function init() {
  $$('[data-tool]').forEach(b => b.onclick = () => {
    if (!page() && b.dataset.tool !== 'select') return toast('افتح ملفًا أو أنشئ صفحة أولًا');
    setTool(b.dataset.tool);
  });
  $('#color').oninput = e => setStyle('color', e.target.value);
  $$('.swatch').forEach(b => b.onclick = () => setStyle('color', b.dataset.c));
  $('#wMinus').onclick = () => setStyle('width', clamp((selected()?.width || S.style.width) - 1, 1, 20));
  $('#wPlus').onclick = () => setStyle('width', clamp((selected()?.width || S.style.width) + 1, 1, 20));
  $('#sMinus').onclick = () => setStyle('size', clamp(Math.round(selected()?.size || S.style.size) - 2, 8, 200));
  $('#sPlus').onclick = () => setStyle('size', clamp(Math.round(selected()?.size || S.style.size) + 2, 8, 200));
  $('#font').onchange = e => setStyle('font', e.target.value);
  $('#align').onchange = e => setStyle('align', e.target.value);
  $('#boldB').onclick = () => setStyle('bold', !(selected()?.bold ?? S.style.bold));
  $('#digitsB').onclick = () => { const v = !(selected()?.digits ?? S.style.digits); setStyle('digits', v); toast(v ? 'الأرقام مشرقية' : 'الأرقام كما كُتبت'); };
  $('#fillB').onclick = () => { const v = (selected()?.fill ?? S.style.fill) === 'none' ? S.style.color : 'none'; setStyle('fill', v); toast(v === 'none' ? 'دون تعبئة' : 'مع تعبئة شفافة'); };
  $('#allPages').onchange = e => (S.style.allPages = e.target.checked);
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#prev').onclick = () => go(S.cur - 1); $('#next').onclick = () => go(S.cur + 1);
  $('#zoomIn').onclick = () => setZoom(S.zoom * 1.25); $('#zoomOut').onclick = () => setZoom(S.zoom / 1.25); $('#zoomInfo').onclick = () => fitZoom(true);
  $('#bDel').onclick = removeSel; $('#bCopy').onclick = copySel; $('#bDup').onclick = duplicate; $('#bPaste').onclick = () => paste();
  $('#bEdit').onclick = editSelected; $('#bFront').onclick = () => order(true); $('#bBack').onclick = () => order(false); $('#bSplit').onclick = () => F.splitCover();
  $('#open').onclick = $('#emptyOpen').onclick = () => pickFile('application/pdf,.pdf,image/*', true, f => openFiles(f));
  $('#emptyBlank').onclick = () => { S.pages = [blankPage()]; S.cur = 0; S.name = 'ورقة'; resetHistory(); emit(); fitZoom(); };
  addEventListener('keydown', e => {
    if (e.target.closest('input,textarea,select,dialog') || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, c = e.code;
    if (m && c === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (m && c === 'KeyY') { e.preventDefault(); redo(); }
    else if (m && c === 'KeyC') copySel(); else if (m && c === 'KeyV') paste(); else if (m && c === 'KeyD') { e.preventDefault(); duplicate(); }
    else if (k === 'delete' || k === 'backspace') removeSel();
    else if (k === 'pagedown' || (S.present && k === 'arrowleft')) go(S.cur + 1);
    else if (k === 'pageup' || (S.present && k === 'arrowright')) go(S.cur - 1);
    else if (k === 'escape') { if (S.present) P.exit(); else { S.sel = null; setTool('select'); } }
    else if (selected() && k.startsWith('arrow')) { e.preventDefault(); const o = selected(), d = e.shiftKey ? 10 : 1; o.x += k === 'arrowright' ? d : k === 'arrowleft' ? -d : 0; o.y += k === 'arrowdown' ? d : k === 'arrowup' ? -d : 0; commit(); }
  });
  stage.addEventListener('dragover', e => e.preventDefault());
  stage.addEventListener('drop', e => { e.preventDefault(); openFiles(e.dataTransfer.files, true); });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.present) fitZoom(true); }, 200); });
  onChange(() => { renderView(); syncUi(); F.thumbs(); F.autosave(); });
  F.init(); P.init(); setTool('select'); renderView(); syncUi();
  F.restoreSession();
  // فتح ملف PDF بالنقر المزدوج عليه في التطبيق المثبّت
  window.launchQueue?.setConsumer(async p => {
    if (!p.files?.length) return;
    openFiles(await Promise.all(p.files.map(h => h.getFile())));
  });
}
init();
