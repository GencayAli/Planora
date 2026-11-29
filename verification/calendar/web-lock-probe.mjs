// Tests browser tab ownership only. It does not open Expo SQLite.
import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9237);
const pageUrl = 'http://127.0.0.1:47184/lock-fixture.html';
async function connect(url) {
  const socket = new WebSocket(url);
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
  return {
    socket,
    command(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function newTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(pageUrl)}`, {
      method: 'PUT',
    })
  ).json();
  const client = await connect(target.webSocketDebuggerUrl);
  await client.command('Runtime.enable');
  return client;
}
async function evalValue(client, expression) {
  const reply = await client.command('Runtime.evaluate', { expression, returnByValue: true });
  return reply.result?.result?.value;
}
const first = await newTab();
const second = await newTab();
try {
  const available = await evalValue(first, 'typeof navigator.locks?.request === "function"');
  if (!available) throw new Error('Web Locks unavailable');
  await evalValue(
    first,
    `window.held=false;window.lockPromise=navigator.locks.request('phase2b1a-calendar-owner',async()=>{window.held=true;await new Promise(r=>window.release=r)});true`,
  );
  for (let i = 0; i < 20 && !(await evalValue(first, 'window.held')); i += 1)
    await new Promise((r) => setTimeout(r, 50));
  const firstAcquired = await evalValue(first, 'window.held');
  await evalValue(
    second,
    `window.held=false;window.lockPromise=navigator.locks.request('phase2b1a-calendar-owner',async()=>{window.held=true;await new Promise(r=>window.release=r)});true`,
  );
  await new Promise((r) => setTimeout(r, 200));
  const secondBeforeRelease = await evalValue(second, 'window.held');
  await evalValue(first, 'window.release();true');
  for (let i = 0; i < 20 && !(await evalValue(second, 'window.held')); i += 1)
    await new Promise((r) => setTimeout(r, 50));
  const secondAfterRelease = await evalValue(second, 'window.held');
  await evalValue(second, 'window.release();true');
  console.log(
    JSON.stringify({
      result: firstAcquired && !secondBeforeRelease && secondAfterRelease ? 'PASS' : 'FAIL',
      available,
      firstAcquired,
      secondBeforeRelease,
      secondAfterRelease,
    }),
  );
} finally {
  first.socket.close();
  second.socket.close();
}
