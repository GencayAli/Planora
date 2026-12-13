import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const dist = resolve(process.env.PLANORA_WEB_DIST || 'dist');
const files = [];

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else if (
      !['sw.js', '_headers', 'metadata.json', '_sitemap.html', '+not-found.html'].includes(
        entry.name,
      ) &&
      !entry.name.endsWith('.map')
    ) {
      files.push(path);
    }
  }
}

await collect(dist);
const urls = files.map((file) => `/${relative(dist, file).split(sep).join('/')}`);
const digest = createHash('sha256');
for (const file of files.sort()) digest.update(await readFile(file));
const cacheName = `planora-shell-${digest.digest('hex').slice(0, 12)}`;
const source = `const CACHE = ${JSON.stringify(cacheName)};
const ASSETS = ${JSON.stringify(urls)};
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('planora-shell-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')));
    return;
  }
  if (ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  }
});
`;
await writeFile(join(dist, 'sw.js'), source);
console.log(`Generated offline shell with ${urls.length} static assets.`);
