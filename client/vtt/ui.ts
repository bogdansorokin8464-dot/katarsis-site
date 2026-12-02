// Лёгкое состояние интерфейса: инструмент, выбранный токен, вкладка панели, модальное окно.
import { useSyncExternalStore } from "react";

export type ToolId =
  | "select" | "measure" | "path" | "line" | "arrow" | "rect" | "circle" | "text" | "ping"
  | "fog-reveal" | "fog-hide" | "fog-brush-reveal" | "fog-brush-hide" | "wall" | "calibrate";
export type PanelId = "tokens" | "turn" | "dice" | "chat" | "notes" | "handouts";
export type ModalId = "" | "settings" | "import" | "invite" | "handout" | "presets" | "help";

export type UiState = {
  view: "board" | "party";
  tool: ToolId;
  color: string;
  width: number;
  layer: "shared" | "gm";
  selected: string;
  wall: string;
  panel: PanelId;
  modal: ModalId;
  handout: string;
  showFog: boolean;
  showWalls: boolean;
  drawer: boolean;
};

let state: UiState = {
  view: typeof window !== "undefined" && window.location.pathname.startsWith("/game") ? "party" : "board",
  tool: "select",
  color: "#c5a15e",
  width: 0.12,
  layer: "shared",
  selected: "",
  wall: "",
  panel: "tokens",
  modal: "",
  handout: "",
  showFog: true,
  showWalls: true,
  drawer: typeof window !== "undefined" && window.innerWidth >= 1000,
};

const listeners = new Set<() => void>();

export const ui = {
  get: () => state,
  set(patch: Partial<UiState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

export function useUi(): UiState {
  return useSyncExternalStore(ui.subscribe, ui.get, ui.get);
}

/** Команды полю боя: заполняются движком отрисовки. */
export const boardApi = {
  center: (_x: number, _y: number) => {},
  fit: () => {},
  zoom: (_factor: number) => {},
  /** Пикселей на клетку сейчас. */
  getScale: () => 0,
};
