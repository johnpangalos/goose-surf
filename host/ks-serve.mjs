#!/usr/bin/env node
// Serves the Chrome DevTools Protocol at ws://HOST:PORT/devtools/browser.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Browser } from './browser.mjs';
import { WebSocketConnection } from './websocket.mjs';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: process.env.KITESURF_PORT ?? '8787' },
    host: { type: 'string', default: process.env.KITESURF_HOST ?? '127.0.0.1' },
    engine: { type: 'string', default: fileURLToPath(new URL('../out/ks-engine', import.meta.url)) },
    assets: { type: 'string', default: fileURLToPath(new URL('../out/assets', import.meta.url)) },
  },
});
const PATH = /^\/devtools\/browser(\/[\w-]*)?$/;

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://host');
  const json = value => { response.setHeader('content-type', 'application/json; charset=UTF-8'); response.end(JSON.stringify(value, null, 2)); };
  const ws = `ws://${request.headers.host}/devtools/browser`;
  if (/^\/json\/version\/?$/.test(pathname)) json({ Browser: 'Chrome/151.0.0.0', 'Protocol-Version': '1.3', 'User-Agent': 'Kitesurf-Goose', webSocketDebuggerUrl: ws });
  else if (/^\/json(\/list)?\/?$/.test(pathname)) json([]);
  else if (pathname === '/' || pathname === '/health') json({ ok: true });
  else { response.statusCode = 404; response.end('not found'); }
});

server.on('upgrade', (request, socket, head) => {
  const refuse = status => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  const { pathname } = new URL(request.url, 'http://host');
  if (!PATH.test(pathname)) return refuse('404 Not Found');
  if (!request.headers['sec-websocket-key']) return refuse('400 Bad Request');
  // Web pages send an Origin; none may drive this browser.
  if (request.headers.origin) return refuse('403 Forbidden');
  const connection = new WebSocketConnection(request, socket, head);
  const browser = new Browser({ program: values.engine, assets: values.assets, send: text => connection.send(text) });
  browser.onclose = () => connection.close();
  // Messages start in order, each after the replies the one before could give
  // at once: clients count on `Runtime.enable` events following its reply.
  const queue = [];
  connection.onmessage = async text => {
    if (queue.push(text) > 1) return;
    while (queue.length) {
      browser.receive(queue[0]);
      await new Promise(setImmediate);
      queue.shift();
    }
  };
  connection.onclose = () => browser.close();
});

server.listen(Number(values.port), values.host, () => console.log(`kitesurf-goose listening on ws://${values.host}:${server.address().port}/devtools/browser`));
