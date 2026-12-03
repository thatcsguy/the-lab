import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GameServer } from './game.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// URL prefix -> folder on disk. No bundler: the browser loads ES modules directly.
const STATIC = [
  ['/vendor/three/', path.join(root, 'node_modules/three/')],
  ['/shared/', path.join(root, 'shared/')],
  ['/', path.join(root, 'public/')],
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

export function startServer({ port = 3000, host, game: gameOpts = {} } = {}) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    for (const [prefix, dir] of STATIC) {
      if (!urlPath.startsWith(prefix)) continue;
      let file = path.join(dir, urlPath.slice(prefix.length));
      if (!file.startsWith(dir)) break; // path traversal
      if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404).end('Not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
      return;
    }
    res.writeHead(404).end('Not found');
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const game = new GameServer(wss, gameOpts);
  server.on('close', () => game.close());

  return new Promise((resolve) => {
    server.listen(port, host, () => resolve({ server, wss, game, port: server.address().port }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const persist = process.env.LAB_PERSIST !== '0';
  const savePath = persist ? path.join(root, 'data/lab-state.json') : null;
  if (savePath && process.env.LAB_RESET === '1') fs.rmSync(savePath, { force: true });
  const { port: actual, game } = await startServer({
    port,
    host: process.env.HOST,
    game: { savePath, dev: process.env.LAB_DEV !== '0' && process.env.NODE_ENV !== 'production' },
  });
  console.log(`The Lab is running at http://localhost:${actual}`);
  const shutdown = () => {
    game.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
