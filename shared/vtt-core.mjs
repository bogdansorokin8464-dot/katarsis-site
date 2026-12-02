// Катарсис · виртуальный стол: общие правила и модель состояния.
// Один и тот же модуль выполняется на сервере (Node) и в браузере (в составе web/vtt.js).
// Все функции чистые: состояние не меняется, редуктор возвращает новую копию.

export const VERSION = 1;

export const STATS = ['Сила', 'Ловкость', 'Харизма', 'Интеллект', 'Мудрость', 'Удача', 'Проклятие', 'Магия'];

export const SKILLS = [
  'Ловкость рук', 'Стрельба', 'Фехтование', 'Реакция', 'Скрытность',
  'Атлетика', 'Запугивание', 'Стойкость', 'Сопротивление ядам', 'Ближний бой',
  'Внимательность', 'Выживание', 'Воля', 'Медицина', 'Знание улиц',
  'История', 'Физиология', 'Мышление', 'Этикет', 'Религия',
  'Торг', 'Манипуляция', 'Артистизм', 'Авторитет', 'Смирение',
  'Магия удачи', 'Чистая удача', 'Оккультизм', 'Магия проклятия', 'Аркана', 'Чистая магия',
];

export const CONDITIONS = [
  'Испуг', 'Опутан', 'Оглушён', 'Оцепенелый', 'Ослеплён', 'Отравлен',
  'Скрыт', 'Сбит с ног', 'Без сознания', 'При смерти', 'Сломлен',
];

export const COVER = ['none', 'half', 'full'];
export const OBSCURED = ['none', 'light', 'heavy'];

/** Таблица доспехов из листа персонажа: поглощение, ячейки, Уклонение, штраф скорости. */
export const ARMOR = {
  'стеганый кафтан': { absorb: 1, slots: 3, evasion: 1, speed: 0 },
  'войлочный панцирь': { absorb: 1, slots: 3, evasion: 0, speed: 5 },
  'шинный доспех': { absorb: 2, slots: 4, evasion: 0, speed: 5 },
  'кольчужная рубаха': { absorb: 2, slots: 4, evasion: 0, speed: 0 },
  'кольчуга': { absorb: 2, slots: 4, evasion: 0, speed: 0 },
  'бригантина': { absorb: 2, slots: 4, evasion: -1, speed: 5 },
  'анатомическая кираса': { absorb: 2, slots: 4, evasion: 0, speed: 0 },
  'полный латный доспех': { absorb: 3, slots: 5, evasion: -2, speed: 10, heavy: true },
  'сочлененный латный доспех': { absorb: 3, slots: 5, evasion: -1, speed: 5, heavy: true },
  'осадный доспех сапера': { absorb: 4, slots: 6, evasion: -2, speed: 15, heavy: true },
  'кожаная кираса': { absorb: 1, slots: 3, evasion: 1, speed: 0 },
  'тяжелая кираса': { absorb: 2, slots: 4, evasion: -1, speed: 5 },
  'деревянный щит': { absorb: 0, slots: 1, evasion: 1, speed: 0 },
  'большой щит': { absorb: 0, slots: 2, evasion: 1, speed: 0 },
  'дубовая дверца': { absorb: 0, slots: 2, evasion: 1, speed: 0 },
  'плетеный баклер': { absorb: 0, slots: 1, evasion: 1, speed: 0 },
  'павеза с опорой': { absorb: 0, slots: 2, evasion: 1, speed: 0 },
  'стальной кулачный щит': { absorb: 0, slots: 1, evasion: 1, speed: 0 },
  'каска': { absorb: 0, slots: 1, evasion: 0, speed: 0 },
  'клепаный железный колпак': { absorb: 0, slots: 1, evasion: 0, speed: 0 },
  'закрытый бацинет': { absorb: 0, slots: 1, evasion: 1, speed: 0 },
};

/** Шаблоны НПС из учебной стычки сайта: только те числа, что уже заданы на сайте. */
export const NPC_PRESETS = [
  { id: 'reigshal-attacker', name: 'Атакующий', role: 'Тяжёлый стрелок', faction: 'Рейгшаль', hpMax: 13, mhMax: 11, evasion: 12, speed: 10, image: '/assets/0f02d1ddb9c47cfeb1254414.png', mhFloor: 1 },
  { id: 'reigshal-assault', name: 'Штурмовик', role: 'Штурмовой боец', faction: 'Рейгшаль', hpMax: 11, mhMax: 11, evasion: 12, speed: 10, image: '/assets/27d57a56b66bfb2bceca2c8a.png', mhFloor: 1 },
  { id: 'reigshal-soulreaper', name: 'Душегуб', role: 'Поддержка и картечь', faction: 'Рейгшаль', hpMax: 12, mhMax: 12, evasion: 11, speed: 10, image: '/assets/dd76c18b0e95492e44b2ebf6.png', mhFloor: 1 },
  { id: 'reigshal-spearman', name: 'Копейщик', role: 'Манёвренная пехота', faction: 'Рейгшаль', hpMax: 11, mhMax: 11, evasion: 11, speed: 20, image: '/assets/1a8596645232e8fae3b390ae.png', mhFloor: 1 },
  { id: 'south-gunner', name: 'Стрелок', role: 'Дальний бой', faction: 'Южные земли', hpMax: 10, mhMax: 11, evasion: 10, speed: 10, image: '/assets/ef3a968b3f2dfcdb3634fc92.png', mhFloor: 0 },
  { id: 'south-raider', name: 'Налётчик', role: 'Ближний бой', faction: 'Южные земли', hpMax: 12, mhMax: 10, evasion: 10, speed: 10, image: '/assets/2f45d6a9413a30a1def3f209.png', mhFloor: 0 },
  { id: 'south-arsonist', name: 'Поджигатель', role: 'Огонь и давление', faction: 'Южные земли', hpMax: 11, mhMax: 10, evasion: 9, speed: 10, image: '/assets/9bedef746bd7e835f1718161.png', mhFloor: 0 },
  { id: 'south-poisoner', name: 'Отравитель', role: 'Яд и ближний бой', faction: 'Южные земли', hpMax: 10, mhMax: 11, evasion: 10, speed: 10, image: '/assets/15c6261e6fd61c7510086fa2.png', mhFloor: 0 },
];

export const LIMITS = {
  tokens: 300,
  drawings: 400,
  drawingPoints: 2000,
  chat: 300,
  walls: 500,
  handouts: 100,
  weapons: 12,
  skills: 60,
  conditions: 20,
  maxDegrees: 5,
  maxDiagonals: 3,
  actionsPerTurn: 3,
  inspirationMax: 8,
  imageLength: 3 * 1024 * 1024,
};

/* ───────────────────────────── helpers ───────────────────────────── */

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, min, max, def = 0) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const int = (v, min, max, def = 0) => Math.round(num(v, min, max, def));
const bool = (v, def = false) => (typeof v === 'boolean' ? v : def);
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const color = (v, def) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : def);

/** Равномерное целое 1..max. Без rng используется криптостойкий генератор. */
export function randomInt(max, rng) {
  if (typeof rng === 'function') return Math.floor(rng() * max) + 1;
  const a = new Uint32Array(1);
  const limit = Math.floor(4294967296 / max) * max;
  do { globalThis.crypto.getRandomValues(a); } while (a[0] >= limit);
  return (a[0] % max) + 1;
}

/* ───────────────────────────── dice ───────────────────────────── */

/**
 * Разбор кости вида «1к8», «2к6+3», «d20», «5».
 * @returns {{count:number, sides:number, bonus:number}|null}
 */
export function parseDice(text) {
  const raw = String(text ?? '').trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return { count: 0, sides: 0, bonus: int(raw, 0, 1000) };
  const m = raw.match(/^(\d+)?[кдd](\d+)([+-]\d+)?$/i);
  if (!m) return null;
  const sides = int(m[2], 2, 100);
  return { count: m[1] ? int(m[1], 1, 20) : 1, sides, bonus: m[3] ? int(m[3], -100, 100) : 0 };
}

export function rollDice(spec, rng, crit = false) {
  if (!spec) return { rolls: [], bonus: 0, total: 0 };
  const rolls = [];
  for (let i = 0; i < spec.count; i++) rolls.push(crit ? spec.sides : randomInt(spec.sides, rng));
  return { rolls, bonus: spec.bonus, total: rolls.reduce((s, v) => s + v, 0) + spec.bonus };
}

/** Степени преимущества и помехи гасятся один к одному; максимум пять с каждой стороны. */
export function netDegrees(adv, dis) {
  const a = int(adv, 0, LIMITS.maxDegrees);
  const d = int(dis, 0, LIMITS.maxDegrees);
  const net = a - d;
  return { adv: Math.max(0, net), dis: Math.max(0, -net), net };
}

/** к20 + модификатор ± Nк6. Критичность определяет только натуральное значение к20. */
export function rollCheck({ mod = 0, adv = 0, dis = 0, rng } = {}) {
  const deg = netDegrees(adv, dis);
  const d20 = randomInt(20, rng);
  const count = Math.abs(deg.net);
  const d6s = [];
  for (let i = 0; i < count; i++) d6s.push(randomInt(6, rng));
  const sign = deg.net >= 0 ? 1 : -1;
  const d6Total = d6s.reduce((s, v) => s + v, 0) * (count ? sign : 0);
  return { d20, d6s, sign, mod: int(mod, -50, 50), adv: deg.adv, dis: deg.dis, total: d20 + int(mod, -50, 50) + d6Total };
}

export function checkOutcome(total, dc) {
  if (dc === null || dc === undefined || dc === '') return null;
  return total >= Number(dc) ? 'success' : 'fail';
}

/** Пороги Уклонения: −2 и ниже — промах, от −1 до +1 — половина, +2 и выше — полный урон. */
export function resolveAttack({ total, nat, evasion }) {
  const ev = int(evasion, 0, 60, 10);
  if (nat === 20) return { outcome: 'full', crit: true, fumble: false };
  if (nat === 1) return { outcome: 'miss', crit: false, fumble: true };
  if (total <= ev - 2) return { outcome: 'miss', crit: false, fumble: false };
  if (total >= ev + 2) return { outcome: 'full', crit: false, fumble: false };
  return { outcome: 'half', crit: false, fumble: false };
}

/**
 * Урон: половина округляется вверх, затем укрытие, затем поглощение и одна ячейка брони.
 * Полное укрытие игнорирует урон, если он не выше текущего ФЗ цели.
 */
export function computeDamage({ spec, crit = false, outcome = 'full', target = null, ranged = false, rng } = {}) {
  const rolled = rollDice(spec, rng, crit);
  const base = rolled.total;
  const afterHit = outcome === 'half' ? Math.ceil(base / 2) : base;
  let afterCover = afterHit;
  let cover = 'none';
  if (target && ranged) {
    cover = oneOf(target.cover, COVER, 'none');
    if (cover === 'half') afterCover = Math.ceil(afterHit / 2);
  }
  let absorbed = 0;
  let cellMarked = false;
  if (target && target.absorb > 0 && target.armorUsed < target.armorCells) {
    absorbed = Math.min(target.absorb, afterCover);
    cellMarked = true;
  }
  let final = Math.max(0, afterCover - absorbed);
  let ignored = false;
  if (target && ranged && cover === 'full' && final <= target.hp) {
    final = 0;
    ignored = true;
  }
  return { dice: spec ? diceText(spec) : '', rolls: rolled.rolls, bonus: rolled.bonus, base, afterHit, cover, afterCover, absorbed, cellMarked, final, ignored };
}

export function diceText(spec) {
  if (!spec) return '';
  const core = spec.count ? `${spec.count}к${spec.sides}` : '';
  const bonus = spec.bonus ? (spec.bonus > 0 ? '+' : '−') + Math.abs(spec.bonus) : '';
  return (core + bonus) || String(spec.bonus);
}

export function signed(n) {
  return n > 0 ? '+' + n : String(n).replace('-', '−');
}

/** Полная атака: бросок, сравнение с Уклонением и урон оружием при попадании. */
export function rollAttack({ attacker = null, target = null, weapon = null, mod = 0, modLabel = '', adv = 0, dis = 0, rng } = {}) {
  const check = rollCheck({ mod, adv, dis, rng });
  const evasion = target ? int(target.evasion, 0, 60, 10) : null;
  const res = evasion === null
    ? { outcome: 'none', crit: check.d20 === 20, fumble: check.d20 === 1 }
    : resolveAttack({ total: check.total, nat: check.d20, evasion });
  const out = {
    type: 'attack',
    actorId: attacker?.id ?? null,
    actorName: attacker?.name ?? '',
    targetId: target?.id ?? null,
    targetName: target?.name ?? '',
    weaponName: weapon?.name ?? '',
    d20: check.d20, d6s: check.d6s, sign: check.sign, mod: check.mod, modLabel, adv: check.adv, dis: check.dis,
    total: check.total, evasion, outcome: res.outcome, crit: res.crit, fumble: res.fumble,
    damage: null,
  };
  if (weapon && (res.outcome === 'half' || res.outcome === 'full')) {
    out.damage = computeDamage({ spec: parseDice(weapon.damage), crit: res.crit, outcome: res.outcome, target, ranged: !!weapon.ranged, rng });
  }
  return out;
}

/** Повтор однотипного действия: 1-е — обычно, 2-е — помеха, 3-е — автоматический провал. */
export function repeatStage(count) {
  const n = int(count, 0, 3);
  return n <= 0 ? 'normal' : n === 1 ? 'dis' : 'fail';
}

/** Степени, которые дают выбранная цель и обстановка. Возвращает также пояснения. */
export function attackDegrees({ target = null, ranged = false } = {}) {
  let adv = 0;
  let dis = 0;
  const notes = [];
  if (!target) return { adv, dis, notes, blocked: false };
  if (target.prone) {
    if (ranged) { dis += 1; notes.push('Цель лежит: дальняя атака с помехой'); }
    else { adv += 1; notes.push('Цель лежит: ближняя атака с преимуществом'); }
  }
  if (target.invisible) { dis += 1; notes.push('Цель невидима: помеха'); }
  const ob = oneOf(target.obscured, OBSCURED, 'none');
  if (ob === 'light') { dis += 1; notes.push('Лёгкая заслонка: помеха'); }
  if (ob === 'heavy') {
    if (ranged) notes.push('Полная заслонка: дальняя атака невозможна');
    else { dis += 1; notes.push('Полная заслонка: ближняя атака с помехой'); }
  }
  return { adv, dis, notes, blocked: ob === 'heavy' && ranged };
}

/* ───────────────────────────── movement ───────────────────────────── */

/**
 * Стоимость перемещения между клетками. Диагональ стоит 1 м, но за ход их не больше трёх:
 * каждая лишняя диагональ заменяется двумя прямыми шагами.
 */
export function movementCost(dx, dy, diagonalsLeft = LIMITS.maxDiagonals) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const diag = Math.min(ax, ay);
  const straight = Math.max(ax, ay) - diag;
  const allowed = Math.min(diag, Math.max(0, diagonalsLeft));
  const extra = diag - allowed;
  return { steps: diag + straight, cost: allowed + straight + extra * 2, diagonals: allowed, blockedDiagonals: extra };
}

/** Расстояние между токенами в клетках (по ближайшим клеткам). */
export function tokenDistance(a, b) {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.size, b.x + b.size));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.size, b.y + b.size));
  return Math.max(dx, dy);
}

/** Инициатива: по убыванию результата, при равенстве — по Реакции, затем по к20. */
export function sortInitiative(entries) {
  return [...entries].sort((a, b) => (b.value - a.value) || (b.reaction - a.reaction) || (b.d20 - a.d20) || (a.tokenId < b.tokenId ? -1 : 1));
}

/* ───────────────────────────── fog ───────────────────────────── */

export function encodeBits(bits) {
  let s = '';
  for (let i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]);
  return btoa(s);
}

export function decodeBits(text, count) {
  const out = new Uint8Array(count);
  if (typeof text !== 'string' || !text) return out;
  try {
    const s = atob(text);
    for (let i = 0; i < count && i < s.length; i++) out[i] = s.charCodeAt(i) ? 1 : 0;
  } catch { /* повреждённая маска — считаем всё скрытым */ }
  return out;
}

export function fogRevealed(state, x, y) {
  const { cols, rows } = state.map;
  if (!state.fog.enabled) return true;
  if (x < 0 || y < 0 || x >= cols || y >= rows) return false;
  const bits = decodeBits(state.fog.bits, cols * rows);
  return bits[y * cols + x] === 1;
}

function paint(bits, cols, rows, fn) {
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (fn(x, y)) bits[y * cols + x] = 1;
}

export function paintFog(bits, cols, rows, shape, reveal) {
  const v = reveal ? 1 : 0;
  if (!shape) return bits;
  if (shape.shape === 'rect') {
    const x0 = Math.max(0, Math.floor(num(shape.x, -1e6, 1e6)));
    const y0 = Math.max(0, Math.floor(num(shape.y, -1e6, 1e6)));
    const x1 = Math.min(cols - 1, Math.floor(num(shape.x, -1e6, 1e6) + num(shape.w, 0, 1e6)));
    const y1 = Math.min(rows - 1, Math.floor(num(shape.y, -1e6, 1e6) + num(shape.h, 0, 1e6)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) bits[y * cols + x] = v;
  } else if (shape.shape === 'circle') {
    const cx = num(shape.x, -1e6, 1e6);
    const cy = num(shape.y, -1e6, 1e6);
    const r = num(shape.r, 0, 200);
    paint(bits, cols, rows, (x, y) => {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) return false;
      bits[y * cols + x] = v;
      return true;
    });
  } else if (shape.shape === 'brush') {
    const r = num(shape.r, 0, 50);
    const pts = Array.isArray(shape.pts) ? shape.pts.slice(0, 400) : [];
    for (const p of pts) paintFog(bits, cols, rows, { shape: 'circle', x: num(p?.[0], -1e6, 1e6), y: num(p?.[1], -1e6, 1e6), r }, reveal);
  } else if (shape.shape === 'cells' && typeof shape.bits === 'string') {
    const add = decodeBits(shape.bits, cols * rows);
    for (let i = 0; i < bits.length; i++) if (add[i]) bits[i] = v;
  }
  return bits;
}

function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function sightBlocked(ax, ay, bx, by, walls) {
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  for (const w of walls) {
    if (Math.max(w.x1, w.x2) < minX || Math.min(w.x1, w.x2) > maxX || Math.max(w.y1, w.y2) < minY || Math.min(w.y1, w.y2) > maxY) continue;
    if (segmentsCross(ax, ay, bx, by, w.x1, w.y1, w.x2, w.y2)) return true;
  }
  return false;
}

/** Клетки, которые видят герои: круг обзора с проверкой линии взгляда по стенам. */
export function computeVision(state) {
  const { cols, rows } = state.map;
  const out = new Uint8Array(cols * rows);
  const walls = state.fog.walls;
  for (const tok of Object.values(state.tokens)) {
    if (tok.kind !== 'pc' || tok.hidden || tok.vision <= 0) continue;
    const cx = tok.x + tok.size / 2;
    const cy = tok.y + tok.size / 2;
    const r = tok.vision;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(cols - 1, Math.floor(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(rows - 1, Math.floor(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const ddx = px - cx;
        const ddy = py - cy;
        if (ddx * ddx + ddy * ddy > r * r) continue;
        if (walls.length && sightBlocked(cx, cy, px, py, walls)) continue;
        out[y * cols + x] = 1;
      }
    }
  }
  return out;
}

function refreshFog(state) {
  const { cols, rows } = state.map;
  const count = cols * rows;
  const manual = decodeBits(state.fog.manual, count);
  if (!state.fog.enabled) {
    state.fog.bits = encodeBits(manual);
    return;
  }
  if (!state.fog.vision) {
    state.fog.bits = encodeBits(manual);
    return;
  }
  const seen = computeVision(state);
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) out[i] = manual[i] || seen[i] ? 1 : 0;
  if (state.fog.sticky) state.fog.manual = encodeBits(out);
  state.fog.bits = encodeBits(out);
}

/* ───────────────────────────── state ───────────────────────────── */

/**
 * @typedef {Object} Weapon
 * @property {string} id
 * @property {string} name
 * @property {string} damage   строка кости, например «1к8»
 * @property {boolean} ranged
 * @property {number} range    дальность в метрах (0 — ближний бой)
 * @property {number} ammo
 * @property {number} ammoMax
 * @property {string} skill    навык атаки
 * @property {string} notes
 *
 * @typedef {Object} Token
 * @property {string} id
 * @property {string} name
 * @property {'pc'|'npc'} kind
 * @property {string|null} owner
 * @property {number} x
 * @property {number} y
 * @property {number} size
 * @property {string} color
 * @property {string} image
 * @property {number} hp
 * @property {number} hpMax
 * @property {number} mh
 * @property {number} mhMax
 * @property {number} stress
 * @property {number} inspiration
 * @property {number} evasion
 * @property {number} speed
 * @property {number} reaction
 * @property {number} absorb
 * @property {number} armorCells
 * @property {number} armorUsed
 * @property {number} mhFloor
 * @property {number} vision
 * @property {Record<string, number>} skills
 * @property {Weapon[]} weapons
 * @property {string[]} conditions
 * @property {'none'|'half'|'full'} cover
 * @property {'none'|'light'|'heavy'} obscured
 * @property {boolean} prone
 * @property {boolean} invisible
 * @property {boolean} hidden
 * @property {string} notes
 * @property {{source:string, characterId:string, updatedAt:string}|null} sheet
 */

export function sanitizeWeapon(w) {
  const src = w && typeof w === 'object' ? w : {};
  const range = int(src.range, 0, 300);
  const ammoMax = int(src.ammoMax, 0, 999);
  return {
    id: str(src.id, 40) || uid(),
    name: str(src.name, 80) || 'Оружие',
    damage: str(src.damage, 20) || '1к6',
    ranged: bool(src.ranged, range > 2),
    range,
    ammo: Math.min(ammoMax, int(src.ammo, 0, 999)),
    ammoMax,
    skill: str(src.skill, 40),
    notes: str(src.notes, 300),
  };
}

/** Печатные поля листа, которыми игрок явно поделился с Мастером. */
function sanitizeSharedSheet(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.fields) || value.fields.length > 300) return null;
  if (value.fields.some(f => typeof f !== 'string' || f.length > 12000)) return null;
  const data = { fields: value.fields.slice(), pips: Array.isArray(value.pips) ? value.pips.slice(0, 200).map(Boolean) : [],
    checks: Array.isArray(value.checks) ? value.checks.slice(0, 200).map(Boolean) : [],
    omen: str(value.omen, 100), vocation: str(value.vocation, 100) };
  return JSON.stringify(data).length <= 100000 ? data : null;
}

/** @returns {Token} */
export function sanitizeToken(t) {
  const src = t && typeof t === 'object' ? t : {};
  const skills = {};
  if (src.skills && typeof src.skills === 'object' && !Array.isArray(src.skills)) {
    for (const [k, v] of Object.entries(src.skills).slice(0, LIMITS.skills)) {
      const name = str(k, 40).trim();
      if (name) skills[name] = int(v, -20, 30);
    }
  }
  const armorCells = int(src.armorCells, 0, 20);
  const hpMax = int(src.hpMax, 1, 999, 10);
  const mhMax = int(src.mhMax, 1, 999, 10);
  return {
    id: str(src.id, 40) || uid(),
    name: str(src.name, 60).trim() || 'Токен',
    kind: src.kind === 'pc' ? 'pc' : 'npc',
    owner: typeof src.owner === 'string' && src.owner ? str(src.owner, 60) : null,
    x: num(src.x, -1e4, 1e4, 0),
    y: num(src.y, -1e4, 1e4, 0),
    size: int(src.size, 1, 6, 1),
    color: color(src.color, '#7a5c8f'),
    image: str(src.image, LIMITS.imageLength),
    hp: int(src.hp, 0, hpMax, hpMax),
    hpMax,
    mh: int(src.mh, 0, mhMax, mhMax),
    mhMax,
    stress: int(src.stress, 0, 99),
    inspiration: int(src.inspiration, 0, LIMITS.inspirationMax),
    evasion: int(src.evasion, 0, 60, 10),
    speed: int(src.speed, 0, 120, 10),
    reaction: int(src.reaction, -20, 30),
    absorb: int(src.absorb, 0, 20),
    armorCells,
    armorUsed: int(src.armorUsed, 0, armorCells),
    mhFloor: int(src.mhFloor, 0, 10),
    vision: int(src.vision, 0, 60, 10),
    skills,
    weapons: (Array.isArray(src.weapons) ? src.weapons.slice(0, LIMITS.weapons) : []).map(sanitizeWeapon),
    conditions: (Array.isArray(src.conditions) ? src.conditions : []).map((c) => str(c, 40).trim()).filter(Boolean).slice(0, LIMITS.conditions),
    cover: oneOf(src.cover, COVER, 'none'),
    obscured: oneOf(src.obscured, OBSCURED, 'none'),
    prone: bool(src.prone),
    invisible: bool(src.invisible),
    hidden: bool(src.hidden),
    notes: str(src.notes, 4000),
    sheet: src.sheet && typeof src.sheet === 'object' ? { source: str(src.sheet.source, 20) || 'play', characterId: str(src.sheet.characterId, 60), updatedAt: str(src.sheet.updatedAt, 40), snapshot: sanitizeSharedSheet(src.sheet.snapshot) } : null,
  };
}

export function makeToken(patch = {}) {
  return sanitizeToken({ id: uid(), name: 'Новый токен', kind: 'npc', ...patch });
}

export function emptyTurn() {
  return { actions: LIMITS.actionsPerTurn, reaction: true, diagonals: 0, moved: 0, repeats: {} };
}

export function createState() {
  return {
    version: VERSION,
    meta: { name: 'Новый стол', createdAt: Date.now(), updatedAt: Date.now() },
    map: { cols: 30, rows: 20, bgColor: '#2a2230', gridColor: '#6b5a78', grid: true, names: true, bg: null },
    rules: { trackMovement: true, enforceSpeed: false },
    tokens: {},
    order: [],
    init: { round: 0, turn: -1, active: null, entries: [] },
    turnState: emptyTurn(),
    fog: { enabled: false, vision: true, sticky: true, radius: 10, manual: '', bits: '', walls: [] },
    drawings: [],
    chat: [],
    notes: { shared: '', gm: '' },
    handouts: [],
    seq: 0,
  };
}

function sanitizeMap(m, prev) {
  const src = m && typeof m === 'object' ? m : {};
  const bg = src.bg && typeof src.bg === 'object' ? {
    url: str(src.bg.url, 2048),
    w: int(src.bg.w, 1, 100000, 1000),
    h: int(src.bg.h, 1, 100000, 1000),
    cellPx: num(src.bg.cellPx, 1, 10000, 64),
    offX: num(src.bg.offX, -1e6, 1e6, 0),
    offY: num(src.bg.offY, -1e6, 1e6, 0),
    opacity: num(src.bg.opacity, 0.05, 1, 1),
  } : null;
  return {
    cols: int(src.cols, 2, 120, prev?.cols ?? 30),
    rows: int(src.rows, 2, 120, prev?.rows ?? 20),
    bgColor: color(src.bgColor, prev?.bgColor ?? '#2a2230'),
    gridColor: color(src.gridColor, prev?.gridColor ?? '#6b5a78'),
    grid: bool(src.grid, prev?.grid ?? true),
    names: bool(src.names, prev?.names ?? true),
    bg: bg && bg.url ? bg : null,
  };
}

function sanitizeDrawing(d, ctx) {
  const src = d && typeof d === 'object' ? d : {};
  const pts = (Array.isArray(src.pts) ? src.pts.slice(0, LIMITS.drawingPoints) : [])
    .map((p) => [num(p?.[0], -1e5, 1e5), num(p?.[1], -1e5, 1e5)]);
  return {
    id: str(src.id, 40) || uid(),
    kind: oneOf(src.kind, ['path', 'line', 'arrow', 'rect', 'circle', 'text'], 'path'),
    pts,
    color: color(src.color, '#c5a15e'),
    width: num(src.width, 0.02, 3, 0.12),
    text: str(src.text, 500),
    layer: src.layer === 'gm' ? 'gm' : 'shared',
    authorId: ctx?.clientId ?? str(src.authorId, 60),
    authorName: ctx?.name ?? str(src.authorName, 60),
  };
}

function sanitizeRoll(r) {
  if (!r || typeof r !== 'object') return null;
  const d6s = (Array.isArray(r.d6s) ? r.d6s.slice(0, 10) : []).map((v) => int(v, 1, 6, 1));
  const dmg = r.damage && typeof r.damage === 'object' ? {
    dice: str(r.damage.dice, 20),
    rolls: (Array.isArray(r.damage.rolls) ? r.damage.rolls.slice(0, 20) : []).map((v) => int(v, 1, 100, 1)),
    bonus: int(r.damage.bonus, -100, 100),
    base: int(r.damage.base, 0, 9999),
    afterHit: int(r.damage.afterHit, 0, 9999),
    cover: oneOf(r.damage.cover, COVER, 'none'),
    afterCover: int(r.damage.afterCover, 0, 9999),
    absorbed: int(r.damage.absorbed, 0, 999),
    cellMarked: bool(r.damage.cellMarked),
    final: int(r.damage.final, 0, 9999),
    ignored: bool(r.damage.ignored),
  } : null;
  return {
    type: oneOf(r.type, ['check', 'save', 'attack', 'damage', 'custom'], 'check'),
    label: str(r.label, 120),
    actorId: str(r.actorId, 60) || null,
    actorName: str(r.actorName, 60),
    targetId: str(r.targetId, 60) || null,
    targetName: str(r.targetName, 60),
    weaponName: str(r.weaponName, 80),
    d20: int(r.d20, 1, 20, 1),
    d6s,
    sign: r.sign === -1 ? -1 : 1,
    mod: int(r.mod, -50, 50),
    modLabel: str(r.modLabel, 80),
    adv: int(r.adv, 0, LIMITS.maxDegrees),
    dis: int(r.dis, 0, LIMITS.maxDegrees),
    total: int(r.total, -100, 500),
    dc: r.dc === null || r.dc === undefined || r.dc === '' ? null : int(r.dc, 0, 60),
    success: r.success === 'success' || r.success === 'fail' ? r.success : null,
    evasion: r.evasion === null || r.evasion === undefined ? null : int(r.evasion, 0, 60),
    outcome: oneOf(r.outcome, ['miss', 'half', 'full', 'none'], 'none'),
    crit: bool(r.crit),
    fumble: bool(r.fumble),
    damage: dmg,
    notes: (Array.isArray(r.notes) ? r.notes.slice(0, 12) : []).map((n) => str(n, 200)),
    repeat: oneOf(r.repeat, ['normal', 'dis', 'fail'], 'normal'),
    repeatKind: str(r.repeatKind, 80),
  };
}

function sanitizeMessage(m, ctx) {
  const src = m && typeof m === 'object' ? m : {};
  const visibility = oneOf(src.visibility, ['all', 'gm', 'whisper'], 'all');
  return {
    id: str(src.id, 40) || uid(),
    t: int(src.t, 0, 9e15, Date.now()),
    authorId: ctx?.clientId ?? '',
    authorName: ctx?.name ?? 'Гость',
    authorRole: ctx ? (ctx.role === 'gm' ? 'gm' : 'player') : (src.authorRole === 'gm' ? 'gm' : 'player'),
    kind: oneOf(src.kind, ['text', 'roll', 'system'], 'text'),
    visibility,
    to: visibility === 'whisper' ? str(src.to, 60) : '',
    text: str(src.text, 4000),
    roll: src.kind === 'roll' ? sanitizeRoll(src.roll) : null,
    applied: null,
    outcome: null,
  };
}

function sanitizeHandout(h, ctx) {
  const src = h && typeof h === 'object' ? h : {};
  return {
    id: str(src.id, 40) || uid(),
    title: str(src.title, 120).trim() || 'Раздатка',
    kind: src.kind === 'image' ? 'image' : 'text',
    url: str(src.url, 2048),
    text: str(src.text, 20000),
    visible: bool(src.visible),
    createdAt: int(src.createdAt, 0, 9e15, Date.now()),
    authorName: ctx?.name ?? str(src.authorName, 60),
  };
}

function sanitizeWall(w) {
  const src = w && typeof w === 'object' ? w : {};
  return { id: str(src.id, 40) || uid(), x1: num(src.x1, -1e4, 1e4), y1: num(src.y1, -1e4, 1e4), x2: num(src.x2, -1e4, 1e4), y2: num(src.y2, -1e4, 1e4) };
}

/** Полная проверка и очистка состояния (импорт файла, замена стола). Бросает при явной порче. */
export function validateState(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Это не файл стола Катарсиса.');
  if (data.version !== VERSION) throw Error('Неподдерживаемая версия файла стола.');
  const base = createState();
  const s = { ...base };
  if (data.meta && typeof data.meta === 'object') {
    s.meta = { name: str(data.meta.name, 80) || base.meta.name, createdAt: int(data.meta.createdAt, 0, 9e15, base.meta.createdAt), updatedAt: Date.now() };
  }
  s.map = sanitizeMap(data.map, base.map);
  if (data.rules && typeof data.rules === 'object') {
    s.rules = { trackMovement: bool(data.rules.trackMovement, true), enforceSpeed: bool(data.rules.enforceSpeed, false) };
  }
  const tokens = {};
  const order = [];
  if (data.tokens && typeof data.tokens === 'object' && !Array.isArray(data.tokens)) {
    for (const [id, t] of Object.entries(data.tokens).slice(0, LIMITS.tokens)) {
      const tok = sanitizeToken({ ...t, id });
      tokens[tok.id] = tok;
      order.push(tok.id);
    }
  }
  for (const id of Array.isArray(data.order) ? data.order : []) if (tokens[id] && !order.includes(id)) order.push(id);
  s.tokens = tokens;
  s.order = order;
  const entries = (Array.isArray(data.init?.entries) ? data.init.entries.slice(0, LIMITS.tokens) : [])
    .filter((e) => e && tokens[e.tokenId])
    .map((e) => ({ tokenId: tokens[e.tokenId].id, value: int(e.value, -50, 100), d20: int(e.d20, 1, 20, 10), reaction: int(e.reaction, -20, 30) }));
  s.init = { round: int(data.init?.round, 0, 9999), turn: int(data.init?.turn, -1, Math.max(-1, entries.length - 1), -1), active: null, entries: sortInitiative(entries) };
  if (s.init.turn >= 0 && entries[s.init.turn]) s.init.active = entries[s.init.turn].tokenId;
  s.turnState = sanitizeTurn(data.turnState);
  const fog = data.fog && typeof data.fog === 'object' ? data.fog : {};
  const count = s.map.cols * s.map.rows;
  s.fog = {
    enabled: bool(fog.enabled),
    vision: bool(fog.vision, true),
    sticky: bool(fog.sticky, true),
    radius: int(fog.radius, 1, 60, 10),
    manual: encodeBits(decodeBits(fog.manual, count)),
    bits: '',
    walls: (Array.isArray(fog.walls) ? fog.walls.slice(0, LIMITS.walls) : []).map(sanitizeWall),
  };
  s.drawings = (Array.isArray(data.drawings) ? data.drawings.slice(-LIMITS.drawings) : []).map((d) => sanitizeDrawing(d, null));
  s.chat = (Array.isArray(data.chat) ? data.chat.slice(-LIMITS.chat) : []).map((m) => sanitizeMessage(m, null));
  s.notes = { shared: str(data.notes?.shared, 50000), gm: str(data.notes?.gm, 50000) };
  s.handouts = (Array.isArray(data.handouts) ? data.handouts.slice(0, LIMITS.handouts) : []).map((h) => sanitizeHandout(h, null));
  s.seq = int(data.seq, 0, 9e15);
  clampTokens(s);
  refreshFog(s);
  return s;
}

function sanitizeTurn(t) {
  const src = t && typeof t === 'object' ? t : {};
  const repeats = {};
  if (src.repeats && typeof src.repeats === 'object' && !Array.isArray(src.repeats)) {
    for (const [k, v] of Object.entries(src.repeats).slice(0, 40)) {
      const name = str(k, 80).trim();
      if (name) repeats[name] = int(v, 0, 3);
    }
  }
  return {
    actions: int(src.actions, 0, LIMITS.actionsPerTurn, LIMITS.actionsPerTurn),
    reaction: bool(src.reaction, true),
    diagonals: int(src.diagonals, 0, LIMITS.maxDiagonals),
    moved: int(src.moved, 0, 999),
    repeats,
  };
}

function clampTokens(s) {
  for (const tok of Object.values(s.tokens)) {
    tok.x = num(tok.x, 0, Math.max(0, s.map.cols - tok.size));
    tok.y = num(tok.y, 0, Math.max(0, s.map.rows - tok.size));
  }
}

function systemMessage(s, text) {
  s.chat.push({ id: uid(), t: Date.now(), authorId: '', authorName: 'Система', authorRole: 'gm', kind: 'system', visibility: 'all', to: '', text, roll: null, applied: null, outcome: null });
  if (s.chat.length > LIMITS.chat) s.chat.splice(0, s.chat.length - LIMITS.chat);
}

/** Повтор однотипного действия: успех сбрасывает счётчик, провал увеличивает. */
function trackRepeat(s, roll) {
  if (!roll || !roll.repeatKind || !roll.actorId || s.init.active !== roll.actorId) return;
  const kind = roll.repeatKind;
  const result = roll.type === 'attack'
    ? (roll.outcome === 'half' || roll.outcome === 'full' ? 'success' : roll.outcome === 'miss' ? 'fail' : null)
    : roll.success;
  if (result === 'success') delete s.turnState.repeats[kind];
  else if (result === 'fail') s.turnState.repeats[kind] = Math.min(3, (s.turnState.repeats[kind] || 0) + 1);
}

function resizeFog(s, oldCols, oldRows) {
  const { cols, rows } = s.map;
  if (cols === oldCols && rows === oldRows) return;
  const old = decodeBits(s.fog.manual, oldCols * oldRows);
  const next = new Uint8Array(cols * rows);
  for (let y = 0; y < Math.min(rows, oldRows); y++) {
    for (let x = 0; x < Math.min(cols, oldCols); x++) next[y * cols + x] = old[y * oldCols + x];
  }
  s.fog.manual = encodeBits(next);
}

function setActive(s) {
  const entry = s.init.entries[s.init.turn];
  s.init.active = entry ? entry.tokenId : null;
  s.turnState = emptyTurn();
}

/* ───────────────────────────── permissions ───────────────────────────── */

const GM_ONLY = new Set([
  'room:rename', 'map:update', 'map:bg', 'token:add', 'token:remove', 'fog:update', 'fog:paint', 'fog:all',
  'fog:wall:add', 'fog:wall:remove', 'fog:wall:clear', 'init:next', 'init:prev', 'init:start', 'init:clear',
  'init:remove', 'init:goto', 'handout:add', 'handout:update', 'handout:remove', 'state:replace', 'state:reset',
]);

const PLAYER_TOKEN_KEYS = new Set(['name', 'hp', 'mh', 'stress', 'inspiration', 'armorUsed', 'conditions', 'prone', 'notes', 'weapons', 'cover', 'image', 'color', 'sheet']);

const PLAYER_SYNC_KEYS = new Set(['name', 'image', 'hp', 'hpMax', 'mh', 'mhMax', 'stress', 'inspiration', 'evasion', 'speed', 'reaction', 'absorb', 'armorCells', 'armorUsed', 'skills', 'weapons', 'conditions', 'sheet']);

const PLAYER_DRAWINGS = new Set(['path', 'line', 'arrow', 'rect', 'circle', 'text']);

/**
 * Может ли участник выполнить действие.
 * @param {object} state
 * @param {{type:string, payload?:object}} action
 * @param {{role:'gm'|'player', clientId:string}} ctx
 */
export function canPerform(state, action, ctx) {
  const role = ctx?.role === 'gm' ? 'gm' : 'player';
  if (role === 'gm') return true;
  const type = action?.type;
  const p = action?.payload || {};
  if (GM_ONLY.has(type)) return false;
  const owned = (id) => !!state.tokens[id] && state.tokens[id].owner === ctx.clientId;
  switch (type) {
    case 'token:join': return !!p.token && p.token.kind === 'pc' && !!p.token.sheet?.snapshot && Object.values(state.tokens).filter(t => t.owner === ctx.clientId).length < 3;
    case 'token:sync-sheet': return owned(p.id) && p.patch && typeof p.patch === 'object' && Object.keys(p.patch).every(k => PLAYER_SYNC_KEYS.has(k));
    case 'token:update': {
      if (!p.patch || typeof p.patch !== 'object') return false;
      const keys = Object.keys(p.patch);
      if (owned(p.id)) return keys.every((k) => PLAYER_TOKEN_KEYS.has(k));
      // Игрок может применить урон своего броска к цели: только здоровье, ячейка брони и вдохновение.
      return keys.length > 0 && keys.every((k) => k === 'hp' || k === 'armorUsed' || k === 'inspiration')
        && state.chat.some((m) => m.roll?.damage && m.roll.targetId === p.id && m.authorId === ctx.clientId);
    }
    case 'token:move': return owned(p.id);
    case 'token:order': return owned(p.id);
    case 'token:claim': return !!state.tokens[p.id] && state.tokens[p.id].kind === 'pc' && !state.tokens[p.id].owner;
    case 'token:release': return owned(p.id);
    case 'init:roll': return Array.isArray(p.entries) && p.entries.length > 0 && p.entries.every((e) => owned(e?.tokenId));
    case 'turn:update': return !!state.init.active && owned(state.init.active);
    case 'turn:repeat': return !!state.init.active && owned(state.init.active);
    case 'draw:add': return !!p.drawing && PLAYER_DRAWINGS.has(p.drawing.kind) && p.drawing.layer !== 'gm';
    case 'draw:remove': return state.drawings.some((d) => d.id === p.id && d.authorId === ctx.clientId);
    case 'draw:clear': return p.scope === 'mine';
    case 'chat:add': return !!p.message && typeof p.message === 'object';
    case 'chat:update': return state.chat.some((m) => m.id === p.id && (m.authorId === ctx.clientId || (!!m.roll?.targetId && owned(m.roll.targetId))));
    case 'notes:update': return typeof p.shared === 'string' && p.gm === undefined;
    default: return false;
  }
}

/**
 * Состояние глазами участника: игроку не отдаются скрытые токены, стены, заметки Мастера,
 * скрытые раздатки, рисунки слоя Мастера и сообщения не для него.
 */
export function projectState(state, ctx) {
  if (ctx?.role === 'gm') return state;
  const s = clone(state);
  const clientId = ctx?.clientId ?? '';
  for (const [id, tok] of Object.entries(s.tokens)) {
    if (tok.hidden) {
      s.tokens[id] = { ...tok, name: 'Скрытый участник', kind: 'npc', owner: null, image: '', notes: '', skills: {}, weapons: [], conditions: [], sheet: null, stub: true };
      continue;
    }
    const mine = tok.owner === clientId;
    if (!mine) {
      tok.notes = '';
      if (tok.sheet) tok.sheet.snapshot = null;
      if (tok.kind === 'npc') { tok.skills = {}; tok.weapons = []; tok.absorb = 0; tok.armorCells = 0; tok.armorUsed = 0; }
    }
    tok.hidden = false;
  }
  s.fog.manual = '';
  s.fog.walls = [];
  s.drawings = s.drawings.filter((d) => d.layer !== 'gm');
  s.chat = s.chat.filter((m) => m.visibility === 'all' || m.authorId === clientId || m.to === clientId);
  s.notes.gm = '';
  s.handouts = s.handouts.filter((h) => h.visible);
  return s;
}

/* ───────────────────────────── reducer ───────────────────────────── */

/**
 * Применяет действие к состоянию и возвращает новую копию. Неразрешённые и пустые действия
 * возвращают то же состояние (ссылку), чтобы вызывающий мог их отличить.
 */
export function applyAction(state, action, ctx = { role: 'gm', clientId: '', name: 'Мастер' }) {
  if (!action || typeof action.type !== 'string' || !canPerform(state, action, ctx)) return state;
  const p = action.payload && typeof action.payload === 'object' ? action.payload : {};
  const s = clone(state);
  let fogDirty = false;
  switch (action.type) {
    case 'room:rename':
      s.meta.name = str(p.name, 80).trim() || s.meta.name;
      break;
    case 'map:update': {
      const oldCols = s.map.cols;
      const oldRows = s.map.rows;
      const patch = p.patch && typeof p.patch === 'object' ? p.patch : {};
      s.map = sanitizeMap({ ...s.map, ...patch }, s.map);
      if (patch.rules && typeof patch.rules === 'object') s.rules = { ...s.rules, ...{ trackMovement: bool(patch.rules.trackMovement, s.rules.trackMovement), enforceSpeed: bool(patch.rules.enforceSpeed, s.rules.enforceSpeed) } };
      resizeFog(s, oldCols, oldRows);
      clampTokens(s);
      fogDirty = true;
      break;
    }
    case 'map:bg':
      s.map.bg = sanitizeMap({ ...s.map, bg: p.bg ?? null }, s.map).bg;
      break;
    case 'token:join':
    case 'token:add': {
      if (!p.token || typeof p.token !== 'object') break;
      if (Object.keys(s.tokens).length >= LIMITS.tokens) break;
      const tok = sanitizeToken(p.token);
      if (action.type === 'token:join') {
        if (tok.kind !== 'pc' || !tok.sheet?.snapshot) break;
        tok.owner = ctx.clientId; tok.hidden = false;
      }
      if (s.tokens[tok.id]) break;
      tok.x = num(tok.x, 0, Math.max(0, s.map.cols - tok.size));
      tok.y = num(tok.y, 0, Math.max(0, s.map.rows - tok.size));
      if (ctx.role !== 'gm' && tok.kind !== 'pc') break;
      s.tokens[tok.id] = tok;
      s.order.push(tok.id);
      fogDirty = true;
      break;
    }
    case 'token:sync-sheet':
    case 'token:update': {
      const tok = s.tokens[p.id];
      if (!tok || !p.patch || typeof p.patch !== 'object') break;
      const patch = { ...p.patch };
      delete patch.id;
      if (ctx.role !== 'gm') { delete patch.owner; delete patch.kind; delete patch.hidden; }
      // Игрок не может сменить владельца, тип или видимость; Мастер может.
      const locked = ctx.role === 'gm' ? {} : { owner: tok.owner, kind: tok.kind, hidden: tok.hidden };
      const next = sanitizeToken({ ...tok, ...patch, id: tok.id, ...locked });
      next.x = tok.x;
      next.y = tok.y;
      if (next.mh < next.mhFloor) next.mh = Math.min(next.mhMax, next.mhFloor);
      s.tokens[tok.id] = next;
      fogDirty = true;
      break;
    }
    case 'token:move': {
      const tok = s.tokens[p.id];
      if (!tok) break;
      const nx = num(p.x, 0, Math.max(0, s.map.cols - tok.size));
      const ny = num(p.y, 0, Math.max(0, s.map.rows - tok.size));
      const dx = nx - tok.x;
      const dy = ny - tok.y;
      if (s.rules.trackMovement && s.init.active === tok.id && p.track !== false) {
        const cost = movementCost(dx, dy, LIMITS.maxDiagonals - s.turnState.diagonals);
        // Строгий режим: одно действие перемещения — не дальше скорости, и действия должны оставаться.
        if (s.rules.enforceSpeed && (cost.cost > tok.speed || s.turnState.actions <= 0)) return state;
        s.turnState.moved = int(s.turnState.moved + cost.cost, 0, 999);
        s.turnState.diagonals = int(s.turnState.diagonals + cost.diagonals, 0, LIMITS.maxDiagonals);
        s.turnState.actions = int(s.turnState.actions - 1, 0, LIMITS.actionsPerTurn);
      }
      tok.x = nx;
      tok.y = ny;
      fogDirty = true;
      break;
    }
    case 'token:remove': {
      if (!s.tokens[p.id]) break;
      delete s.tokens[p.id];
      s.order = s.order.filter((id) => id !== p.id);
      s.init.entries = s.init.entries.filter((e) => e.tokenId !== p.id);
      if (s.init.active === p.id) {
        s.init.turn = Math.min(s.init.turn, s.init.entries.length - 1);
        s.init.active = s.init.entries[s.init.turn]?.tokenId ?? null;
        s.turnState = emptyTurn();
      } else if (s.init.turn >= 0) s.init.turn = Math.max(0, s.init.entries.findIndex((e) => e.tokenId === s.init.active));
      fogDirty = true;
      break;
    }
    case 'token:order': {
      if (!s.tokens[p.id]) break;
      s.order = s.order.filter((id) => id !== p.id);
      if (p.to === 'back') s.order.unshift(p.id);
      else s.order.push(p.id);
      break;
    }
    case 'token:claim': {
      const tok = s.tokens[p.id];
      if (tok && tok.kind === 'pc' && !tok.owner) tok.owner = ctx.clientId;
      break;
    }
    case 'token:release': {
      const tok = s.tokens[p.id];
      if (tok && tok.owner === ctx.clientId) tok.owner = null;
      break;
    }
    case 'init:roll': {
      const entries = Array.isArray(p.entries) ? p.entries.slice(0, LIMITS.tokens) : [];
      for (const e of entries) {
        const tok = s.tokens[e?.tokenId];
        if (!tok) continue;
        const entry = { tokenId: tok.id, value: int(e.value, -50, 100), d20: int(e.d20, 1, 20, 10), reaction: int(e.reaction, -20, 30, tok.reaction) };
        const i = s.init.entries.findIndex((x) => x.tokenId === tok.id);
        if (i >= 0) s.init.entries[i] = entry;
        else s.init.entries.push(entry);
      }
      s.init.entries = sortInitiative(s.init.entries);
      if (s.init.active) s.init.turn = s.init.entries.findIndex((e) => e.tokenId === s.init.active);
      else s.init.turn = s.init.entries.length ? Math.min(s.init.turn, s.init.entries.length - 1) : -1;
      break;
    }
    case 'init:remove': {
      const wasActive = s.init.active === p.tokenId;
      s.init.entries = s.init.entries.filter((e) => e.tokenId !== p.tokenId);
      if (wasActive) {
        // Освободившееся место занимает следующий по порядку участник.
        s.init.turn = Math.min(s.init.turn, s.init.entries.length - 1);
        s.init.active = s.init.entries[s.init.turn]?.tokenId ?? null;
        s.turnState = emptyTurn();
      } else if (s.init.active) s.init.turn = s.init.entries.findIndex((e) => e.tokenId === s.init.active);
      break;
    }
    case 'init:clear':
      s.init = { round: 0, turn: -1, active: null, entries: [] };
      s.turnState = emptyTurn();
      systemMessage(s, 'Бой завершён.');
      break;
    case 'init:start':
      if (!s.init.entries.length) break;
      s.init.round = 1;
      s.init.turn = 0;
      setActive(s);
      systemMessage(s, 'Раунд 1. Ход: ' + tokenLabel(s, s.init.active) + '.');
      break;
    case 'init:next': {
      if (!s.init.entries.length) break;
      if (s.init.turn < 0) { s.init.round = Math.max(1, s.init.round); s.init.turn = 0; }
      else {
        s.init.turn = (s.init.turn + 1) % s.init.entries.length;
        if (s.init.turn === 0) s.init.round += 1;
      }
      setActive(s);
      systemMessage(s, 'Раунд ' + s.init.round + '. Ход: ' + tokenLabel(s, s.init.active) + '.');
      break;
    }
    case 'init:prev': {
      if (!s.init.entries.length || s.init.turn < 0) break;
      s.init.turn = (s.init.turn - 1 + s.init.entries.length) % s.init.entries.length;
      if (s.init.turn === s.init.entries.length - 1 && s.init.round > 1) s.init.round -= 1;
      setActive(s);
      break;
    }
    case 'init:goto': {
      const i = int(p.index, 0, s.init.entries.length - 1, -1);
      if (i < 0 || !s.init.entries[i]) break;
      s.init.turn = i;
      if (s.init.round < 1) s.init.round = 1;
      setActive(s);
      break;
    }
    case 'turn:update': {
      if (!s.init.active || !p.patch || typeof p.patch !== 'object') break;
      s.turnState = sanitizeTurn({ ...s.turnState, ...p.patch });
      break;
    }
    case 'turn:repeat': {
      if (!s.init.active) break;
      const kind = str(p.kind, 80).trim();
      if (!kind) break;
      const next = int((s.turnState.repeats[kind] || 0) + int(p.delta, -3, 3), 0, 3);
      if (next <= 0) delete s.turnState.repeats[kind];
      else s.turnState.repeats[kind] = next;
      break;
    }
    case 'fog:update': {
      const patch = p.patch && typeof p.patch === 'object' ? p.patch : {};
      for (const k of ['enabled', 'vision', 'sticky']) if (typeof patch[k] === 'boolean') s.fog[k] = patch[k];
      if (patch.radius !== undefined) s.fog.radius = int(patch.radius, 1, 60, s.fog.radius);
      if (patch.applyRadius) for (const tok of Object.values(s.tokens)) if (tok.kind === 'pc') tok.vision = s.fog.radius;
      fogDirty = true;
      break;
    }
    case 'fog:paint': {
      const { cols, rows } = s.map;
      const bits = decodeBits(s.fog.manual, cols * rows);
      paintFog(bits, cols, rows, p.shape, bool(p.reveal, true));
      s.fog.manual = encodeBits(bits);
      fogDirty = true;
      break;
    }
    case 'fog:all': {
      const { cols, rows } = s.map;
      const bits = new Uint8Array(cols * rows).fill(p.reveal ? 1 : 0);
      s.fog.manual = encodeBits(bits);
      fogDirty = true;
      break;
    }
    case 'fog:wall:add':
      if (s.fog.walls.length < LIMITS.walls && p.wall) s.fog.walls.push(sanitizeWall(p.wall));
      fogDirty = true;
      break;
    case 'fog:wall:remove':
      s.fog.walls = s.fog.walls.filter((w) => w.id !== p.id);
      fogDirty = true;
      break;
    case 'fog:wall:clear':
      s.fog.walls = [];
      fogDirty = true;
      break;
    case 'draw:add': {
      if (!p.drawing) break;
      if (s.drawings.length >= LIMITS.drawings) s.drawings.splice(0, s.drawings.length - LIMITS.drawings + 1);
      const d = sanitizeDrawing(p.drawing, ctx);
      if (d.layer === 'gm' && ctx.role !== 'gm') d.layer = 'shared';
      if (!d.pts.length) break;
      s.drawings.push(d);
      break;
    }
    case 'draw:remove':
      s.drawings = s.drawings.filter((d) => d.id !== p.id);
      break;
    case 'draw:clear':
      s.drawings = p.scope === 'mine' ? s.drawings.filter((d) => d.authorId !== ctx.clientId) : [];
      break;
    case 'chat:add': {
      if (!p.message || typeof p.message !== 'object') break;
      const m = sanitizeMessage(p.message, ctx);
      if (m.kind === 'text' && !m.text.trim()) break;
      if (m.kind === 'roll' && !m.roll) break;
      if (m.kind === 'system' && ctx.role !== 'gm') break;
      s.chat.push(m);
      if (s.chat.length > LIMITS.chat) s.chat.splice(0, s.chat.length - LIMITS.chat);
      if (m.roll) trackRepeat(s, m.roll);
      break;
    }
    case 'chat:update': {
      const m = s.chat.find((x) => x.id === p.id);
      if (!m || !p.patch || typeof p.patch !== 'object') break;
      if (p.patch.applied === null) m.applied = null;
      else if (p.patch.applied && typeof p.patch.applied === 'object') {
        m.applied = { hp: int(p.patch.applied.hp, 0, 9999), mh: int(p.patch.applied.mh, 0, 9999), armorUsed: int(p.patch.applied.armorUsed, 0, 99), inspiration: int(p.patch.applied.inspiration, 0, LIMITS.inspirationMax), text: str(p.patch.applied.text, 200) };
      }
      if (p.patch.outcome === 'success' || p.patch.outcome === 'fail' || p.patch.outcome === null) m.outcome = p.patch.outcome;
      if (m.roll && m.outcome) trackRepeat(s, { ...m.roll, success: m.outcome });
      break;
    }
    case 'notes:update':
      if (typeof p.shared === 'string') s.notes.shared = str(p.shared, 50000);
      if (typeof p.gm === 'string' && ctx.role === 'gm') s.notes.gm = str(p.gm, 50000);
      break;
    case 'handout:add': {
      if (!p.handout || s.handouts.length >= LIMITS.handouts) break;
      const h = sanitizeHandout(p.handout, ctx);
      if (h.kind === 'image' && !h.url) break;
      if (h.kind === 'text' && !h.text.trim()) break;
      s.handouts.push(h);
      if (h.visible) systemMessage(s, 'Мастер показал раздатку: ' + h.title + '.');
      break;
    }
    case 'handout:update': {
      const h = s.handouts.find((x) => x.id === p.id);
      if (!h || !p.patch || typeof p.patch !== 'object') break;
      const was = h.visible;
      if (typeof p.patch.title === 'string') h.title = str(p.patch.title, 120).trim() || h.title;
      if (typeof p.patch.text === 'string') h.text = str(p.patch.text, 20000);
      if (typeof p.patch.visible === 'boolean') h.visible = p.patch.visible;
      if (!was && h.visible) systemMessage(s, 'Мастер показал раздатку: ' + h.title + '.');
      break;
    }
    case 'handout:remove':
      s.handouts = s.handouts.filter((h) => h.id !== p.id);
      break;
    case 'state:replace': {
      try {
        const next = validateState(p.state);
        next.meta.createdAt = s.meta.createdAt;
        return next;
      } catch { return state; }
    }
    case 'state:reset': {
      const next = createState();
      next.meta.name = s.meta.name;
      next.meta.createdAt = s.meta.createdAt;
      return next;
    }
    default:
      return state;
  }
  if (fogDirty) refreshFog(s);
  s.meta.updatedAt = Date.now();
  s.seq += 1;
  return s;
}

export function tokenLabel(state, id) {
  return state.tokens[id]?.name || 'неизвестный';
}

/** Верхний токен, занимающий клетку. */
export function tokenAt(state, x, y) {
  for (let i = state.order.length - 1; i >= 0; i--) {
    const tok = state.tokens[state.order[i]];
    if (tok && x >= tok.x && x < tok.x + tok.size && y >= tok.y && y < tok.y + tok.size) return tok;
  }
  return null;
}

/** Текстовая сводка броска для чата и доступности. */
export function rollText(roll) {
  if (!roll) return '';
  const parts = [];
  if (roll.type === 'attack') parts.push('Атака' + (roll.weaponName ? ' · ' + roll.weaponName : '') + (roll.targetName ? ' → ' + roll.targetName : ''));
  else parts.push(roll.label || (roll.type === 'save' ? 'Спасбросок' : 'Проверка'));
  if (roll.type !== 'custom') {
    let s = 'к20 (' + roll.d20 + ')';
    if (roll.mod) s += ' ' + signed(roll.mod);
    if (roll.d6s.length) s += ' ' + (roll.sign < 0 ? '−' : '+') + ' ' + roll.d6s.length + 'к6 (' + roll.d6s.join(', ') + ')';
    s += ' = ' + roll.total;
    parts.push(s);
  }
  if (roll.dc !== null && roll.dc !== undefined) parts.push('сложность ' + roll.dc + ': ' + (roll.success === 'success' ? 'успех' : 'провал'));
  if (roll.type === 'attack' && roll.evasion !== null) {
    const names = { miss: 'промах', half: 'половина урона', full: 'полный урон' };
    parts.push('Уклонение ' + roll.evasion + ': ' + (names[roll.outcome] || '—') + (roll.crit ? ' · критическое попадание' : '') + (roll.fumble ? ' · критический провал' : ''));
    if (roll.damage) parts.push('урон ' + roll.damage.final + (roll.damage.absorbed ? ' (поглощено ' + roll.damage.absorbed + ')' : '') + (roll.damage.ignored ? ' · полное укрытие' : ''));
  }
  return parts.join(' · ');
}

/** Итог применения урона к цели: возвращает новые значения и описание. */
export function applyDamageToToken(token, damage, { crit = false } = {}) {
  const hp = Math.max(0, token.hp - (damage?.final || 0));
  const armorUsed = damage?.cellMarked ? Math.min(token.armorCells, token.armorUsed + 1) : token.armorUsed;
  const inspiration = crit ? Math.min(LIMITS.inspirationMax, token.inspiration + 1) : token.inspiration;
  const text = (damage?.final ? '−' + damage.final + ' ФЗ' : 'без урона') + (damage?.cellMarked ? ', ячейка брони' : '') + (crit ? ', +1 вдохновение' : '');
  return { hp, mh: token.mh, armorUsed, inspiration, text };
}
