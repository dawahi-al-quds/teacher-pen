// أدوات الشرح المباشر: العرض، الليزر، العدسة، الأدوات التفاعلية، المؤقّت، التسجيل
import { $, $$, S, page, ar, num, clamp, commit, toast, download, dialog } from './core.js';
import * as A from './app.js';
import * as F from './features.js';

/* وضع العرض */
export async function enter() {
  if (!page()) return toast('افتح ملفًا أو أنشئ سبورة أولًا');
  S.present = true; document.body.classList.add('present'); $('#presentBar').hidden = false;
  A.setTool('pen');
  try { await document.documentElement.requestFullscreen?.(); } catch {}
  setTimeout(() => A.fitZoom(true), 250);
}
export function exit() {
  S.present = false; document.body.classList.remove('present'); $('#presentBar').hidden = true;
  tools = []; if (!startAt) $('#timer').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen();
  A.setTool('select'); setTimeout(() => A.fitZoom(false), 250);
}

/* مؤشر الليزر */
let trail = [], raf = 0;
function animate() {
  const now = performance.now(); trail = trail.filter(p => now - p.t < 500);
  A.paintLive(c => {
    c.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      c.strokeStyle = `rgba(239,68,68,${1 - (now - trail[i].t) / 500})`; c.lineWidth = 5 / S.zoom;
      c.beginPath(); c.moveTo(trail[i - 1].x, trail[i - 1].y); c.lineTo(trail[i].x, trail[i].y); c.stroke();
    }
    const l = trail.at(-1); if (l) { c.fillStyle = '#ef4444'; c.shadowColor = '#ef4444'; c.shadowBlur = 16; c.beginPath(); c.arc(l.x, l.y, 7 / S.zoom, 0, 7); c.fill(); c.shadowBlur = 0; }
  });
  raf = trail.length ? requestAnimationFrame(animate) : 0;
}
export function laser(pt) {
  const add = p => { trail.push({ ...p, t: performance.now() }); if (!raf) raf = requestAnimationFrame(animate); };
  add(pt); return { move: add };
}

/* العدسة المكبّرة */
export function lens(pt) {
  const draw = p => A.paintLive(c => {
    const base = $('#base'), ink = $('#ink'), k = base.width / page().w, ki = ink.width / page().w;
    const r = 90 / S.zoom, m = 2.2, cy = p.y - r * 0.4;
    c.save(); c.beginPath(); c.arc(p.x, cy, r, 0, 7); c.clip(); c.fillStyle = '#fff'; c.fill();
    for (const [cv, s] of [[base, k], [ink, ki]]) c.drawImage(cv, (p.x - r / m) * s, (p.y - r / m) * s, 2 * r / m * s, 2 * r / m * s, p.x - r, cy - r, 2 * r, 2 * r);
    c.restore(); c.strokeStyle = '#0f766e'; c.lineWidth = 4 / S.zoom; c.beginPath(); c.arc(p.x, cy, r, 0, 7); c.stroke();
  });
  draw(pt); return { move: draw, up: () => A.paintLive() };
}

/* المسطرة والمنقلة والفرجار التفاعلية */
let tools = [];
const rot = (t, x, y) => ({ x: t.x + x * Math.cos(t.a) - y * Math.sin(t.a), y: t.y + x * Math.sin(t.a) + y * Math.cos(t.a) });
const local = (t, p) => ({ x: (p.x - t.x) * Math.cos(t.a) + (p.y - t.y) * Math.sin(t.a), y: -(p.x - t.x) * Math.sin(t.a) + (p.y - t.y) * Math.cos(t.a) });
export function toggleTool(kind) {
  if (!page()) return toast('افتح ملفًا أولًا');
  const i = tools.findIndex(t => t.kind === kind);
  if (i >= 0) tools.splice(i, 1);
  else { const c = A.viewCenter(), r = kind === 'ruler' ? Math.min(260, page().w * 0.7) : kind === 'protractor' ? Math.min(160, page().w * 0.35) : 80; tools.push({ kind, x: c.x, y: c.y, a: 0, r, ray: 60 }); }
  A.paintLive();
}
const H = 44;
function toolHandles(t) {
  if (t.kind === 'ruler') return { len: rot(t, t.r / 2, 0), turn: rot(t, -t.r / 2, 0), close: rot(t, 0, H / 2 + 16 / S.zoom) };
  if (t.kind === 'protractor') return { ray: rot(t, (t.r + 16 / S.zoom) * Math.cos(-t.ray * Math.PI / 180), (t.r + 16 / S.zoom) * Math.sin(-t.ray * Math.PI / 180)), turn: rot(t, -t.r, 20 / S.zoom), close: rot(t, t.r, 20 / S.zoom) };
  return { radius: rot(t, t.r / 2, 0), pen: rot(t, t.r, 0), close: rot(t, -24 / S.zoom, 0) };
}
const ICON = { len: '↔', turn: '⟳', close: '✕', ray: '●', radius: '◆', pen: '✎' };
export function paintInstruments(c) {
  const z = S.zoom;
  for (const t of tools) {
    c.save(); c.translate(t.x, t.y); c.rotate(t.a); c.strokeStyle = '#0f172a'; c.lineWidth = 1 / z; c.textAlign = 'center'; c.textBaseline = 'middle';
    const text = (s, x, y, size) => { c.fillStyle = '#0f172a'; c.font = `${size}px Cairo, sans-serif`; c.direction = 'rtl'; c.fillText(s, x, y); };
    if (t.kind === 'ruler') {
      c.fillStyle = 'rgba(253,230,138,.7)'; c.fillRect(-t.r / 2, -H / 2, t.r, H); c.strokeRect(-t.r / 2, -H / 2, t.r, H);
      const mm = 72 / 25.4, x0 = t.r / 2 - 16;
      for (let i = 0; i * mm <= t.r - 32; i++) { const x = x0 - i * mm; c.beginPath(); c.moveTo(x, -H / 2); c.lineTo(x, -H / 2 + (i % 10 === 0 ? 14 : i % 5 === 0 ? 10 : 6)); c.stroke(); if (i % 10 === 0) text(ar(i / 10), x, 2, 9); }
      text(`${ar(((Math.round(-t.a * 180 / Math.PI) % 360) + 360) % 360)}°`, 0, 14, 10);
    } else if (t.kind === 'protractor') {
      c.fillStyle = 'rgba(186,230,253,.5)'; c.beginPath(); c.arc(0, 0, t.r, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
      for (let d = 0; d <= 180; d++) { const a = -d * Math.PI / 180, l = d % 10 === 0 ? 12 : d % 5 === 0 ? 8 : 4; c.beginPath(); c.moveTo(Math.cos(a) * t.r, Math.sin(a) * t.r); c.lineTo(Math.cos(a) * (t.r - l), Math.sin(a) * (t.r - l)); c.stroke(); if (d % 30 === 0) text(ar(d), Math.cos(a) * (t.r - 22), Math.sin(a) * (t.r - 22) - (d % 180 ? 0 : 7), 9); }
      const a = -t.ray * Math.PI / 180; c.strokeStyle = '#dc2626'; c.lineWidth = 2 / z; c.beginPath(); c.moveTo(t.r, 0); c.lineTo(0, 0); c.lineTo(Math.cos(a) * (t.r + 16 / z), Math.sin(a) * (t.r + 16 / z)); c.stroke();
      text(`${ar(Math.round(t.ray))}°`, 0, -t.r * 0.35, 16);
    } else {
      c.setLineDash([5, 4]); c.beginPath(); c.arc(0, 0, t.r, 0, 7); c.strokeStyle = 'rgba(15,23,42,.3)'; c.stroke(); c.setLineDash([]); c.strokeStyle = '#0f172a'; c.lineWidth = 3 / z;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(t.r / 2, -t.r * 0.6); c.lineTo(t.r, 0); c.stroke(); c.fillStyle = '#dc2626'; c.beginPath(); c.arc(0, 0, 4 / z, 0, 7); c.fill();
      text(`نق = ${ar((t.r / 72 * 2.54).toFixed(1))} سم`, t.r / 2, 16 / z, 13 / z);
    }
    c.restore();
    for (const [k, h] of Object.entries(toolHandles(t))) {
      c.beginPath(); c.arc(h.x, h.y, 13 / z, 0, 7); c.fillStyle = k === 'close' ? '#64748b' : k === 'pen' ? '#dc2626' : '#0f766e'; c.fill();
      c.fillStyle = '#fff'; c.font = `${15 / z}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ICON[k], h.x, h.y);
    }
  }
}
export function instrumentDown(pt) {
  for (let i = tools.length - 1; i >= 0; i--) {
    const t = tools[i];
    const h = Object.entries(toolHandles(t)).find(([, h]) => Math.hypot(h.x - pt.x, h.y - pt.y) < 20 / S.zoom)?.[0];
    const l = local(t, pt);
    const body = t.kind === 'ruler' ? Math.abs(l.x) < t.r / 2 && Math.abs(l.y) < H / 2 - 8 / S.zoom : t.kind === 'protractor' ? Math.hypot(l.x, l.y) < t.r - 14 / S.zoom && l.y < 8 / S.zoom : Math.hypot(l.x, l.y) < 20 / S.zoom;
    if (!h && !body) continue;
    if (h === 'close') { tools.splice(i, 1); A.paintLive(); return {}; }
    if (h === 'pen') {
      let last = t.a, total = 0; const a0 = t.a, pts = [rot(t, t.r, 0)];
      return { move: q => {
        const a = Math.atan2(q.y - t.y, q.x - t.x); let d = a - last; d = Math.atan2(Math.sin(d), Math.cos(d)); last = a;
        const n = Math.ceil(Math.abs(d) / 0.04) || 1;
        for (let j = 1; j <= n; j++) { const v = a0 + total + d * j / n; pts.push({ x: t.x + t.r * Math.cos(v), y: t.y + t.r * Math.sin(v) }); }
        total += d; t.a = a0 + total;
        A.paintLive(c => { c.strokeStyle = S.style.color; c.lineWidth = S.style.width; c.beginPath(); pts.forEach((p, j) => c[j ? 'lineTo' : 'moveTo'](p.x, p.y)); c.stroke(); });
      }, up: () => pts.length > 2 && A.addPath(pts, { color: S.style.color, width: S.style.width }) };
    }
    const dx = t.x - pt.x, dy = t.y - pt.y;
    const startAngle = Math.atan2(pt.y - t.y, pt.x - t.x) - t.a;
    return { move: q => {
      if (!h) { t.x = q.x + dx; t.y = q.y + dy; }
      else if (h === 'turn') { let a = Math.atan2(q.y - t.y, q.x - t.x) - startAngle; const step = Math.PI / 12; if (Math.abs(a - Math.round(a / step) * step) < 0.04) a = Math.round(a / step) * step; t.a = a; }
      else if (h === 'len') { t.r = clamp(2 * local(t, q).x, 120, 900); }
      else if (h === 'ray') { const k = local(t, q); t.ray = k.y > 0 ? (k.x > 0 ? 0 : 180) : Math.round(Math.atan2(-k.y, k.x) * 180 / Math.PI); }
      else if (h === 'radius') { t.r = clamp(2 * Math.hypot(q.x - t.x, q.y - t.y), 10, 700); t.a = Math.atan2(q.y - t.y, q.x - t.x); }
      A.paintLive();
    } };
  }
  return null;
}
// القلم يلتصق بحافة المسطرة إذا بدأ قربها
export function rulerSnap(pt) {
  if (S.tool !== 'pen') return null;
  for (const t of tools) if (t.kind === 'ruler') {
    const l = local(t, pt);
    if (Math.abs(l.x) <= t.r / 2 && Math.abs(Math.abs(l.y) - H / 2) < 14 / S.zoom) { const y = Math.sign(l.y) * (H / 2 + S.style.width / 2); return q => rot(t, clamp(local(t, q).x, -t.r / 2, t.r / 2), y); }
  }
  return null;
}

/* المؤقّت والعدّاد التنازلي */
let tick = 0, mode = 'up', startAt = 0, acc = 0, goal = 300;
const fmt = s => ar(String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0'));
const elapsed = () => acc + (startAt ? (Date.now() - startAt) / 1000 : 0);
function showTime() {
  const e = elapsed(), left = mode === 'up' ? e : Math.max(0, goal - e);
  $('#time').textContent = fmt(mode === 'up' ? left : Math.ceil(left));
  $('#timer').classList.toggle('done', mode === 'down' && left === 0);
  if (mode === 'down' && left === 0 && startAt) { pause(); beep(); }
}
function pause() { acc = elapsed(); startAt = 0; clearInterval(tick); $('#tStart').textContent = '▶'; }
function play() { if (startAt) return pause(); if (mode === 'down' && elapsed() >= goal) acc = 0; startAt = Date.now(); tick = setInterval(showTime, 250); $('#tStart').textContent = '⏸'; audio ||= new (window.AudioContext || window.webkitAudioContext)(); }
let audio;
function beep() {
  if (!audio) return;
  for (let i = 0; i < 4; i++) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g).connect(audio.destination); o.start(audio.currentTime + i * 0.4); o.stop(audio.currentTime + i * 0.4 + 0.22); }
}
export const toggleTimer = () => { const t = $('#timer'); t.hidden = !t.hidden; showTime(); };
async function setCountdown() {
  const r = await dialog({ title: 'عدّاد تنازلي للنشاط', fields: [{ id: 'm', label: 'المدة بالدقائق', type: 'num', value: 5 }] });
  if (!r) return;
  pause(); mode = 'down'; acc = 0; goal = clamp(num(r.m, 5), 0.1, 180) * 60; $('#tMode').textContent = 'تنازلي'; play(); showTime();
}

/* التسجيل الصوتي */
let rec = null;
export async function record() {
  const b = $('#recB');
  if (rec) { rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('التسجيل غير متاح في هذا المتصفح');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop()); b.classList.remove('rec');
      const type = rec.mimeType || 'audio/webm'; rec = null;
      download(new Blob(chunks, { type }), `شرح صوتي.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`);
      toast('حُفظ التسجيل على جهازك');
    };
    rec.start(); b.classList.add('rec'); toast('بدأ التسجيل. اضغط الزر مرة أخرى للإيقاف.');
  } catch { toast('لم يُسمح باستخدام الميكروفون'); }
}

const covers = () => page()?.objects.filter(o => o.type === 'cover') || [];
export function init() {
  $('#presentB').onclick = enter; $('#emptyBoard').onclick = () => { F.insertBlank('#ffffff', 'none', true); enter(); };
  const acts = {
    exit, prev: () => A.go(S.cur - 1), next: () => A.go(S.cur + 1), ruler: () => toggleTool('ruler'), protractor: () => toggleTool('protractor'), compass: () => toggleTool('compass'), timer: toggleTimer, record,
    reveal: () => { const c = covers().filter(o => !o.open).sort((a, b) => a.y - b.y || b.x - a.x)[0]; if (!c) return toast('لا توجد أغطية. استخدم أداة «تغطية» أولًا.'); c.open = true; commit(); },
    hide: () => { covers().forEach(o => (o.open = false)); commit(); },
    board: () => F.menu('السبورة', [['بيضاء', () => board('#ffffff'), '⬜'], ['سوداء', () => board('#111827'), '⬛'], ['خضراء', () => board('#14532d'), '🟩'], ['مربعات', () => grid('squares'), '▦'], ['نقاط', () => grid('dots'), '⠿'], ['دون شبكة', () => grid('none'), '▢']]),
    shapes: () => F.shapeMenu('shapes'), eq: () => F.equationDialog(), save: F.save, images: F.toImages,
    clear: () => { const p = page(); p.objects = p.objects.filter(o => o.type !== 'path' && o.type !== 'shape'); commit(); },
    zin: () => A.setZoom(S.zoom * 1.25), zfit: () => A.fitZoom(true),
  };
  $$('[data-act]').forEach(b => (b.onclick = () => acts[b.dataset.act]()));
  $('#tStart').onclick = play; $('#tReset').onclick = () => { pause(); acc = 0; showTime(); };
  $('#tMode').onclick = () => { if (mode === 'up') setCountdown(); else { pause(); mode = 'up'; acc = 0; $('#tMode').textContent = 'تصاعدي'; showTime(); } };
  $('#tClose').onclick = () => ($('#timer').hidden = true);
  document.addEventListener('fullscreenchange', () => { if (S.present) setTimeout(() => A.fitZoom(true), 150); });
}
function board(bg) {
  const p = page();
  if (p && !p.doc) { p.bg = bg; commit(); } else F.insertBlank(bg, 'none', true);
  S.style.color = bg === '#ffffff' ? '#1d4ed8' : '#ffffff'; A.setTool('pen');
}
function grid(g) { const p = page(); if (p && !p.doc) { p.grid = g; commit(); } else F.insertBlank('#ffffff', g, true); }
