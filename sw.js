'use strict';
// Bei jeder Änderung an einer der Dateien unten die Version erhöhen, sonst bekommen installierte Apps das Update nicht.
const VERSION = 1;
// Unter github.io teilen sich alle Projekte einen Cache-Speicher, deshalb nur Caches mit eigenem Präfix anfassen.
const PREFIX = 'pdf-annotieren-', CACHE = PREFIX + VERSION;
const FILES = ['./', 'app.js', 'manifest.webmanifest', 'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/pdf-lib.min.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(c => c.match(key, {ignoreSearch: true})).then(r => r || fetch(e.request)));
});
