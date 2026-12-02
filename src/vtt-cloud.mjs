// Облачные комнаты VTT: один Durable Object на комнату, SQLite-хранилище и WebSocket hibernation.
// Публичный протокол совпадает с локальным Node-сервером; правила общие для обоих серверов.
import { applyAction, canPerform, createState, projectState } from '../shared/vtt-core.mjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{4,12}$/;
const FILE_RE = /^[a-f0-9]{24}\.(png|jpg|webp|gif)$/;
const MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_UPLOAD = 20 * 1024 * 1024;
const MAX_ROOM_FILES = 100;
const MAX_ROOM_BYTES = 100 * 1024 * 1024;
const CHUNK = 512 * 1024;
const MAX_MESSAGE = 4 * 1024 * 1024;
const MAX_CLIENTS = 24;
const encoder = new TextEncoder();
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const error = (message, status = 400) => json({ error: message }, status);
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (arr) => Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
const keyHash = async (key) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(key)))));
const gmKey = () => btoa(String.fromCharCode(...bytes(24))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

async function readBody(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  let length = 0;
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) { await reader.cancel(); throw Object.assign(new Error('Слишком большой запрос.'), { status: 413 }); }
    parts.push(value);
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { data.set(part, offset); offset += part.length; }
  return data;
}
async function readJson(request, limit = MAX_MESSAGE) {
  const body = await readBody(request, limit);
  try { return JSON.parse(new TextDecoder().decode(body) || '{}'); }
  catch { throw Object.assign(new Error('Некорректный JSON.'), { status: 400 }); }
}

/** Точка входа Worker; внутренний маршрут создания не доступен извне. */
export async function routeVtt(request, env) {
  const url = new URL(request.url);
  if (!env.VTT_ROOMS) return error('Облачный сервер стола не настроен.', 503);
  const limiter = request.method === 'POST' && url.pathname === '/vtt/api/rooms' ? env.VTT_CREATE_LIMIT
    : request.method === 'POST' && /\/files$/.test(url.pathname) ? env.VTT_UPLOAD_LIMIT : null;
  if (limiter) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await limiter.limit({ key: ip })).success) return error('Слишком много запросов. Подождите минуту.', 429);
  }
  if (url.pathname === '/vtt/api/health') return json({ ok: true, backend: 'cloudflare' });
  if (url.pathname === '/vtt/api/rooms' && request.method === 'POST') {
    let body;
    try { body = await readJson(request, 8192); } catch (e) { return error(e.message, e.status || 400); }
    // 12 символов из 32 дают 60 случайных бит; коллизия проверяется в самом объекте.
    for (let i = 0; i < 5; i++) {
      const id = Array.from(bytes(12), b => ALPHABET[b % ALPHABET.length]).join('');
      const stub = env.VTT_ROOMS.get(env.VTT_ROOMS.idFromName(id));
      const res = await stub.fetch('https://internal/create', { method: 'POST', body: JSON.stringify({ id, name: body?.name }) });
      if (res.status !== 409) return res;
    }
    return error('Не удалось создать комнату. Попробуйте ещё раз.', 503);
  }
  let id;
  if (url.pathname === '/vtt/ws') id = String(url.searchParams.get('room') || '').toUpperCase();
  else id = url.pathname.match(/^\/vtt\/api\/rooms\/([A-Za-z0-9]{4,12})(?:\/|$)/)?.[1]?.toUpperCase();
  if (!id || !ROOM_RE.test(id)) return error('Комната не найдена.', 404);
  return env.VTT_ROOMS.get(env.VTT_ROOMS.idFromName(id)).fetch(request);
}

export class VttRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = null;
    this.seq = Date.now();
    this.stateSeq = this.seq;
    this.pollClients = new Map();
    this.log = [];
    this.waiters = new Set();
    this.queue = Promise.resolve();
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get('room') || null; });
  }
  exclusive(fn) {
    const result = this.queue.then(fn);
    this.queue = result.catch(() => {});
    return result;
  }
  nextSeq(state = false) {
    this.seq = Math.max(Date.now(), this.seq + 1);
    if (state) this.stateSeq = this.seq;
    for (const wake of this.waiters) wake();
    this.waiters.clear();
  }
  async create(request) {
    const data = await readJson(request, 8192);
    return this.exclusive(async () => {
      if (this.room) return error('Комната уже существует.', 409);
      const key = gmKey();
      const state = createState();
      if (typeof data.name === 'string' && data.name.trim()) state.meta.name = data.name.trim().slice(0, 80);
      const room = { id: data.id, gmKeyHash: await keyHash(key), state, files: {}, fileBytes: 0, recent: [] };
      await this.ctx.storage.put('room', room);
      this.room = room;
      return json({ id: room.id, gmKey: key, name: state.meta.name }, 201);
    });
  }
  async identity(data) {
    const isGm = data.role === 'gm';
    if (isGm && (!data.key || await keyHash(data.key) !== this.room.gmKeyHash)) return null;
    // ID в протоколе — секрет браузера. В состоянии и сообщениях раскрываем только его хеш,
    // иначе другой участник мог бы выдать себя за владельца листа или токена.
    const secret = String(data.client || '');
    if (secret.length < 20 || secret.length > 60) return null;
    const clientId = (await keyHash('vtt-client:' + secret)).slice(0, 48);
    return { role: isGm ? 'gm' : 'player', clientId, name: String(data.name || '').trim().slice(0, 40) || (isGm ? 'Мастер' : 'Гость') };
  }
  sockets() { return this.ctx.getWebSockets().filter(ws => ws.readyState === 1); }
  clientsOf(viewer) {
    const now = Date.now();
    const clients = new Map();
    for (const [id, c] of this.pollClients) {
      if (now - c.lastSeen < 35000) clients.set(id, { ...c, online: true });
      else if (now - c.lastSeen > 60000) this.pollClients.delete(id);
    }
    for (const ws of this.sockets()) {
      const c = ws.deserializeAttachment()?.ctx;
      if (c) clients.set(c.clientId, { name: c.name, role: c.role, online: true });
    }
    return [...clients.entries()].map(([id, c]) => ({ id: viewer?.role === 'gm' || viewer?.clientId === id ? id : '', name: c.name, role: c.role, online: c.online }));
  }
  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch { /* соединение уже закрыто */ } }
  publishClients() {
    this.nextSeq();
    for (const ws of this.sockets()) {
      const ctx = ws.deserializeAttachment()?.ctx;
      if (ctx) this.send(ws, { t: 'clients', clients: this.clientsOf(ctx), seq: this.seq });
    }
  }
  publishState() {
    this.nextSeq(true);
    for (const ws of this.sockets()) {
      const ctx = ws.deserializeAttachment()?.ctx;
      if (ctx) this.send(ws, { t: 'state', state: projectState(this.room.state, ctx), clients: this.clientsOf(ctx), seq: this.seq });
    }
  }
  ephemeral(ctx, msg, except = null) {
    if (!['cursor', 'ping'].includes(msg.t) || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
    const entry = { t: msg.t, from: ctx.clientId, name: ctx.name, x: msg.x, y: msg.y };
    this.nextSeq();
    this.log.push({ seq: this.seq, msg: entry });
    if (this.log.length > 300) this.log.shift();
    for (const ws of this.sockets()) if (ws !== except) this.send(ws, entry);
  }
  async apply(id, action, ctx) {
    return this.exclusive(async () => {
      id = typeof id === 'string' ? id.slice(0, 128) : '';
      if (id && this.room.recent.includes(id)) return { ok: true, duplicate: true };
      if (!action || typeof action.type !== 'string') return { ok: false, error: 'Неизвестное действие.' };
      if (!canPerform(this.room.state, action, ctx)) return { ok: false, error: 'Недостаточно прав для этого действия.' };
      const state = applyAction(this.room.state, action, ctx);
      if (state === this.room.state) return { ok: true, noop: true };
      const recent = id ? [...this.room.recent.slice(-1999), id] : this.room.recent;
      const room = { ...this.room, state, recent };
      // SQLite Durable Objects ограничивают размер отдельного значения; оставляем запас на сериализацию.
      if (encoder.encode(JSON.stringify(room)).byteLength > 1250000) return { ok: false, error: 'Достигнут лимит данных комнаты. Удалите лишние токены, рисунки или сообщения.' };
      await this.ctx.storage.put('room', room);
      this.room = room;
      this.publishState();
      return { ok: true };
    });
  }
  async upload(request) {
    const type = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = MIME[type];
    if (!ext) return error('Поддерживаются PNG, JPEG, WebP и GIF.', 415);
    const data = await readBody(request, MAX_UPLOAD);
    if (!data.length) return error('Пустой файл.');
    return this.exclusive(async () => {
      if (Object.keys(this.room.files).length >= MAX_ROOM_FILES || this.room.fileBytes + data.length > MAX_ROOM_BYTES) return error('Достигнут лимит файлов комнаты.', 507);
      const file = hex(bytes(12)) + '.' + ext;
      let name = 'изображение';
      try { name = decodeURIComponent(request.headers.get('x-file-name') || '').slice(0, 120) || name; } catch { /* имя необязательно */ }
      const chunks = Math.ceil(data.length / CHUNK);
      const room = { ...this.room, files: { ...this.room.files, [file]: { name, mime: type, size: data.length, chunks } }, fileBytes: this.room.fileBytes + data.length };
      // Все части и метаданные записываются атомарно, чтобы после сбоя не оставалось мусора.
      await this.ctx.storage.transaction(async txn => {
        for (let i = 0; i < chunks; i++) await txn.put(`file:${file}:${i}`, data.slice(i * CHUNK, (i + 1) * CHUNK));
        await txn.put('room', room);
      });
      this.room = room;
      return json({ url: `/vtt/api/rooms/${room.id}/files/${file}`, id: file, name, size: data.length }, 201);
    });
  }
  async file(file) {
    const info = FILE_RE.test(file) && this.room.files[file];
    if (!info) return error('Файл не найден.', 404);
    const parts = [];
    for (let i = 0; i < info.chunks; i++) {
      const chunk = await this.ctx.storage.get(`file:${file}:${i}`);
      if (!chunk) return error('Файл не найден.', 404);
      parts.push(chunk);
    }
    return new Response(new Blob(parts, { type: info.mime }), { headers: { 'Content-Type': info.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }
  async fetch(request) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/create' && request.method === 'POST') return await this.create(request);
      if (!this.room) return error('Комната не найдена.', 404);
      if (url.pathname === '/vtt/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') return await this.connect(url);
      const m = url.pathname.match(/^\/vtt\/api\/rooms\/([A-Za-z0-9]{4,12})(?:\/(poll|action|ephemeral|files)(?:\/([a-f0-9]{24}\.(?:png|jpg|webp|gif)))?)?$/);
      if (!m || m[1].toUpperCase() !== this.room.id) return error('Неизвестный адрес.', 404);
      if (!m[2] && request.method === 'GET') return json({ id: this.room.id, name: this.room.state.meta.name, clients: this.clientsOf(null) });
      if (m[2] === 'files' && m[3] && request.method === 'GET') return await this.file(m[3]);
      if (m[2] === 'files' && !m[3] && request.method === 'POST') {
        const ctx = await this.identity({ client: request.headers.get('X-VTT-Client'), role: request.headers.get('X-VTT-Role'), key: request.headers.get('X-VTT-Key') });
        if (!ctx) return error('Не удалось подтвердить участника комнаты.', 403);
        return await this.upload(request);
      }
      if (m[2] === 'poll' && request.method === 'GET') return await this.poll(url);
      if (['action', 'ephemeral'].includes(m[2]) && request.method === 'POST') {
        const data = await readJson(request, m[2] === 'action' ? MAX_MESSAGE : 8192);
        const ctx = await this.identity(data);
        if (!ctx) return error('Неверный ключ Мастера.', 403);
        if (m[2] === 'ephemeral') { this.ephemeral(ctx, data); return json({ seq: this.seq }); }
        const result = await this.apply(data.id, data.action, ctx);
        return result.ok ? json({ seq: this.seq, clients: this.clientsOf(ctx) }) : json(result, 403);
      }
      return error('Метод не поддерживается.', 405);
    } catch (e) {
      console.error('VTT cloud error:', e);
      return error(e?.status ? e.message : 'Ошибка облачного сервера стола.', e?.status || 500);
    }
  }
  async poll(url) {
    const ctx = await this.identity(Object.fromEntries(url.searchParams));
    if (!ctx) return error('Неверный ключ Мастера.', 403);
    const existing = this.clientsOf(ctx);
    if (!existing.some(c => c.id === ctx.clientId) && existing.length >= MAX_CLIENTS) return error('В комнате слишком много участников.', 429);
    const isNew = !this.pollClients.has(ctx.clientId);
    this.pollClients.set(ctx.clientId, { name: ctx.name, role: ctx.role, lastSeen: Date.now() });
    if (isNew) this.publishClients();
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
    if (since >= this.seq && since !== 0) await new Promise(resolve => {
      let timer;
      const wake = () => { clearTimeout(timer); this.waiters.delete(wake); resolve(); };
      this.waiters.add(wake);
      timer = setTimeout(wake, 20000);
    });
    const c = this.pollClients.get(ctx.clientId);
    if (c) c.lastSeen = Date.now();
    return json({ seq: this.seq, clientId: ctx.clientId, clients: this.clientsOf(ctx), state: since === 0 || since < this.stateSeq || since > this.seq ? projectState(this.room.state, ctx) : null, messages: this.log.filter(e => e.seq > since).map(e => e.msg) });
  }
  async connect(url) {
    const ctx = await this.identity(Object.fromEntries(url.searchParams));
    // Клиент ожидает ошибки уже после успешного upgrade.
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    if (!ctx) { this.send(server, { t: 'error', code: 4003, message: 'Неверный ключ Мастера.' }); server.close(4003, 'Неверный ключ'); return new Response(null, { status: 101, webSocket: client }); }
    const clients = this.clientsOf(ctx);
    if (!clients.some(c => c.id === ctx.clientId) && clients.length >= MAX_CLIENTS) { this.send(server, { t: 'error', code: 4029, message: 'В комнате слишком много участников.' }); server.close(4029, 'Комната заполнена'); return new Response(null, { status: 101, webSocket: client }); }
    server.serializeAttachment({ ctx, windowStart: 0, windowCount: 0 });
    this.send(server, { t: 'welcome', clientId: ctx.clientId, role: ctx.role, name: ctx.name, room: { id: this.room.id, name: this.room.state.meta.name }, state: projectState(this.room.state, ctx), clients: this.clientsOf(ctx), seq: this.seq });
    this.publishClients();
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, message) {
    const attachment = ws.deserializeAttachment();
    const ctx = attachment?.ctx;
    if (!ctx || typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    let msg; try { msg = JSON.parse(message); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'action') {
      const now = Date.now();
      if (now - attachment.windowStart > 10000) { attachment.windowStart = now; attachment.windowCount = 0; }
      if (++attachment.windowCount > 120) { this.send(ws, { t: 'error', message: 'Слишком много действий. Подождите несколько секунд.' }); return; }
      ws.serializeAttachment(attachment);
      try {
        const result = await this.apply(msg.id, msg.action, ctx);
        if (!result.ok) {
          this.send(ws, { t: 'error', message: result.error });
          this.send(ws, { t: 'state', state: projectState(this.room.state, ctx), clients: this.clientsOf(ctx), seq: this.seq });
        }
      } catch {
        this.send(ws, { t: 'error', message: 'Не удалось сохранить изменение.' });
        this.send(ws, { t: 'state', state: projectState(this.room.state, ctx), clients: this.clientsOf(ctx), seq: this.seq });
      }
    } else if (msg.t === 'hello') {
      ctx.name = String(msg.name || '').trim().slice(0, 40) || ctx.name;
      ws.serializeAttachment(attachment);
      this.publishClients();
    } else this.ephemeral(ctx, msg, ws);
  }
  webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch {} this.publishClients(); }
  webSocketError(ws) { try { ws.close(1011, 'Ошибка соединения'); } catch {} this.publishClients(); }
}
