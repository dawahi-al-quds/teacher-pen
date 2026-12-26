#!/usr/bin/env python3
"""يعيد توليد sw.js بعد أي تعديل: python3 make-sw.py"""
import os, json, hashlib
root = os.path.dirname(os.path.abspath(__file__)); os.chdir(root)
files, h = ['./'], hashlib.sha1()
for d, _, fs in sorted(os.walk('.')):
    for f in sorted(fs):
        p = os.path.join(d, f)[2:]
        if p.startswith(('.', 'tests')) or p in ('sw.js', 'make-sw.py') or p.endswith('.md'): continue
        files.append(p); h.update(open(p, 'rb').read())
open('sw.js', 'w').write(f"""// ملف مولّد بواسطة make-sw.py
const CACHE = 'pdfteacher-{h.hexdigest()[:10]}';
const FILES = {json.dumps(files)};
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {{ cache: 'reload' }})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('pdfteacher-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {{
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.match(e.request, {{ ignoreSearch: true }}).then(r => r || fetch(e.request)));
}});
""")
print(len(files), 'files')
