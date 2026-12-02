// Минимальный WebSocket-клиент для тестов сервера стола (Node 20+, без зависимостей).
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

class WsTestClient {
  constructor(socket, head) {
    this.socket = socket;
    this.buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    this.messages = [];
    this.waiters = [];
    this.closed = false;
    this.closeInfo = null;
    socket.on('data', (chunk) => { this.buf = Buffer.concat([this.buf, chunk]); this.parse(); });
    socket.on('close', () => { this.closed = true; this.flushWaiters(); });
    socket.on('error', () => { this.closed = true; this.flushWaiters(); });
    this.parse();
  }

  parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const opcode = b[0] & 0x0f;
      let len = b[1] & 0x7f;
      let offset = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); offset = 10; }
      if (b.length < offset + len) return;
      const payload = b.subarray(offset, offset + len);
      this.buf = b.subarray(offset + len);
      if (opcode === 0x1) this.push(JSON.parse(payload.toString('utf8')));
      else if (opcode === 0x9) this.frame(0xA, payload);
      else if (opcode === 0x8) { this.closeInfo = { code: payload.length >= 2 ? payload.readUInt16BE(0) : 1005, reason: payload.subarray(2).toString('utf8') }; this.socket.end(); this.closed = true; this.flushWaiters(); return; }
    }
  }

  frame(opcode, payload) {
    const mask = randomBytes(4);
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.alloc(2); head[1] = 0x80 | len; }
    else if (len < 65536) { head = Buffer.alloc(4); head[1] = 0x80 | 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[1] = 0x80 | 127; head.writeUInt32BE(len, 6); }
    head[0] = 0x80 | opcode;
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
    this.socket.write(Buffer.concat([head, mask, masked]));
  }

  send(data) {
    this.frame(0x1, Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)));
  }

  push(message) {
    const waiter = this.waiters.findIndex((w) => w.predicate(message));
    if (waiter >= 0) {
      const [w] = this.waiters.splice(waiter, 1);
      w.resolve(message);
    } else {
      this.messages.push(message);
    }
  }

  flushWaiters() {
    for (const w of this.waiters.splice(0)) w.resolve(null);
  }

  /** Следующее сообщение, подходящее под условие (уже полученные тоже учитываются). */
  next(predicate = () => true, timeout = 3000) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters = this.waiters.filter((w) => w.resolve !== wrapped); reject(new Error('Тайм-аут ожидания сообщения WebSocket.')); }, timeout);
      const wrapped = (message) => { clearTimeout(timer); resolve(message); };
      this.waiters.push({ predicate, resolve: wrapped });
    });
  }

  /** Сообщений, подходящих под условие, сейчас нет и не будет без новых действий. */
  has(predicate) {
    return this.messages.some(predicate);
  }

  close() {
    try { this.frame(0x8, Buffer.from([0x03, 0xe8])); } catch { /* сокет уже закрыт */ }
    this.socket.destroy();
  }
}

export function connectWs(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const key = randomBytes(16).toString('base64');
    const req = http.request({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' },
    });
    req.on('upgrade', (res, socket, head) => {
      const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      if (res.headers['sec-websocket-accept'] !== accept) { socket.destroy(); reject(new Error('Неверный ответ рукопожатия.')); return; }
      resolve(new WsTestClient(socket, head));
    });
    req.on('response', (res) => reject(new Error('Сервер отказал в переключении протокола: ' + res.statusCode)));
    req.on('error', reject);
    req.end();
  });
}
