// Типы общего ядра виртуального стола для клиента на TypeScript.
// Реализация — shared/vtt-core.mjs; этот файл описывает её контракт.

export const VERSION: number;
export const STATS: string[];
export const SKILLS: string[];
export const CONDITIONS: string[];
export const COVER: readonly ["none", "half", "full"];
export const OBSCURED: readonly ["none", "light", "heavy"];
export const ARMOR: Record<string, { absorb: number; slots: number; evasion: number; speed: number; heavy?: boolean }>;
export const LIMITS: {
  tokens: number; drawings: number; drawingPoints: number; chat: number; walls: number; handouts: number;
  weapons: number; skills: number; conditions: number; maxDegrees: number; maxDiagonals: number;
  actionsPerTurn: number; inspirationMax: number; imageLength: number;
};

export type NpcPreset = {
  id: string; name: string; role: string; faction: string;
  hpMax: number; mhMax: number; evasion: number; speed: number; image: string; mhFloor: number;
};
export const NPC_PRESETS: NpcPreset[];

export type Cover = "none" | "half" | "full";
export type Obscured = "none" | "light" | "heavy";
export type Role = "gm" | "player";
export type Ctx = { role: Role; clientId: string; name: string };
/** Участник комнаты в списке присутствия. Идентификаторы чужих участников игрокам не отдаются. */
export type ClientInfo = { id: string; name: string; role: Role; online: boolean };
export type Action = { type: string; payload?: Record<string, unknown> };

export type DiceSpec = { count: number; sides: number; bonus: number };
export type CheckResult = { d20: number; d6s: number[]; sign: number; mod: number; adv: number; dis: number; total: number };
export type AttackOutcome = { outcome: "miss" | "half" | "full"; crit: boolean; fumble: boolean };
export type DamageResult = {
  dice: string; rolls: number[]; bonus: number; base: number; afterHit: number; cover: Cover;
  afterCover: number; absorbed: number; cellMarked: boolean; final: number; ignored: boolean;
};
export type MovementCost = { steps: number; cost: number; diagonals: number; blockedDiagonals: number };

export function uid(): string;
export function randomInt(max: number, rng?: () => number): number;
export function parseDice(text: unknown): DiceSpec | null;
export function rollDice(spec: DiceSpec | null, rng?: () => number, crit?: boolean): { rolls: number[]; bonus: number; total: number };
export function netDegrees(adv: number, dis: number): { adv: number; dis: number; net: number };
export function rollCheck(opts?: { mod?: number; adv?: number; dis?: number; rng?: () => number }): CheckResult;
export function checkOutcome(total: number, dc: number | null | undefined | ""): "success" | "fail" | null;
export function resolveAttack(input: { total: number; nat: number; evasion: number }): AttackOutcome;
export function computeDamage(opts?: {
  spec: DiceSpec | null; crit?: boolean; outcome?: "half" | "full"; target?: Token | null; ranged?: boolean; rng?: () => number;
}): DamageResult;
export function diceText(spec: DiceSpec | null): string;
export function signed(n: number): string;
export function rollAttack(opts?: {
  attacker?: Token | null; target?: Token | null; weapon?: Weapon | null;
  mod?: number; modLabel?: string; adv?: number; dis?: number; rng?: () => number;
}): Roll;
export function repeatStage(count: number): "normal" | "dis" | "fail";
export function attackDegrees(opts?: { target?: Token | null; ranged?: boolean }): { adv: number; dis: number; notes: string[]; blocked: boolean };
export function movementCost(dx: number, dy: number, diagonalsLeft?: number): MovementCost;
export function tokenDistance(a: Token, b: Token): number;
export function sortInitiative<T extends { value: number; reaction: number; d20: number; tokenId: string }>(entries: T[]): T[];

export function encodeBits(bits: Uint8Array): string;
export function decodeBits(text: string, count: number): Uint8Array;
export function fogRevealed(state: RoomState, x: number, y: number): boolean;
export type FogShape =
  | { shape: "rect"; x: number; y: number; w: number; h: number }
  | { shape: "circle"; x: number; y: number; r: number }
  | { shape: "brush"; pts: number[][]; r: number }
  | { shape: "cells"; bits: string };
export function paintFog(bits: Uint8Array, cols: number, rows: number, shape: FogShape | null, reveal: boolean): Uint8Array;
export function computeVision(state: RoomState): Uint8Array;

export type Weapon = {
  id: string; name: string; damage: string; ranged: boolean; range: number;
  ammo: number; ammoMax: number; skill: string; notes: string;
};

export type SharedSheet = { fields: string[]; pips: boolean[]; checks: boolean[]; omen: string; vocation: string };
export type SheetLink = { source: string; characterId: string; updatedAt: string; snapshot?: SharedSheet | null };

export type Token = {
  id: string; name: string; kind: "pc" | "npc"; owner: string | null;
  x: number; y: number; size: number; color: string; image: string;
  hp: number; hpMax: number; mh: number; mhMax: number; stress: number; inspiration: number;
  evasion: number; speed: number; reaction: number;
  absorb: number; armorCells: number; armorUsed: number; mhFloor: number; vision: number;
  skills: Record<string, number>; weapons: Weapon[]; conditions: string[];
  cover: Cover; obscured: Obscured; prone: boolean; invisible: boolean; hidden: boolean;
  notes: string; sheet: SheetLink | null;
  /** Только в проекции для игрока: замена скрытого токена. */
  stub?: boolean;
};

export type MapBackground = { url: string; w: number; h: number; cellPx: number; offX: number; offY: number; opacity: number };
export type MapState = { cols: number; rows: number; bgColor: string; gridColor: string; grid: boolean; names: boolean; bg: MapBackground | null };
export type Wall = { id: string; x1: number; y1: number; x2: number; y2: number };
export type FogState = { enabled: boolean; vision: boolean; sticky: boolean; radius: number; manual: string; bits: string; walls: Wall[] };
export type InitEntry = { tokenId: string; value: number; d20: number; reaction: number };
export type InitState = { round: number; turn: number; active: string | null; entries: InitEntry[] };
export type TurnState = { actions: number; reaction: boolean; diagonals: number; moved: number; repeats: Record<string, number> };
export type DrawingKind = "path" | "line" | "arrow" | "rect" | "circle" | "text";
export type Drawing = {
  id: string; kind: DrawingKind; pts: number[][]; color: string; width: number; text: string;
  layer: "shared" | "gm"; authorId: string; authorName: string;
};
export type RollType = "check" | "save" | "attack" | "damage" | "custom";
export type Roll = {
  type: RollType; label: string; actorId: string | null; actorName: string; targetId: string | null; targetName: string;
  weaponName: string; d20: number; d6s: number[]; sign: number; mod: number; modLabel: string;
  adv: number; dis: number; total: number; dc: number | null; success: "success" | "fail" | null;
  evasion: number | null; outcome: "miss" | "half" | "full" | "none"; crit: boolean; fumble: boolean;
  damage: DamageResult | null; notes: string[]; repeat: "normal" | "dis" | "fail"; repeatKind: string;
};
export type AppliedDamage = { hp: number; mh: number; armorUsed: number; inspiration: number; text: string };
export type ChatMessage = {
  id: string; t: number; authorId: string; authorName: string; authorRole: Role;
  kind: "text" | "roll" | "system"; visibility: "all" | "gm" | "whisper"; to: string; text: string;
  roll: Roll | null; applied: AppliedDamage | null; outcome: "success" | "fail" | null;
};
export type Handout = {
  id: string; title: string; kind: "image" | "text"; url: string; text: string;
  visible: boolean; createdAt: number; authorName: string;
};
export type RoomState = {
  version: number;
  meta: { name: string; createdAt: number; updatedAt: number };
  map: MapState;
  rules: { trackMovement: boolean; enforceSpeed: boolean };
  tokens: Record<string, Token>;
  order: string[];
  init: InitState;
  turnState: TurnState;
  fog: FogState;
  drawings: Drawing[];
  chat: ChatMessage[];
  notes: { shared: string; gm: string };
  handouts: Handout[];
  seq: number;
};

export function sanitizeWeapon(w: unknown): Weapon;
export function sanitizeToken(t: unknown): Token;
export function makeToken(patch?: Partial<Token>): Token;
export function emptyTurn(): TurnState;
export function createState(): RoomState;
export function validateState(data: unknown): RoomState;
export function canPerform(state: RoomState, action: Action, ctx: Ctx): boolean;
export function projectState(state: RoomState, ctx: Ctx): RoomState;
export function applyAction(state: RoomState, action: Action, ctx?: Ctx): RoomState;
export function tokenLabel(state: RoomState, id: string): string;
export function tokenAt(state: RoomState, x: number, y: number): Token | null;
export function rollText(roll: Roll | null): string;
export function applyDamageToToken(token: Token, damage: DamageResult | null, opts?: { crit?: boolean }): AppliedDamage;
