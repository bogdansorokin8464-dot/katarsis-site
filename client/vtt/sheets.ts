// Импорт персонажей из листов «Катарсиса» (/play/): коллекция в IndexedDB или экспортированный JSON.
// Формат снимка: fields — значения всех редактируемых полей листа по порядку, pips — отметки шкал,
// checks — состояния, modules — служебные разделы. Порядок берётся из самой страницы листа.
import { ARMOR, SKILLS, makeToken, uid } from "../../shared/vtt-core.mjs";
import type { SharedSheet, Token, Weapon } from "../../shared/vtt-core.mjs";
import { store, uploadImage } from "./store";

export type Snapshot = {
  format: string;
  version: number;
  savedAt?: string;
  omen?: string;
  vocation?: string;
  fields: string[];
  modules: Record<string, Record<string, unknown>>;
  checks?: boolean[];
  pips?: boolean[];
  photo?: string;
};

type Bar = { on: number[]; marks: number[] };
export type Layout = {
  count: number;
  name: number; hp: number; hpMax: number; mh: number; mhMax: number;
  evasion: number; absorb: number; speed: number;
  stats: Record<string, number>;
  skills: Record<string, number>;
  weapons: number[][];
  armor: number[];
  bars: Record<string, Bar>;
  checks: { index: number; label: string }[];
};

export type SheetSummary = {
  characterId: string;
  name: string;
  hp: number; hpMax: number; mh: number; mhMax: number;
  evasion: number; absorb: number; speed: number;
  stats: Record<string, number>;
  skills: Record<string, number>;
  weapons: Weapon[];
  armor: string[];
  armorCells: number;
  armorUsed: number;
  stress: number;
  inspiration: number;
  conditions: string[];
  photo: string;
  omen: string;
  vocation: string;
};

const DB_NAME = "katarsis.characters.v1";
const STORE = "library";
const MAX_STRESS_PIPS = 10;

const text = (el: Element | null | undefined) => (el?.textContent || "").trim();
const num = (value: unknown, fallback = 0): number => {
  const raw = String(value ?? "").trim().replace(/[−–]/g, "-").replace(",", ".");
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

/** Разметка листа, известная на случай, если страницу /play/ не удалось загрузить. */
const FALLBACK: Layout = {
  count: 194,
  name: 0, hp: 4, hpMax: 5, mh: 6, mhMax: 7, evasion: 8, absorb: 9, speed: 10,
  stats: { Сила: 11, Ловкость: 12, Харизма: 13, Интеллект: 14, Мудрость: 15, Удача: 16, Проклятие: 17, Магия: 18 },
  skills: Object.fromEntries(SKILLS.map((name, i) => [name, 19 + i])),
  weapons: [0, 1, 2, 3, 4].map((row) => [50 + row * 5, 51 + row * 5, 52 + row * 5, 53 + row * 5, 54 + row * 5]),
  armor: [75, 76, 77, 78],
  bars: {
    Стресс: { on: range(48, 20), marks: [] },
    Вдохновение: { on: range(68, 8), marks: [] },
  },
  checks: ["Испуг", "Опутан", "Оглушён", "Оцепенелый", "Ослеплён", "Отравлен", "Скрыт", "Сбит с ног", "Без сознания", "При смерти", "Сломлен"].map((label, index) => ({ index, label })),
};

/** Разметка листа по его странице: индексы полей, шкал и состояний в том же порядке, что и в снимке. */
export function layoutFromDocument(doc: Document): Layout | null {
  const fields = [...doc.querySelectorAll<HTMLElement>(".sheet [contenteditable]")];
  if (!fields.length) return null;
  const index = (el: Element | null | undefined) => (el ? fields.indexOf(el as HTMLElement) : -1);
  const tile = (name: string, part: string) => fields.findIndex((el) => {
    const t = el.closest(".tile");
    return !!t && text(t.querySelector(".nm")) === name && text(el.closest(".v")).includes(part);
  });
  const layout: Layout = {
    count: fields.length,
    name: index(doc.querySelector(".ident-l .line")),
    hp: tile("Физическое здоровье", "сейчас"), hpMax: tile("Физическое здоровье", "макс"),
    mh: tile("Ментальное здоровье", "сейчас"), mhMax: tile("Ментальное здоровье", "макс"),
    evasion: tile("Уклонение", "значение"), absorb: tile("Уклонение", "поглощение"), speed: tile("Скорость", "м"),
    stats: {}, skills: {}, weapons: [], armor: [], bars: {}, checks: [],
  };
  for (const stat of doc.querySelectorAll(".sheet .stat")) {
    const name = text(stat.querySelector(".nm"));
    const el = stat.querySelector(".mod .uline");
    if (name && el) layout.stats[name] = index(el);
  }
  for (const item of doc.querySelectorAll(".sheet .skill-item")) {
    const name = text(item.querySelector("label"));
    const el = item.querySelector(".skill-score");
    if (name && el) layout.skills[name] = index(el);
  }
  for (const row of doc.querySelectorAll(".sheet .weapon-card tbody tr")) {
    const cells = [...row.querySelectorAll<HTMLElement>("[contenteditable]")];
    if (cells.length === 5) layout.weapons.push(cells.map(index));
  }
  layout.armor = [...doc.querySelectorAll<HTMLElement>(".sheet .armor-card .line")].map(index);
  const pips = [...doc.querySelectorAll<HTMLElement>(".sheet .pip")];
  const pipIndex = (el: Element) => pips.indexOf(el as HTMLElement);
  for (const bar of doc.querySelectorAll(".sheet .bar")) {
    const label = text(bar.closest(".cell, .track-group")?.querySelector(".scale-lab"));
    const own = [...bar.querySelectorAll<HTMLElement>(".pip")];
    if (!label || !own.length) continue;
    layout.bars[label] = { on: own.filter((p) => !p.classList.contains("mark")).map(pipIndex), marks: own.filter((p) => p.classList.contains("mark")).map(pipIndex) };
  }
  const boxes = [...doc.querySelectorAll<HTMLInputElement>(".sheet input[type=checkbox]")].filter((n) => !n.closest(".stats,.skill-item"));
  layout.checks = boxes.map((box, i) => ({ index: i, label: text(box.closest("label")) }));
  const required = [layout.name, layout.hp, layout.hpMax, layout.mh, layout.mhMax, layout.evasion, layout.absorb, layout.speed];
  const barsOk = layout.bars["Стресс"]?.on.length === 20 && layout.bars["Вдохновение"]?.on.length === 8
    && [...layout.bars["Стресс"].on, ...layout.bars["Вдохновение"].on].every((i) => i >= 0);
  const ok = required.every((i) => i >= 0)
    && layout.weapons.length === 5 && layout.weapons.flat().every((i) => i >= 0)
    && layout.armor.length === 4 && layout.armor.every((i) => i >= 0)
    && barsOk && pips.length > 0
    && Object.keys(layout.stats).length === 8 && Object.keys(layout.skills).length === SKILLS.length
    && layout.checks.length > 0;
  return ok ? layout : null;
}

let cached: Promise<Layout> | null = null;

/** Разметка листа: читается со страницы /play/, при неудаче берётся известная. */
export function getLayout(): Promise<Layout> {
  if (!cached) {
    cached = (async () => {
      try {
        const res = await fetch("/play/index.html", { cache: "no-cache" });
        if (!res.ok) return FALLBACK;
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        return layoutFromDocument(doc) || FALLBACK;
      } catch {
        return FALLBACK;
      }
    })();
  }
  return cached;
}

function parseWeapon(row: string[], skills: Record<string, number>): Weapon | null {
  const name = row[0].trim();
  if (!name) return null;
  const props = row[4].trim();
  const rangeMatch = row[3].match(/(\d+)\s*(?:\/\s*(\d+))?\s*м/);
  const range = rangeMatch ? Number(rangeMatch[1]) : 0;
  const ranged = range > 2 || /лук|арбалет|пращ|ружь|пистолет|револьвер|мушкет|метат/i.test(name + " " + props);
  const ammoMatch = row[2].match(/(\d+)\s*(?:\/\s*(\d+))?/);
  const ammoMax = ammoMatch ? Number(ammoMatch[2] ?? ammoMatch[1]) : 0;
  const skill = ranged ? "Стрельба" : "Фехтование";
  return {
    id: uid(),
    name: name.slice(0, 80),
    damage: row[1].trim() || "1к6",
    ranged,
    range,
    ammo: ammoMatch ? Math.min(ammoMax, Number(ammoMatch[1])) : 0,
    ammoMax,
    skill: skill in skills || SKILLS.includes(skill) ? skill : "",
    notes: props.slice(0, 300),
  };
}

export function summarize(snapshot: Snapshot, layout: Layout, characterId = ""): SheetSummary {
  const fields = Array.isArray(snapshot.fields) ? snapshot.fields : [];
  const f = (i: number) => (i >= 0 && i < fields.length ? String(fields[i] ?? "") : "");
  const pips = Array.isArray(snapshot.pips) ? snapshot.pips : [];
  const count = (bar: Bar | undefined) => (bar ? bar.on.filter((i) => pips[i]).length : 0);
  const hpMax = clamp(num(f(layout.hpMax), 10), 1, 999);
  const mhMax = clamp(num(f(layout.mhMax), 10), 1, 999);
  const stats: Record<string, number> = {};
  for (const [name, i] of Object.entries(layout.stats)) if (f(i).trim()) stats[name] = num(f(i));
  const skills: Record<string, number> = {};
  for (const [name, i] of Object.entries(layout.skills)) if (f(i).trim()) skills[name] = num(f(i));
  const weapons = layout.weapons.map((row) => parseWeapon(row.map(f), skills)).filter((w): w is Weapon => !!w);
  const armor = [f(layout.armor[1]), f(layout.armor[2]), f(layout.armor[3])].map((v) => v.trim()).filter(Boolean);
  let armorCells = 0;
  let absorb = 0;
  for (const item of armor) {
    const lower = item.toLowerCase();
    const key = Object.keys(ARMOR).filter((k) => lower.includes(k)).sort((a, b) => b.length - a.length)[0];
    if (key) {
      armorCells += ARMOR[key].slots;
      absorb += ARMOR[key].absorb;
    }
  }
  const modules = snapshot.modules || {};
  const stress = typeof modules.rulesV2?.stress === "number" ? modules.rulesV2.stress : count(layout.bars["Стресс"]);
  const armorUsed = typeof modules.armor?.marked === "number" ? modules.armor.marked : 0;
  const checks = Array.isArray(snapshot.checks) ? snapshot.checks : [];
  const conditions = layout.checks.filter((c) => c.label && checks[c.index]).map((c) => c.label);
  const photo = typeof snapshot.photo === "string" && snapshot.photo.length < 3 * 1024 * 1024 ? snapshot.photo : "";
  return {
    characterId,
    name: f(layout.name).trim() || "Без имени",
    hp: clamp(num(f(layout.hp), hpMax), 0, hpMax),
    hpMax,
    mh: clamp(num(f(layout.mh), mhMax), 0, mhMax),
    mhMax,
    evasion: clamp(num(f(layout.evasion), 10), 0, 60),
    absorb: clamp(num(f(layout.absorb), absorb), 0, 20),
    speed: clamp(num(f(layout.speed), 10), 0, 120),
    stats,
    skills,
    weapons,
    armor,
    armorCells,
    armorUsed: clamp(armorUsed, 0, armorCells),
    stress: clamp(stress, 0, 99),
    inspiration: clamp(count(layout.bars["Вдохновение"]), 0, 8),
    conditions,
    photo,
    omen: snapshot.omen || "",
    vocation: snapshot.vocation || "",
  };
}

/** Только поля печатного листа; портрет загружается отдельно, другие данные браузера не передаются. */
export function sharedSheet(snapshot: Snapshot): SharedSheet {
  const data: SharedSheet = {
    fields: snapshot.fields.slice(), pips: (snapshot.pips || []).map(Boolean), checks: (snapshot.checks || []).map(Boolean),
    omen: snapshot.omen || "", vocation: snapshot.vocation || "",
  };
  if (data.fields.length > 300 || data.fields.some((f) => typeof f !== "string" || f.length > 12000) || JSON.stringify(data).length > 100000) {
    throw new Error("Лист слишком большой для отправки в комнату. Сократите записи и попробуйте ещё раз.");
  }
  return data;
}

export function tokenFromSummary(sum: SheetSummary, x: number, y: number, image = sum.photo): Token {
  return makeToken({
    name: sum.name,
    kind: "pc",
    x,
    y,
    color: "#4b2a59",
    image,
    hp: sum.hp, hpMax: sum.hpMax, mh: sum.mh, mhMax: sum.mhMax,
    stress: sum.stress, inspiration: sum.inspiration,
    evasion: sum.evasion, speed: sum.speed, reaction: sum.skills["Реакция"] ?? 0,
    absorb: sum.absorb, armorCells: sum.armorCells, armorUsed: sum.armorUsed,
    skills: sum.skills,
    weapons: sum.weapons,
    conditions: sum.conditions,
    notes: [sum.vocation, sum.omen].filter(Boolean).join(" · "),
    sheet: { source: "play", characterId: sum.characterId, updatedAt: new Date().toISOString() },
  });
}

/** Портрет из листа — это data URL. В комнате кладём его файлом, чтобы не раздувать состояние стола. */
export async function roomImage(url: string): Promise<string> {
  if (!url.startsWith("data:") || store.mode !== "room") return url;
  const res = await fetch(url);
  const blob = await res.blob();
  const type = /^image\/(png|jpeg|webp|gif)$/.test(blob.type) ? blob.type : "image/png";
  return await uploadImage(new File([blob], "portrait." + type.split("/")[1], { type }));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Браузер не открыл хранилище персонажей."));
    request.onblocked = () => reject(new Error("Закройте другие вкладки Катарсиса и повторите."));
  });
}

const isSnapshot = (data: unknown): data is Snapshot =>
  !!data && typeof data === "object" && (data as Snapshot).format === "katarsis-character" && (data as Snapshot).version === 1 && Array.isArray((data as Snapshot).fields);

export type SheetEntry = { id: string; snapshot: Snapshot };

/** Персонажи из коллекции этого браузера (та же база, что и в /play/). */
export async function readCollection(): Promise<SheetEntry[]> {
  const db = await openDb();
  try {
    const state = await new Promise<{ characters?: { id: string; snapshot: Snapshot }[] } | undefined>((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get("state");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return (state?.characters || []).filter((c) => isSnapshot(c?.snapshot)).map((c) => ({ id: String(c.id), snapshot: c.snapshot }));
  } finally {
    db.close();
  }
}

/** Персонажи из файла: один лист или резервная копия коллекции. */
export function parseSnapshots(text: string): SheetEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Это не JSON-файл персонажа.");
  }
  if (isSnapshot(data)) return [{ id: "", snapshot: data }];
  const list = (data as { characters?: { id?: string; snapshot?: unknown }[] })?.characters;
  if (Array.isArray(list)) {
    const out = list.filter((c) => isSnapshot(c?.snapshot)).map((c) => ({ id: String(c.id || ""), snapshot: c.snapshot as Snapshot }));
    if (out.length) return out;
  }
  throw new Error("Нужен файл персонажа Катарсиса или резервная копия коллекции.");
}

/** Записать в лист здоровье, стресс, вдохновение, ячейки брони и состояния. Меняет только локальную коллекцию. */
export async function writeBack(token: Token): Promise<string> {
  const layout = await getLayout();
  const db = await openDb();
  try {
    return await new Promise<string>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const objectStore = tx.objectStore(STORE);
      const request = objectStore.get("state");
      let result = "";
      request.onsuccess = () => {
        try {
          const state = request.result as { characters?: { id: string; snapshot: Snapshot; updatedAt?: string }[] } | undefined;
          const entry = state?.characters?.find((c) => c.id === token.sheet?.characterId);
          if (!entry) throw new Error("Лист не найден в коллекции этого браузера. Откройте /play/, сохраните персонажа и повторите.");
          const snap = entry.snapshot;
          const set = (i: number, value: string) => { if (i >= 0 && i < snap.fields.length) snap.fields[i] = value; };
          set(layout.hp, String(token.hp));
          set(layout.mh, String(token.mh));
          const pips = Array.isArray(snap.pips) ? snap.pips : (snap.pips = []);
          const paint = (bar: Bar | undefined, n: number) => bar?.on.forEach((i, k) => { if (i >= 0 && i < pips.length) pips[i] = k < n; });
          paint(layout.bars["Стресс"], Math.min(MAX_STRESS_PIPS, token.stress));
          paint(layout.bars["Вдохновение"], token.inspiration);
          snap.modules = snap.modules || {};
          snap.modules.rulesV2 = { ...(snap.modules.rulesV2 || {}), stress: token.stress };
          snap.modules.armor = { ...(snap.modules.armor || {}), marked: token.armorUsed };
          if (Array.isArray(snap.checks)) {
            for (const check of layout.checks) {
              if (check.label && check.index < snap.checks.length) snap.checks[check.index] = token.conditions.includes(check.label);
            }
          }
          snap.savedAt = new Date().toISOString();
          entry.updatedAt = snap.savedAt;
          objectStore.put(state, "state");
          result = String(snap.fields[layout.name] || token.name);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("Не удалось записать лист."));
      tx.onabort = () => reject(tx.error || new Error("Не удалось записать лист."));
    });
  } finally {
    db.close();
  }
}
