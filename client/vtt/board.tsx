// Поле боя: отрисовка и ввод на canvas. Состояние берётся из общего хранилища, действия отправляются через него.
import { useEffect, useRef, useState } from "react";
import { decodeBits, movementCost, uid } from "../../shared/vtt-core.mjs";
import type { Drawing, DrawingKind, Token, Wall } from "../../shared/vtt-core.mjs";
import { store } from "./store";
import { boardApi, ui, type ToolId } from "./ui";

type Camera = { x: number; y: number; zoom: number };
type Pt = { x: number; y: number };
type Mode = "idle" | "pan" | "token" | "measure" | "draw" | "fog-rect" | "fog-brush" | "wall" | "calibrate" | "pinch";
export type TextAt = { x: number; y: number; wx: number; wy: number };

const TAU = Math.PI * 2;
const MIN_ZOOM = 6;
const MAX_ZOOM = 320;
const GM_TOOLS: ToolId[] = ["fog-reveal", "fog-hide", "fog-brush-reveal", "fog-brush-hide", "wall", "calibrate"];
const TOOL_KEYS: Record<string, ToolId> = {
  v: "select", m: "measure", p: "path", l: "line", a: "arrow", r: "rect", c: "circle", t: "text", g: "ping",
  f: "fog-reveal", h: "fog-hide", w: "wall",
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Плоский список координат → пары [x, y], как их хранит состояние. */
const pairs = (flat: number[]): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

class Engine {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private cam: Camera = { x: 0, y: 0, zoom: 48 };
  private camStart: Camera = { x: 0, y: 0, zoom: 48 };
  private fitted = false;
  private images = new Map<string, HTMLImageElement>();
  private pointers = new Map<number, Pt>();
  private mode: Mode = "idle";
  private start: Pt = { x: 0, y: 0 };
  private current: Pt = { x: 0, y: 0 };
  private moved = false;
  private drag: { id: string; ox: number; oy: number; x: number; y: number; moved: boolean } | null = null;
  private measure: { a: Pt; b: Pt } | null = null;
  private shape: number[] = [];
  private brush: number[][] = [];
  private pings: { x: number; y: number; t: number; name: string }[] = [];
  private cursors = new Map<string, { x: number; y: number; name: string; t: number }>();
  private pinch: { dist: number; mid: Pt; cam: Camera } | null = null;
  private raf = 0;
  private animating = false;
  private space = false;
  private lastCursor = 0;
  private observer: ResizeObserver;
  private unsubUi: () => void;

  constructor(private canvas: HTMLCanvasElement, private onText: (at: TextAt | null) => void) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Браузер не дал доступ к canvas.");
    this.ctx = ctx;
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement || canvas);
    store.onChange = () => {
      const selected = ui.get().selected;
      if (selected && !store.state.tokens[selected]) ui.set({ selected: "" });
      if (!this.fitted && this.w) this.fit();
      this.requestDraw();
    };
    store.onEphemeral = (msg) => {
      if (msg.from === store.ctx.clientId) return;
      if (msg.t === "ping") this.addPing(msg.x, msg.y, msg.name, false);
      else this.cursors.set(msg.from, { x: msg.x, y: msg.y, name: msg.name, t: performance.now() });
      this.animate();
    };
    this.unsubUi = ui.subscribe(() => this.requestDraw());
    boardApi.center = (x, y) => {
      this.cam = { ...this.cam, x: x - this.w / this.cam.zoom / 2, y: y - this.h / this.cam.zoom / 2 };
      this.requestDraw();
    };
    boardApi.fit = () => this.fit();
    boardApi.zoom = (factor) => this.zoomAt({ x: this.w / 2, y: this.h / 2 }, factor);
    boardApi.getScale = () => this.cam.zoom;
    this.resize();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.unsubUi();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    store.onChange = () => {};
    store.onEphemeral = () => {};
    boardApi.center = () => {};
    boardApi.fit = () => {};
    boardApi.zoom = () => {};
    boardApi.getScale = () => 0;
  }

  /* ──────────────── координаты ──────────────── */

  private local(e: { clientX: number; clientY: number }): Pt {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private sx(wx: number): number {
    return (wx - this.cam.x) * this.cam.zoom;
  }

  private sy(wy: number): number {
    return (wy - this.cam.y) * this.cam.zoom;
  }

  private toWorld(p: Pt): Pt {
    return { x: p.x / this.cam.zoom + this.cam.x, y: p.y / this.cam.zoom + this.cam.y };
  }

  private resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    if (!this.fitted) this.fit();
    this.requestDraw();
  }

  private fit(): void {
    const { cols, rows } = store.state.map;
    const zoom = clamp(Math.min(this.w / cols, this.h / rows) * 0.94, MIN_ZOOM, MAX_ZOOM);
    this.cam = { zoom, x: cols / 2 - this.w / zoom / 2, y: rows / 2 - this.h / zoom / 2 };
    this.fitted = true;
    this.requestDraw();
  }

  private zoomAt(p: Pt, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const cam = this.cam;
    const zoom = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const wx = p.x / cam.zoom + cam.x;
    const wy = p.y / cam.zoom + cam.y;
    this.cam = { zoom, x: wx - p.x / zoom, y: wy - p.y / zoom };
    this.requestDraw();
  }

  private requestDraw(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  /* ──────────────── попадания ──────────────── */

  private visible(tok: Token, bits: Uint8Array | null): boolean {
    if (tok.stub) return false;
    if (tok.hidden && !store.isGm) return false;
    if (!bits || store.isGm || tok.owner === store.ctx.clientId) return true;
    const { cols, rows } = store.state.map;
    const x = clamp(Math.floor(tok.x + tok.size / 2), 0, cols - 1);
    const y = clamp(Math.floor(tok.y + tok.size / 2), 0, rows - 1);
    return bits[y * cols + x] === 1;
  }

  private hitToken(p: Pt): Token | null {
    const s = store.state;
    const bits = s.fog.enabled ? decodeBits(s.fog.bits, s.map.cols * s.map.rows) : null;
    for (let i = s.order.length - 1; i >= 0; i--) {
      const tok = s.tokens[s.order[i]];
      if (!tok || !this.visible(tok, bits)) continue;
      const cx = this.sx(tok.x + tok.size / 2);
      const cy = this.sy(tok.y + tok.size / 2);
      const r = (tok.size * this.cam.zoom) / 2;
      if (Math.hypot(p.x - cx, p.y - cy) <= r + 3) return tok;
    }
    return null;
  }

  private hitWall(p: Pt): Wall | null {
    const tolerance = 7 / this.cam.zoom;
    for (const wall of store.state.fog.walls) {
      const dx = wall.x2 - wall.x1;
      const dy = wall.y2 - wall.y1;
      const len2 = dx * dx + dy * dy || 1;
      const t = clamp(((p.x / this.cam.zoom + this.cam.x - wall.x1) * dx + (p.y / this.cam.zoom + this.cam.y - wall.y1) * dy) / len2, 0, 1);
      const px = wall.x1 + t * dx;
      const py = wall.y1 + t * dy;
      if (Math.hypot(p.x / this.cam.zoom + this.cam.x - px, p.y / this.cam.zoom + this.cam.y - py) <= tolerance) return wall;
    }
    return null;
  }

  /* ──────────────── ввод ──────────────── */

  private onDown = (e: PointerEvent): void => {
    const p = this.local(e);
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.cancel();
      this.beginPinch();
      return;
    }
    if (this.pointers.size > 2) return;
    const tool = ui.get().tool;
    const w = this.toWorld(p);
    if (e.button === 1 || e.button === 2 || this.space) {
      this.mode = "pan";
      this.start = p;
      this.camStart = { ...this.cam };
      this.moved = false;
      return;
    }
    if (e.button !== 0) return;
    if (tool === "select") {
      const tok = this.hitToken(p);
      if (tok) {
        ui.set({ selected: tok.id, wall: "" });
        if (store.can({ type: "token:move", payload: { id: tok.id } })) {
          this.mode = "token";
          this.drag = { id: tok.id, ox: tok.x, oy: tok.y, x: tok.x, y: tok.y, moved: false };
          this.start = p;
        }
      } else {
        const wall = store.isGm ? this.hitWall(p) : null;
        ui.set({ selected: "", wall: wall ? wall.id : "" });
        this.mode = "pan";
        this.start = p;
        this.camStart = { ...this.cam };
        this.moved = false;
      }
    } else if (tool === "measure") {
      this.mode = "measure";
      this.measure = { a: w, b: w };
    } else if (tool === "path" || tool === "line" || tool === "arrow" || tool === "rect" || tool === "circle") {
      this.mode = "draw";
      this.shape = [w.x, w.y];
    } else if (tool === "text") {
      this.onText({ x: p.x, y: p.y, wx: w.x, wy: w.y });
    } else if (tool === "ping") {
      this.addPing(w.x, w.y, store.ctx.name, true);
    } else if (tool === "fog-reveal" || tool === "fog-hide") {
      this.mode = "fog-rect";
      this.start = w;
      this.current = w;
    } else if (tool === "fog-brush-reveal" || tool === "fog-brush-hide") {
      this.mode = "fog-brush";
      this.brush = [[w.x, w.y]];
    } else if (tool === "wall") {
      this.mode = "wall";
      this.start = w;
      this.current = w;
    } else if (tool === "calibrate" && store.isGm && store.state.map.bg) {
      this.mode = "calibrate";
      this.start = w;
      this.current = w;
    }
    this.requestDraw();
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.local(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    const w = this.toWorld(p);
    switch (this.mode) {
      case "pinch":
        this.movePinch();
        return;
      case "pan": {
        const dx = p.x - this.start.x;
        const dy = p.y - this.start.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.moved = true;
        this.cam = { ...this.cam, x: this.camStart.x - dx / this.cam.zoom, y: this.camStart.y - dy / this.cam.zoom };
        break;
      }
      case "token": {
        const drag = this.drag;
        const tok = drag ? store.state.tokens[drag.id] : null;
        if (!drag || !tok) { this.cancel(); break; }
        const origin = this.toWorld(this.start);
        let nx = tok.x + (w.x - origin.x);
        let ny = tok.y + (w.y - origin.y);
        if (!e.altKey) {
          nx = Math.round(nx);
          ny = Math.round(ny);
        }
        nx = clamp(nx, 0, Math.max(0, store.state.map.cols - tok.size));
        ny = clamp(ny, 0, Math.max(0, store.state.map.rows - tok.size));
        if (nx !== drag.x || ny !== drag.y) drag.moved = true;
        drag.x = nx;
        drag.y = ny;
        break;
      }
      case "measure":
        if (this.measure) this.measure.b = w;
        break;
      case "draw":
        if (ui.get().tool === "path") {
          const last = this.shape.length - 2;
          if (last < 0 || Math.hypot(w.x - this.shape[last], w.y - this.shape[last + 1]) * this.cam.zoom > 3) this.shape.push(w.x, w.y);
        } else if (this.shape.length >= 2) {
          this.shape = [this.shape[0], this.shape[1], w.x, w.y];
        }
        break;
      case "fog-rect":
      case "wall":
      case "calibrate":
        this.current = w;
        break;
      case "fog-brush": {
        const last = this.brush[this.brush.length - 1];
        if (!last || Math.hypot(w.x - last[0], w.y - last[1]) * this.cam.zoom > 6) this.brush.push([w.x, w.y]);
        break;
      }
      case "idle":
        this.sendCursor(w);
        return;
    }
    this.requestDraw();
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* уже отпущен */ }
    if (this.mode === "pinch") {
      if (this.pointers.size < 2) { this.mode = "idle"; this.pinch = null; }
      return;
    }
    const w = this.toWorld(this.local(e));
    const u = ui.get();
    switch (this.mode) {
      case "token": {
        const drag = this.drag;
        this.drag = null;
        if (drag && drag.moved && (drag.x !== drag.ox || drag.y !== drag.oy)) {
          store.dispatch({ type: "token:move", payload: { id: drag.id, x: drag.x, y: drag.y } });
        }
        break;
      }
      case "draw":
        this.finishDraw();
        break;
      case "fog-rect": {
        const width = Math.abs(w.x - this.start.x);
        const height = Math.abs(w.y - this.start.y);
        if (width * this.cam.zoom > 3 || height * this.cam.zoom > 3) {
          store.dispatch({
            type: "fog:paint",
            payload: { shape: { shape: "rect", x: Math.min(this.start.x, w.x), y: Math.min(this.start.y, w.y), w: width, h: height }, reveal: u.tool === "fog-reveal" },
          });
        }
        break;
      }
      case "fog-brush":
        store.dispatch({ type: "fog:paint", payload: { shape: { shape: "brush", pts: this.brush, r: 1.5 }, reveal: u.tool === "fog-brush-reveal" } });
        this.brush = [];
        break;
      case "wall":
        if (Math.hypot(w.x - this.start.x, w.y - this.start.y) * this.cam.zoom > 4) {
          store.dispatch({ type: "fog:wall:add", payload: { wall: { id: uid(), x1: this.start.x, y1: this.start.y, x2: w.x, y2: w.y } } });
        }
        break;
      case "calibrate":
        this.finishCalibrate(w);
        break;
      default:
        break;
    }
    this.mode = "idle";
    this.requestDraw();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const delta = Number.isFinite(e.deltaY) ? e.deltaY : 0;
    this.zoomAt(this.local(e), Math.exp(-delta * (e.deltaMode === 1 ? 0.05 : 0.0015)));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space") {
      this.space = true;
      e.preventDefault();
      return;
    }
    const tool = TOOL_KEYS[e.key.toLowerCase()];
    if (tool) {
      if (!GM_TOOLS.includes(tool) || store.isGm) ui.set({ tool });
      return;
    }
    if (e.key === "Escape") {
      this.cancel();
      ui.set({ tool: "select" });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      this.deleteSelection();
    } else if (e.key === "0") {
      this.fit();
    } else if (e.key === "+" || e.key === "=") {
      boardApi.zoom(1.2);
    } else if (e.key === "-") {
      boardApi.zoom(1 / 1.2);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "Space") this.space = false;
  };

  private cancel(): void {
    this.mode = "idle";
    this.drag = null;
    this.shape = [];
    this.brush = [];
    this.measure = null;
    this.pinch = null;
    this.requestDraw();
  }

  private deleteSelection(): void {
    const u = ui.get();
    if (u.wall && store.isGm) {
      store.dispatch({ type: "fog:wall:remove", payload: { id: u.wall } });
      ui.set({ wall: "" });
      return;
    }
    const tok = u.selected ? store.state.tokens[u.selected] : null;
    if (tok && store.can({ type: "token:remove", payload: { id: tok.id } }) && window.confirm(`Удалить токен «${tok.name}»?`)) {
      store.dispatch({ type: "token:remove", payload: { id: tok.id } });
      ui.set({ selected: "" });
    }
  }

  private finishDraw(): void {
    const u = ui.get();
    const kind = u.tool as DrawingKind;
    if (this.shape.length < 4) { this.shape = []; return; }
    const drawing: Partial<Drawing> = {
      id: uid(),
      kind,
      pts: pairs(kind === "path" ? this.shape : [this.shape[0], this.shape[1], this.shape[2], this.shape[3]]),
      color: u.color,
      width: u.width,
      text: "",
      layer: store.isGm ? u.layer : "shared",
    };
    store.dispatch({ type: "draw:add", payload: { drawing } });
    this.shape = [];
  }

  /** Калибровка: Мастер проводит линию по карте и указывает, сколько в ней клеток. */
  private finishCalibrate(end: Pt): void {
    const bg = store.state.map.bg;
    const length = Math.hypot(end.x - this.start.x, end.y - this.start.y);
    if (!bg || length < 1e-6) return;
    const answer = window.prompt("Сколько клеток (метров) в проведённой линии?", "5");
    if (!answer) return;
    const cells = Number(answer.replace(",", "."));
    if (!Number.isFinite(cells) || cells <= 0) {
      store.notify("Введите положительное число клеток.");
      return;
    }
    const cellPx = (length * bg.cellPx) / cells;
    const offX = this.start.x * bg.cellPx + bg.offX - this.start.x * cellPx;
    const offY = this.start.y * bg.cellPx + bg.offY - this.start.y * cellPx;
    store.dispatch({ type: "map:update", payload: { patch: { bg: { ...bg, cellPx, offX, offY } } } });
    store.notify(`Масштаб карты: ${cellPx.toFixed(1)} пикселей на клетку.`);
  }

  private beginPinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cam: { ...this.cam } };
    this.mode = "pinch";
  }

  private movePinch(): void {
    const pinch = this.pinch;
    if (!pinch || this.pointers.size < 2) return;
    const [a, b] = [...this.pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const zoom = clamp(pinch.cam.zoom * (dist / pinch.dist), MIN_ZOOM, MAX_ZOOM);
    const wx = pinch.mid.x / pinch.cam.zoom + pinch.cam.x;
    const wy = pinch.mid.y / pinch.cam.zoom + pinch.cam.y;
    this.cam = { zoom, x: wx - mid.x / zoom, y: wy - mid.y / zoom };
    this.requestDraw();
  }

  private sendCursor(w: Pt): void {
    const now = performance.now();
    if (now - this.lastCursor < 90) return;
    this.lastCursor = now;
    store.sendEphemeral("cursor", w.x, w.y);
  }

  private addPing(x: number, y: number, name: string, local: boolean): void {
    this.pings.push({ x, y, t: performance.now(), name });
    if (local) store.sendEphemeral("ping", x, y);
    this.animate();
  }

  private animate(): void {
    if (this.animating) return;
    this.animating = true;
    const loop = () => {
      const now = performance.now();
      this.pings = this.pings.filter((p) => now - p.t < 1800);
      for (const [id, c] of this.cursors) if (now - c.t > 5000) this.cursors.delete(id);
      this.draw();
      if (this.pings.length || this.cursors.size) requestAnimationFrame(loop);
      else this.animating = false;
    };
    requestAnimationFrame(loop);
  }

  /* ──────────────── отрисовка ──────────────── */

  private image(url: string): HTMLImageElement | null {
    const cached = this.images.get(url);
    if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
    if (this.images.size > 300) this.images.clear();
    const img = new Image();
    img.decoding = "async";
    this.images.set(url, img);
    img.onload = () => this.requestDraw();
    img.onerror = () => { this.images.delete(url); };
    img.src = url;
    return null;
  }

  private draw(): void {
    const ctx = this.ctx;
    const s = store.state;
    const z = this.cam.zoom;
    const u = ui.get();
    const gm = store.isGm;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = "#17111b";
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.fillStyle = s.map.bgColor;
    ctx.fillRect(this.sx(0), this.sy(0), s.map.cols * z, s.map.rows * z);

    const bg = s.map.bg;
    if (bg) {
      const img = this.image(bg.url);
      if (img) {
        ctx.globalAlpha = bg.opacity;
        ctx.drawImage(img, this.sx(-bg.offX / bg.cellPx), this.sy(-bg.offY / bg.cellPx), (bg.w / bg.cellPx) * z, (bg.h / bg.cellPx) * z);
        ctx.globalAlpha = 1;
      }
    }

    if (s.map.grid) {
      const c0 = Math.max(0, Math.floor(this.cam.x));
      const c1 = Math.min(s.map.cols, Math.ceil(this.cam.x + this.w / z));
      const r0 = Math.max(0, Math.floor(this.cam.y));
      const r1 = Math.min(s.map.rows, Math.ceil(this.cam.y + this.h / z));
      ctx.strokeStyle = s.map.gridColor;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = c0; c <= c1; c++) {
        const x = Math.round(this.sx(c)) + 0.5;
        ctx.moveTo(x, this.sy(r0));
        ctx.lineTo(x, this.sy(r1));
      }
      for (let r = r0; r <= r1; r++) {
        const y = Math.round(this.sy(r)) + 0.5;
        ctx.moveTo(this.sx(c0), y);
        ctx.lineTo(this.sx(c1), y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = "rgba(197,161,94,.55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(this.sx(0), this.sy(0), s.map.cols * z, s.map.rows * z);

    for (const d of s.drawings) {
      if (d.layer === "gm" && !gm) continue;
      this.drawShape(d.kind, d.pts.flat(), d.color, d.width, d.text, d.layer === "gm" ? 0.75 : 1);
    }

    const bits = s.fog.enabled ? decodeBits(s.fog.bits, s.map.cols * s.map.rows) : null;
    for (const id of s.order) {
      const tok = s.tokens[id];
      if (!tok || !this.visible(tok, bits)) continue;
      if (this.drag?.id === id && this.drag.moved) continue;
      this.drawToken(tok, this.sx(tok.x + tok.size / 2), this.sy(tok.y + tok.size / 2), (tok.size * z * 0.92) / 2, id === s.init.active, id === u.selected, false);
    }

    if (bits && (gm ? u.showFog : true)) {
      ctx.fillStyle = gm ? "rgba(14,9,18,0.5)" : "rgba(14,9,18,0.97)";
      const { cols, rows } = s.map;
      const r0 = Math.max(0, Math.floor(this.cam.y));
      const r1 = Math.min(rows, Math.ceil(this.cam.y + this.h / z));
      for (let r = r0; r < r1; r++) {
        let run = -1;
        for (let c = 0; c <= cols; c++) {
          const hidden = c < cols && bits[r * cols + c] === 0;
          if (hidden && run < 0) run = c;
          if (!hidden && run >= 0) {
            ctx.fillRect(this.sx(run), this.sy(r), (c - run) * z + 0.5, z + 0.5);
            run = -1;
          }
        }
      }
    }

    if (gm && u.showWalls) {
      ctx.lineCap = "round";
      for (const wall of s.fog.walls) {
        ctx.strokeStyle = wall.id === u.wall ? "#f0d28a" : "rgba(214,96,84,.85)";
        ctx.lineWidth = wall.id === u.wall ? 5 : 3;
        ctx.beginPath();
        ctx.moveTo(this.sx(wall.x1), this.sy(wall.y1));
        ctx.lineTo(this.sx(wall.x2), this.sy(wall.y2));
        ctx.stroke();
      }
    }

    const selected = u.selected ? s.tokens[u.selected] : null;
    if (gm && selected && selected.kind === "pc" && s.fog.enabled && s.fog.vision) {
      ctx.strokeStyle = "rgba(232,199,122,.5)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.sx(selected.x + selected.size / 2), this.sy(selected.y + selected.size / 2), selected.vision * z, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const drag = this.drag;
    if (drag && drag.moved) {
      const tok = s.tokens[drag.id];
      if (tok) {
        const from = { x: this.sx(tok.x + tok.size / 2), y: this.sy(tok.y + tok.size / 2) };
        const to = { x: this.sx(drag.x + tok.size / 2), y: this.sy(drag.y + tok.size / 2) };
        const active = s.init.active === tok.id && s.rules.trackMovement;
        const cost = movementCost(drag.x - tok.x, drag.y - tok.y, 3 - s.turnState.diagonals);
        const total = s.turnState.moved + cost.cost;
        const over = cost.cost > tok.speed;
        const blocked = active && s.rules.enforceSpeed && (over || s.turnState.actions <= 0);
        const color = blocked ? "#d66054" : active && over ? "#e0a04a" : "#8fd19e";
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.setLineDash([]);
        this.drawToken(tok, to.x, to.y, (tok.size * z * 0.92) / 2, s.init.active === tok.id, true, true);
        const text = active
          ? `${cost.cost} м · за ход ${total} м · диагоналей ${s.turnState.diagonals + cost.diagonals}/3${blocked ? (over ? " · дальше скорости" : " · нет действий") : ""}`
          : `${cost.cost} м · диагоналей ${cost.diagonals}`;
        this.label(text, to.x, to.y - (tok.size * z) / 2 - 26, color);
      }
    }

    if (this.measure) {
      const { a, b } = this.measure;
      const cost = movementCost(b.x - a.x, b.y - a.y, 3);
      ctx.strokeStyle = "#e8c77a";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(this.sx(a.x), this.sy(a.y));
      ctx.lineTo(this.sx(b.x), this.sy(b.y));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#e8c77a";
      ctx.beginPath();
      ctx.arc(this.sx(a.x), this.sy(a.y), 4, 0, TAU);
      ctx.arc(this.sx(b.x), this.sy(b.y), 4, 0, TAU);
      ctx.fill();
      const extra = cost.blockedDiagonals ? ` · без диагоналей +${cost.blockedDiagonals} м` : "";
      this.label(`${cost.cost} м · диагоналей ${cost.diagonals}${extra}`, this.sx(b.x), this.sy(b.y) - 18, "#e8c77a");
    }

    if (this.mode === "draw" && this.shape.length >= 4) {
      this.drawShape(u.tool as DrawingKind, this.shape, u.color, u.width, "", 0.8);
    }
    if (this.mode === "fog-rect") {
      const reveal = u.tool === "fog-reveal";
      const x = Math.min(this.start.x, this.current.x);
      const y = Math.min(this.start.y, this.current.y);
      const w = Math.abs(this.current.x - this.start.x);
      const h = Math.abs(this.current.y - this.start.y);
      ctx.fillStyle = reveal ? "rgba(120,200,140,.25)" : "rgba(214,96,84,.25)";
      ctx.strokeStyle = reveal ? "#8fd19e" : "#d66054";
      ctx.lineWidth = 2;
      ctx.fillRect(this.sx(x), this.sy(y), w * z, h * z);
      ctx.strokeRect(this.sx(x), this.sy(y), w * z, h * z);
    }
    if (this.mode === "fog-brush" && this.brush.length) {
      ctx.fillStyle = u.tool === "fog-brush-reveal" ? "rgba(120,200,140,.35)" : "rgba(214,96,84,.35)";
      for (const [x, y] of this.brush) {
        ctx.beginPath();
        ctx.arc(this.sx(x), this.sy(y), 1.5 * z, 0, TAU);
        ctx.fill();
      }
    }
    if (this.mode === "wall" || this.mode === "calibrate") {
      ctx.strokeStyle = this.mode === "wall" ? "#d66054" : "#7fc4e8";
      ctx.lineWidth = 3;
      ctx.setLineDash(this.mode === "wall" ? [] : [6, 5]);
      ctx.beginPath();
      ctx.moveTo(this.sx(this.start.x), this.sy(this.start.y));
      ctx.lineTo(this.sx(this.current.x), this.sy(this.current.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const now = performance.now();
    for (const ping of this.pings) {
      const k = (now - ping.t) / 1800;
      ctx.strokeStyle = `rgba(240,210,138,${1 - k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.sx(ping.x), this.sy(ping.y), (0.4 + k * 2.4) * z, 0, TAU);
      ctx.stroke();
      this.label(ping.name, this.sx(ping.x), this.sy(ping.y) - 14, "#f0d28a");
    }
    for (const cursor of this.cursors.values()) {
      const x = this.sx(cursor.x);
      const y = this.sy(cursor.y);
      ctx.fillStyle = "#f6efe2";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10, y + 4);
      ctx.lineTo(x + 4, y + 10);
      ctx.closePath();
      ctx.fill();
      this.label(cursor.name, x + 14, y + 14, "#f6efe2");
    }
  }

  private drawToken(tok: Token, x: number, y: number, r: number, active: boolean, selected: boolean, ghost: boolean): void {
    const ctx = this.ctx;
    const s = store.state;
    ctx.save();
    if (ghost) ctx.globalAlpha = 0.8;
    else if (tok.hidden) ctx.globalAlpha = 0.7;
    if (active) {
      ctx.beginPath();
      ctx.arc(x, y, r + 8, 0, TAU);
      ctx.strokeStyle = "#e8c77a";
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = tok.color;
    ctx.fill();
    const img = tok.image ? this.image(tok.image) : null;
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.clip();
      const k = Math.max((2 * r) / img.naturalWidth, (2 * r) / img.naturalHeight);
      const iw = img.naturalWidth * k;
      const ih = img.naturalHeight * k;
      ctx.drawImage(img, x - iw / 2, y - ih / 2, iw, ih);
      ctx.restore();
    } else if (r >= 9) {
      const initials = tok.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.font = `600 ${Math.round(r * 0.8)}px "Libre Franklin", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initials || "?", x, y + 1);
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.strokeStyle = tok.kind === "pc" ? "#f3ead8" : "#1d1520";
    ctx.stroke();
    if (tok.hpMax > 0 && r >= 10) {
      const width = Math.max(3, r * 0.1);
      const ratio = clamp(tok.hp / tok.hpMax, 0, 1);
      ctx.lineWidth = width;
      ctx.strokeStyle = "rgba(0,0,0,.5)";
      ctx.beginPath();
      ctx.arc(x, y, r + width, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = ratio > 0.5 ? "#74c476" : ratio > 0.25 ? "#e0b04a" : "#d66054";
      ctx.beginPath();
      ctx.arc(x, y, r + width, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
      ctx.stroke();
      if (tok.mhMax > 0) {
        ctx.lineWidth = Math.max(2, width * 0.6);
        ctx.strokeStyle = "rgba(157,123,216,.9)";
        ctx.beginPath();
        ctx.arc(x, y, r - width, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(tok.mh / tok.mhMax, 0, 1));
        ctx.stroke();
      }
    }
    if (tok.hp <= 0) {
      ctx.fillStyle = "rgba(18,10,14,.72)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#f3ead8";
      ctx.font = `${Math.round(r * 0.95)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("☠", x, y + 1);
    }
    if (tok.owner && !ghost) {
      ctx.fillStyle = "#7fd1a0";
      ctx.beginPath();
      ctx.arc(x + r * 0.72, y - r * 0.72, Math.max(3, r * 0.14), 0, TAU);
      ctx.fill();
    }
    if (selected) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x, y, r + 13, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (s.map.names && r >= 11 && !ghost) {
      const font = Math.round(clamp(r * 0.36, 10, 14));
      ctx.font = `600 ${font}px "Libre Franklin", sans-serif`;
      const text = tok.name.length > 22 ? tok.name.slice(0, 21) + "…" : tok.name;
      const tw = ctx.measureText(text).width;
      const ly = y - r - 13;
      ctx.fillStyle = "rgba(22,15,26,.8)";
      roundRect(ctx, x - tw / 2 - 5, ly - 9, tw + 10, 18, 5);
      ctx.fill();
      ctx.fillStyle = tok.kind === "pc" ? "#f6efe2" : "#f0c9c2";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, ly);
      if (tok.conditions.length && r >= 14) {
        const status = tok.conditions.join(" · ");
        const short = status.length > 26 ? status.slice(0, 25) + "…" : status;
        ctx.font = `600 10px "Libre Franklin", sans-serif`;
        const sw = ctx.measureText(short).width;
        ctx.fillStyle = "rgba(60,30,20,.85)";
        roundRect(ctx, x - sw / 2 - 4, y + r + 6, sw + 8, 15, 4);
        ctx.fill();
        ctx.fillStyle = "#ffd9a8";
        ctx.fillText(short, x, y + r + 14);
      }
    }
    ctx.restore();
  }

  private drawShape(kind: DrawingKind, pts: number[], color: string, width: number, text: string, alpha: number): void {
    if (pts.length < 2) return;
    const ctx = this.ctx;
    const z = this.cam.zoom;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.5, width * z);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const x0 = this.sx(pts[0]);
    const y0 = this.sy(pts[1]);
    const x1 = this.sx(pts[2] ?? pts[0]);
    const y1 = this.sy(pts[3] ?? pts[1]);
    ctx.beginPath();
    switch (kind) {
      case "path":
        ctx.moveTo(x0, y0);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(this.sx(pts[i]), this.sy(pts[i + 1]));
        ctx.stroke();
        break;
      case "line":
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        break;
      case "arrow": {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const head = Math.max(10, width * z * 3);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - head * Math.cos(angle - 0.45), y1 - head * Math.sin(angle - 0.45));
        ctx.lineTo(x1 - head * Math.cos(angle + 0.45), y1 - head * Math.sin(angle + 0.45));
        ctx.closePath();
        ctx.fill();
        break;
      }
      case "rect":
        ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        break;
      case "circle":
        ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, TAU);
        ctx.stroke();
        break;
      case "text": {
        ctx.font = `600 ${Math.round(Math.max(12, 0.45 * z))}px "Libre Franklin", sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(20,14,24,.85)";
        ctx.strokeText(text, x0, y0);
        ctx.fillText(text, x0, y0);
        break;
      }
    }
    ctx.restore();
  }

  private label(text: string, x: number, y: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = '600 12px "Libre Franklin", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(text).width;
    const left = clamp(x - width / 2 - 6, 4, Math.max(4, this.w - width - 16));
    const top = clamp(y - 10, 4, Math.max(4, this.h - 24));
    ctx.fillStyle = "rgba(22,15,26,.88)";
    roundRect(ctx, left, top, width + 12, 20, 6);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(text, left + width / 2 + 6, top + 11);
    ctx.restore();
  }
}

export function Board() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [textAt, setTextAt] = useState<TextAt | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    let engine: Engine | null = null;
    try {
      engine = new Engine(canvasRef.current, setTextAt);
    } catch (error) {
      store.notify(error instanceof Error ? error.message : "Поле боя недоступно.");
    }
    return () => engine?.destroy();
  }, []);

  const submitText = (value: string) => {
    const at = textAt;
    setTextAt(null);
    if (!at || !value.trim()) return;
    const u = ui.get();
    const drawing: Partial<Drawing> = {
      id: uid(), kind: "text", pts: [[at.wx, at.wy]], color: u.color, width: u.width,
      text: value.trim().slice(0, 200), layer: store.isGm ? u.layer : "shared",
    };
    store.dispatch({ type: "draw:add", payload: { drawing } });
  };

  return (
    <div className="vtt-board">
      <canvas ref={canvasRef} className="vtt-canvas" aria-label="Поле боя" />
      {textAt && (
        <input
          className="vtt-text-input"
          style={{ left: Math.min(textAt.x, (canvasRef.current?.clientWidth || 300) - 220), top: Math.max(8, textAt.y - 14) }}
          autoFocus
          maxLength={200}
          placeholder="Текст на поле… Enter — готово"
          onBlur={(e) => submitText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submitText(e.currentTarget.value);
            if (e.key === "Escape") setTextAt(null);
          }}
        />
      )}
    </div>
  );
}
