#!/usr/bin/env python3
"""يعيد توليد sw.js بعد أي تعديل: python3 make-sw.py"""
import os, json, hashlib
os.chdir(os.path.dirname(os.path.abspath(__file__)))
core, extra, ocr = ['./'], [], []
h, ho = hashlib.sha1(), hashlib.sha1()
for d, dirs, fs in os.walk('.'):
    dirs.sort()
    for f in sorted(fs):
        p = os.path.join(d, f)[2:].replace(os.sep, '/')
        if p.startswith(('.', 'tests')) or p in ('sw.js', 'make-sw.py') or p.endswith('.md'): continue
        data = open(p, 'rb').read()
        if p.startswith('vendor/ocr/'): ocr.append(p); ho.update(data)
        else:
            h.update(p.encode()); h.update(data)
            (extra if p.startswith(('vendor/cmaps/', 'vendor/standard_fonts/')) else core).append(p)
js = """// ملف مولّد بواسطة make-sw.py
const CACHE = 'pdfteacher-__V__';
const FILES = __CORE__;
// ملفات مساعدة: غياب أحدها لا يُفشل تثبيت النسخة
const EXTRA = __EXTRA__;
// ملفات التعرّف الضوئي كبيرة: تُخزَّن منفصلة ولا تتغيّر مع تحديثات التطبيق
const OCR_CACHE = 'pdfteacher-ocr-__O__';
const OCR_FILES = __OCR__;
const fresh = f => new Request(f, { cache: 'reload' });
const cacheOcr = () => caches.open(OCR_CACHE).then(c => Promise.all(OCR_FILES.map(f => c.match(f).then(r => r || c.add(f))))).catch(() => {});
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(fresh)).then(() => Promise.all(EXTRA.map(f => c.add(fresh(f)).catch(() => {}))))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('pdfteacher-') && n !== CACHE && n !== OCR_CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok && e.request.url.includes('/vendor/ocr/')) { const copy = res.clone(); caches.open(OCR_CACHE).then(c => c.put(e.request, copy)); }
    return res;
  })));
});
// بعد فتح التطبيق تُنزَّل ملفات التعرّف الضوئي في الخلفية ليعمل دون إنترنت
self.addEventListener('message', e => { if (e.data === 'cache-ocr') e.waitUntil(cacheOcr()); });
"""
# بصمة ملفات التعرّف تبقى كالسابقة حتى لا تُنزَّل من جديد على الأجهزة
for k, v in (('__V__', h.hexdigest()[:10]), ('__CORE__', json.dumps(core)), ('__EXTRA__', json.dumps(extra)), ('__O__', '2b46593299'), ('__OCR__', json.dumps(ocr))):
    js = js.replace(k, v)
open('sw.js', 'w', encoding='utf-8').write(js)
print(len(core), 'core,', len(extra), 'extra,', len(ocr), 'ocr')
