// الحالة العامة والأدوات المساعدة
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const ar = v => String(v).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]).replace(/(?<=[٠-٩])\.(?=[٠-٩])/g, '٫');
export const en = v => String(v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0).replace(/٫/g, '.');
export const num = (v, def = 0) => { const n = parseFloat(en(v)); return Number.isFinite(n) ? n : def; };
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const uid = () => Math.random().toString(36).slice(2, 10);

export const S = {
  pages: [], docs: new Map(), assets: new Map(),
  cur: 0, zoom: 1, sel: null, tool: 'select', name: 'ملف',
  present: false, hist: [], hi: -1,
  style: { color: '#1d4ed8', fill: 'none', width: 2.5, font: 'Cairo', size: 20, align: 'right', bold: false, digits: true, sides: 5 },
};
export const page = () => S.pages[S.cur];
export const selected = () => page()?.objects.find(o => o.id === S.sel);

const listeners = [];
export const onChange = f => listeners.push(f);
export const emit = () => listeners.forEach(f => f());

export function commit() {
  const snap = JSON.stringify(S.pages);
  if (snap === S.hist[S.hi]) return emit();
  S.hist.splice(S.hi + 1);
  S.hist.push(snap);
  if (S.hist.length > 80) S.hist.shift();
  S.hi = S.hist.length - 1;
  emit();
}
export function resetHistory() { S.hist = [JSON.stringify(S.pages)]; S.hi = 0; }
function restore(i) {
  S.hi = i; S.pages = JSON.parse(S.hist[i]);
  S.cur = clamp(S.cur, 0, Math.max(0, S.pages.length - 1));
  if (!selected()) S.sel = null;
  emit();
}
export const undo = () => S.hi > 0 && restore(S.hi - 1);
export const redo = () => S.hi < S.hist.length - 1 && restore(S.hi + 1);

export function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(t._t); t._t = setTimeout(() => (t.hidden = true), ms);
}
export function busy(msg) { const b = $('#busy'); b.hidden = !msg; if (msg) $('#busy span').textContent = msg; return new Promise(r => setTimeout(r, 30)); }

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// نافذة حوار عامة: fields = [{id,label,type,value,options}]
export function dialog({ title, fields = [], html = '', ok = 'موافق', cancel = 'إلغاء', onOpen }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    const f = fields.map(x => {
      const v = x.value ?? '';
      if (x.type === 'select') return `<label>${x.label}<select name="${x.id}">${x.options.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
      if (x.type === 'check') return `<label class="chk"><input type="checkbox" name="${x.id}" ${v ? 'checked' : ''}> ${x.label}</label>`;
      if (x.type === 'area') return `<label>${x.label}<textarea name="${x.id}" rows="4" dir="auto"></textarea></label>`;
      return `<label>${x.label}<input name="${x.id}" type="${x.type || 'text'}" dir="auto" ${x.type === 'num' ? 'inputmode="numeric"' : ''}></label>`;
    }).join('');
    d.innerHTML = `<form method="dialog"><h2>${title}</h2>${html}${f}<menu>${ok ? `<button value="ok" class="primary">${ok}</button>` : ''}<button value="no" formnovalidate>${cancel}</button></menu></form>`;
    fields.forEach(x => { if (x.type !== 'select' && x.type !== 'check') { const el = d.querySelector(`[name="${x.id}"]`); el.value = x.type === 'num' ? ar(x.value ?? '') : x.value ?? (x.type === 'color' ? '#1d4ed8' : ''); } });
    document.body.append(d);
    d.addEventListener('close', () => {
      const out = {};
      fields.forEach(x => { const el = d.querySelector(`[name="${x.id}"]`); out[x.id] = x.type === 'check' ? el.checked : el.value; });
      const res = d.returnValue === 'ok' ? out : null;
      d.remove(); resolve(res);
    });
    d.showModal();
    onOpen?.(d);
  });
}
