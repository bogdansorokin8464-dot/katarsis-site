// Протокол облачных комнат проверяется без аккаунта Cloudflare; реальный workerd — отдельный smoke test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VttRoom, routeVtt } from '../src/vtt-cloud.mjs';

function namespace() {
  const disks = new Map();
  const instances = new Map();
  function make(id) {
    const disk = disks.get(id) || new Map(); disks.set(id, disk);
    const storage = {
      async get(k) { return structuredClone(disk.get(k)); },
      async put(k, v) { disk.set(k, structuredClone(v)); },
      async transaction(fn) { const tmp = new Map(disk); await fn({ put: async (k, v) => tmp.set(k, structuredClone(v)) }); disk.clear(); for (const [k, v] of tmp) disk.set(k, v); },
    };
    const ctx = { storage, getWebSockets: () => [], blockConcurrencyWhile(fn) { this.ready = fn(); } };
    const object = new VttRoom(ctx, {});
    return { async fetch(input, init) { await ctx.ready; return object.fetch(input instanceof Request ? input : new Request(input, init)); } };
  }
  return { idFromName: (id) => id, get(id) { if (!instances.has(id)) instances.set(id, make(id)); return instances.get(id); }, restart() { instances.clear(); }, disks };
}
const request = (path, opts) => new Request('https://katarsis.test' + path, opts);
const post = (data) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const secret = 'player-secret-012345678901234567890';
const other = 'other-secret--012345678901234567890';
const gm = 'gm-secret-----012345678901234567890';
async function setup() {
  const rooms = namespace(); const env = { VTT_ROOMS: rooms };
  const response = await routeVtt(request('/vtt/api/rooms', post({ name: 'Партия' })), env);
  assert.equal(response.status, 201);
  return { env, rooms, room: await response.json() };
}
function pollUrl(room, id, role = 'player', key = '') {
  return `/vtt/api/rooms/${room.id}/poll?` + new URLSearchParams({ client: id, role, key, name: 'Игрок', since: '0' });
}

test('облачная комната сохраняется, права и снимок листа соблюдаются', async () => {
  const { env, rooms, room } = await setup();
  assert.match(room.id, /^[A-Z0-9]{12}$/);
  const path = `/vtt/api/rooms/${room.id}`;
  const snapshot = { fields: ['Героиня', 'секретная история'], pips: [], checks: [], omen: '', vocation: '' };
  const add = { client: secret, role: 'player', name: 'Аня', id: 'share', action: { type: 'token:join', payload: { token: { id: 'hero', name: 'Ада', kind: 'pc', sheet: { source: 'play', characterId: 'abc', snapshot } } } } };
  assert.equal((await routeVtt(request(path + '/action', post(add)), env)).status, 200);
  const first = await (await routeVtt(request(pollUrl(room, secret)), env)).json();
  assert.notEqual(first.clientId, secret);
  assert.equal(first.state.tokens.hero.owner, first.clientId);
  assert.equal(first.state.tokens.hero.sheet.snapshot.fields[1], 'секретная история');
  const otherView = await (await routeVtt(request(pollUrl(room, other)), env)).json();
  assert.equal(otherView.state.tokens.hero.sheet.snapshot, null);
  const gmView = await (await routeVtt(request(pollUrl(room, gm, 'gm', room.gmKey)), env)).json();
  assert.equal(gmView.state.tokens.hero.sheet.snapshot.fields[1], 'секретная история');
  const impersonate = { ...add, client: first.clientId, id: 'evil', action: { type: 'token:update', payload: { id: 'hero', patch: { hp: 1 } } } };
  assert.equal((await routeVtt(request(path + '/action', post(impersonate)), env)).status, 403);
  assert.equal((await routeVtt(request(pollUrl(room, gm, 'gm', 'wrong')), env)).status, 403);
  rooms.restart();
  const restored = await (await routeVtt(request(pollUrl(room, gm, 'gm', room.gmKey)), env)).json();
  assert.equal(restored.state.tokens.hero.sheet.snapshot.fields[1], 'секретная история');
});

test('облачная загрузка хранит картинку частями и переживает перезапуск', async () => {
  const { env, rooms, room } = await setup();
  const path = `/vtt/api/rooms/${room.id}`;
  const data = new Uint8Array(700000).fill(42);
  const response = await routeVtt(request(path + '/files', { method: 'POST', headers: { 'Content-Type': 'image/png', 'X-VTT-Client': secret, 'X-VTT-Role': 'player' }, body: data }), env);
  assert.equal(response.status, 201);
  const file = await response.json();
  rooms.restart();
  const download = await routeVtt(request(file.url), env);
  assert.equal(download.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), data);
  assert.equal((await routeVtt(request(path + '/files', { method: 'POST', headers: { 'Content-Type': 'text/html', 'X-VTT-Client': secret }, body: 'bad' }), env)).status, 415);
  assert.equal((await routeVtt(request(path + '/files', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: data }), env)).status, 403);
});

test('если облачная привязка не настроена, клиент получает понятную ошибку', async () => {
  const res = await routeVtt(request('/vtt/api/rooms', post({})), {});
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /не настроен/);
});
