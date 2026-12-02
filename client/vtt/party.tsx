// Режим игры: партия, живые ресурсы и предоставленные игроками листы.
import { useEffect, useMemo, useState } from "react";
import type { Token } from "../../shared/vtt-core.mjs";
import { useStore } from "./store";
import { ui, useUi } from "./ui";

let template: Promise<string> | null = null;
function loadTemplate(): Promise<string> {
  if (!template) template = fetch("/play/index.html").then((r) => { if (!r.ok) throw new Error("Не удалось загрузить шаблон листа."); return r.text(); }).catch((e: unknown) => { template = null; throw e; });
  return template;
}

/** Только безопасная разметка без скриптов; все значения вставляются как текст. */
export function sheetPreview(source: string, token: Token): string {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const snapshot = token.sheet?.snapshot;
  if (!snapshot) return "";
  const sheets = [...doc.querySelectorAll<HTMLElement>(".sheet")];
  const fields = sheets.flatMap((sheet) => [...sheet.querySelectorAll<HTMLElement>("[contenteditable]")]);
  const values = snapshot.fields.slice();
  // Живые ресурсы берутся из токена; остальные поля — из последнего отправленного листа.
  [token.name, undefined, undefined, undefined, String(token.hp), String(token.hpMax), String(token.mh), String(token.mhMax), String(token.evasion), String(token.absorb), String(token.speed)].forEach((value, index) => { if (value !== undefined) values[index] = value; });
  fields.forEach((field, i) => { field.textContent = values[i] || ""; field.removeAttribute("contenteditable"); });
  const pips = sheets.flatMap((sheet) => [...sheet.querySelectorAll<HTMLElement>(".pip")]);
  pips.forEach((pip, i) => pip.classList.toggle("on", !!snapshot.pips[i]));
  const boxes = sheets.flatMap((sheet) => [...sheet.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]).filter((n) => !n.closest(".stats,.skill-item"));
  boxes.forEach((box, i) => { box.disabled = true; box.checked = !!snapshot.checks[i]; box.toggleAttribute("checked", box.checked); });
  for (const sheet of sheets) {
    sheet.querySelectorAll("script, button, select, input:not([type=checkbox])").forEach((el) => el.remove());
    const image = sheet.querySelector<HTMLImageElement>(".photo img");
    if (image && token.image) image.src = token.image;
    if (image && !token.image) image.remove();
    sheet.querySelectorAll("#armor-pips, #armor-absorb, #armor-slots").forEach((el) => { el.textContent = ""; });
  }
  // CSS берём из существующего печатного листа, интерактивные/адаптивные стили портала не нужны.
  const styles = [...doc.querySelectorAll("head style")].filter((el) => el.id !== "phone-layout-style").map((el) => el.outerHTML).join("");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">${styles}<style>html,body{margin:0;background:#e9e2e7;overflow:auto}.sheet{margin:12px auto!important;box-shadow:0 4px 16px #38234422}.photo-ph small{display:none}.photo:has(img[src]) .photo-ph{display:none}@media print{.sheet{margin:0!important}}</style></head><body>${sheets.map((sheet) => sheet.outerHTML).join("")}</body></html>`;
}

function FullSheet({ token }: { token: Token }) {
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { let active = true; loadTemplate().then((text) => { if (active) setSource(text); }).catch(() => { if (active) setError("Не удалось открыть шаблон листа."); }); return () => { active = false; }; }, []);
  const page = useMemo(() => source && token.sheet?.snapshot ? sheetPreview(source, token) : "", [source, token]);
  if (error) return <p className="vtt-hint warn">{error}</p>;
  if (!page) return <p className="vtt-hint">Загружаем лист…</p>;
  return <iframe title={`Лист персонажа ${token.name}`} className="vtt-party-sheet" sandbox="" srcDoc={page} />;
}

export function PartyView() {
  const s = useStore();
  const u = useUi();
  const heroes = s.state.order.map((id) => s.state.tokens[id]).filter((t): t is Token => !!t && !t.stub && t.kind === "pc");
  const selected = heroes.find((t) => t.id === u.selected);
  return (
    <section className="vtt-party" aria-label="Режим игры и листы партии">
      <div className="vtt-party-top">
        <div><span className="vtt-party-eyebrow">РЕЖИМ ИГРЫ · КАТАРСИС</span><h2>{s.isGm ? "Партия перед глазами" : "Герои партии"}</h2><p>Живые ресурсы, состояние и листы, которыми участники поделились с Мастером.</p></div>
        <div className="vtt-row wrap"><button className="vtt-btn" onClick={() => ui.set({ modal: "invite" })}>Пригласить игроков</button><button className="vtt-btn primary" onClick={() => ui.set({ modal: "import" })}>{s.isGm ? "Добавить героя" : "Поделиться персонажем"}</button></div>
      </div>
      {!heroes.length && <div className="vtt-party-empty"><h3>Здесь появятся герои</h3><p>Пригласите игроков: каждый сможет открыть свой сохранённый лист и поделиться им с Мастером. Или добавьте лист сами.</p></div>}
      <div className="vtt-party-layout">
        <div className="vtt-party-cards">
          {heroes.map((t) => <button key={t.id} className={"vtt-party-card" + (u.selected === t.id ? " selected" : "")} onClick={() => ui.set({ selected: t.id })}>
            <div className="vtt-party-card-top"><span className="vtt-party-avatar" style={{ backgroundColor: t.color, backgroundImage: t.image ? `url(${t.image})` : undefined }}>{!t.image && t.name.slice(0, 1)}</span><span><b>{t.name}</b><small>{t.sheet?.snapshot?.vocation || (t.owner ? "Персонаж игрока" : "Герой")}</small></span></div>
            <div className="vtt-party-resources"><span>ФЗ <strong>{t.hp}<i>/{t.hpMax}</i></strong></span><span>МЗ <strong>{t.mh}<i>/{t.mhMax}</i></strong></span><span>Укл. <strong>{t.evasion}</strong></span><span>Скор. <strong>{t.speed}</strong></span></div>
            <span className="vtt-party-meta">Стресс {t.stress} · Вдохновение {t.inspiration}{t.conditions.length ? ` · ${t.conditions.join(", ")}` : ""}</span>
            <span className="vtt-party-link">{t.sheet?.snapshot ? "Открыть лист ↗" : "Сводка персонажа ↗"}</span>
          </button>)}
        </div>
        <div className="vtt-party-details">
          {!selected ? <div className="vtt-party-placeholder">Выберите героя, чтобы открыть его карточку и лист.</div> : <>
            <div className="vtt-party-detail-head"><div><span className="vtt-party-eyebrow">ЛИСТ ПЕРСОНАЖА</span><h3>{selected.name}</h3></div><div className="vtt-row wrap"><button className="vtt-btn" onClick={() => ui.set({ view: "board", panel: "tokens", drawer: true })}>Карточка</button><button className="vtt-btn" onClick={() => ui.set({ view: "board", panel: "dice", drawer: true })}>Броски</button></div></div>
            {selected.sheet?.snapshot ? <><p className="vtt-hint">ФЗ, МЗ, защита и скорость обновляются со стола. Остальные поля — последняя отправленная версия листа.</p><FullSheet token={selected} /></> : <p className="vtt-party-placeholder">{s.isGm ? "Игрок ещё не поделился листом. Он может нажать «Поделиться персонажем» в режиме игры." : "Лист доступен владельцу и Мастеру после отправки."}</p>}
          </>}
        </div>
      </div>
    </section>
  );
}
