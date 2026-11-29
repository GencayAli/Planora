import WebSocket from 'ws';

const port = Number(process.env.PLANORA_CDP_PORT || 9227);
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const socket = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.once('open', resolve);
  socket.once('error', reject);
});
socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
console.log('closed disposable Chrome');
