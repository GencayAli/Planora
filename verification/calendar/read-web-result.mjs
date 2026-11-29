// Reads only the disposable headless Chrome target on the local debugging port.
import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9227);
let target;
for (let i = 0; i < 50; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((item) => item.type === 'page' && item.url.includes('web-fixture.html'));
    if (target) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 200));
}
if (!target) throw new Error('disposable Chrome target unavailable');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.once('open', resolve);
  socket.once('error', reject);
});
let nextId = 0;
const pending = new Map();
socket.on('message', (raw) => {
  const message = JSON.parse(raw);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
function command(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
}
await command('Runtime.enable');
if (process.argv[2]) {
  if (process.argv[2] === 'offline') {
    await command('Network.enable');
    await command('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
  }
  await command('Page.navigate', {
    url: `http://127.0.0.1:47183/verification/calendar/web-fixture.html?mode=${process.argv[2]}`,
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}
let result;
for (let i = 0; i < 80; i += 1) {
  const response = await command('Runtime.evaluate', {
    expression:
      "({url:location.href,title:document.title, text:document.querySelector('#result')?.textContent})",
    returnByValue: true,
  });
  result = response.result?.result?.value;
  if (result?.title?.endsWith('PASS') || result?.title?.endsWith('FAIL')) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (result?.title?.endsWith('FAIL')) {
  const diagnostic = await command('Runtime.evaluate', {
    expression:
      "(async()=>({controlled:!!navigator.serviceWorker.controller,caches:await caches.keys(),scriptStatus:(await fetch('/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js')).status,workerStatus:(await fetch('/verification/calendar/web-worker.js')).status}))()",
    returnByValue: true,
    awaitPromise: true,
  });
  result.diagnostic = diagnostic.result?.result?.value ?? diagnostic.result?.exceptionDetails;
}
console.log(JSON.stringify({ url: target.url, ...result }));
socket.close();
