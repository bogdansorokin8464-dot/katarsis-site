// Модальные окна стола: настройки, приглашение, импорт листов, бестиарий, раздатка, справка.
import { useEffect, useState } from "react";
import { NPC_PRESETS, makeToken, validateState } from "../../shared/vtt-core.mjs";
import type { Handout, NpcPreset } from "../../shared/vtt-core.mjs";
import { Text } from "./fields";
import { getLayout, parseSnapshots, readCollection, roomImage, sharedSheet, summarize, tokenFromSummary, type SheetEntry, type SheetSummary, type Snapshot } from "./sheets";
import { uploadImage, useStore } from "./store";
import { boardApi, ui, useUi } from "./ui";

const message = (error: unknown) => (error instanceof Error ? error.message : "Не удалось выполнить действие.");

function Field({ label, value, onChange, min, max }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <label className="vtt-field">
      <span>{label}</span>
      <input type="number" value={value} min={min} max={max} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
}

/** Размеры картинки: без них фон нельзя разложить по клеткам. */
function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1000, h: img.naturalHeight || 1000 });
    img.onerror = () => reject(new Error("Не удалось прочитать размер картинки."));
    img.src = url;
  });
}

function SettingsModal() {
  const s = useStore();
  const { map, fog, rules } = s.state;
  const gm = s.isGm;
  const patchMap = (patch: Record<string, unknown>) => s.dispatch({ type: "map:update", payload: { patch } });
  const patchFog = (patch: Record<string, unknown>) => s.dispatch({ type: "fog:update", payload: { patch } });
  const setBackground = async (url: string) => {
    try {
      const size = await imageSize(url);
      const cellPx = Math.max(size.w / map.cols, size.h / map.rows);
      s.dispatch({ type: "map:bg", payload: { bg: { url, w: size.w, h: size.h, cellPx, offX: 0, offY: 0, opacity: 1 } } });
      s.notify("Карта добавлена. Инструмент «Калибровка карты» выставит точный масштаб.");
    } catch (error) {
      s.notify(message(error));
    }
  };
  const exportTable = () => {
    const blob = new Blob([JSON.stringify(s.state)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `katarsis-table-${s.roomId || "local"}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  const importTable = async (file: File) => {
    try {
      const next = validateState(JSON.parse(await file.text()));
      if (!window.confirm("Заменить стол содержимым файла? Текущие токены, рисунки и чат будут потеряны.")) return;
      s.dispatch({ type: "state:replace", payload: { state: next } });
      ui.set({ selected: "", wall: "" });
      s.notify("Стол загружен из файла.");
    } catch (error) {
      s.notify(message(error));
    }
  };
  if (!gm) {
    return (
      <>
        <h2>Настройки стола</h2>
        <p className="vtt-hint">Вы: {s.ctx.name} · игрок · {s.mode === "local" ? "локальный стол" : s.status === "online" ? "в сети" : "переподключение"}</p>
        <p className="vtt-hint">Клавиши: V выбор, M линейка, P путь, L линия, A стрелка, R прямоугольник, C круг, T текст, G пинг, 0 — вписать поле, колесо — масштаб, пробел или средняя кнопка — двигать поле.</p>
        <button type="button" className="vtt-btn" onClick={exportTable}>Сохранить стол в файл</button>
      </>
    );
  }
  return (
    <>
      <h2>Настройки стола</h2>
      <h4>Поле</h4>
      <div className="vtt-grid2">
        <Field label="Ширина, клеток" value={map.cols} min={2} max={120} onChange={(n) => patchMap({ cols: Math.min(120, Math.max(2, n)) })} />
        <Field label="Высота, клеток" value={map.rows} min={2} max={120} onChange={(n) => patchMap({ rows: Math.min(120, Math.max(2, n)) })} />
        <label className="vtt-field">
          <span>Цвет поля</span>
          <input type="color" value={map.bgColor} onChange={(e) => patchMap({ bgColor: e.target.value })} />
        </label>
        <label className="vtt-field">
          <span>Цвет сетки</span>
          <input type="color" value={map.gridColor} onChange={(e) => patchMap({ gridColor: e.target.value })} />
        </label>
      </div>
      <label className="vtt-check"><input type="checkbox" checked={map.grid} onChange={(e) => patchMap({ grid: e.target.checked })} /> Показывать сетку</label>
      <label className="vtt-check"><input type="checkbox" checked={map.names} onChange={(e) => patchMap({ names: e.target.checked })} /> Подписи и состояния токенов</label>
      <h4>Карта</h4>
      <div className="vtt-row wrap">
        <label className="vtt-btn file">
          Загрузить карту
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => {
            const file = e.target.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            void uploadImage(file).then(setBackground).catch((error) => s.notify(message(error)));
          }} />
        </label>
        {map.bg && <button type="button" className="vtt-btn" onClick={() => s.dispatch({ type: "map:bg", payload: { bg: null } })}>Убрать карту</button>}
      </div>
      {map.bg && (
        <div className="vtt-grid2">
          <Field label="Масштаб, пикселей на клетку" value={Math.round(map.bg.cellPx * 10) / 10} min={1} max={10000} onChange={(n) => patchMap({ bg: { ...map.bg, cellPx: Math.max(1, n) } })} />
          <Field label="Прозрачность, %" value={Math.round(map.bg.opacity * 100)} min={5} max={100} onChange={(n) => patchMap({ bg: { ...map.bg, opacity: Math.min(1, Math.max(0.05, n / 100)) } })} />
        </div>
      )}
      <h4>Туман войны</h4>
      <label className="vtt-check"><input type="checkbox" checked={fog.enabled} onChange={(e) => patchFog({ enabled: e.target.checked })} /> Включить туман</label>
      <label className="vtt-check"><input type="checkbox" checked={fog.vision} onChange={(e) => patchFog({ vision: e.target.checked })} /> Обзор героев: видно вокруг них</label>
      <label className="vtt-check"><input type="checkbox" checked={fog.sticky} onChange={(e) => patchFog({ sticky: e.target.checked })} /> Запоминать открытые клетки</label>
      <div className="vtt-row">
        <Field label="Дальность обзора, клеток" value={fog.radius} min={1} max={60} onChange={(n) => patchFog({ radius: Math.min(60, Math.max(1, n)) })} />
        <button type="button" className="vtt-btn" onClick={() => patchFog({ radius: fog.radius, applyRadius: true })}>Применить ко всем героям</button>
      </div>
      <div className="vtt-row wrap">
        <button type="button" className="vtt-btn" onClick={() => { if (window.confirm("Показать всю карту?")) s.dispatch({ type: "fog:all", payload: { reveal: true } }); }}>Показать всё</button>
        <button type="button" className="vtt-btn" onClick={() => { if (window.confirm("Скрыть всю карту?")) s.dispatch({ type: "fog:all", payload: { reveal: false } }); }}>Скрыть всё</button>
      </div>
      <h4>Правила</h4>
      <label className="vtt-check"><input type="checkbox" checked={rules.trackMovement} onChange={(e) => patchMap({ rules: { trackMovement: e.target.checked } })} /> Считать перемещение: каждый перенос токена — действие перемещения</label>
      <label className="vtt-check"><input type="checkbox" checked={rules.enforceSpeed} onChange={(e) => patchMap({ rules: { enforceSpeed: e.target.checked } })} /> Строгий режим: запрещать ход дальше скорости и без действий</label>
      <h4>Файл стола</h4>
      <div className="vtt-row wrap">
        <button type="button" className="vtt-btn" onClick={exportTable}>Сохранить стол в файл</button>
        <label className="vtt-btn file">
          Загрузить стол из файла
          <input type="file" accept="application/json,.json" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void importTable(file); e.currentTarget.value = ""; }} />
        </label>
      </div>
      <h4>Очистка</h4>
      <div className="vtt-row wrap">
        <button type="button" className="vtt-btn" onClick={() => { if (window.confirm("Очистить все рисунки?")) s.dispatch({ type: "draw:clear", payload: {} }); }}>Очистить рисунки</button>
        <button type="button" className="vtt-btn" onClick={() => { if (window.confirm("Удалить все стены?")) s.dispatch({ type: "fog:wall:clear", payload: {} }); }}>Удалить стены</button>
        <button type="button" className="vtt-btn danger" onClick={() => {
          if (!window.confirm("Удалить все токены?")) return;
          for (const id of [...s.state.order]) s.dispatch({ type: "token:remove", payload: { id } });
          ui.set({ selected: "" });
        }}>Удалить все токены</button>
        <button type="button" className="vtt-btn danger" onClick={() => { if (window.confirm("Сбросить весь стол: поле, токены, рисунки, туман, чат?")) { s.dispatch({ type: "state:reset", payload: {} }); ui.set({ selected: "", wall: "" }); } }}>Сбросить стол</button>
      </div>
      <h4>Подключение</h4>
      <p className="vtt-hint">Вы: {s.ctx.name} · Мастер · {s.mode === "local" ? "локальный стол" : s.status === "online" ? "в сети" : "переподключение"}</p>
    </>
  );
}

function InviteModal() {
  const s = useStore();
  const [copied, setCopied] = useState("");
  const base = window.location.origin + "/vtt/?room=" + s.roomId;
  const gmLink = base + "&key=" + encodeURIComponent(s.session?.key || "");
  const copy = (what: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(() => setCopied(what)).catch(() => setCopied(""));
  };
  if (s.mode === "local") {
    return (
      <>
        <h2>Пригласить игроков</h2>
        <p className="vtt-hint">Это локальный стол без сети: он хранится только в этом браузере. Чтобы играть вместе, создайте комнату на сайте с облачными комнатами или на собственном сервере стола.</p>
      </>
    );
  }
  return (
    <>
      <h2>Пригласить игроков</h2>
      <p className="vtt-hint">Комната: <b>{s.state.meta.name}</b> · код <b>{s.roomId}</b>. Игроки открывают ссылку на этом же сервере.</p>
      <label className="vtt-field">
        <span>Ссылка для игроков</span>
        <div className="vtt-row"><input type="text" readOnly value={base} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="vtt-btn small" onClick={() => copy("player", base)}>Копировать</button></div>
      </label>
      {s.isGm && s.session?.key && (
        <label className="vtt-field">
          <span>Ссылка Мастера (с ключом — не показывайте игрокам)</span>
          <div className="vtt-row"><input type="text" readOnly value={gmLink} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="vtt-btn small" onClick={() => copy("gm", gmLink)}>Копировать</button></div>
        </label>
      )}
      {copied && <p className="vtt-hint good">Скопировано.</p>}
      <h4>Участники</h4>
      <ul className="vtt-clients">
        {s.clients.map((c) => <li key={c.id || c.name}><span>{c.name}</span><span>{c.role === "gm" ? "Мастер" : "игрок"}{c.online ? "" : " · не в сети"}</span></li>)}
      </ul>
    </>
  );
}

function ImportModal() {
  const s = useStore();
  const [list, setList] = useState<(SheetSummary & { snapshot: Snapshot })[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (sum: SheetSummary & { snapshot: Snapshot }) => {
    try {
      const snapshot = sharedSheet(sum.snapshot);
      const count = s.state.order.length;
      const image = await roomImage(sum.photo);
      const tok = tokenFromSummary(sum, 2 + (count % 8) * 2, 2 + Math.floor(count / 8) * 2, image);
      if (tok.sheet) tok.sheet.snapshot = snapshot;
      const action = { type: s.isGm ? "token:add" : "token:join", payload: { token: tok } };
      if (!s.can(action)) throw new Error("Не удалось добавить героя: проверьте лимит персонажей в комнате.");
      s.dispatch(action);
      ui.set({ modal: "", selected: tok.id, panel: "tokens" });
      boardApi.center(tok.x + 0.5, tok.y + 0.5);
    } catch (err) {
      setError(message(err));
    }
  };
  const load = async (entries: SheetEntry[]) => {
    const layout = await getLayout();
    setList(entries.map((entry) => ({ ...summarize(entry.snapshot, layout, entry.id), snapshot: entry.snapshot })));
  };
  const fromCollection = async () => {
    setBusy(true);
    setError("");
    try {
      const entries = await readCollection();
      if (!entries.length) setError("В этом браузере нет сохранённых персонажей. Откройте /play/, сохраните лист и повторите — или загрузите JSON-файл.");
      await load(entries);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const fromFile = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      await load(parseSnapshots(await file.text()));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void fromCollection(); }, []);
  return (
    <>
      <h2>Персонажи из листов</h2>
      <p className="vtt-hint">При добавлении поля и отметки листа отправляются в комнату и становятся видны Мастеру. Портрет загружается отдельно. После изменений в листе нажмите «Обновить из листа» у токена; изменения здоровья со стола можно записать обратно.</p>
      <div className="vtt-row wrap">
        <button type="button" className="vtt-btn" disabled={busy} onClick={() => void fromCollection()}>Обновить список</button>
        <label className="vtt-btn file">
          Загрузить JSON
          <input type="file" accept="application/json,.json" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void fromFile(file); e.currentTarget.value = ""; }} />
        </label>
      </div>
      {error && <p className="vtt-hint warn">{error}</p>}
      <ul className="vtt-sheet-list">
        {list.map((sum, i) => (
          <li key={sum.characterId || `${sum.name}-${i}`}>
            <span className="vtt-dot" style={{ backgroundImage: sum.photo ? `url(${sum.photo})` : undefined }} />
            <div>
              <b>{sum.name}</b>
              <small>{sum.vocation || sum.omen || "без призвания"} · ФЗ {sum.hp}/{sum.hpMax} · МЗ {sum.mh}/{sum.mhMax} · Укл. {sum.evasion} · Скор. {sum.speed} м · оружия: {sum.weapons.length}</small>
            </div>
            <button type="button" className="vtt-btn small primary" onClick={() => void add(sum)}>На поле</button>
          </li>
        ))}
      </ul>
      {!busy && !error && !list.length && <p className="vtt-hint">Сохранённых листов не найдено.</p>}
    </>
  );
}

function PresetsModal() {
  const s = useStore();
  const [count, setCount] = useState(1);
  const add = (preset: NpcPreset, n: number) => {
    for (let i = 0; i < n; i++) {
      const slot = s.state.order.length + i;
      const tok = makeToken({
        name: n > 1 ? `${preset.name} ${i + 1}` : preset.name,
        kind: "npc",
        x: 2 + (slot % 8) * 2,
        y: 2 + Math.floor(slot / 8) * 2,
        color: "#7a3b36",
        image: preset.image,
        hp: preset.hpMax, hpMax: preset.hpMax, mh: preset.mhMax, mhMax: preset.mhMax, mhFloor: preset.mhFloor,
        evasion: preset.evasion, speed: preset.speed,
        notes: `${preset.role} · ${preset.faction}`,
      });
      s.dispatch({ type: "token:add", payload: { token: tok } });
    }
    ui.set({ modal: "", panel: "tokens" });
  };
  return (
    <>
      <h2>Бестиарий и заготовки</h2>
      <p className="vtt-hint">Готовые противники из учебной стычки. Любой токен затем правьте вручную.</p>
      <div className="vtt-row">
        <span>Сколько</span>
        <input type="number" min={1} max={12} value={count} onChange={(e) => setCount(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} />
      </div>
      <ul className="vtt-sheet-list">
        {NPC_PRESETS.map((preset) => (
          <li key={preset.id}>
            <span className="vtt-dot" style={{ backgroundImage: `url(${preset.image})` }} />
            <div>
              <b>{preset.name}</b>
              <small>{preset.faction} · {preset.role} · ФЗ {preset.hpMax} · МЗ {preset.mhMax} · Укл. {preset.evasion} · Скор. {preset.speed} м</small>
            </div>
            <button type="button" className="vtt-btn small primary" onClick={() => add(preset, count)}>Добавить</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function HandoutModal() {
  const s = useStore();
  const u = useUi();
  const h: Handout | undefined = s.state.handouts.find((x) => x.id === u.handout);
  if (!h) return <><h2>Раздатка</h2><p className="vtt-hint">Раздатка не найдена.</p></>;
  const gm = s.isGm;
  const edit = (p: Partial<Handout>) => s.dispatch({ type: "handout:update", payload: { id: h.id, patch: p } });
  return (
    <>
      {gm ? <Text label="Название" value={h.title} onChange={(v) => edit({ title: v })} maxLength={120} /> : <h2>{h.title}</h2>}
      {h.kind === "image" ? <img className="vtt-handout-image" src={h.url} alt={h.title} /> : <p className="vtt-handout-text">{h.text}</p>}
      {gm && (
        <div className="vtt-row wrap">
          <button type="button" className="vtt-btn" onClick={() => edit({ visible: !h.visible })}>{h.visible ? "Скрыть от игроков" : "Показать игрокам"}</button>
          <button type="button" className="vtt-btn danger" onClick={() => { s.dispatch({ type: "handout:remove", payload: { id: h.id } }); ui.set({ modal: "" }); }}>Удалить</button>
        </div>
      )}
    </>
  );
}

function HelpModal() {
  return (
    <>
      <h2>Справка</h2>
      <h4>Поле</h4>
      <p className="vtt-hint">Колесо мыши — масштаб, средняя кнопка или пробел — двигать поле, 0 — вписать поле. Перетаскивайте токены; они встают по клеткам (Alt — свободно).</p>
      <h4>Инструменты</h4>
      <p className="vtt-hint">Выбор (V), линейка (M), путь (P), линия (L), стрелка (A), прямоугольник (R), круг (C), текст (T), пинг (G). Мастеру: открыть туман (F), скрыть туман (H), стена (W), кисть тумана, калибровка карты. Delete — удалить выбранный токен или стену, Esc — отмена.</p>
      <h4>Ход и бои</h4>
      <p className="vtt-hint">Инициатива — к20 + Реакция, один раз за бой. В ходу 3 действия и 1 реакция. Повтор однотипного действия даёт помеху, третье — автоматический провал.</p>
      <h4>Атака</h4>
      <p className="vtt-hint">Результат сравнивается с Уклонением цели: на 2 меньше — промах, ±1 — половина урона, на 2 больше — полный урон. Натуральная 20 — крит, 1 — промах.</p>
      <h4>Чат</h4>
      <p className="vtt-hint">Команда «/r 2к6+3» бросает кости. Сообщения можно писать только Мастеру или шёпотом.</p>
    </>
  );
}

export function Modals() {
  const u = useUi();
  if (!u.modal) return null;
  const close = () => ui.set({ modal: "" });
  return (
    <div className="vtt-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="vtt-modal" role="dialog" aria-modal="true">
        <button type="button" className="vtt-modal-close" aria-label="Закрыть" onClick={close}>×</button>
        {u.modal === "settings" && <SettingsModal />}
        {u.modal === "invite" && <InviteModal />}
        {u.modal === "import" && <ImportModal />}
        {u.modal === "presets" && <PresetsModal />}
        {u.modal === "handout" && <HandoutModal />}
        {u.modal === "help" && <HelpModal />}
      </div>
    </div>
  );
}
