// Isolated verification shell cache. No synthetic appointment rows enter it.
const assets = [
  '/verification/calendar/web-fixture.html',
  '/verification/calendar/web-worker.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
  '/node_modules/expo-sqlite/web/wa-sqlite/sqlite-api.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/sqlite-constants.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/AccessHandlePoolVFS.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/MemoryVFS.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/FacadeVFS.js',
  '/node_modules/expo-sqlite/web/wa-sqlite/VFS.js',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open('phase2b1-fixture-assets-v1').then((cache) => cache.addAll(assets)));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const path = new URL(event.request.url).pathname;
  if (!assets.includes(path)) return;
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
