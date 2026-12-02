// Хранилище стола: состояние комнаты, собственный контекст, транспорт (WebSocket, long-polling, локальный).
import { useSyncExternalStore } from "react";
import { applyAction, canPerform, createState, uid, validateState } from "../../shared/vtt-core.mjs";
import type { Action, ClientInfo, Ctx, RoomState } from "../../shared/vtt-core.mjs";

export type Status = "idle" | "connecting" | "online" | "reconnecting" | "local" | "error";
export type Ephemeral = { t: "cursor" | "ping"; from: string; name: string; x: number; y: number };
export type Session = { room: string; role: "gm" | "player"; key: string; name: string };
type Saved = { name: string; keys: Record<string, string>; lastRoom: string };

const SESSION_KEY = "katarsis.vtt.session.v1";
const CLIENT_KEY = "katarsis.vtt.client.v1";
const LOCAL_KEY = "katarsis.vtt.local.v1";

function readJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const data = JSON.parse(raw) as T;
    return data && typeof data === "object" ? data : fallback;
  } catch {
    return fallback;
  }
}

/** Идентификатор вкладки: один и тот же игрок в разных вкладках считается разными участниками. */
export function clientId(): string {
  try {
    let id = sessionStorage.getItem(CLIENT_KEY);
    if (!id) {
      id = uid();
      sessionStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return uid();
  }
}

export function loadSaved(): Saved {
  const data = readJson<Partial<Saved>>(localStorage.getItem(SESSION_KEY), {});
  return {
    name: typeof data.name === "string" ? data.name.slice(0, 40) : "",
    keys: data.keys && typeof data.keys === "object" ? data.keys : {},
    lastRoom: typeof data.lastRoom === "string" ? data.lastRoom : "",
  };
}

export function saveSaved(patch: Partial<Saved>): Saved {
  const next = { ...loadSaved(), ...patch };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
  } catch {
    /* приватный режим: держим в памяти */
  }
  return next;
}

async function readApi(res: Response): Promise<Record<string, unknown>> {
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json().catch(() => ({})) : {};
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Сервер стола недоступен.");
  return data as Record<string, unknown>;
}

export async function apiCreateRoom(name: string): Promise<{ id: string; gmKey: string; name: string }> {
  const res = await fetch("/vtt/api/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
  return (await readApi(res)) as unknown as { id: string; gmKey: string; name: string };
}

export async function apiRoom(id: string): Promise<{ id: string; name: string; clients: ClientInfo[] }> {
  const res = await fetch(`/vtt/api/rooms/${encodeURIComponent(id)}`);
  return (await readApi(res)) as unknown as { id: string; name: string; clients: ClientInfo[] };
}

/** Загрузка изображения: на сервер в комнате, в локальном режиме — как data URL. */
export async function uploadImage(file: File): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Файл больше 20 МБ.");
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Поддерживаются PNG, JPEG, WebP и GIF.");
  if (store.mode === "local") {
    if (file.size > 2.5 * 1024 * 1024) throw new Error("В локальном режиме изображение должно быть меньше 2,5 МБ. Запустите сервер стола для больших карт.");
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
      reader.readAsDataURL(file);
    });
  }
  const res = await fetch(`/vtt/api/rooms/${encodeURIComponent(store.roomId)}/files`, {
    method: "POST",
    headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name), "X-VTT-Client": clientId(), "X-VTT-Role": store.session?.role || "player", "X-VTT-Key": store.session?.key || "" },
    body: file,
  });
  const data = await readApi(res);
  return String(data.url);
}

interface Transport {
  start(): Promise<void>;
  send(action: Action): void;
  ephemeral(msg: { t: "cursor" | "ping"; x: number; y: number }): void;
  stop(): void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class RoomTransport implements Transport {
  private ws: WebSocket | null = null;
  private stopped = false;
  private since = 0;
  private retries = 0;
  private welcomed = false;
  private mode: "ws" | "poll" = "ws";
  private queue: { id: string; action: Action }[] = [];
  private sending = false;
  private needsResync = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort = new AbortController();
  private id = clientId();

  constructor(private session: Session, private host: Store) {}

  private params(): URLSearchParams {
    return new URLSearchParams({ room: this.session.room, role: this.session.role, key: this.session.key, name: this.session.name, client: this.id });
  }

  start(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.openSocket(resolve, (error) => this.pollLoop(resolve, reject, error));
    });
  }

  private openSocket(onWelcome: () => void, onFail: (error: Error) => void): void {
    if (this.stopped) return;
    const url = new URL("/vtt/ws", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.search = this.params().toString();
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      onFail(new Error("Браузер не открыл WebSocket."));
      return;
    }
    this.ws = ws;
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch { /* уже закрыт */ }
        onFail(new Error("Сервер не ответил по WebSocket."));
      }
    }, 6000);
    ws.onopen = () => {
      clearTimeout(timeout);
      this.retries = 0;
      this.host.setStatus("online");
    };
    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.t === "welcome") {
        this.mode = "ws";
        this.welcomed = true;
        this.since = Number(msg.seq) || 0;
        this.host.setSession(String(msg.clientId), String(msg.role) === "gm" ? "gm" : "player", String(msg.name), msg.state as RoomState, (msg.clients as ClientInfo[]) || []);
        if (!settled) {
          settled = true;
          onWelcome();
        }
        return;
      }
      if (msg.t === "error" && !this.welcomed) {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          onFail(new Error(String(msg.message) || "Сервер отказал в подключении."));
        }
        return;
      }
      this.handle(msg);
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (this.stopped || this.ws !== ws) return;
      this.ws = null;
      if (!this.welcomed) {
        if (!settled) {
          settled = true;
          onFail(new Error("Соединение WebSocket закрыто."));
        }
        return;
      }
      this.host.setStatus("reconnecting");
      if (this.mode === "ws") this.reconnect();
    };
    ws.onerror = () => { /* закрытие обрабатывает onclose */ };
  }

  private reconnect(): void {
    if (this.stopped) return;
    if (this.retries >= 3) {
      this.welcomed = false;
      void this.pollLoop(() => this.host.setStatus("online"), () => this.reconnect(), new Error("WebSocket недоступен."));
      return;
    }
    const delay = Math.min(6000, 400 * 2 ** this.retries++);
    this.timer = setTimeout(() => {
      this.welcomed = false;
      this.openSocket(() => this.host.setStatus("online"), () => this.reconnect());
    }, delay);
  }

  private handle(msg: Record<string, unknown>): void {
    if (msg.t === "state") {
      this.since = Number(msg.seq) || this.since;
      this.host.setState(msg.state as RoomState, (msg.clients as ClientInfo[]) || this.host.clients);
    } else if (msg.t === "clients") {
      this.host.setClients((msg.clients as ClientInfo[]) || []);
    } else if (msg.t === "cursor" || msg.t === "ping") {
      this.host.onEphemeral(msg as unknown as Ephemeral);
    } else if (msg.t === "error") {
      this.host.notify(String(msg.message) || "Ошибка сервера.");
    }
  }

  private async pollLoop(onReady: () => void, onFail: (error: Error) => void, initial: Error): Promise<void> {
    this.mode = "poll";
    this.since = 0; // После смены транспорта обязательно получаем полный снимок.
    let first = true;
    while (!this.stopped) {
      try {
        const res = await fetch(`/vtt/api/rooms/${encodeURIComponent(this.session.room)}/poll?${this.params().toString()}&since=${this.since}`, { signal: this.abort.signal });
        const data = await readApi(res);
        this.since = Number(data.seq) || this.since;
        if (data.state && first) this.host.setSession(typeof data.clientId === "string" ? data.clientId : this.id, this.session.role, this.session.name, data.state as RoomState, (data.clients as ClientInfo[]) || []);
        else if (data.state) this.host.setState(data.state as RoomState, (data.clients as ClientInfo[]) || []);
        else this.host.setClients((data.clients as ClientInfo[]) || []);
        for (const msg of (data.messages as Record<string, unknown>[]) || []) this.handle(msg);
        if (this.needsResync) { this.needsResync = false; this.since = 0; }
        this.host.setStatus("online");
        if (first) {
          first = false;
          onReady();
        }
        this.retries = 0;
      } catch (error) {
        if (this.stopped) return;
        if (first) {
          onFail(error instanceof Error && error.message !== "Failed to fetch" ? error : initial);
          return;
        }
        this.host.setStatus("reconnecting");
        await sleep(Math.min(6000, 600 * 2 ** this.retries++));
      }
    }
  }

  private async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    while (this.queue.length && !this.stopped) {
      const item = this.queue[0];
      try {
        const res = await fetch(`/vtt/api/rooms/${encodeURIComponent(this.session.room)}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...Object.fromEntries(this.params()), id: item.id, action: item.action }),
          signal: this.abort.signal,
        });
        if (res.status >= 400 && res.status < 500) {
          const data = await res.json().catch(() => ({})) as { error?: string };
          this.host.notify(data.error || "Сервер отклонил действие.");
          this.needsResync = true; // После уже запущенного poll запросить авторитетное состояние.
          this.queue.shift();
          continue;
        }
        await readApi(res);
        // Только ответ poll двигает курсор: иначе можно пропустить чужие изменения.
        this.queue.shift();
      } catch (error) {
        if (this.stopped) break;
        if (error instanceof Error && /прав|Неизвестное/.test(error.message)) {
          this.host.notify(error.message);
          this.queue.shift();
        } else {
          await sleep(1500);
        }
      }
    }
    this.sending = false;
  }

  send(action: Action): void {
    if (this.stopped) return;
    if (this.mode === "ws" && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: "action", id: uid(), action }));
      return;
    }
    this.queue.push({ id: uid(), action });
    void this.flush();
  }

  ephemeral(msg: { t: "cursor" | "ping"; x: number; y: number }): void {
    if (this.stopped) return;
    if (this.mode === "ws" && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }
    void fetch(`/vtt/api/rooms/${encodeURIComponent(this.session.room)}/ephemeral`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...Object.fromEntries(this.params()), ...msg }),
      signal: this.abort.signal,
    }).catch(() => { /* курсор не критичен */ });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.abort.abort();
    try { this.ws?.close(); } catch { /* уже закрыт */ }
    this.ws = null;
  }
}

class LocalTransport implements Transport {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private warned = false;

  constructor(private host: Store) {}

  async start(): Promise<void> {
    let state = createState();
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) state = validateState(JSON.parse(raw));
    } catch {
      this.host.notify("Сохранённый локальный стол не прочитан. Открыт пустой стол; исходная запись не перезаписана.");
    }
    this.host.setState(state, []);
  }

  private save(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(this.host.state));
      } catch {
        if (!this.warned) {
          this.warned = true;
          this.host.notify("Браузер не сохранил стол (нет места или запрет). Экспортируйте стол в файл.");
        }
      }
    }, 400);
  }

  send(): void {
    this.save();
  }

  ephemeral(): void { /* локально курсоры не нужны */ }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}

class Store {
  state: RoomState = createState();
  ctx: Ctx = { role: "gm", clientId: clientId(), name: "Мастер" };
  clients: ClientInfo[] = [];
  status: Status = "idle";
  mode: "room" | "local" = "room";
  roomId = "";
  /** Текущее подключение (у Мастера хранит ключ для ссылки-приглашения). */
  session: Session | null = null;
  version = 0;
  notice = "";
  onEphemeral: (msg: Ephemeral) => void = () => {};
  onChange: () => void = () => {};
  private listeners = new Set<() => void>();
  private transport: Transport | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;

  private bump(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
    this.onChange();
  }

  get isGm(): boolean {
    return this.ctx.role === "gm";
  }

  setStatus(status: Status): void {
    if (this.status === status) return;
    this.status = status;
    this.bump();
  }

  setState(state: RoomState, clients: ClientInfo[]): void {
    this.state = state;
    this.clients = clients;
    this.bump();
  }

  setClients(clients: ClientInfo[]): void {
    this.clients = clients;
    this.bump();
  }

  setSession(id: string, role: "gm" | "player", name: string, state: RoomState, clients: ClientInfo[]): void {
    this.ctx = { role, clientId: id, name };
    this.state = state;
    this.clients = clients;
    this.bump();
  }

  notify(text: string): void {
    this.notice = text;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = "";
      this.bump();
    }, 6000);
    this.bump();
  }

  can(action: Action): boolean {
    return canPerform(this.state, action, this.ctx);
  }

  /** Действие: сразу применяется локально (отзывчивость) и отправляется на сервер. */
  dispatch(action: Action): void {
    if (!this.transport) return;
    if (canPerform(this.state, action, this.ctx)) {
      const next = applyAction(this.state, action, this.ctx);
      if (next !== this.state) {
        this.state = next;
        this.bump();
      }
    }
    this.transport.send(action);
  }

  sendEphemeral(t: "cursor" | "ping", x: number, y: number): void {
    this.transport?.ephemeral({ t, x, y });
  }

  async connect(session: Session): Promise<void> {
    this.disconnect();
    this.status = "connecting";
    this.mode = "room";
    this.roomId = session.room;
    this.session = session;
    this.bump();
    const transport = new RoomTransport(session, this);
    this.transport = transport;
    try {
      await transport.start();
    } catch (error) {
      transport.stop();
      this.transport = null;
      this.status = "error";
      this.roomId = "";
      this.session = null;
      this.bump();
      throw error;
    }
    saveSaved({ name: session.name, lastRoom: session.room, ...(session.role === "gm" && session.key ? { keys: { ...loadSaved().keys, [session.room]: session.key } } : {}) });
  }

  async connectLocal(): Promise<void> {
    this.disconnect();
    this.mode = "local";
    this.roomId = "";
    this.session = null;
    this.ctx = { role: "gm", clientId: clientId(), name: loadSaved().name || "Мастер" };
    const transport = new LocalTransport(this);
    this.transport = transport;
    await transport.start();
    this.status = "local";
    this.bump();
  }

  disconnect(): void {
    this.transport?.stop();
    this.transport = null;
    this.status = "idle";
    this.roomId = "";
    this.session = null;
    this.clients = [];
    this.state = createState();
    this.bump();
  }
}

export const store = new Store();

export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  return store;
}
