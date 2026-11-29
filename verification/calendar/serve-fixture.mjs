// Serves only the isolated browser fixture and the installed Expo SQLite WASM.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const port = 47183;
createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, `http://localhost:${port}`).pathname);
    const file = resolve(root, `.${pathname}`);
    if (!file.startsWith(root + sep)) throw new Error('outside fixture root');
    if (
      !pathname.startsWith('/verification/calendar/') &&
      !pathname.startsWith('/node_modules/expo-sqlite/web/wa-sqlite/')
    ) {
      throw new Error('not an allowed fixture path');
    }
    const body = await readFile(file);
    if (pathname.endsWith('/fixture-sw.js')) response.setHeader('Service-Worker-Allowed', '/');
    response.setHeader(
      'Content-Type',
      pathname.endsWith('.wasm')
        ? 'application/wasm'
        : pathname.endsWith('.js') || pathname.endsWith('.mjs')
          ? 'text/javascript'
          : 'text/html',
    );
    response.setHeader('Cache-Control', 'no-store');
    response.end(body);
  } catch (error) {
    response.statusCode = 404;
    response.end(String(error));
  }
}).listen(port, '127.0.0.1', () => console.log(`fixture listening on http://127.0.0.1:${port}`));
