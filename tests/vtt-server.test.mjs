// Сервер виртуального стола: комнаты, роли, синхронизация, long-polling, файлы и сохранение.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSiteServer } from '../server/site-server.mjs';
import { connectWs } from './vtt-ws-client.mjs';

const GM = { role: 'gm', clientId: 'gm-1', name: 'Мастер' };
const PLAYER = { role: 'player', clientId: 'pl-1', name: 'Аня' };

async function withServer(run) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'katarsis-vtt-'));
  const site = createSiteServer({ vtt: true, dataDir, quiet: true });
  const address = await site.listen(0);
  const base = `http://127.0.0.1:${address.port}`;
  try {
    await run({ base, site, dataDir, wsBase: `ws://127.0.0.1:${address.port}` });
  } finally {
    site.server.closeAllConnections?.();
    site.server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function createRoom(base) {
  const res = await fetch(`${base}/vtt/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Тестовый стол' }) });
  assert.equal(res.status, 201);
  return res.json();
}

function wsUrl(wsBase, room, who, key = '') {
  const q = new URLSearchParams({ room: room.id, role: who.role, name: who.name, client: who.clientId });
  if (key) q.set('key', key);
  return `${wsBase}/vtt/ws?${q}`;
}

test('страница стола отдаётся с разрешением WebSocket, остальные страницы — без него', async () => {
  await withServer(async ({ base }) => {
    const vtt = await fetch(`${base}/vtt/`);
    assert.equal(vtt.status, 200);
    assert.match(vtt.headers.get('content-type') || '', /text\/html/);
    const vttCsp = vtt.headers.get('content-security-policy') || '';
    assert.match(vttCsp, /connect-src 'self' data: blob: ws: wss:;/);
    assert.doesNotMatch(vttCsp, /\$\{/, 'в заголовке нет неразобранного шаблона');
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    const homeCsp = home.headers.get('content-security-policy') || '';
    assert.match(homeCsp, /connect-src 'self' data: blob:;/);
    assert.doesNotMatch(homeCsp, /ws:/);
    const game = await fetch(`${base}/game/`);
    assert.equal(game.status, 200);
    assert.match(game.headers.get('content-security-policy') || '', /ws: wss:/);
    const blank = await fetch(`${base}/blank-sheet/`);
    assert.equal(blank.status, 200);
    assert.match(await blank.text(), /Пустой лист персонажа/);
    for (const [path, type] of [['/vtt.js', /javascript/], ['/vtt.css', /text\/css/], ['/blank-sheet.js', /javascript/], ['/sheet-enhancements.js', /javascript/], ['/sheet-enhancements.css', /text\/css/]]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', type);
    }
  });
});

test('комната создаётся, Мастер и игрок получают состояние и видят друг друга', async () => {
  await withServer(async ({ base, wsBase }) => {
    const room = await createRoom(base);
    assert.match(room.id, /^[A-Z0-9]{6}$/);
    assert.ok(room.gmKey.length >= 20);
    const gm = await connectWs(wsUrl(wsBase, room, GM, room.gmKey));
    const welcome = await gm.next((m) => m.t === 'welcome');
    assert.equal(welcome.role, 'gm');
    assert.equal(welcome.state.meta.name, 'Тестовый стол');
    const player = await connectWs(wsUrl(wsBase, room, PLAYER));
    const pw = await player.next((m) => m.t === 'welcome');
    assert.equal(pw.role, 'player');
    assert.equal(pw.clients.length, 2);
    // Чужие идентификаторы игроку не раскрываются: чужой токен нельзя выдать за свой.
    assert.equal(pw.clients.find((c) => c.role === 'gm').id, '');
    assert.equal(pw.clients.find((c) => c.role === 'player').id, 'pl-1');
    const gmView = await gm.next((m) => m.t === 'clients' && m.clients.length === 2);
    assert.equal(gmView.clients.find((c) => c.role === 'player').id, 'pl-1');
    gm.close();
    player.close();
  });
});

test('игрок не может выполнить действие Мастера и не видит скрытое', async () => {
  await withServer(async ({ base, wsBase }) => {
    const room = await createRoom(base);
    const gm = await connectWs(wsUrl(wsBase, room, GM, room.gmKey));
    await gm.next((m) => m.t === 'welcome');
    const player = await connectWs(wsUrl(wsBase, room, PLAYER));
    await player.next((m) => m.t === 'welcome');

    gm.send({ t: 'action', id: 'a1', action: { type: 'token:add', payload: { token: { id: 'npc-1', name: 'Засада', kind: 'npc', hidden: true, x: 2, y: 2, hp: 9, hpMax: 9 } } } });
    const gmState = await gm.next((m) => m.t === 'state');
    assert.ok(gmState.state.tokens['npc-1']);
    const playerState = await player.next((m) => m.t === 'state');
    assert.equal(playerState.state.tokens['npc-1'].name, 'Скрытый участник');
    assert.equal(playerState.state.tokens['npc-1'].stub, true);

    gm.send({ t: 'action', id: 'a2', action: { type: 'notes:update', payload: { gm: 'Секрет Мастера', shared: 'Общая заметка' } } });
    const gmNotes = await gm.next((m) => m.t === 'state');
    assert.equal(gmNotes.state.notes.gm, 'Секрет Мастера');
    const playerNotes = await player.next((m) => m.t === 'state');
    assert.equal(playerNotes.state.notes.gm, '');
    assert.equal(playerNotes.state.notes.shared, 'Общая заметка');

    player.send({ t: 'action', id: 'p1', action: { type: 'token:add', payload: { token: { name: 'Самовольный', kind: 'npc' } } } });
    const error = await player.next((m) => m.t === 'error');
    assert.match(error.message, /прав/);
    assert.equal(player.has((m) => m.t === 'state' && m.state.tokens['Самовольный']), false);

    // Игрок может писать в чат и двигать только свой токен.
    gm.send({ t: 'action', id: 'a3', action: { type: 'token:add', payload: { token: { id: 'pc-1', name: 'Герой', kind: 'pc', x: 1, y: 1 } } } });
    await gm.next((m) => m.t === 'state' && m.state.tokens['pc-1']);
    await player.next((m) => m.t === 'state' && m.state.tokens['pc-1']);
    player.send({ t: 'action', id: 'p2', action: { type: 'token:move', payload: { id: 'pc-1', x: 5, y: 4 } } });
    const denied = await player.next((m) => m.t === 'error');
    assert.match(denied.message, /прав/);
    player.send({ t: 'action', id: 'p3', action: { type: 'token:claim', payload: { id: 'pc-1' } } });
    await player.next((m) => m.t === 'state' && m.state.tokens['pc-1'].owner === 'pl-1');
    player.send({ t: 'action', id: 'p4', action: { type: 'token:move', payload: { id: 'pc-1', x: 5, y: 4 } } });
    const moved = await gm.next((m) => m.t === 'state' && m.state.tokens['pc-1'].x === 5);
    assert.equal(moved.state.tokens['pc-1'].y, 4);
    player.send({ t: 'action', id: 'p5', action: { type: 'chat:add', payload: { message: { kind: 'text', visibility: 'all', text: 'Привет!' } } } });
    const chat = await gm.next((m) => m.t === 'state' && m.state.chat.some((c) => c.text === 'Привет!'));
    assert.equal(chat.state.chat.at(-1).authorName, 'Аня');
    gm.close();
    player.close();
  });
});

test('неверный ключ Мастера и неизвестная комната отклоняются с понятным сообщением', async () => {
  await withServer(async ({ base, wsBase }) => {
    const room = await createRoom(base);
    const wrong = await connectWs(wsUrl(wsBase, room, GM, 'not-the-key'));
    const error = await wrong.next((m) => m.t === 'error');
    assert.equal(error.code, 4003);
    const missing = await connectWs(`${wsBase}/vtt/ws?room=ZZZZZZ&role=player&client=x`);
    const notFound = await missing.next((m) => m.t === 'error');
    assert.equal(notFound.code, 4004);
  });
});

test('long-polling отдаёт состояние и догоняет изменения', async () => {
  await withServer(async ({ base, wsBase }) => {
    const room = await createRoom(base);
    const gm = await connectWs(wsUrl(wsBase, room, GM, room.gmKey));
    await gm.next((m) => m.t === 'welcome');
    const pollUrl = (since) => `${base}/vtt/api/rooms/${room.id}/poll?client=pl-2&role=player&name=Борис&since=${since}`;
    const first = await (await fetch(pollUrl(0))).json();
    assert.equal(first.state.meta.name, 'Тестовый стол');
    assert.equal(first.clients.length, 2);
    const pending = fetch(pollUrl(first.seq)).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    gm.send({ t: 'action', id: 'a1', action: { type: 'room:rename', payload: { name: 'Переименовано' } } });
    const second = await pending;
    assert.equal(second.state.meta.name, 'Переименовано');
    const posted = await fetch(`${base}/vtt/api/rooms/${room.id}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: 'pl-2', role: 'player', name: 'Борис', id: 'p1', action: { type: 'chat:add', payload: { message: { kind: 'text', visibility: 'gm', text: 'Мастеру' } } } }),
    });
    assert.equal(posted.status, 200);
    const seen = await gm.next((m) => m.t === 'state' && m.state.chat.some((c) => c.text === 'Мастеру'));
    assert.equal(seen.state.chat.at(-1).visibility, 'gm');
    const forbidden = await fetch(`${base}/vtt/api/rooms/${room.id}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: 'pl-2', role: 'player', name: 'Борис', id: 'p2', action: { type: 'state:reset', payload: {} } }),
    });
    assert.equal(forbidden.status, 403);
    gm.close();
  });
});

test('состояние комнаты и файлы сохраняются на диск и переживают перезапуск', async () => {
  await withServer(async ({ base, wsBase, site, dataDir }) => {
    const room = await createRoom(base);
    const gm = await connectWs(wsUrl(wsBase, room, GM, room.gmKey));
    await gm.next((m) => m.t === 'welcome');
    gm.send({ t: 'action', id: 'a1', action: { type: 'token:add', payload: { token: { id: 'pc-1', name: 'Герой', kind: 'pc', x: 3, y: 3 } } } });
    await gm.next((m) => m.t === 'state');
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const upload = await fetch(`${base}/vtt/api/rooms/${room.id}/files`, { method: 'POST', headers: { 'Content-Type': 'image/png', 'X-File-Name': encodeURIComponent('карта.png') }, body: png });
    assert.equal(upload.status, 201);
    const file = await upload.json();
    assert.match(file.url, /^\/vtt\/api\/rooms\/[A-Z0-9]{6}\/files\/[a-f0-9]{24}\.png$/);
    const fetched = await fetch(base + file.url);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), png);
    const rejected = await fetch(`${base}/vtt/api/rooms/${room.id}/files`, { method: 'POST', headers: { 'Content-Type': 'text/html' }, body: '<script>' });
    assert.equal(rejected.status, 415);
    gm.close();
    await site.hub.flush(site.hub.rooms.get(room.id));
    const saved = JSON.parse(await readFile(path.join(dataDir, 'rooms', room.id + '.json'), 'utf8'));
    assert.ok(saved.state.tokens['pc-1']);
    assert.notEqual(saved.gmKeyHash, room.gmKey);
    const again = await site.hub.load(room.id);
    assert.equal(again.state.tokens['pc-1'].name, 'Герой');
  });
});

test('маршруты сайта и страница стола отдаются без изменений', async () => {
  await withServer(async ({ base }) => {
    const page = await fetch(`${base}/vtt/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('content-security-policy'), /ws: wss:/);
    assert.match(await page.text(), /vtt\.js/);
    const missing = await fetch(`${base}/vtt/api/rooms/ZZZZZZ`);
    assert.equal(missing.status, 404);
    const health = await (await fetch(`${base}/vtt/api/health`)).json();
    assert.equal(health.ok, true);
  });
});
