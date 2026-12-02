// Сборка бросков по правилам Катарсиса и применение урона к цели.
import { applyDamageToToken, checkOutcome, diceText, movementCost, parseDice, repeatStage, rollAttack, rollCheck, rollDice, rollText, signed } from "../../shared/vtt-core.mjs";
import type { ChatMessage, DiceSpec, Roll, RollType, Token, Weapon } from "../../shared/vtt-core.mjs";
import { store } from "./store";

export type Visibility = { visibility: "all" | "gm" | "whisper"; to?: string };

export function baseRoll(type: RollType, actor: Token | null): Roll {
  return {
    type, label: "", actorId: actor?.id ?? null, actorName: actor?.name ?? "",
    targetId: null, targetName: "", weaponName: "",
    d20: 1, d6s: [], sign: 1, mod: 0, modLabel: "", adv: 0, dis: 0, total: 0,
    dc: null, success: null, evasion: null, outcome: "none", crit: false, fumble: false,
    damage: null, notes: [], repeat: "normal", repeatKind: "",
  };
}

/** Бросок сразу попадает в общий чат: все видят одну и ту же запись. */
export function postRoll(roll: Roll, options: Visibility = { visibility: "all" }): void {
  store.dispatch({
    type: "chat:add",
    payload: { message: { kind: "roll", visibility: options.visibility, to: options.to || "", text: rollText(roll), roll } },
  });
}

/** Повтор однотипного действия действует только в ход самого персонажа. */
export function repeatInfo(actor: Token | null, kind: string): { stage: "normal" | "dis" | "fail"; count: number } {
  if (!actor || store.state.init.active !== actor.id || !kind) return { stage: "normal", count: 0 };
  const count = store.state.turnState.repeats[kind] || 0;
  return { stage: repeatStage(count), count };
}

export function checkRoll(
  actor: Token | null,
  opts: { type: "check" | "save"; label: string; mod: number; modLabel: string; adv: number; dis: number; dc: number | null; repeatKind?: string; notes?: string[] },
): Roll {
  const check = rollCheck({ mod: opts.mod, adv: opts.adv, dis: opts.dis });
  const repeat = repeatInfo(actor, opts.repeatKind || "");
  return {
    ...baseRoll(opts.type, actor),
    label: opts.label, d20: check.d20, d6s: check.d6s, sign: check.sign, mod: check.mod, modLabel: opts.modLabel,
    adv: check.adv, dis: check.dis, total: check.total, dc: opts.dc, success: checkOutcome(check.total, opts.dc),
    notes: opts.notes || [], repeat: repeat.stage, repeatKind: opts.repeatKind || "",
  };
}

export function attackRoll(
  actor: Token | null,
  target: Token | null,
  weapon: Weapon | null,
  opts: { mod: number; modLabel: string; adv: number; dis: number; repeatKind?: string; notes?: string[] },
): Roll {
  const repeat = repeatInfo(actor, opts.repeatKind || "");
  const roll = rollAttack({ attacker: actor, target, weapon, mod: opts.mod, modLabel: opts.modLabel, adv: opts.adv, dis: opts.dis });
  return { ...baseRoll("attack", actor), ...roll, notes: opts.notes || [], repeat: repeat.stage, repeatKind: opts.repeatKind || "" };
}

export function diceRoll(actor: Token | null, type: "damage" | "custom", spec: DiceSpec, label: string): Roll {
  const rolled = rollDice(spec);
  const notes = [rolled.rolls.length ? `Кости: ${rolled.rolls.join(" + ")}` : "Без костей"];
  if (rolled.bonus) notes.push(`Бонус ${signed(rolled.bonus)}`);
  return { ...baseRoll(type, actor), label, weaponName: diceText(spec), total: rolled.total, notes };
}

/** Быстрый бросок формулой вида «2к6+3» (команда /r в чате). */
export function rollFormula(text: string, actor: Token | null, options: Visibility): boolean {
  const spec = parseDice(text);
  if (!spec) return false;
  postRoll(diceRoll(actor, "custom", spec, text.trim()), options);
  return true;
}

/** Расстояние в метрах по правилам перемещения (диагональ — 1 м, не больше трёх подряд). */
export function distance(a: Token, b: Token): number {
  return movementCost(b.x - a.x, b.y - a.y).cost;
}

export function canApplyDamage(message: ChatMessage): boolean {
  const roll = message.roll;
  if (!roll?.damage || !roll.targetId || message.applied) return false;
  if (!store.state.tokens[roll.targetId]) return false;
  return store.can({ type: "token:update", payload: { id: roll.targetId, patch: { hp: 0 } } })
    && store.can({ type: "chat:update", payload: { id: message.id, patch: { applied: null } } });
}

/** Урон броска применяется к цели: здоровье, ячейка брони, вдохновение за критическое попадание. */
export function applyDamage(message: ChatMessage): void {
  const roll = message.roll;
  const target = roll?.targetId ? store.state.tokens[roll.targetId] : null;
  if (!roll?.damage || !target) return;
  const result = applyDamageToToken(target, roll.damage, { crit: roll.crit });
  store.dispatch({ type: "token:update", payload: { id: target.id, patch: { hp: result.hp, armorUsed: result.armorUsed, inspiration: result.inspiration } } });
  store.dispatch({ type: "chat:update", payload: { id: message.id, patch: { applied: result } } });
}

export function formulaText(roll: Roll): string {
  if (roll.type === "damage" || roll.type === "custom") return `${roll.weaponName || roll.label} = ${roll.total}`;
  let text = `к20 (${roll.d20})`;
  if (roll.mod) text += ` ${signed(roll.mod)}`;
  if (roll.d6s.length) text += ` ${roll.sign < 0 ? "−" : "+"} ${roll.d6s.length}к6 (${roll.d6s.join(", ")})`;
  return `${text} = ${roll.total}`;
}
