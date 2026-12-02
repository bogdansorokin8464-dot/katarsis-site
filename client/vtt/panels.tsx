// Боковая панель стола: токены, ход и инициатива, броски, чат, заметки, раздатки.
import { useEffect, useMemo, useRef, useState } from "react";
import { CONDITIONS, LIMITS, SKILLS, attackDegrees, makeToken, parseDice, randomInt, repeatStage, signed, uid } from "../../shared/vtt-core.mjs";
import type { ChatMessage, Handout, Token, Weapon } from "../../shared/vtt-core.mjs";
import { applyDamage, attackRoll, canApplyDamage, checkRoll, diceRoll, distance, formulaText, postRoll, repeatInfo, rollFormula, type Visibility } from "./dice";
import { Area, Num, Text } from "./fields";
import { getLayout, readCollection, roomImage, sharedSheet, summarize, writeBack } from "./sheets";
import { uploadImage, useStore } from "./store";
import { boardApi, ui, useUi, type PanelId } from "./ui";

const message = (error: unknown) => (error instanceof Error ? error.message : "Не удалось выполнить действие.");
const tokensOf = (state: { order: string[]; tokens: Record<string, Token> }) => state.order.map((id) => state.tokens[id]).filter((t): t is Token => !!t);

/* ───────────────────────────── токены ───────────────────────────── */

function WeaponRow({ weapon, onChange, onRemove, disabled }: { weapon: Weapon; onChange: (next: Weapon) => void; onRemove: () => void; disabled: boolean }) {
  const w = weapon;
  return (
    <div className="vtt-weapon">
      <div className="vtt-grid2">
        <Text label="Название" value={w.name} onChange={(v) => onChange({ ...w, name: v })} disabled={disabled} />
        <Text label="Урон" value={w.damage} onChange={(v) => onChange({ ...w, damage: v })} maxLength={20} disabled={disabled} />
        <Num label="Дальность, м" value={w.range} min={0} max={300} onChange={(n) => onChange({ ...w, range: n, ranged: n > 2 })} disabled={disabled} />
        <Num label="Боезапас" value={w.ammo} min={0} max={999} onChange={(n) => onChange({ ...w, ammo: n })} disabled={disabled} />
        <Num label="Боезапас, макс." value={w.ammoMax} min={0} max={999} onChange={(n) => onChange({ ...w, ammoMax: n })} disabled={disabled} />
        <label className="vtt-field">
          <span>Навык</span>
          <select value={w.skill} disabled={disabled} onChange={(e) => onChange({ ...w, skill: e.target.value })}>
            <option value="">—</option>
            {SKILLS.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className="vtt-row">
        <label className="vtt-check">
          <input type="checkbox" checked={w.ranged} disabled={disabled} onChange={(e) => onChange({ ...w, ranged: e.target.checked })} /> Дальний бой
        </label>
        {!disabled && <button type="button" className="vtt-btn small danger" onClick={onRemove}>Убрать</button>}
      </div>
    </div>
  );
}

function TokenEditor({ token }: { token: Token }) {
  const s = useStore();
  const t = token;
  const gm = s.isGm;
  const can = (key: keyof Token) => s.can({ type: "token:update", payload: { id: t.id, patch: { [key]: 0 } } });
  const patch = (p: Partial<Token>) => s.dispatch({ type: "token:update", payload: { id: t.id, patch: p } });
  const [skillToAdd, setSkillToAdd] = useState("");
  const [condition, setCondition] = useState("");
  const inTracker = s.state.init.entries.some((e) => e.tokenId === t.id);
  const toggleCondition = (name: string) => patch({ conditions: t.conditions.includes(name) ? t.conditions.filter((c) => c !== name) : [...t.conditions, name] });
  const upload = async (file: File) => {
    try {
      patch({ image: await uploadImage(file) });
    } catch (error) {
      s.notify(message(error));
    }
  };
  const refresh = async () => {
    try {
      const [layout, list] = await Promise.all([getLayout(), readCollection()]);
      const entry = list.find((c) => c.id === t.sheet?.characterId);
      if (!entry) {
        s.notify("Лист не найден в коллекции этого браузера. У игрока он есть в его браузере.");
        return;
      }
      const sum = summarize(entry.snapshot, layout, entry.id);
      const updated = {
        name: sum.name, image: await roomImage(sum.photo || t.image), hp: sum.hp, hpMax: sum.hpMax, mh: sum.mh, mhMax: sum.mhMax,
        stress: sum.stress, inspiration: sum.inspiration, evasion: sum.evasion, speed: sum.speed, reaction: sum.skills["Реакция"] ?? 0,
        absorb: sum.absorb, armorCells: sum.armorCells, armorUsed: sum.armorUsed, skills: sum.skills, weapons: sum.weapons, conditions: sum.conditions,
        sheet: { source: "play", characterId: entry.id, updatedAt: new Date().toISOString(), snapshot: sharedSheet(entry.snapshot) },
      };
      s.dispatch({ type: s.isGm ? "token:update" : "token:sync-sheet", payload: { id: t.id, patch: updated } });
      s.notify("Токен обновлён из листа.");
    } catch (error) {
      s.notify(message(error));
    }
  };
  const write = async () => {
    try {
      const name = await writeBack(t);
      s.notify(`В лист «${name}» записаны здоровье, стресс, вдохновение, ячейки брони и состояния.`);
    } catch (error) {
      s.notify(message(error));
    }
  };
  const duplicate = () => {
    const copy = makeToken({ ...t, id: uid(), name: `${t.name} (копия)`, x: t.x + 1, y: t.y + 1, owner: null });
    s.dispatch({ type: "token:add", payload: { token: copy } });
    ui.set({ selected: copy.id });
  };
  return (
    <section className="vtt-editor">
      <h3>{t.name}</h3>
      <div className="vtt-grid2">
        <Text label="Имя" value={t.name} onChange={(v) => patch({ name: v })} disabled={!can("name")} />
        {gm && (
          <label className="vtt-field">
            <span>Тип</span>
            <select value={t.kind} onChange={(e) => patch({ kind: e.target.value as "pc" | "npc" })}>
              <option value="pc">Герой</option>
              <option value="npc">НПС</option>
            </select>
          </label>
        )}
        {gm && <Num label="Размер, клеток" value={t.size} min={1} max={6} onChange={(n) => patch({ size: n })} />}
        <label className="vtt-field">
          <span>Цвет</span>
          <input type="color" value={t.color} disabled={!can("color")} onChange={(e) => patch({ color: e.target.value })} />
        </label>
        {gm && (
          <label className="vtt-field">
            <span>Игрок</span>
            <select value={t.owner || ""} onChange={(e) => patch({ owner: e.target.value || null })}>
              <option value="">никто</option>
              {s.clients.filter((c) => c.role === "player" && c.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {gm && (
        <label className="vtt-check">
          <input type="checkbox" checked={t.hidden} onChange={(e) => patch({ hidden: e.target.checked })} /> Скрыт от игроков
        </label>
      )}
      <div className="vtt-row wrap">
        {can("image") && (
          <label className="vtt-btn small file">
            Картинка
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); e.currentTarget.value = ""; }} />
          </label>
        )}
        {t.image && can("image") && <button type="button" className="vtt-btn small" onClick={() => patch({ image: "" })}>Убрать картинку</button>}
      </div>
      <h4>Здоровье и ресурсы</h4>
      <div className="vtt-grid2">
        <Num label="ФЗ" value={t.hp} min={0} max={t.hpMax} onChange={(n) => patch({ hp: n })} disabled={!can("hp")} />
        <Num label="ФЗ, макс." value={t.hpMax} min={1} max={999} onChange={(n) => patch({ hpMax: n })} disabled={!can("hpMax")} />
        <Num label="МЗ" value={t.mh} min={t.mhFloor} max={t.mhMax} onChange={(n) => patch({ mh: n })} disabled={!can("mh")} />
        <Num label="МЗ, макс." value={t.mhMax} min={1} max={999} onChange={(n) => patch({ mhMax: n })} disabled={!can("mhMax")} />
        <Num label="Стресс" value={t.stress} min={0} max={99} onChange={(n) => patch({ stress: n })} disabled={!can("stress")} />
        <Num label="Вдохновение" value={t.inspiration} min={0} max={LIMITS.inspirationMax} onChange={(n) => patch({ inspiration: n })} disabled={!can("inspiration")} />
        <Num label="Уклонение" value={t.evasion} min={0} max={60} onChange={(n) => patch({ evasion: n })} disabled={!can("evasion")} />
        <Num label="Скорость, м" value={t.speed} min={0} max={120} onChange={(n) => patch({ speed: n })} disabled={!can("speed")} />
        <Num label="Реакция" value={t.reaction} min={-20} max={30} onChange={(n) => patch({ reaction: n })} disabled={!can("reaction")} />
      </div>
      <h4>Броня</h4>
      <div className="vtt-grid3">
        <Num label="Поглощение" value={t.absorb} min={0} max={20} onChange={(n) => patch({ absorb: n })} disabled={!can("absorb")} />
        <Num label="Ячейки" value={t.armorCells} min={0} max={20} onChange={(n) => patch({ armorCells: n })} disabled={!can("armorCells")} />
        <Num label="Отмечено" value={t.armorUsed} min={0} max={t.armorCells} onChange={(n) => patch({ armorUsed: n })} disabled={!can("armorUsed")} />
      </div>
      <h4>Состояния и обстановка</h4>
      <div className="vtt-chips">
        {CONDITIONS.map((name) => (
          <button key={name} type="button" className={"vtt-chip" + (t.conditions.includes(name) ? " on" : "")} disabled={!can("conditions")} onClick={() => toggleCondition(name)}>{name}</button>
        ))}
        {t.conditions.filter((c) => !CONDITIONS.includes(c)).map((name) => (
          <button key={name} type="button" className="vtt-chip on" disabled={!can("conditions")} onClick={() => toggleCondition(name)}>{name}</button>
        ))}
      </div>
      {can("conditions") && (
        <div className="vtt-row">
          <input type="text" value={condition} maxLength={40} placeholder="Своё состояние…" onChange={(e) => setCondition(e.target.value)} />
          <button type="button" className="vtt-btn small" onClick={() => { if (condition.trim() && !t.conditions.includes(condition.trim())) patch({ conditions: [...t.conditions, condition.trim()] }); setCondition(""); }}>Добавить</button>
        </div>
      )}
      <div className="vtt-grid2">
        <label className="vtt-field">
          <span>Укрытие</span>
          <select value={t.cover} disabled={!can("cover")} onChange={(e) => patch({ cover: e.target.value as Token["cover"] })}>
            <option value="none">нет</option>
            <option value="half">полуукрытие</option>
            <option value="full">полное</option>
          </select>
        </label>
        {gm && (
          <label className="vtt-field">
            <span>Заслонка</span>
            <select value={t.obscured} onChange={(e) => patch({ obscured: e.target.value as Token["obscured"] })}>
              <option value="none">нет</option>
              <option value="light">лёгкая</option>
              <option value="heavy">полная</option>
            </select>
          </label>
        )}
        <label className="vtt-check">
          <input type="checkbox" checked={t.prone} disabled={!can("prone")} onChange={(e) => patch({ prone: e.target.checked })} /> Лежит
        </label>
        {gm && (
          <label className="vtt-check">
            <input type="checkbox" checked={t.invisible} onChange={(e) => patch({ invisible: e.target.checked })} /> Невидим
          </label>
        )}
      </div>
      <h4>Навыки</h4>
      <div className="vtt-grid2">
        {Object.entries(t.skills).map(([name, value]) => (
          <Num key={name} label={name} value={value} min={-20} max={30} onChange={(n) => patch({ skills: { ...t.skills, [name]: n } })} disabled={!can("skills")} />
        ))}
      </div>
      {can("skills") && (
        <div className="vtt-row">
          <select value={skillToAdd} onChange={(e) => setSkillToAdd(e.target.value)}>
            <option value="">Добавить навык…</option>
            {SKILLS.filter((name) => !(name in t.skills)).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <button type="button" className="vtt-btn small" onClick={() => { if (skillToAdd) patch({ skills: { ...t.skills, [skillToAdd]: 0 } }); setSkillToAdd(""); }}>Добавить</button>
        </div>
      )}
      <h4>Оружие</h4>
      {t.weapons.map((w, i) => (
        <WeaponRow
          key={w.id}
          weapon={w}
          disabled={!can("weapons")}
          onChange={(next) => patch({ weapons: t.weapons.map((x, k) => (k === i ? next : x)) })}
          onRemove={() => patch({ weapons: t.weapons.filter((_, k) => k !== i) })}
        />
      ))}
      {can("weapons") && (
        <button type="button" className="vtt-btn small" onClick={() => patch({ weapons: [...t.weapons, { id: uid(), name: "Оружие", damage: "1к6", ranged: false, range: 1, ammo: 0, ammoMax: 0, skill: "Фехтование", notes: "" }] })}>+ Оружие</button>
      )}
      <h4>Заметки</h4>
      <Area label="" value={t.notes} onChange={(v) => patch({ notes: v })} rows={3} disabled={!can("notes")} />
      <div className="vtt-row wrap">
        {gm && (
          <button type="button" className="vtt-btn" onClick={() => (inTracker
            ? s.dispatch({ type: "init:remove", payload: { tokenId: t.id } })
            : s.dispatch({ type: "init:roll", payload: { entries: [{ tokenId: t.id, value: 10 + t.reaction, d20: 10, reaction: t.reaction }] } }))}>
            {inTracker ? "Убрать из хода" : "В трекер хода"}
          </button>
        )}
        {gm && <button type="button" className="vtt-btn" onClick={duplicate}>Дублировать</button>}
        {gm && <button type="button" className="vtt-btn" onClick={() => s.dispatch({ type: "token:order", payload: { id: t.id, to: "front" } })}>Наверх</button>}
        {gm && (
          <button type="button" className="vtt-btn danger" onClick={() => { if (window.confirm(`Удалить токен «${t.name}»?`)) { s.dispatch({ type: "token:remove", payload: { id: t.id } }); ui.set({ selected: "" }); } }}>Удалить</button>
        )}
      </div>
      {t.sheet && (gm || t.owner === s.ctx.clientId) && (
        <div className="vtt-row wrap">
          <button type="button" className="vtt-btn" onClick={() => void refresh()}>Обновить из листа</button>
          <button type="button" className="vtt-btn" onClick={() => void write()}>Записать в лист</button>
        </div>
      )}
    </section>
  );
}

export function TokensPanel() {
  const s = useStore();
  const u = useUi();
  const state = s.state;
  const tokens = tokensOf(state).filter((t) => !t.stub && (s.isGm || !t.hidden));
  const selected = u.selected ? state.tokens[u.selected] : null;
  const add = () => {
    const tok = makeToken({ name: "Новый токен", kind: "npc", x: Math.floor(state.map.cols / 2), y: Math.floor(state.map.rows / 2) });
    s.dispatch({ type: "token:add", payload: { token: tok } });
    ui.set({ selected: tok.id });
  };
  return (
    <div className="vtt-panel-body">
      <div className="vtt-row wrap">
        {s.isGm && <button type="button" className="vtt-btn" onClick={add}>+ Токен</button>}
        {s.isGm && <button type="button" className="vtt-btn" onClick={() => ui.set({ modal: "presets" })}>Бестиарий</button>}
        <button type="button" className="vtt-btn" onClick={() => ui.set({ modal: "import" })}>{s.isGm ? "Из листа" : "Поделиться персонажем"}</button>
      </div>
      <ul className="vtt-token-list">
        {tokens.map((tok) => (
          <li key={tok.id}>
            <button
              type="button"
              className={"vtt-token-row" + (tok.id === u.selected ? " is-selected" : "")}
              onClick={() => { ui.set({ selected: tok.id, wall: "" }); boardApi.center(tok.x + tok.size / 2, tok.y + tok.size / 2); }}
            >
              <span className="vtt-dot" style={{ backgroundColor: tok.color, backgroundImage: tok.image ? `url(${tok.image})` : undefined }} />
              <span className="vtt-token-name">{tok.name}{tok.owner ? " · игрок" : ""}</span>
              <span className="vtt-token-hp">{tok.hp}/{tok.hpMax}</span>
            </button>
            {!s.isGm && tok.kind === "pc" && !tok.owner && (
              <button type="button" className="vtt-btn small" onClick={() => s.dispatch({ type: "token:claim", payload: { id: tok.id } })}>Взять</button>
            )}
            {!s.isGm && tok.owner === s.ctx.clientId && (
              <button type="button" className="vtt-btn small" onClick={() => s.dispatch({ type: "token:release", payload: { id: tok.id } })}>Отпустить</button>
            )}
          </li>
        ))}
      </ul>
      {!tokens.length && <p className="vtt-hint">На поле пока нет токенов. Мастер может добавить их кнопками выше.</p>}
      {selected && <TokenEditor token={selected} />}
    </div>
  );
}

/* ───────────────────────────── ход и инициатива ───────────────────────────── */

function TurnEconomy({ token }: { token: Token }) {
  const s = useStore();
  const t = s.state.turnState;
  const can = s.can({ type: "turn:update", payload: { patch: { actions: 0 } } });
  const patch = (p: Partial<typeof t>) => s.dispatch({ type: "turn:update", payload: { patch: p } });
  const repeats = Object.entries(t.repeats);
  return (
    <section className="vtt-editor">
      <h4>Ход: {token.name}</h4>
      <div className="vtt-row">
        <span>Действия</span>
        {[0, 1, 2].map((i) => (
          <button key={i} type="button" className={"vtt-pip" + (i < t.actions ? " on" : "")} disabled={!can} aria-label={`Осталось действий: ${i + 1}`} onClick={() => patch({ actions: t.actions === i + 1 ? i : i + 1 })} />
        ))}
      </div>
      <div className="vtt-row">
        <span>Реакция</span>
        <button type="button" className={"vtt-pip" + (t.reaction ? " on" : "")} disabled={!can} aria-label="Реакция" onClick={() => patch({ reaction: !t.reaction })} />
      </div>
      <div className="vtt-row">
        <span>Диагонали</span>
        {[0, 1, 2].map((i) => <span key={i} className={"vtt-pip static" + (i < t.diagonals ? " on" : "")} />)}
      </div>
      <p className="vtt-hint">Перемещено за ход: {t.moved} м. Скорость: {token.speed} м за действие перемещения.</p>
      <h4>Повторы однотипных действий</h4>
      {!repeats.length && <p className="vtt-hint">Провалов подряд пока нет.</p>}
      <ul className="vtt-repeats">
        {repeats.map(([kind, n]) => (
          <li key={kind}>
            <span>{kind}: провалов {n} — {repeatStage(n) === "dis" ? "следующее с помехой" : "следующее — провал"}</span>
            {can && <button type="button" className="vtt-btn small" aria-label="Снять один провал" onClick={() => s.dispatch({ type: "turn:repeat", payload: { kind, delta: -1 } })}>−</button>}
          </li>
        ))}
      </ul>
      {can && <button type="button" className="vtt-btn small" onClick={() => patch({ actions: LIMITS.actionsPerTurn, reaction: true, diagonals: 0, moved: 0, repeats: {} })}>Сбросить ход</button>}
    </section>
  );
}

export function TurnPanel() {
  const s = useStore();
  const state = s.state;
  const gm = s.isGm;
  const { init } = state;
  const active = init.active ? state.tokens[init.active] : null;
  const all = tokensOf(state).filter((t) => !t.stub && !t.hidden);
  const mine = all.filter((t) => t.owner === s.ctx.clientId);
  const roll = (tokens: Token[]) => {
    if (!tokens.length) return;
    const entries = tokens.map((t) => {
      const d20 = randomInt(20);
      return { tokenId: t.id, value: d20 + t.reaction, d20, reaction: t.reaction };
    });
    s.dispatch({ type: "init:roll", payload: { entries } });
    const text = "Инициатива: " + entries.map((e) => `${state.tokens[e.tokenId].name} ${e.value} (к20 ${e.d20}${e.reaction ? ` ${signed(e.reaction)}` : ""})`).join(", ") + ".";
    s.dispatch({ type: "chat:add", payload: { message: { kind: "text", visibility: "all", text } } });
  };
  return (
    <div className="vtt-panel-body">
      <div className="vtt-row wrap">
        {gm && <button type="button" className="vtt-btn" disabled={!all.length} onClick={() => roll(all)}>Бросить всем</button>}
        <button type="button" className="vtt-btn" disabled={!mine.length} onClick={() => roll(mine)}>Бросить моим</button>
        {gm && <button type="button" className="vtt-btn primary" disabled={!init.entries.length} onClick={() => s.dispatch({ type: "init:next", payload: {} })}>Следующий ход</button>}
        {gm && <button type="button" className="vtt-btn" disabled={init.turn < 0} onClick={() => s.dispatch({ type: "init:prev", payload: {} })}>Назад</button>}
        {gm && <button type="button" className="vtt-btn danger" disabled={!init.entries.length} onClick={() => { if (window.confirm("Завершить бой и очистить трекер?")) s.dispatch({ type: "init:clear", payload: {} }); }}>Завершить бой</button>}
      </div>
      <p className="vtt-hint">Раунд {init.round} · {active ? `ход: ${active.name}` : "бой не начат"}</p>
      <ol className="vtt-init-list">
        {init.entries.map((entry, i) => {
          const tok = state.tokens[entry.tokenId];
          return (
            <li key={entry.tokenId} className={i === init.turn ? "is-active" : ""}>
              <span className="vtt-init-value">{entry.value}</span>
              <span className="vtt-token-name">{tok?.name ?? "—"}</span>
              <span className="vtt-token-hp">{tok ? `${tok.hp}/${tok.hpMax}` : ""}</span>
              {gm && (
                <Num
                  label="" value={entry.value} min={-50} max={100}
                  onChange={(v) => s.dispatch({ type: "init:roll", payload: { entries: [{ tokenId: entry.tokenId, value: v, d20: Math.min(20, Math.max(1, v - entry.reaction)), reaction: entry.reaction }] } })}
                />
              )}
              {gm && <button type="button" className="vtt-btn small" aria-label="Убрать из трекера" onClick={() => s.dispatch({ type: "init:remove", payload: { tokenId: entry.tokenId } })}>×</button>}
            </li>
          );
        })}
      </ol>
      {!init.entries.length && <p className="vtt-hint">Добавьте участников: «Бросить всем» или кнопка «В трекер хода» в карточке токена.</p>}
      {active && <TurnEconomy token={active} />}
    </div>
  );
}

/* ───────────────────────────── броски ───────────────────────────── */

const Stepper = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => (
  <div className="vtt-stepper">
    <span>{label}</span>
    <button type="button" aria-label={`${label}: меньше`} onClick={() => onChange(Math.max(0, value - 1))}>−</button>
    <b>{value}</b>
    <button type="button" aria-label={`${label}: больше`} onClick={() => onChange(Math.min(LIMITS.maxDegrees, value + 1))}>+</button>
  </div>
);

export function DicePanel() {
  const s = useStore();
  const state = s.state;
  const gm = s.isGm;
  const actors = tokensOf(state).filter((t) => !t.stub && (gm || t.owner === s.ctx.clientId));
  const targets = tokensOf(state).filter((t) => !t.stub && !t.hidden);
  const [actorId, setActorId] = useState("");
  const [mode, setMode] = useState<"check" | "attack" | "damage" | "custom">("check");
  const [skill, setSkill] = useState("Фехтование");
  const [mod, setMod] = useState(0);
  const [adv, setAdv] = useState(0);
  const [dis, setDis] = useState(0);
  const [dc, setDc] = useState("");
  const [targetId, setTargetId] = useState("");
  const [weaponId, setWeaponId] = useState("");
  const [formula, setFormula] = useState("2к6+3");
  const [vis, setVis] = useState<"all" | "gm" | "whisper">("all");
  const [to, setTo] = useState("");
  const actor = actors.find((t) => t.id === actorId) || actors[0] || null;
  const weapon = actor?.weapons.find((w) => w.id === weaponId) || actor?.weapons[0] || null;
  const target = targets.find((t) => t.id === targetId) || null;
  const skillNames = useMemo(() => {
    const own = Object.keys(actor?.skills || {});
    return [...own, ...SKILLS.filter((name) => !own.includes(name))];
  }, [actor]);
  useEffect(() => { setMod(actor?.skills[skill] ?? 0); }, [actor?.id, skill]);
  const auto = mode === "attack" ? attackDegrees({ target, ranged: !!weapon?.ranged }) : { adv: 0, dis: 0, notes: [] as string[], blocked: false };
  const kind = mode === "attack" ? `attack:${weapon?.name || ""}` : `check:${skill}`;
  const repeat = repeatInfo(actor, kind);
  const totalAdv = Math.min(LIMITS.maxDegrees, auto.adv + adv);
  const totalDis = Math.min(LIMITS.maxDegrees, auto.dis + dis + (repeat.stage === "dis" ? 1 : 0));
  const gap = actor && target ? distance(actor, target) : null;
  const reach = weapon ? (weapon.range > 0 ? weapon.range : 1) : 1;
  const options: Visibility = { visibility: vis, to: vis === "whisper" ? to : "" };
  const notes = [...auto.notes];
  if (repeat.stage === "dis") notes.push("Повтор однотипного действия: второе применение — помеха");
  const outOfReach = mode === "attack" && !!weapon && gap !== null && gap > reach;
  const empty = mode === "attack" && !!weapon && weapon.ammoMax > 0 && weapon.ammo <= 0;

  const doCheck = () => {
    const value = dc.trim() === "" ? null : Number(dc);
    postRoll(checkRoll(actor, {
      type: "check", label: `${skill}${actor ? ` · ${actor.name}` : ""}`, mod, modLabel: skill,
      adv: totalAdv, dis: totalDis, dc: value !== null && Number.isFinite(value) ? value : null, repeatKind: kind, notes,
    }), options);
  };
  const doAttack = () => {
    if (!weapon || !actor) {
      s.notify("У персонажа нет оружия. Добавьте его в карточке токена.");
      return;
    }
    if (empty) {
      s.notify("Боезапас пуст: сначала перезарядка.");
      return;
    }
    const skillName = weapon.skill || (weapon.ranged ? "Стрельба" : "Фехтование");
    const attackNotes = [...notes];
    if (gap !== null) attackNotes.push(`Дистанция: ${gap} м`);
    postRoll(attackRoll(actor, target, weapon, { mod: actor.skills[skillName] ?? 0, modLabel: skillName, adv: totalAdv, dis: totalDis, repeatKind: kind, notes: attackNotes }), options);
    if (weapon.ammoMax > 0) {
      const next = { ...weapon, ammo: Math.max(0, weapon.ammo - 1) };
      s.dispatch({ type: "token:update", payload: { id: actor.id, patch: { weapons: actor.weapons.map((w) => (w.id === weapon.id ? next : w)) } } });
    }
  };
  const doFail = () => {
    s.dispatch({ type: "chat:add", payload: { message: { kind: "text", visibility: vis, to: options.to, text: `${actor?.name || "Персонаж"}: третье однотипное действие — автоматический провал.` } } });
    s.dispatch({ type: "turn:repeat", payload: { kind, delta: 1 } });
  };
  const doDice = (type: "damage" | "custom") => {
    const spec = parseDice(formula);
    if (!spec) {
      s.notify("Не удалось разобрать кости. Пример: 2к6+3");
      return;
    }
    postRoll(diceRoll(actor, type, spec, type === "damage" ? `Урон ${formula}` : formula), options);
  };
  const reload = () => {
    if (!actor || !weapon) return;
    const next = { ...weapon, ammo: weapon.ammoMax };
    s.dispatch({ type: "token:update", payload: { id: actor.id, patch: { weapons: actor.weapons.map((w) => (w.id === weapon.id ? next : w)) } } });
    if (state.init.active === actor.id) s.dispatch({ type: "turn:update", payload: { patch: { actions: Math.max(0, state.turnState.actions - 2) } } });
    s.notify("Перезарядка: боезапас восстановлен, потрачено 2 действия.");
  };

  return (
    <div className="vtt-panel-body">
      <label className="vtt-field">
        <span>Кто бросает</span>
        <select value={actor?.id || ""} onChange={(e) => setActorId(e.target.value)}>
          {!actors.length && <option value="">нет доступных токенов</option>}
          {actors.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <div className="vtt-seg" role="tablist">
        {([["check", "Проверка"], ["attack", "Атака"], ["damage", "Урон"], ["custom", "Формула"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "on" : ""} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {mode === "check" && (
        <>
          <label className="vtt-field">
            <span>Навык</span>
            <select value={skill} onChange={(e) => setSkill(e.target.value)}>
              {skillNames.map((name) => <option key={name} value={name}>{name}{actor?.skills[name] !== undefined ? ` (${signed(actor.skills[name])})` : ""}</option>)}
            </select>
          </label>
          <div className="vtt-grid2">
            <Num label="Модификатор" value={mod} min={-50} max={50} onChange={setMod} />
            <label className="vtt-field">
              <span>Сложность</span>
              <input type="number" min={0} max={60} value={dc} placeholder="не задана" onChange={(e) => setDc(e.target.value)} />
            </label>
          </div>
          <div className="vtt-row wrap">
            {[8, 13, 19].map((value) => <button key={value} type="button" className="vtt-btn small" onClick={() => setDc(String(value))}>{value}</button>)}
            <button type="button" className="vtt-btn small" onClick={() => setDc("")}>Без сложности</button>
          </div>
        </>
      )}
      {mode === "attack" && (
        <>
          <label className="vtt-field">
            <span>Оружие</span>
            <select value={weapon?.id || ""} onChange={(e) => setWeaponId(e.target.value)}>
              {!actor?.weapons.length && <option value="">у персонажа нет оружия</option>}
              {actor?.weapons.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.damage}{w.ammoMax ? ` · ${w.ammo}/${w.ammoMax}` : ""}</option>)}
            </select>
          </label>
          <label className="vtt-field">
            <span>Цель</span>
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">без цели</option>
              {targets.filter((t) => t.id !== actor?.id).map((t) => <option key={t.id} value={t.id}>{t.name} · Уклонение {t.evasion}</option>)}
            </select>
          </label>
          {gap !== null && <p className={"vtt-hint" + (outOfReach ? " warn" : "")}>Дистанция: {gap} м{outOfReach ? ` — дальше досягаемости (${reach} м)` : ""}</p>}
          {auto.blocked && <p className="vtt-hint warn">Полная заслонка: дальняя атака невозможна.</p>}
          {empty && (
            <div className="vtt-row">
              <p className="vtt-hint warn">Боезапас пуст.</p>
              <button type="button" className="vtt-btn small" onClick={reload}>Перезарядка (2 действия)</button>
            </div>
          )}
        </>
      )}
      {(mode === "damage" || mode === "custom") && (
        <Text label="Кости" value={formula} onChange={setFormula} maxLength={20} placeholder="2к6+3" />
      )}
      <div className="vtt-row wrap">
        <Stepper label="Преимущество" value={adv} onChange={setAdv} />
        <Stepper label="Помеха" value={dis} onChange={setDis} />
      </div>
      {(mode === "check" || mode === "attack") && (
        <p className="vtt-hint">Итог: к20 {mod ? signed(mod) : ""}{totalAdv ? ` + ${totalAdv}к6` : ""}{totalDis ? ` − ${totalDis}к6` : ""}</p>
      )}
      {notes.map((n, i) => <p key={i} className="vtt-hint">{n}</p>)}
      {repeat.stage === "fail" && <p className="vtt-hint warn">Это третье однотипное действие в ходу: автоматический провал.</p>}
      <label className="vtt-field">
        <span>Кому видно</span>
        <select value={vis} onChange={(e) => setVis(e.target.value as typeof vis)}>
          <option value="all">Всем</option>
          <option value="gm">Только Мастеру</option>
          {gm && <option value="whisper">Шёпот игроку</option>}
        </select>
      </label>
      {vis === "whisper" && (
        <label className="vtt-field">
          <span>Игрок</span>
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">выберите игрока</option>
            {s.clients.filter((c) => c.role === "player" && c.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      {mode === "check" && (repeat.stage === "fail"
        ? <button type="button" className="vtt-btn danger" onClick={doFail}>Записать провал</button>
        : <button type="button" className="vtt-btn primary" onClick={doCheck}>Бросить проверку</button>)}
      {mode === "attack" && (repeat.stage === "fail"
        ? <button type="button" className="vtt-btn danger" onClick={doFail}>Записать провал</button>
        : <button type="button" className="vtt-btn primary" disabled={auto.blocked} onClick={doAttack}>Атаковать</button>)}
      {mode === "damage" && <button type="button" className="vtt-btn primary" onClick={() => doDice("damage")}>Бросить урон</button>}
      {mode === "custom" && <button type="button" className="vtt-btn primary" onClick={() => doDice("custom")}>Бросить</button>}
      <p className="vtt-hint">В чате можно написать «/r 2к6+3» для быстрого броска.</p>
    </div>
  );
}

/* ───────────────────────────── чат ───────────────────────────── */

const OUTCOME: Record<string, string> = { miss: "промах", half: "половина урона", full: "полный урон" };

function RollCard({ message: m }: { message: ChatMessage }) {
  const s = useStore();
  const roll = m.roll;
  if (!roll) return null;
  const canMark = (s.isGm || m.authorId === s.ctx.clientId) && roll.type === "check" && roll.dc === null && !m.outcome;
  const mark = (outcome: "success" | "fail") => s.dispatch({ type: "chat:update", payload: { id: m.id, patch: { outcome } } });
  const d = roll.damage;
  return (
    <div className={"vtt-roll" + (roll.crit ? " crit" : "") + (roll.fumble ? " fumble" : "")}>
      <div className="vtt-roll-head">
        {roll.type === "attack" ? `Атака${roll.weaponName ? ` · ${roll.weaponName}` : ""}${roll.targetName ? ` → ${roll.targetName}` : ""}` : roll.label || "Бросок"}
        {roll.repeat !== "normal" && <span className="vtt-tag">повтор</span>}
      </div>
      <div className="vtt-roll-formula">{formulaText(roll)}</div>
      {roll.dc !== null && (
        <div className={roll.success === "success" ? "good" : "bad"}>
          Сложность {roll.dc}: {roll.success === "success" ? "успех" : "провал"}
          {m.outcome && m.outcome !== roll.success ? ` · отмечено: ${m.outcome === "success" ? "успех" : "провал"}` : ""}
        </div>
      )}
      {m.outcome && roll.dc === null && <div className={m.outcome === "success" ? "good" : "bad"}>Отмечено: {m.outcome === "success" ? "успех" : "провал"}</div>}
      {roll.type === "attack" && roll.evasion !== null && (
        <div className={roll.outcome === "miss" ? "bad" : "good"}>
          Уклонение {roll.evasion}: {OUTCOME[roll.outcome]}{roll.crit ? " · критическое попадание" : ""}{roll.fumble ? " · критический провал" : ""}
        </div>
      )}
      {d && (
        <div className="vtt-roll-damage">
          Урон {d.dice}: {d.rolls.join(" + ") || "—"} = {d.base}
          {d.afterHit !== d.base ? ` → половина ${d.afterHit}` : ""}
          {d.cover === "half" ? ` → полуукрытие ${d.afterCover}` : ""}
          {d.absorbed ? ` → поглощение ${d.absorbed}` : ""}
          {d.ignored ? " → полное укрытие: урон игнорируется" : ""}
          {` → итого ${d.final}`}
        </div>
      )}
      {roll.notes.map((n, i) => <div key={i} className="vtt-roll-note">{n}</div>)}
      <div className="vtt-row wrap">
        {d && !m.applied && canApplyDamage(m) && <button type="button" className="vtt-btn small primary" onClick={() => applyDamage(m)}>Применить урон</button>}
        {m.applied && <span className="vtt-tag">Применено: {m.applied.text}</span>}
        {canMark && <button type="button" className="vtt-btn small" onClick={() => mark("success")}>Успех</button>}
        {canMark && <button type="button" className="vtt-btn small" onClick={() => mark("fail")}>Провал</button>}
      </div>
    </div>
  );
}

function Message({ message: m }: { message: ChatMessage }) {
  const time = new Date(m.t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  if (m.kind === "system") return <li className="vtt-msg system">{m.text}</li>;
  const hidden = m.visibility === "gm" ? "только Мастеру" : m.visibility === "whisper" ? "шёпот" : "";
  return (
    <li className={"vtt-msg " + m.kind}>
      <div className="vtt-msg-head">
        <b className={m.authorRole === "gm" ? "gm" : ""}>{m.authorName}</b>
        <span>{time}</span>
        {hidden && <span className="vtt-tag">{hidden}</span>}
      </div>
      {m.kind === "roll" ? <RollCard message={m} /> : <p>{m.text}</p>}
    </li>
  );
}

export function ChatPanel() {
  const s = useStore();
  const gm = s.isGm;
  const [text, setText] = useState("");
  const [vis, setVis] = useState<"all" | "gm" | "whisper">("all");
  const [to, setTo] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.state.chat.length]);
  const send = () => {
    const value = text.trim();
    if (!value) return;
    const options: Visibility = { visibility: vis, to: vis === "whisper" ? to : "" };
    if (value.startsWith("/r ") && rollFormula(value.slice(3), null, options)) {
      setText("");
      return;
    }
    s.dispatch({ type: "chat:add", payload: { message: { kind: "text", visibility: vis, to: options.to, text: value } } });
    setText("");
  };
  return (
    <div className="vtt-panel-body vtt-chat">
      <ul className="vtt-chat-list" ref={listRef}>
        {s.state.chat.map((m) => <Message key={m.id} message={m} />)}
        {!s.state.chat.length && <li className="vtt-msg system">Сообщений пока нет.</li>}
      </ul>
      <div className="vtt-chat-input">
        <textarea
          rows={2} value={text} maxLength={4000} placeholder="Сообщение или /r 2к6+3"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <div className="vtt-row">
          <select value={vis} onChange={(e) => setVis(e.target.value as typeof vis)} aria-label="Кому видно">
            <option value="all">Всем</option>
            <option value="gm">Мастеру</option>
            {gm && <option value="whisper">Шёпот</option>}
          </select>
          {vis === "whisper" && (
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Игрок">
              <option value="">игрок…</option>
              {s.clients.filter((c) => c.role === "player" && c.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button type="button" className="vtt-btn primary" onClick={send}>Отправить</button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── заметки и раздатки ───────────────────────────── */

export function NotesPanel() {
  const s = useStore();
  return (
    <div className="vtt-panel-body">
      <Area label="Общие заметки" value={s.state.notes.shared} onChange={(v) => s.dispatch({ type: "notes:update", payload: { shared: v } })} rows={10} placeholder="Видны всем участникам стола." />
      {s.isGm && <Area label="Заметки Мастера" value={s.state.notes.gm} onChange={(v) => s.dispatch({ type: "notes:update", payload: { gm: v } })} rows={10} placeholder="Видны только вам." />}
    </div>
  );
}

export function HandoutsPanel() {
  const s = useStore();
  const gm = s.isGm;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const addImage = async (file: File) => {
    try {
      const url = await uploadImage(file);
      s.dispatch({ type: "handout:add", payload: { handout: { id: uid(), title: title.trim() || file.name, kind: "image", url, text: "", visible: false, createdAt: Date.now() } } });
      setTitle("");
    } catch (error) {
      s.notify(message(error));
    }
  };
  const addText = () => {
    if (!text.trim()) return;
    s.dispatch({ type: "handout:add", payload: { handout: { id: uid(), title: title.trim() || "Раздатка", kind: "text", url: "", text, visible: false, createdAt: Date.now() } } });
    setTitle("");
    setText("");
  };
  return (
    <div className="vtt-panel-body">
      {gm && (
        <section className="vtt-editor">
          <h4>Новая раздатка</h4>
          <Text label="Название" value={title} onChange={setTitle} maxLength={120} />
          <div className="vtt-row wrap">
            <label className="vtt-btn small file">
              Картинка
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void addImage(file); e.currentTarget.value = ""; }} />
            </label>
            <button type="button" className="vtt-btn small" onClick={addText}>Текст</button>
          </div>
          <Area label="" value={text} onChange={setText} rows={4} placeholder="Текст раздатки…" />
        </section>
      )}
      <ul className="vtt-handouts">
        {s.state.handouts.map((h: Handout) => (
          <li key={h.id}>
            <button type="button" className="vtt-token-row" onClick={() => ui.set({ modal: "handout", handout: h.id })}>
              <span className="vtt-token-name">{h.title}</span>
              <span className="vtt-token-hp">{h.kind === "image" ? "картинка" : "текст"}{gm ? (h.visible ? " · видна" : " · скрыта") : ""}</span>
            </button>
            {gm && (
              <button type="button" className="vtt-btn small" onClick={() => s.dispatch({ type: "handout:update", payload: { id: h.id, patch: { visible: !h.visible } } })}>
                {h.visible ? "Скрыть" : "Показать"}
              </button>
            )}
            {gm && <button type="button" className="vtt-btn small danger" onClick={() => s.dispatch({ type: "handout:remove", payload: { id: h.id } })}>×</button>}
          </li>
        ))}
      </ul>
      {!s.state.handouts.length && <p className="vtt-hint">{gm ? "Раздаток пока нет." : "Мастер ещё не показывал раздаток."}</p>}
    </div>
  );
}

/* ───────────────────────────── панель ───────────────────────────── */

const TABS: { id: PanelId; label: string }[] = [
  { id: "tokens", label: "Токены" },
  { id: "turn", label: "Ход" },
  { id: "dice", label: "Броски" },
  { id: "chat", label: "Чат" },
  { id: "notes", label: "Заметки" },
  { id: "handouts", label: "Раздатки" },
];

export function SidePanel() {
  const u = useUi();
  return (
    <aside className={"vtt-side" + (u.drawer ? " is-open" : "")}>
      <nav className="vtt-tabs" role="tablist" aria-label="Разделы стола">
        {TABS.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={u.panel === tab.id} className={u.panel === tab.id ? "on" : ""} onClick={() => ui.set({ panel: tab.id })}>{tab.label}</button>
        ))}
      </nav>
      {u.panel === "tokens" && <TokensPanel />}
      {u.panel === "turn" && <TurnPanel />}
      {u.panel === "dice" && <DicePanel />}
      {u.panel === "chat" && <ChatPanel />}
      {u.panel === "notes" && <NotesPanel />}
      {u.panel === "handouts" && <HandoutsPanel />}
    </aside>
  );
}
