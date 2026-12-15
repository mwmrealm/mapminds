/* MapMinds service worker — app shell precache + offline tiles */
'use strict';

const VERSION = 'v4.8';
const SHELL = [
  './',
  'index.html',
  'app.js',
  'nav.js',
  'qr.js',
  'editor.js',
  'i18n.js',
  'i18n-extra.js',
  'config.js',
  'styles.css',
  'tailwind.css',
  'manifest.json',
  'data/places.json',
  'campus-places.csv',
  'campus-graph.json',
  'map-en.jpg',
  'map-zh.jpg',
  'logo.png',
  'icons/favicon-32.png',
  // vendor
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/fa/css/all.min.css',
  // 3D (new)
  'campus3d.js',
  'campus.glb',
  'vendor/three/three.min.js',
  'vendor/three/GLTFLoader.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== VERSION && k !== 'mm-tiles').map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Tile cache: opaque/CORS tiles → cache-first
  if (/tile|arcgisonline|openstreetmap|tianditu|maptiler|stadia/i.test(url.hostname + url.pathname)) {
    e.respondWith(
      caches.open('mm-tiles').then(c =>
        c.match(req).then(hit => hit || fetch(req).then(res => { c.put(req, res.clone()); return res; }).catch(() => hit))
      )
    );
    return;
  }

  // App shell: network-first so deployed 3D fixes do not stay stale.
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() =>
      caches.match(req).then(hit =>
        hit || (req.mode === 'navigate' ? caches.match('index.html') : new Response('', { status: 503 }))
      )
    )
  );
});