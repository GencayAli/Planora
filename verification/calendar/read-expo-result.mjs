import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9229);
const page = process.env.PLANORA_PROBE_PAGE || 'tx-verification';
const testId = page === 'storage-verification' ? 'storage-probe-result' : 'expo-tx-result';
let target;
for (let i = 0; i < 50; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((item) => item.type === 'page' && item.url.includes(page));
    if (target) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 200));
}
if (!target) throw new Error('temporary Expo target unavailable');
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
    url: `http://127.0.0.1:47184/${page}?mode=${process.argv[2]}`,
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}
let result;
for (let i = 0; i < 80; i += 1) {
  const response = await command('Runtime.evaluate', {
    expression: `({url:location.href,text:document.querySelector('[data-testid=${testId}]')?.textContent})`,
    returnByValue: true,
  });
  result = response.result?.result?.value;
  try {
    const parsed = JSON.parse(result?.text);
    if (parsed.result === 'PASS' || parsed.result === 'FAIL') break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.log(JSON.stringify(result));
socket.close();
