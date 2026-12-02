// Оболочка виртуального стола: лобби, панель инструментов, поле, боковая панель, модальные окна.
import { useEffect, useRef, useState } from "react";
import { Board } from "./board";
import { Modals } from "./modals";
import { SidePanel } from "./panels";
import { PartyView } from "./party";
import { apiCreateRoom, apiRoom, loadSaved, store, useStore, type Session } from "./store";
import { boardApi, ui, useUi, type ToolId } from "./ui";

const COLORS = ["#c5a15e", "#f7f6f2", "#d66054", "#8fd19e", "#7fc4e8", "#b48be0", "#4b2a59", "#111111"];
const WIDTHS: { value: number; label: string }[] = [
  { value: 0.06, label: "Тонкая" },
  { value: 0.12, label: "Обычная" },
  { value: 0.22, label: "Толстая" },
  { value: 0.4, label: "Очень толстая" },
];
const message = (error: unknown) => (error instanceof Error ? error.message : "Не удалось выполнить действие.");

const TOOLS: { id: ToolId; label: string; key: string; gm?: boolean }[] = [
  { id: "select", label: "Выбор", key: "V" },
  { id: "measure", label: "Линейка", key: "M" },
  { id: "path", label: "Путь", key: "P" },
  { id: "line", label: "Линия", key: "L" },
  { id: "arrow", label: "Стрелка", key: "A" },
  { id: "rect", label: "Прямоугольник", key: "R" },
  { id: "circle", label: "Круг", key: "C" },
  { id: "text", label: "Текст", key: "T" },
  { id: "ping", label: "Пинг", key: "G" },
  { id: "fog-reveal", label: "Открыть туман", key: "F", gm: true },
  { id: "fog-hide", label: "Скрыть туман", key: "H", gm: true },
  { id: "fog-brush-reveal", label: "Кисть: открыть", key: "", gm: true },
  { id: "fog-brush-hide", label: "Кисть: скрыть", key: "", gm: true },
  { id: "wall", label: "Стена", key: "W", gm: true },
  { id: "calibrate", label: "Калибровка карты", key: "", gm: true },
];

const join = (session: Session) => {
  store.connect(session).catch((error: unknown) => store.notify(message(error)));
};

function Lobby() {
  const s = useStore();
  const saved = loadSaved();
  const [name, setName] = useState(saved.name);
  const [room, setRoom] = useState(saved.lastRoom);
  const [key, setKey] = useState("");
  const [role, setRole] = useState<"gm" | "player">("gm");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const enter = async () => {
    const cleanName = name.trim() || (role === "gm" ? "Мастер" : "Игрок");
    const code = room.trim().toUpperCase();
    setBusy(true);
    setError("");
    try {
      if (role === "gm") {
        if (code) {
          const info = await apiRoom(code);
          await store.connect({ name: cleanName, room: info.id, role: "gm", key: key.trim() });
        } else {
          const created = await apiCreateRoom(`Стол: ${cleanName}`);
          await store.connect({ name: cleanName, room: created.id, role: "gm", key: created.gmKey });
        }
      } else {
        if (!code) throw new Error("Введите код комнаты от Мастера.");
        const info = await apiRoom(code);
        await store.connect({ name: cleanName, room: info.id, role: "player", key: key.trim() });
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="vtt-lobby">
      <div className="vtt-lobby-card">
        <h1>Виртуальный стол</h1>
        <p>Поле, токены, инициатива, броски по правилам, туман войны, рисование, чат, заметки и раздатки. Каждый участник подключается со своего устройства.</p>
        {s.status === "connecting" && <p className="vtt-hint">Подключаемся…</p>}
        {s.status === "reconnecting" && <p className="vtt-hint warn">Соединение потеряно, переподключаемся…</p>}
        <div className="vtt-seg" role="tablist">
          <button type="button" role="tab" aria-selected={role === "gm"} className={role === "gm" ? "on" : ""} onClick={() => setRole("gm")}>Я Мастер</button>
          <button type="button" role="tab" aria-selected={role === "player"} className={role === "player" ? "on" : ""} onClick={() => setRole("player")}>Я игрок</button>
        </div>
        <label className="vtt-field">
          <span>Имя</span>
          <input type="text" value={name} maxLength={40} placeholder={role === "gm" ? "Мастер" : "Игрок"} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="vtt-field">
          <span>{role === "gm" ? "Код комнаты (пусто — создать новую)" : "Код комнаты"}</span>
          <input type="text" value={room} maxLength={12} placeholder="ABCDEF" onChange={(e) => setRoom(e.target.value.toUpperCase())} />
        </label>
        {role === "gm" && room.trim() && (
          <label className="vtt-field">
            <span>Ключ Мастера (нужен, чтобы вернуться в свой стол)</span>
            <input type="text" value={key} maxLength={80} onChange={(e) => setKey(e.target.value)} />
          </label>
        )}
        {error && <p className="vtt-hint warn">{error}</p>}
        <button type="button" className="vtt-btn primary big" disabled={busy} onClick={() => void enter()}>{busy ? "Подключение…" : role === "gm" ? (room.trim() ? "Открыть стол" : "Создать стол") : "Войти"}</button>
        <button type="button" className="vtt-btn" onClick={() => void store.connectLocal()}>Локальный стол без сети</button>
        <p className="vtt-hint">Сетевой стол работает на сайте с облачными комнатами или на собственном сервере. Локальный стол без сети сохраняется в этом браузере; на обычном статическом хостинге доступен только он.</p>
      </div>
    </main>
  );
}

function Toolbar() {
  const s = useStore();
  const u = useUi();
  const gm = s.isGm;
  const active = s.state.init.active ? s.state.tokens[s.state.init.active] : null;
  const drawing = ["path", "line", "arrow", "rect", "circle", "text"].includes(u.tool);
  const fog = u.tool.startsWith("fog");
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const update = () => setScale((prev) => { const next = Math.round(boardApi.getScale()); return prev === next ? prev : next; });
    update();
    const id = setInterval(update, 400);
    window.addEventListener("resize", update);
    return () => { clearInterval(id); window.removeEventListener("resize", update); };
  }, []);
  const tools = TOOLS.filter((t) => !t.gm || gm);
  return (
    <div className="vtt-toolbar">
      <div className="vtt-tools" role="toolbar" aria-label="Инструменты">
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={"vtt-tool" + (u.tool === tool.id ? " on" : "")}
            aria-pressed={u.tool === tool.id}
            title={tool.key ? `${tool.label} (${tool.key})` : tool.label}
            onClick={() => ui.set({ tool: tool.id, wall: tool.id === "wall" ? u.wall : "" })}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <div className="vtt-tool-options">
        {drawing && (
          <div className="vtt-swatches" role="radiogroup" aria-label="Цвет">
            {COLORS.map((color) => (
              <button key={color} type="button" role="radio" aria-checked={u.color === color} aria-label={`Цвет ${color}`} className={"vtt-swatch" + (u.color === color ? " on" : "")} style={{ backgroundColor: color }} onClick={() => ui.set({ color })} />
            ))}
            <input type="color" value={u.color} aria-label="Свой цвет" onChange={(e) => ui.set({ color: e.target.value })} />
          </div>
        )}
        {drawing && (
          <div className="vtt-row">
            <span>Толщина</span>
            {WIDTHS.map((w) => <button key={w.value} type="button" className={"vtt-btn small" + (u.width === w.value ? " primary" : "")} onClick={() => ui.set({ width: w.value })}>{w.label}</button>)}
          </div>
        )}
        {drawing && gm && (
          <label className="vtt-field inline">
            <span>Слой</span>
            <select value={u.layer} onChange={(e) => ui.set({ layer: e.target.value as "shared" | "gm" })}>
              <option value="shared">общий</option>
              <option value="gm">только Мастер</option>
            </select>
          </label>
        )}
        {fog && <span className="vtt-hint">Потяните по полю, чтобы открыть или скрыть область.</span>}
        {u.tool === "wall" && <span className="vtt-hint">Потяните от точки до точки. Delete — убрать выбранную стену.</span>}
        {u.tool === "calibrate" && <span className="vtt-hint">Проведите линию по известному расстоянию на карте.</span>}
        {gm && (
          <div className="vtt-row">
            <label className="vtt-check"><input type="checkbox" checked={u.showFog} onChange={(e) => ui.set({ showFog: e.target.checked })} /> туман</label>
            <label className="vtt-check"><input type="checkbox" checked={u.showWalls} onChange={(e) => ui.set({ showWalls: e.target.checked })} /> стены</label>
          </div>
        )}
      </div>
      <div className="vtt-toolbar-right">
        <span className="vtt-turn">{active ? `Ход: ${active.name} · раунд ${s.state.init.round}` : `Раунд ${s.state.init.round}`}</span>
        <button type="button" className="vtt-btn small" onClick={() => boardApi.zoom(1 / 1.2)} aria-label="Отдалить">−</button>
        <span className="vtt-scale" title="Пикселей на клетку">{scale} px/м</span>
        <button type="button" className="vtt-btn small" onClick={() => boardApi.zoom(1.2)} aria-label="Приблизить">+</button>
        <button type="button" className="vtt-btn small" onClick={() => boardApi.fit()}>Вписать</button>
        <button type="button" className="vtt-btn small" onClick={() => ui.set({ modal: "settings" })}>Настройки</button>
        <button type="button" className="vtt-btn small" onClick={() => ui.set({ modal: "invite" })}>Пригласить</button>
        <button type="button" className="vtt-btn small" onClick={() => ui.set({ modal: "help" })} aria-label="Справка">?</button>
        <button type="button" className="vtt-btn small" onClick={() => ui.set({ drawer: !u.drawer })} aria-expanded={u.drawer}>Панель</button>
      </div>
    </div>
  );
}

function Table() {
  const s = useStore();
  const u = useUi();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const selected = u.selected ? s.state.tokens[u.selected] : null;
  const pending = s.state.handouts.filter((h) => !h.visible).length;
  const rename = () => {
    if (draft.trim()) s.dispatch({ type: "room:rename", payload: { name: draft.trim() } });
    setRenaming(false);
  };
  const statusText = s.status === "online" ? "в сети" : s.status === "local" ? "локально" : s.status === "reconnecting" ? "переподключение…" : s.status === "connecting" ? "подключение…" : "не в сети";
  return (
    <div className="vtt-table">
      <header className="vtt-head">
        <a className="vtt-brand" href="/">Катарсис</a>
        {renaming && s.isGm ? (
          <input className="vtt-title-input" autoFocus value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setRenaming(false); }} />
        ) : (
          <h1 className="vtt-title" onClick={() => { if (s.isGm) { setDraft(s.state.meta.name); setRenaming(true); } }} title={s.isGm ? "Нажмите, чтобы переименовать" : ""}>{s.state.meta.name}</h1>
        )}
        <span className={"vtt-status " + s.status}>{statusText}</span>
        {s.mode === "room" && <span className="vtt-online">{s.clients.filter((c) => c.online).length} в сети</span>}
        {s.isGm && <span className="vtt-role">Мастер</span>}
        {s.isGm && pending > 0 && <button type="button" className="vtt-btn small" onClick={() => ui.set({ panel: "handouts", drawer: true })}>Скрытых раздаток: {pending}</button>}
        <button type="button" className="vtt-btn small" onClick={() => ui.set({ panel: "chat", drawer: true })}>Чат</button>
        <button type="button" className="vtt-btn small" onClick={() => { if (window.confirm("Покинуть стол?")) store.disconnect(); }}>Выйти</button>
      </header>
      <nav className="vtt-mode-tabs" aria-label="Режим стола">
        <button type="button" className={u.view === "party" ? "on" : ""} aria-current={u.view === "party" ? "page" : undefined} onClick={() => ui.set({ view: "party" })}>Режим игры · Партия</button>
        <button type="button" className={u.view === "board" ? "on" : ""} aria-current={u.view === "board" ? "page" : undefined} onClick={() => ui.set({ view: "board" })}>Карта и инструменты</button>
      </nav>
      {u.view === "party" ? <PartyView /> : <><Toolbar />
      <div className="vtt-main">
        <div className="vtt-board-wrap">
          <Board />
          {u.tool === "text" && <div className="vtt-hint overlay">Щёлкните по полю, чтобы поставить подпись.</div>}
          {selected && (
            <div className="vtt-quick">
              <b>{selected.name}</b>
              <span>ФЗ {selected.hp}/{selected.hpMax}</span>
              <span>МЗ {selected.mh}/{selected.mhMax}</span>
              <span>Укл. {selected.evasion}</span>
              <button type="button" className="vtt-btn small" onClick={() => ui.set({ panel: "tokens", drawer: true })}>Карточка</button>
              <button type="button" className="vtt-btn small" onClick={() => ui.set({ panel: "dice", drawer: true })}>Бросок</button>
              <button type="button" className="vtt-btn small" onClick={() => ui.set({ selected: "" })} aria-label="Снять выделение">×</button>
            </div>
          )}
        </div>
        <SidePanel />
      </div></>}
      <Modals />
    </div>
  );
}

export function App() {
  const s = useStore();
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const params = new URLSearchParams(window.location.search);
    const room = (params.get("room") || "").toUpperCase();
    const key = params.get("key") || "";
    const name = params.get("name") || "";
    const saved = loadSaved();
    if (params.has("local")) {
      void store.connectLocal();
      return;
    }
    if (room) {
      const known = saved.keys[room] || "";
      join({ name: name || saved.name || (key || known ? "Мастер" : "Игрок"), room, role: key || known ? "gm" : "player", key: key || known });
      return;
    }
    if (saved.lastRoom && window.confirm(`Вернуться в стол «${saved.lastRoom}»?`)) {
      const known = saved.keys[saved.lastRoom] || "";
      join({ name: saved.name || (known ? "Мастер" : "Игрок"), room: saved.lastRoom, role: known ? "gm" : "player", key: known });
    }
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (ui.get().modal) ui.set({ modal: "" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const atTable = s.status === "online" || s.status === "local" || s.status === "reconnecting";
  return (
    <>
      {atTable ? <Table /> : <Lobby />}
      {s.notice && <div className="vtt-toast" role="status">{s.notice}</div>}
    </>
  );
}
