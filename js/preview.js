// معاينة ملف Word الناتج (من محتواه الفعلي) ثم تنزيله أو مشاركته
import { ar, download, toast } from './core.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const kids = (el, name) => [...el.children].filter(c => c.localName === name);
const first = (el, name) => el.getElementsByTagNameNS('*', name)[0];
const val = (el, name) => first(el, name)?.getAttribute('w:val');

async function toHtml(blob, urls) {
  const zip = await window.JSZip.loadAsync(blob);
  const xml = new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'), 'application/xml');
  const images = new Map();
  for (const name of Object.keys(zip.files).filter(n => n.startsWith('word/media/') && !zip.files[n].dir)) {
    const url = URL.createObjectURL(await zip.file(name).async('blob')); urls.push(url);
    images.set(name.split('/').pop().replace(/\.\w+$/, ''), url);
  }
  const para = p => {
    const d = document.createElement('p'), pr = kids(p, 'pPr')[0];
    d.dir = pr && first(pr, 'bidi') ? 'rtl' : 'ltr';
    const jc = pr && val(pr, 'jc'), level = pr && val(pr, 'pStyle');
    if (jc) d.style.textAlign = { center: 'center', end: 'end', both: 'justify' }[jc] || 'start';
    if (level) d.className = level;
    for (const r of p.getElementsByTagNameNS('*', 'r')) {
      const blip = first(r, 'blip');
      if (blip) {
        const img = new Image(); img.src = images.get(blip.getAttribute('r:embed')) || images.get('p' + (blip.getAttribute('r:embed').slice(3) - 1)) || '';
        d.append(img); continue;
      }
      const span = document.createElement('span');
      span.textContent = [...r.children].map(c => c.localName === 't' ? c.textContent : c.localName === 'tab' ? '\u2003\u2003' : '').join('');
      if (first(r, 'b')) span.style.fontWeight = 'bold';
      const color = val(r, 'color'); if (color) span.style.color = '#' + color;
      d.append(span);
    }
    return d;
  };
  const table = t => {
    const el = document.createElement('table'); el.dir = first(t, 'bidiVisual') ? 'rtl' : 'ltr';
    const open = [];
    for (const tr of kids(t, 'tr')) {
      const row = el.insertRow(); let col = 0;
      for (const tc of kids(tr, 'tc')) {
        const span = +val(tc, 'gridSpan') || 1, merge = first(tc, 'vMerge');
        if (merge && !merge.getAttribute('w:val') && open[col]) open[col].rowSpan++;
        else {
          const td = row.insertCell(); td.colSpan = span; td.append(...kids(tc, 'p').map(para));
          open[col] = merge ? td : null;
        }
        col += span;
      }
    }
    return el;
  };
  const out = document.createDocumentFragment();
  for (const el of first(xml, 'body').children) {
    if (el.localName === 'tbl') out.append(table(el));
    else if (el.localName === 'p') {
      out.append(para(el));
      if (kids(el, 'pPr')[0] && first(kids(el, 'pPr')[0], 'sectPr')) out.append(document.createElement('hr'));
    }
  }
  return out;
}

export async function showWord(blob, name, notes = [], approximate = false) {
  const d = document.createElement('dialog'), urls = [];
  d.className = 'wide word-result';
  d.innerHTML = `<form method="dialog"><h2>معاينة ملف Word</h2>
    ${approximate ? '<p class="warn">⚠ النتيجة من التعرّف الضوئي تقريبية: راجِع النص والأرقام وإشارات السالب قبل استعمالها.</p>' : ''}
    <p class="note"></p><div class="doc" tabindex="0"></div>
    <div class="bigs"><button type="button" class="primary big" data-a="get">⬇ تنزيل ملف Word</button>
    <button type="button" class="big" data-a="share">📤 مشاركة / حفظ في الملفات</button></div>
    <menu><button value="no">إغلاق</button></menu></form>`;
  d.querySelector('.note').textContent = notes.join(' · ');
  try { d.querySelector('.doc').append(await toHtml(blob, urls)); }
  catch (e) { console.error(e); d.querySelector('.doc').textContent = 'تعذّرت المعاينة، ويمكنك تنزيل الملف.'; }
  const file = new File([blob], name, { type: DOCX });
  d.querySelector('[data-a=get]').onclick = () => download(blob, name);
  const share = d.querySelector('[data-a=share]');
  // المشاركة من زر مستقل: سفاري يشترط لمسة مباشرة من المستخدم
  if (!navigator.canShare?.({ files: [file] })) share.hidden = true;
  share.onclick = async () => {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== 'AbortError') { console.error(e); toast('تعذّرت المشاركة، استعمل زر التنزيل'); } }
  };
  d.addEventListener('close', () => { urls.forEach(u => URL.revokeObjectURL(u)); d.remove(); });
  document.body.append(d);
  d.showModal();
}
