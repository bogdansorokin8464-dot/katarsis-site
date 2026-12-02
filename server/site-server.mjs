// Локальный сервер сайта «Катарсис»: статика через тот же маршрутизатор, что и на Cloudflare,
// плюс комнаты виртуального стола (WebSocket и long-polling), если они включены.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.mjs';
import { VttHub } from './vtt-hub.mjs';

const root = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)));
const defaultData = path.resolve(fileURLToPath(new URL('../.vtt-data/', import.meta.url)));
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.pdf': 'application/pdf', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};

const env = {
  ASSETS: {
    async fetch(request) {
      try {
        const url = new URL(request.url);
        const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
        if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
        const info = await stat(file);
        if (!info.isFile()) return new Response('Not found', { status: 404 });
        const body = request.method === 'HEAD' ? null : await readFile(file);
        return new Response(body, { headers: { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    },
  },
};

/**
 * @param {{vtt?: boolean, dataDir?: string, builder?: boolean, host?: string, quiet?: boolean}} [options]
 */
export function createSiteServer(options = {}) {
  const vtt = options.vtt ?? process.env.VTT !== '0';
  const builder = options.builder ?? process.env.PREVIEW_BUILDER === '1';
  const host = options.host || '0.0.0.0';
  // В тестах баннер не печатается: вывод в stdout мешает протоколу node --test.
  const quiet = options.quiet ?? process.env.VTT_QUIET === '1';
  const hub = vtt ? new VttHub({ dataDir: options.dataDir || process.env.VTT_DATA || defaultData }) : null;

  const server = http.createServer(async (req, res) => {
    try {
      if (hub && (await hub.handle(req, res))) return;
      const requestHost = req.headers.host || 'localhost:3000';
      const scheme = requestHost.endsWith('.e2b.app') ? 'https' : (req.headers['x-forwarded-proto'] || 'http');
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(`${scheme}://${requestHost}${req.url}`, {
        method: req.method,
        headers,
        ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
      });
      const response = builder && req.url === '/'
        ? Response.redirect(`${scheme}://${requestHost}/play/#${['session', 'sheet'].includes(process.env.PREVIEW_VIEW) ? process.env.PREVIEW_VIEW : 'builder'}`, 302)
        : await worker.fetch(request, env);
      res.statusCode = response.status;
      for (const [k, v] of response.headers) if (k !== 'set-cookie') res.setHeader(k, v);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader('Set-Cookie', cookies);
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Не удалось обработать запрос.');
    }
  });

  if (hub) {
    server.on('upgrade', (req, socket, head) => hub.upgrade(req, socket, head));
    server.on('close', () => hub.close());
  }

  return {
    server,
    hub,
    listen(port = Number(process.env.PORT) || 3000) {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const address = server.address();
          if (!quiet) {
            console.log('Катарсис: http://' + host + ':' + port + ' — public tools ready; all materials are open; no authentication required.');
            if (hub) console.log('Виртуальный стол: /vtt/ — комнаты, синхронизация и файлы включены.');
          }
          resolve(address);
        });
      });
    },
  };
}
