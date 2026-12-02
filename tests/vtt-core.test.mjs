// Общее ядро виртуального стола: кости, урон, перемещение, состояние, права и туман.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAction, applyDamageToToken, canPerform, checkOutcome, computeDamage, computeVision, createState, decodeBits,
  encodeBits, makeToken, movementCost, netDegrees, paintFog, parseDice, projectState, randomInt, repeatStage,
  resolveAttack, rollAttack, rollCheck, rollText, sanitizeToken, sortInitiative, tokenDistance, validateState,
} from '../shared/vtt-core.mjs';

const GM = { role: 'gm', clientId: 'gm-1', name: 'Мастер' };
const PLAYER = { role: 'player', clientId: 'pl-1', name: 'Аня' };
const OTHER = { role: 'player', clientId: 'pl-2', name: 'Боря' };
const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

function table() {
  let s = createState();
  const hero = makeToken({ name: 'Ада', kind: 'pc', owner: 'pl-1', x: 2, y: 2, hp: 10, hpMax: 12, speed: 10, evasion: 12, absorb: 2, armorCells: 3 });
  const foe = makeToken({ name: 'Налётчик', kind: 'npc', x: 6, y: 2, hp: 10, hpMax: 10, evasion: 10 });
  const ghost = makeToken({ name: 'Засада', kind: 'npc', x: 9, y: 9, hidden: true });
  for (const t of [hero, foe, ghost]) s = applyAction(s, { type: 'token:add', payload: { token: t } }, GM);
  return { s, hero, foe, ghost };
}

test('разбор костей и степени преимущества', () => {
  assert.deepEqual(parseDice('2к6+3'), { count: 2, sides: 6, bonus: 3 });
  assert.deepEqual(parseDice('d20'), { count: 1, sides: 20, bonus: 0 });
  assert.deepEqual(parseDice('1к8−1'), { count: 1, sides: 8, bonus: -1 });
  assert.deepEqual(parseDice('5'), { count: 0, sides: 0, bonus: 5 });
  assert.equal(parseDice('кто'), null);
  assert.deepEqual(netDegrees(3, 1), { adv: 2, dis: 0, net: 2 });
  assert.deepEqual(netDegrees(1, 4), { adv: 0, dis: 3, net: -3 });
  assert.deepEqual(netDegrees(9, 0), { adv: 5, dis: 0, net: 5 });
  assert.equal(randomInt(20, seq(0, 0.999)), 1);
  assert.equal(randomInt(20, seq(0.999, 0)), 20);
});

test('проверка: к20 + модификатор ± к6, критичность только на натуральной 20', () => {
  const adv = rollCheck({ mod: 2, adv: 2, rng: seq(0.5, 0, 0.999) }); // 11 + 2 + (1 + 6)
  assert.deepEqual([adv.d20, adv.d6s, adv.total], [11, [1, 6], 20]);
  const dis = rollCheck({ mod: 0, dis: 1, rng: seq(0.999, 0.5) }); // 20 − 4
  assert.deepEqual([dis.d20, dis.sign, dis.total], [20, -1, 16]);
  assert.equal(checkOutcome(13, 13), 'success');
  assert.equal(checkOutcome(12, 13), 'fail');
  assert.equal(checkOutcome(12, null), null);
  assert.equal(repeatStage(0), 'normal');
  assert.equal(repeatStage(1), 'dis');
  assert.equal(repeatStage(2), 'fail');
});

test('атака: пороги Уклонения, крит и провал', () => {
  assert.deepEqual(resolveAttack({ total: 9, nat: 9, evasion: 12 }), { outcome: 'miss', crit: false, fumble: false });
  assert.equal(resolveAttack({ total: 11, nat: 11, evasion: 12 }).outcome, 'half');
  assert.equal(resolveAttack({ total: 13, nat: 13, evasion: 12 }).outcome, 'half');
  assert.equal(resolveAttack({ total: 14, nat: 14, evasion: 12 }).outcome, 'full');
  assert.deepEqual(resolveAttack({ total: 30, nat: 20, evasion: 30 }), { outcome: 'full', crit: true, fumble: false });
  assert.deepEqual(resolveAttack({ total: 1, nat: 1, evasion: 5 }), { outcome: 'miss', crit: false, fumble: true });
});

test('урон: половина вверх, укрытие, поглощение и ячейка брони', () => {
  const spec = parseDice('2к6+1');
  const plain = computeDamage({ spec, rng: seq(0.5, 0.5) }); // 4 + 4 + 1
  assert.deepEqual([plain.base, plain.afterHit, plain.final, plain.absorbed, plain.cellMarked], [9, 9, 9, 0, false]);
  const half = computeDamage({ spec, outcome: 'half', rng: seq(0.5, 0.5) });
  assert.equal(half.final, 5);
  const armored = makeToken({ hp: 10, absorb: 2, armorCells: 3, cover: 'half' });
  const hit = computeDamage({ spec, target: armored, ranged: true, rng: seq(0.5, 0.5) });
  assert.deepEqual([hit.cover, hit.afterCover, hit.absorbed, hit.final, hit.cellMarked], ['half', 5, 2, 3, true]);
  const crit = computeDamage({ spec, crit: true, rng: seq(0, 0) });
  assert.equal(crit.base, 13);
  const full = makeToken({ hp: 4, cover: 'full' });
  const passes = computeDamage({ spec, target: full, ranged: true, rng: seq(0.999, 0.999) }); // 13 > 4 ФЗ: урон проходит
  assert.deepEqual([passes.final, passes.ignored], [13, false]);
  const blocked = computeDamage({ spec: parseDice('1к6'), target: full, ranged: true, rng: seq(0.5) });
  assert.deepEqual([blocked.final, blocked.ignored], [0, true]);
});

test('бросок атаки собирает урон и текст', () => {
  const attacker = makeToken({ name: 'Ада', kind: 'pc' });
  const target = makeToken({ name: 'Налётчик', evasion: 10 });
  const weapon = { id: 'w1', name: 'Рапира', damage: '1к8', ranged: false, range: 1, ammo: 0, ammoMax: 0, skill: 'Фехтование', notes: '' };
  const roll = rollAttack({ attacker, target, weapon, mod: 4, modLabel: 'Фехтование', rng: seq(0.999, 0.999) }); // к20 = 20
  assert.equal(roll.crit, true);
  assert.equal(roll.outcome, 'full');
  assert.equal(roll.damage.base, 8);
  assert.equal(roll.damage.final, 8);
  assert.match(rollText(roll), /Атака · Рапира → Налётчик/);
  assert.match(rollText(roll), /критическое попадание/);
  const applied = applyDamageToToken(target, roll.damage, { crit: true });
  assert.deepEqual([applied.hp, applied.inspiration], [2, 1]);
});

test('перемещение: диагональ стоит 1 м, но не больше трёх за ход', () => {
  assert.deepEqual(movementCost(3, 0), { steps: 3, cost: 3, diagonals: 0, blockedDiagonals: 0 });
  assert.deepEqual(movementCost(2, 2), { steps: 2, cost: 2, diagonals: 2, blockedDiagonals: 0 });
  assert.deepEqual(movementCost(4, 4, 3), { steps: 4, cost: 5, diagonals: 3, blockedDiagonals: 1 });
  assert.equal(movementCost(5, 5, 0).cost, 10);
  assert.equal(tokenDistance(makeToken({ x: 0, y: 0 }), makeToken({ x: 3, y: 4 })), 3);
  assert.equal(tokenDistance(makeToken({ x: 0, y: 0, size: 2 }), makeToken({ x: 2, y: 0 })), 0);
});

test('состояние: добавление, перемещение, инициатива и ход', () => {
  let { s, hero, foe } = table();
  assert.equal(Object.keys(s.tokens).length, 3);
  const moved = applyAction(s, { type: 'token:move', payload: { id: hero.id, x: 3, y: 4 } }, GM);
  assert.deepEqual([moved.tokens[hero.id].x, moved.tokens[hero.id].y], [3, 4]);
  // Вне боя перемещение не тратит действия.
  assert.equal(moved.turnState.actions, 3);
  s = applyAction(s, { type: 'init:roll', payload: { entries: [
    { tokenId: hero.id, value: 15, d20: 12, reaction: 3 },
    { tokenId: foe.id, value: 15, d20: 14, reaction: 1 },
  ] } }, GM);
  assert.deepEqual(s.init.entries.map((e) => e.tokenId), [hero.id, foe.id], 'при равном результате выше Реакция');
  assert.equal(s.init.active, null, 'бой не начинается сам');
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  assert.equal(s.init.round, 1);
  assert.equal(s.init.active, hero.id);
  assert.deepEqual(s.turnState, { actions: 3, reaction: true, diagonals: 0, moved: 0, repeats: {} });
  s = applyAction(s, { type: 'token:move', payload: { id: hero.id, x: 4, y: 4 } }, GM); // 2 диагонали
  assert.deepEqual([s.turnState.moved, s.turnState.diagonals, s.turnState.actions], [2, 2, 2]);
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  assert.deepEqual([s.init.round, s.init.active, s.turnState.moved], [1, foe.id, 0]);
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  assert.deepEqual([s.init.round, s.init.active], [2, hero.id]);
  s = applyAction(s, { type: 'init:remove', payload: { tokenId: hero.id } }, GM);
  assert.deepEqual([s.init.active, s.init.turn, s.init.entries.length], [foe.id, 0, 1]);
});

test('строгий режим: ход дальше скорости и без действий запрещён', () => {
  let { s, hero } = table();
  s = applyAction(s, { type: 'map:update', payload: { patch: { rules: { enforceSpeed: true } } } }, GM);
  s = applyAction(s, { type: 'init:roll', payload: { entries: [{ tokenId: hero.id, value: 20, d20: 20, reaction: 0 }] } }, GM);
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  const far = applyAction(s, { type: 'token:move', payload: { id: hero.id, x: 20, y: 2 } }, GM);
  assert.equal(far, s, 'перемещение на 18 м при скорости 10 отклонено');
  const ok = applyAction(s, { type: 'token:move', payload: { id: hero.id, x: 12, y: 2 } }, GM);
  assert.equal(ok.tokens[hero.id].x, 12);
  assert.equal(ok.turnState.actions, 2);
  let spent = ok;
  for (const x of [2, 12, 2]) spent = applyAction(spent, { type: 'token:move', payload: { id: hero.id, x } }, GM);
  assert.equal(spent.turnState.actions, 0);
  assert.equal(applyAction(spent, { type: 'token:move', payload: { id: hero.id, x: 3 } }, GM), spent);
  // Снятие учёта перемещения возвращает свободное движение.
  const free = applyAction(spent, { type: 'map:update', payload: { patch: { rules: { trackMovement: false } } } }, GM);
  assert.equal(applyAction(free, { type: 'token:move', payload: { id: hero.id, x: 4 } }, GM).tokens[hero.id].x, 4);
});

test('повтор однотипного действия: помеха, затем автоматический провал', () => {
  let { s, hero } = table();
  s = applyAction(s, { type: 'init:roll', payload: { entries: [{ tokenId: hero.id, value: 20, d20: 20, reaction: 0 }] } }, GM);
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  const check = (total, dc = 13) => ({
    kind: 'roll', visibility: 'all',
    roll: { type: 'check', label: 'Фехтование', actorId: hero.id, actorName: hero.name, repeatKind: 'check:Фехтование', d20: total, total, dc, success: total >= dc ? 'success' : 'fail' },
  });
  s = applyAction(s, { type: 'chat:add', payload: { message: check(9) } }, PLAYER);
  assert.equal(s.turnState.repeats['check:Фехтование'], 1);
  s = applyAction(s, { type: 'chat:add', payload: { message: check(10) } }, PLAYER);
  assert.equal(s.turnState.repeats['check:Фехтование'], 2);
  s = applyAction(s, { type: 'chat:add', payload: { message: check(15) } }, PLAYER);
  assert.equal(s.turnState.repeats['check:Фехтование'], undefined, 'успех сбрасывает счётчик');
  // Без сложности результат отмечается вручную.
  const blind = { kind: 'roll', visibility: 'all', roll: { type: 'check', label: 'Скрытность', actorId: hero.id, repeatKind: 'check:Скрытность', d20: 7, total: 7, dc: null, success: null } };
  s = applyAction(s, { type: 'chat:add', payload: { message: blind } }, PLAYER);
  assert.equal(s.turnState.repeats['check:Скрытность'], undefined);
  s = applyAction(s, { type: 'chat:update', payload: { id: s.chat.at(-1).id, patch: { outcome: 'fail' } } }, PLAYER);
  assert.equal(s.turnState.repeats['check:Скрытность'], 1);
  // В чужой ход повторы не считаются.
  const foe = Object.values(s.tokens).find((t) => t.kind === 'npc' && !t.hidden);
  s = applyAction(s, { type: 'init:next', payload: {} }, GM);
  s = applyAction(s, { type: 'chat:add', payload: { message: { ...check(2), roll: { ...check(2).roll, actorId: foe.id, repeatKind: 'check:Ближний бой' } } } }, GM);
  assert.equal(s.turnState.repeats['check:Ближний бой'], undefined);
});

test('права: игрок двигает только свои токены и правит ограниченный набор полей', () => {
  const { s, hero, foe } = table();
  assert.equal(canPerform(s, { type: 'token:move', payload: { id: hero.id } }, PLAYER), true);
  assert.equal(canPerform(s, { type: 'token:move', payload: { id: foe.id } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'token:move', payload: { id: hero.id } }, OTHER), false);
  assert.equal(canPerform(s, { type: 'token:add', payload: { token: makeToken({ kind: 'npc' }) } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'map:update', payload: { patch: { cols: 40 } } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'init:next', payload: {} }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: hero.id, patch: { hp: 3 } } }, PLAYER), true);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: hero.id, patch: { evasion: 30 } } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: hero.id, patch: { owner: 'pl-2' } } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: foe.id, patch: { hp: 3 } } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'token:claim', payload: { id: foe.id } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'draw:add', payload: { drawing: { kind: 'path', layer: 'gm', pts: [[0, 0]] } } }, PLAYER), false);
  assert.equal(canPerform(s, { type: 'notes:update', payload: { gm: 'тайна' } }, PLAYER), false);
  const claimed = applyAction(s, { type: 'token:claim', payload: { id: hero.id } }, OTHER);
  assert.equal(claimed.tokens[hero.id].owner, 'pl-1', 'занятый токен не забрать');
});

test('Мастер меняет владельца, тип и видимость токена', () => {
  let { s, hero, foe } = table();
  s = applyAction(s, { type: 'token:update', payload: { id: hero.id, patch: { owner: 'pl-2', hidden: true, kind: 'npc' } } }, GM);
  assert.deepEqual([s.tokens[hero.id].owner, s.tokens[hero.id].hidden, s.tokens[hero.id].kind], ['pl-2', true, 'npc']);
  s = applyAction(s, { type: 'token:update', payload: { id: hero.id, patch: { owner: null, hidden: false, kind: 'pc' } } }, GM);
  assert.deepEqual([s.tokens[hero.id].owner, s.tokens[hero.id].hidden, s.tokens[hero.id].kind], [null, false, 'pc']);
  const attempt = applyAction(s, { type: 'token:update', payload: { id: foe.id, patch: { name: 'Свой', owner: 'pl-1', hidden: false, kind: 'pc' } } }, PLAYER);
  assert.equal(attempt, s, 'игрок не может ни переименовать чужой токен, ни присвоить его');
});

test('игрок применяет урон своего броска к цели и не может применить чужой', () => {
  let { s, hero, foe } = table();
  const attack = (author) => ({
    kind: 'roll', visibility: 'all',
    roll: { type: 'attack', actorId: hero.id, targetId: foe.id, targetName: foe.name, weaponName: 'Рапира', d20: 16, total: 18, evasion: 10, outcome: 'full', crit: false, fumble: false,
      damage: { dice: '1к8', rolls: [6], bonus: 0, base: 6, afterHit: 6, cover: 'none', afterCover: 6, absorbed: 0, cellMarked: false, final: 6, ignored: false } },
    ...author,
  });
  s = applyAction(s, { type: 'chat:add', payload: { message: attack({}) } }, PLAYER);
  const own = s.chat.at(-1);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: foe.id, patch: { hp: 4 } } }, PLAYER), true);
  assert.equal(canPerform(s, { type: 'token:update', payload: { id: foe.id, patch: { hp: 4 } } }, OTHER), false);
  assert.equal(canPerform(s, { type: 'chat:update', payload: { id: own.id, patch: { applied: null } } }, PLAYER), true);
  const result = applyDamageToToken(foe, own.roll.damage);
  s = applyAction(s, { type: 'token:update', payload: { id: foe.id, patch: { hp: result.hp, armorUsed: result.armorUsed, inspiration: result.inspiration } } }, PLAYER);
  s = applyAction(s, { type: 'chat:update', payload: { id: own.id, patch: { applied: result } } }, PLAYER);
  assert.equal(s.tokens[foe.id].hp, 4);
  assert.equal(s.chat.at(-1).applied.text, '−6 ФЗ');
  // Мастер может применить тот же урон повторно.
  s = applyAction(s, { type: 'chat:update', payload: { id: own.id, patch: { applied: null } } }, GM);
  assert.equal(s.chat.at(-1).applied, null);
  // Игрок не может выдать токену лишние поля.
  const cheat = applyAction(s, { type: 'token:update', payload: { id: foe.id, patch: { hp: 1, hidden: true, owner: 'pl-1' } } }, PLAYER);
  assert.equal(cheat, s);
});

test('проекция: игрок не видит скрытое, заметки Мастера и чужие сообщения', () => {
  let { s, hero, ghost } = table();
  s = applyAction(s, { type: 'notes:update', payload: { shared: 'общее', gm: 'тайна' } }, GM);
  s = applyAction(s, { type: 'chat:add', payload: { message: { kind: 'text', visibility: 'gm', text: 'Мастеру' } } }, GM);
  s = applyAction(s, { type: 'chat:add', payload: { message: { kind: 'text', visibility: 'whisper', to: 'pl-2', text: 'Боре' } } }, GM);
  s = applyAction(s, { type: 'chat:add', payload: { message: { kind: 'text', visibility: 'all', text: 'Всем' } } }, PLAYER);
  s = applyAction(s, { type: 'handout:add', payload: { handout: { id: 'h1', title: 'Карта', kind: 'text', text: 'секрет', visible: false } } }, GM);
  s = applyAction(s, { type: 'fog:wall:add', payload: { wall: { id: 'w1', x1: 0, y1: 0, x2: 5, y2: 0 } } }, GM);
  const view = projectState(s, PLAYER);
  assert.equal(view.tokens[ghost.id].stub, true);
  assert.equal(view.tokens[ghost.id].name, 'Скрытый участник');
  assert.equal(view.tokens[hero.id].hidden, false);
  assert.equal(view.notes.gm, '');
  assert.equal(view.notes.shared, 'общее');
  assert.deepEqual(view.chat.map((m) => m.text), ['Всем']);
  assert.equal(view.handouts.length, 0);
  assert.equal(view.fog.walls.length, 0);
  assert.equal(view.fog.manual, '');
  assert.equal(projectState(s, GM), s);
  const other = projectState(s, OTHER);
  assert.deepEqual(other.chat.map((m) => m.text), ['Боре', 'Всем']);
});

test('туман: ручная маска, обзор героев и стены', () => {
  const bits = new Uint8Array(20 * 10);
  paintFog(bits, 20, 10, { shape: 'rect', x: 2, y: 2, w: 3, h: 2 }, true);
  assert.equal(bits[2 * 20 + 2], 1);
  assert.equal(bits[3 * 20 + 4], 1);
  assert.equal(bits[5 * 20 + 6], 0);
  paintFog(bits, 20, 10, { shape: 'circle', x: 10.5, y: 5.5, r: 1.5 }, true);
  assert.equal(bits[5 * 20 + 10], 1);
  assert.equal(bits[5 * 20 + 12], 0);
  paintFog(bits, 20, 10, { shape: 'rect', x: 2, y: 2, w: 3, h: 2 }, false);
  assert.equal(bits[2 * 20 + 2], 0);
  assert.deepEqual([...decodeBits(encodeBits(bits), 200)], [...bits]);

  let { s, hero } = table();
  s = applyAction(s, { type: 'fog:update', payload: { patch: { enabled: true, vision: true, sticky: false, radius: 3, applyRadius: true } } }, GM);
  assert.equal(s.tokens[hero.id].vision, 3);
  let seen = decodeBits(s.fog.bits, s.map.cols * s.map.rows);
  assert.equal(seen[2 * s.map.cols + 2], 1, 'клетка героя видна');
  assert.equal(seen[2 * s.map.cols + 6], 0, 'дальние клетки скрыты');
  // Стена между героем и клеткой закрывает обзор.
  s = applyAction(s, { type: 'fog:wall:add', payload: { wall: { id: 'w1', x1: 4, y1: 0, x2: 4, y2: 10 } } }, GM);
  seen = decodeBits(s.fog.bits, s.map.cols * s.map.rows);
  assert.equal(seen[2 * s.map.cols + 5], 0);
  const vision = computeVision(s);
  assert.equal(vision[2 * s.map.cols + 5], 0);
  // Запоминание: открытое остаётся видимым после ухода героя.
  s = applyAction(s, { type: 'fog:update', payload: { patch: { sticky: true } } }, GM);
  s = applyAction(s, { type: 'token:move', payload: { id: hero.id, x: 20, y: 15 } }, GM);
  seen = decodeBits(s.fog.bits, s.map.cols * s.map.rows);
  assert.equal(seen[2 * s.map.cols + 2], 1);
  s = applyAction(s, { type: 'fog:all', payload: { reveal: false } }, GM);
  seen = decodeBits(s.fog.bits, s.map.cols * s.map.rows);
  assert.equal(seen[2 * s.map.cols + 2], 0, 'скрытие всего стирает и запомненное');
  assert.equal(seen[15 * s.map.cols + 20], 1, 'клетка героя остаётся видимой');
  // С выключенным туманом поле полностью открыто.
  s = applyAction(s, { type: 'fog:update', payload: { patch: { enabled: false } } }, GM);
  s = applyAction(s, { type: 'fog:all', payload: { reveal: true } }, GM);
  assert.ok(decodeBits(s.fog.bits, s.map.cols * s.map.rows).every((b) => b === 1));
});

test('состояние переживает проверку и очистку', () => {
  let { s, hero } = table();
  s = applyAction(s, { type: 'room:rename', payload: { name: '  Стычка у тракта  ' } }, GM);
  s = applyAction(s, { type: 'token:update', payload: { id: hero.id, patch: { name: 'Ада Лавлейс', hp: 999, conditions: ['Испуг', 'Испуг', 'Своё'] } } }, GM);
  assert.equal(s.meta.name, 'Стычка у тракта');
  assert.equal(s.tokens[hero.id].hp, 12, 'здоровье ограничено максимумом');
  assert.deepEqual(s.tokens[hero.id].conditions, ['Испуг', 'Испуг', 'Своё']);
  const copy = validateState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(copy.tokens, s.tokens);
  assert.deepEqual(copy.init, s.init);
  assert.equal(copy.meta.name, s.meta.name);
  assert.throws(() => validateState({ version: 99 }), /версия/);
  assert.throws(() => validateState(null), /файл стола/);
  const dirty = sanitizeToken({ name: '  ', kind: 'pc', color: 'red', x: '5', hpMax: -3, skills: { '': 1, 'Стрельба': '4' }, weapons: [{ name: 'Лук', damage: 7, range: 40 }] });
  assert.equal(dirty.name, 'Токен');
  assert.equal(dirty.color, '#7a5c8f');
  assert.equal(dirty.x, 5);
  assert.equal(dirty.hpMax, 1);
  assert.deepEqual(dirty.skills, { 'Стрельба': 4 });
  assert.deepEqual([dirty.weapons[0].damage, dirty.weapons[0].ranged, dirty.weapons[0].range], ['1к6', true, 40]);
  assert.deepEqual(sortInitiative([{ value: 10, reaction: 1, d20: 5, tokenId: 'b' }, { value: 10, reaction: 3, d20: 5, tokenId: 'a' }]).map((e) => e.tokenId), ['a', 'b']);
});

test('игрок делится листом: Мастер и владелец видят его, другие игроки — нет', () => {
  const snapshot = { fields: ['Ада', 'тайна героя', ...Array(192).fill('')], pips: [true, false], checks: [true], omen: 'Вера', vocation: 'Боец' };
  const token = makeToken({ id: 'shared-hero', name: 'Ада', kind: 'pc', owner: 'pl-2', hidden: true, sheet: { source: 'play', characterId: 'a', updatedAt: 'today', snapshot } });
  const action = { type: 'token:join', payload: { token } };
  let s = createState();
  assert.equal(canPerform(s, action, PLAYER), true);
  s = applyAction(s, action, PLAYER);
  assert.equal(s.tokens['shared-hero'].owner, PLAYER.clientId);
  assert.equal(s.tokens['shared-hero'].hidden, false);
  assert.equal(projectState(s, GM).tokens['shared-hero'].sheet.snapshot.fields[1], 'тайна героя');
  assert.equal(projectState(s, PLAYER).tokens['shared-hero'].sheet.snapshot.fields[1], 'тайна героя');
  assert.equal(projectState(s, OTHER).tokens['shared-hero'].sheet.snapshot, null);
  const updated = { type: 'token:sync-sheet', payload: { id: 'shared-hero', patch: { hpMax: 15, sheet: { source: 'play', characterId: 'a', updatedAt: 'next', snapshot } } } };
  assert.equal(canPerform(s, updated, PLAYER), true);
  assert.equal(canPerform(s, updated, OTHER), false);
  assert.equal(canPerform(s, { ...updated, payload: { ...updated.payload, patch: { owner: OTHER.clientId } } }, PLAYER), false);
  s = applyAction(s, updated, PLAYER);
  assert.equal(s.tokens['shared-hero'].hpMax, 15);
});

test('публикация листа ограничена размером и не позволяет игроку добавить НПС', () => {
  const oversized = { fields: ['x'.repeat(12001)], pips: [], checks: [] };
  assert.equal(makeToken({ sheet: { source: 'play', snapshot: oversized } }).sheet.snapshot, null);
  const s = createState();
  const npc = { type: 'token:join', payload: { token: { kind: 'npc', sheet: { snapshot: { fields: ['A'] } } } } };
  assert.equal(canPerform(s, npc, PLAYER), false);
});
