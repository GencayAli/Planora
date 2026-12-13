// Serves the temporary Expo export only; use a disposable browser profile.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(
  process.env.PLANORA_WEB_DIST || fileURLToPath(new URL('../../dist/', import.meta.url)),
);
const port = Number(process.env.PLANORA_WEB_PORT || 47184);
createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, `http://127.0.0.1:${port}`).pathname);
    const relative =
      pathname === '/tx-verification'
        ? 'tx-verification.html'
        : pathname === '/storage-verification'
          ? 'storage-verification.html'
          : pathname === '/'
            ? 'index.html'
            : pathname.includes('.', pathname.lastIndexOf('/'))
              ? `.${pathname}`
              : `.${pathname}.html`;
    const file = resolve(root, relative);
    if (file !== root && !file.startsWith(root + sep)) throw new Error('outside dist');
    const body = await readFile(file);
    response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cache-Control', 'no-store');
    const extension = pathname.slice(pathname.lastIndexOf('.') + 1).toLowerCase();
    const contentTypes = {
      js: 'text/javascript',
      css: 'text/css',
      wasm: 'application/wasm',
      png: 'image/png',
      json: 'application/json',
      webmanifest: 'application/manifest+json',
      svg: 'image/svg+xml',
      ico: 'image/x-icon',
    };
    response.setHeader('Content-Type', contentTypes[extension] || 'text/html');
    response.end(body);
  } catch (error) {
    response.statusCode = 404;
    response.end(String(error));
  }
}).listen(port, '127.0.0.1', () =>
  console.log(`temporary Expo export on http://127.0.0.1:${port}`),
);
