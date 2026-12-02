// Катарсис · виртуальный стол: сервер комнат.
// Только встроенные модули Node (http, crypto, fs). WebSocket реализован вручную (RFC 6455),
// поэтому запуск не требует установки зависимостей.
//
// Протокол:
//   POST /vtt/api/rooms                         → { id, gmKey, name }
//   GET  /vtt/api/rooms/:id                     → { id, name, clients }
//   POST /vtt/api/rooms/:id/files               → { url, id, name, size }   (тело — файл, Content-Type — тип)
//   GET  /vtt/api/rooms/:id/files/:file         → изображение
//   GET  /vtt/api/rooms/:id/poll?client&role&key&since → { seq, clients, state|null, messages }
//   POST /vtt/api/rooms/:id/action              → { seq }
//   WS   /vtt/ws?room&role&key&name&client      → welcome / state / clients / cursor / ping / error

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { applyAction, canPerform, createState, projectState, uid, validateState } from '../shared/vtt-core.mjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{4,12}$/;
const FILE_RE = /^[a-f0-9]{24}\.(png|jpg|webp|gif)$/;
const MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_UPLOAD = 20 * 1024 * 1024;
const MAX_MESSAGE = 4 * 1024 * 1024;
const MAX_FILES = 300;
const MAX_CLIENTS = 24;
const LOG_LIMIT = 300;

const hashKey = (key) => createHash('sha256').update(String(key)).digest('hex');

/* ───────────────────────────── WebSocket ───────────────────────────── */

class WsConn {
  constructor(socket, onMessage, onClose) {
    this.socket = socket;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.buf = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentSize = 0;
    this.open = true;
    this.alive = true;
    socket.setNoDelay(true);
    socket.on('data', (chunk) => this.receive(chunk));
    socket.on('close', () => this.closed());
    socket.on('error', () => this.closed());
  }

  receive(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    try {
      while (this.open && this.frame()) { /* обрабатываем все полные кадры */ }
    } catch {
      this.close(1011);
    }
  }

  frame() {
    const b = this.buf;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (b.length < 4) return false;
      len = b.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (b.length < 10) return false;
      if (b.readUInt32BE(2) !== 0) { this.close(1009); return false; }
      len = b.readUInt32BE(6);
      offset = 10;
    }
    if (!masked) { this.close(1002); return false; }
    if (len > MAX_MESSAGE) { this.close(1009); return false; }
    if (b.length < offset + 4 + len) return false;
    const mask = b.subarray(offset, offset + 4);
    const payload = Buffer.from(b.subarray(offset + 4, offset + 4 + len));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    this.buf = b.subarray(offset + 4 + len);
    if (opcode === 0x8) { this.close(1000); return false; }
    if (opcode === 0x9) { this.write(0xA, payload); return true; }
    if (opcode === 0xA) { this.alive = true; return true; }
    if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
      this.fragments.push(payload);
      this.fragmentSize += payload.length;
      if (this.fragmentSize > MAX_MESSAGE) { this.close(1009); return false; }
      if (fin) {
        const text = Buffer.concat(this.fragments).toString('utf8');
        this.fragments = [];
        this.fragmentSize = 0;
        this.onMessage(text);
      }
      return true;
    }
    this.close(1003);
    return false;
  }

  write(opcode, payload) {
    if (!this.open || this.socket.destroyed) return;
    const len = payload.length;
    let head;
    if (len < 126) {
      head = Buffer.alloc(2);
      head[1] = len;
    } else if (len < 65536) {
      head = Buffer.alloc(4);
      head[1] = 126;
      head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10);
      head[1] = 127;
      head.writeUInt32BE(0, 2);
      head.writeUInt32BE(len, 6);
    }
    head[0] = 0x80 | opcode;
    this.socket.write(Buffer.concat([head, payload]));
  }

  send(data) {
    this.write(0x1, Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)));
  }

  ping() {
    this.write(0x9, Buffer.alloc(0));
  }

  close(code = 1000, reason = '') {
    if (!this.open) return;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    this.write(0x8, payload);
    this.socket.end();
    this.closed();
  }

  closed() {
    if (!this.open) return;
    this.open = false;
    this.socket.destroy();
    this.onClose();
  }
}

/* ───────────────────────────── hub ───────────────────────────── */

export class VttHub {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.rooms = new Map();
    this.heartbeat = setInterval(() => this.beat(), 25000);
    this.heartbeat.unref?.();
  }

  close() {
    clearInterval(this.heartbeat);
    for (const room of this.rooms.values()) {
      for (const conn of room.conns) conn.close(1001, 'Сервер остановлен');
      this.flush(room).catch(() => {});
    }
  }

  beat() {
    for (const room of this.rooms.values()) {
      this.prune(room);
      for (const conn of room.conns) {
        if (!conn.alive) { conn.socket.destroy(); continue; }
        conn.alive = false;
        conn.ping();
      }
    }
  }

  /* ---------- хранение ---------- */

  roomFile(id) {
    return path.join(this.dataDir, 'rooms', id + '.json');
  }

  makeRoom(id, gmKeyHash, state, files = {}) {
    return {
      id,
      gmKeyHash,
      state,
      files: new Map(Object.entries(files)),
      conns: new Set(),
      clients: new Map(),
      waiters: new Set(),
      log: [],
      recent: new Set(),
      seq: 0,
      stateSeq: 0,
      dirty: false,
      saveTimer: null,
      fileDir: path.join(this.dataDir, 'files', id),
    };
  }

  async load(id) {
    if (!ROOM_RE.test(id)) return null;
    const cached = this.rooms.get(id);
    if (cached) return cached;
    try {
      const raw = JSON.parse(await readFile(this.roomFile(id), 'utf8'));
      const room = this.makeRoom(id, String(raw.gmKeyHash || ''), validateState(raw.state), raw.files || {});
      this.rooms.set(id, room);
      return room;
    } catch {
      return null;
    }
  }

  async create(name) {
    let id;
    do {
      id = Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
    } while (this.rooms.has(id));
    const gmKey = randomBytes(24).toString('base64url');
    const state = createState();
    if (typeof name === 'string' && name.trim()) state.meta.name = name.trim().slice(0, 80);
    const room = this.makeRoom(id, hashKey(gmKey), state);
    room.dirty = true;
    this.rooms.set(id, room);
    await this.flush(room);
    return { id, gmKey, name: state.meta.name };
  }

  async flush(room) {
    if (!room.dirty) return;
    room.dirty = false;
    const file = this.roomFile(room.id);
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    await writeFile(tmp, JSON.stringify({ id: room.id, gmKeyHash: room.gmKeyHash, state: room.state, files: Object.fromEntries(room.files) }));
    await rename(tmp, file);
  }

  checkKey(room, key) {
    if (!room.gmKeyHash || !key) return false;
    const a = Buffer.from(hashKey(key));
    const b = Buffer.from(room.gmKeyHash);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /* ---------- рассылка ---------- */

  clientsOf(room, viewer) {
    const now = Date.now();
    return [...room.clients.entries()].map(([id, c]) => ({
      id: !viewer || viewer.role === 'gm' || viewer.clientId === id ? id : '',
      name: c.name,
      role: c.role,
      online: c.conns.size > 0 || (c.polling && now - (c.lastSeen || 0) < 35000),
    }));
  }

  prune(room) {
    const now = Date.now();
    let changed = false;
    for (const [id, c] of room.clients) {
      if (!c.conns.size && now - (c.lastSeen || 0) > 60000) { room.clients.delete(id); changed = true; }
    }
    if (changed) this.publishClients(room);
  }

  publishState(room) {
    room.dirty = true;
    room.stateSeq = ++room.seq;
    if (!room.saveTimer) room.saveTimer = setTimeout(() => { room.saveTimer = null; this.flush(room).catch(() => {}); }, 1500);
    for (const conn of room.conns) conn.send({ t: 'state', state: projectState(room.state, conn.ctx), clients: this.clientsOf(room, conn.ctx), seq: room.seq });
    this.wake(room);
  }

  publishClients(room) {
    const seq = ++room.seq;
    for (const conn of room.conns) conn.send({ t: 'clients', clients: this.clientsOf(room, conn.ctx), seq });
    this.wake(room);
  }

  publishEphemeral(room, msg, except) {
    const entry = { seq: ++room.seq, msg };
    room.log.push(entry);
    if (room.log.length > LOG_LIMIT) room.log.splice(0, room.log.length - LOG_LIMIT);
    for (const conn of room.conns) if (conn !== except) conn.send(msg);
    this.wake(room);
  }

  wake(room) {
    for (const waiter of [...room.waiters]) {
      room.waiters.delete(waiter);
      waiter();
    }
  }

  apply(room, id, action, ctx) {
    if (id && room.recent.has(id)) return { ok: true, duplicate: true };
    if (!action || typeof action.type !== 'string') return { ok: false, error: 'Неизвестное действие.' };
    if (!canPerform(room.state, action, ctx)) return { ok: false, error: 'Недостаточно прав для этого действия.' };
    const next = applyAction(room.state, action, ctx);
    if (next === room.state) return { ok: true, noop: true };
    room.state = next;
    if (id) {
      room.recent.add(id);
      if (room.recent.size > 2000) room.recent.delete(room.recent.values().next().value);
    }
    this.publishState(room);
    return { ok: true };
  }

  /* ---------- HTTP ---------- */

  json(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
    return true;
  }

  async body(req, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw Object.assign(new Error('Слишком большой запрос.'), { status: 413 });
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/vtt/api/')) return false;
    try {
      if (url.pathname === '/vtt/api/health') return this.json(res, 200, { ok: true, rooms: this.rooms.size });
      if (url.pathname === '/vtt/api/rooms' && req.method === 'POST') {
        let name = '';
        try { name = JSON.parse((await this.body(req, 8192)).toString('utf8') || '{}').name || ''; } catch { /* имя необязательно */ }
        return this.json(res, 201, await this.create(name));
      }
      const m = url.pathname.match(/^\/vtt\/api\/rooms\/([A-Za-z0-9]{4,12})(?:\/(files)(?:\/([a-f0-9]{24}\.(?:png|jpg|webp|gif)))?)?$/);
      if (m) {
        const room = await this.load(m[1].toUpperCase());
        if (!room) return this.json(res, 404, { error: 'Комната не найдена.' });
        if (!m[2] && req.method === 'GET') return this.json(res, 200, { id: room.id, name: room.state.meta.name, clients: this.clientsOf(room) });
        if (m[2] === 'files' && !m[3] && req.method === 'POST') return await this.upload(room, req, res);
        if (m[2] === 'files' && m[3] && req.method === 'GET') return await this.serveFile(room, m[3], res);
        return this.json(res, 405, { error: 'Метод не поддерживается.' });
      }
      const p = url.pathname.match(/^\/vtt\/api\/rooms\/([A-Za-z0-9]{4,12})\/(poll|action|ephemeral)$/);
      if (p) {
        const room = await this.load(p[1].toUpperCase());
        if (!room) return this.json(res, 404, { error: 'Комната не найдена.' });
        if (p[2] === 'poll' && req.method === 'GET') return await this.poll(room, url, res);
        if (p[2] === 'action' && req.method === 'POST') return await this.postAction(room, req, res);
        if (p[2] === 'ephemeral' && req.method === 'POST') return await this.postEphemeral(room, req, res);
        return this.json(res, 405, { error: 'Метод не поддерживается.' });
      }
      return this.json(res, 404, { error: 'Неизвестный адрес.' });
    } catch (error) {
      return this.json(res, error?.status || 500, { error: error?.status ? error.message : 'Ошибка сервера.' });
    }
  }

  async upload(room, req, res) {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = MIME[type];
    if (!ext) return this.json(res, 415, { error: 'Поддерживаются PNG, JPEG, WebP и GIF.' });
    if (room.files.size >= MAX_FILES) return this.json(res, 507, { error: 'В комнате слишком много файлов.' });
    const data = await this.body(req, MAX_UPLOAD);
    if (!data.length) return this.json(res, 400, { error: 'Пустой файл.' });
    let name = 'изображение';
    try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')).slice(0, 120) || name; } catch { /* оставляем имя по умолчанию */ }
    const file = randomBytes(12).toString('hex') + '.' + ext;
    await mkdir(room.fileDir, { recursive: true });
    await writeFile(path.join(room.fileDir, file), data);
    room.files.set(file, { name, mime: type, size: data.length });
    room.dirty = true;
    await this.flush(room);
    return this.json(res, 201, { url: `/vtt/api/rooms/${room.id}/files/${file}`, id: file, name, size: data.length });
  }

  async serveFile(room, file, res) {
    if (!FILE_RE.test(file) || !room.files.has(file)) return this.json(res, 404, { error: 'Файл не найден.' });
    try {
      const data = await readFile(path.join(room.fileDir, file));
      res.writeHead(200, { 'Content-Type': room.files.get(file).mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      res.end(data);
    } catch {
      return this.json(res, 404, { error: 'Файл не найден.' });
    }
    return true;
  }

  identity(room, { client, role, key, name }) {
    const clientId = String(client || '').slice(0, 60) || uid();
    const isGm = role === 'gm';
    if (isGm && !this.checkKey(room, key)) return null;
    return { role: isGm ? 'gm' : 'player', clientId, name: String(name || '').trim().slice(0, 40) || (isGm ? 'Мастер' : 'Гость') };
  }

  async poll(room, url, res) {
    const ctx = this.identity(room, { client: url.searchParams.get('client'), role: url.searchParams.get('role'), key: url.searchParams.get('key'), name: url.searchParams.get('name') });
    if (!ctx) return this.json(res, 403, { error: 'Неверный ключ Мастера.' });
    const since = Number(url.searchParams.get('since') || 0);
    let client = room.clients.get(ctx.clientId);
    if (!client) {
      if (room.clients.size >= MAX_CLIENTS) return this.json(res, 429, { error: 'В комнате слишком много участников.' });
      client = { name: ctx.name, role: ctx.role, conns: new Set(), polling: true, lastSeen: Date.now() };
      room.clients.set(ctx.clientId, client);
      this.publishClients(room);
    }
    client.polling = true;
    client.lastSeen = Date.now();
    client.name = ctx.name;
    client.role = ctx.role;
    if (since >= room.seq) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => { room.waiters.delete(wake); resolve(); }, 20000);
        const wake = () => { clearTimeout(timer); resolve(); };
        room.waiters.add(wake);
        // Событие close у запроса срабатывает сразу после чтения тела, поэтому ждём закрытия ответа.
        res.on('close', () => { if (!res.writableEnded) wake(); });
      });
    }
    const entry = room.clients.get(ctx.clientId);
    if (entry) entry.lastSeen = Date.now();
    return this.json(res, 200, {
      seq: room.seq,
      clients: this.clientsOf(room, ctx),
      state: since === 0 || since < room.stateSeq ? projectState(room.state, ctx) : null,
      messages: room.log.filter((e) => e.seq > since).map((e) => e.msg),
    });
  }

  async postAction(room, req, res) {
    const data = JSON.parse((await this.body(req, MAX_MESSAGE)).toString('utf8') || '{}');
    const ctx = this.identity(room, data);
    if (!ctx) return this.json(res, 403, { error: 'Неверный ключ Мастера.' });
    const result = this.apply(room, data.id, data.action, ctx);
    if (!result.ok) return this.json(res, 403, result);
    const client = room.clients.get(ctx.clientId);
    if (client) client.lastSeen = Date.now();
    return this.json(res, 200, { seq: room.seq, clients: this.clientsOf(room, ctx) });
  }

  /** Курсор или пинг для режима long-polling. */
  async postEphemeral(room, req, res) {
    const data = JSON.parse((await this.body(req, 8192)).toString('utf8') || '{}');
    const ctx = this.identity(room, data);
    if (!ctx) return this.json(res, 403, { error: 'Неверный ключ Мастера.' });
    if ((data.t === 'cursor' || data.t === 'ping') && Number.isFinite(data.x) && Number.isFinite(data.y)) {
      this.publishEphemeral(room, { t: data.t, from: ctx.clientId, name: ctx.name, x: data.x, y: data.y }, null);
    }
    return this.json(res, 200, { seq: room.seq });
  }

  /* ---------- WebSocket ---------- */

  upgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    const key = req.headers['sec-websocket-key'];
    if (url.pathname !== '/vtt/ws' || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    let conn;
    const fail = (code, message) => { conn.send({ t: 'error', code, message }); conn.close(code, message); };
    conn = new WsConn(socket, (text) => this.onMessage(conn.room, conn, text), () => this.onClose(conn.room, conn));
    if (head?.length) conn.receive(head);
    const roomId = String(url.searchParams.get('room') || '').toUpperCase();
    if (!ROOM_RE.test(roomId)) { fail(4004, 'Неверный код комнаты.'); return; }
    this.load(roomId).then((room) => {
      if (!room) { fail(4004, 'Комната не найдена.'); return; }
      const ctx = this.identity(room, { client: url.searchParams.get('client'), role: url.searchParams.get('role'), key: url.searchParams.get('key'), name: url.searchParams.get('name') });
      if (!ctx) { fail(4003, 'Неверный ключ Мастера.'); return; }
      let client = room.clients.get(ctx.clientId);
      if (!client) {
        if (room.clients.size >= MAX_CLIENTS) { fail(4029, 'В комнате слишком много участников.'); return; }
        client = { name: ctx.name, role: ctx.role, conns: new Set(), polling: false };
        room.clients.set(ctx.clientId, client);
      }
      client.conns.add(conn);
      client.lastSeen = Date.now();
      client.name = ctx.name;
      client.role = ctx.role;
      conn.ctx = ctx;
      conn.room = room;
      room.conns.add(conn);
      conn.send({ t: 'welcome', clientId: ctx.clientId, role: ctx.role, name: ctx.name, room: { id: room.id, name: room.state.meta.name }, state: projectState(room.state, ctx), clients: this.clientsOf(room, ctx), seq: room.seq });
      this.publishClients(room);
    }).catch(() => fail(1011, 'Ошибка сервера.'));
  }

  onMessage(room, conn, text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (!msg || typeof msg !== 'object' || !conn.ctx) return;
    const ctx = conn.ctx;
    if (msg.t === 'action') {
      const now = Date.now();
      if (now - (conn.windowStart || 0) > 10000) { conn.windowStart = now; conn.windowCount = 0; }
      if (++conn.windowCount > 120) { conn.send({ t: 'error', message: 'Слишком много действий. Подождите несколько секунд.' }); return; }
      const result = this.apply(room, msg.id, msg.action, ctx);
      if (!result.ok) conn.send({ t: 'error', message: result.error });
    } else if (msg.t === 'hello') {
      const client = room.clients.get(ctx.clientId);
      if (client) { client.name = String(msg.name || '').trim().slice(0, 40) || client.name; ctx.name = client.name; }
      this.publishClients(room);
    } else if (msg.t === 'cursor' || msg.t === 'ping') {
      if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
      this.publishEphemeral(room, { t: msg.t, from: ctx.clientId, name: ctx.name, x: msg.x, y: msg.y }, conn);
    }
  }

  onClose(room, conn) {
    if (!conn.room) return;
    room.conns.delete(conn);
    const client = room.clients.get(conn.ctx.clientId);
    if (client) {
      client.conns.delete(conn);
      if (!client.conns.size && !client.polling) room.clients.delete(conn.ctx.clientId);
    }
    this.publishClients(room);
    if (!room.conns.size && !room.clients.size) this.flush(room).catch(() => {});
  }
}
