// Мелкие поля ввода: значение фиксируется по Enter или потере фокуса, чтобы не слать действие на каждую букву.
import { useEffect, useRef, useState } from "react";

type Common = { label: string; disabled?: boolean };

export function Num({ label, value, onChange, min, max, disabled }: Common & { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const [focus, setFocus] = useState(false);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { if (!focus) setDraft(String(value)); }, [value, focus]);
  const commit = () => {
    const raw = draft.trim().replace(",", ".").replace("−", "-");
    const n = Number(raw);
    if (raw !== "" && Number.isFinite(n)) onChange(n);
    setDraft(String(value));
  };
  return (
    <label className="vtt-field">
      {label ? <span>{label}</span> : null}
      <input
        type="number" inputMode="numeric" value={focus ? draft : String(value)} min={min} max={max} disabled={disabled}
        onFocus={() => { setDraft(String(value)); setFocus(true); }}
        onBlur={() => { setFocus(false); commit(); }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
    </label>
  );
}

export function Text({ label, value, onChange, maxLength = 80, disabled, placeholder }: Common & { value: string; onChange: (v: string) => void; maxLength?: number; placeholder?: string }) {
  const [focus, setFocus] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!focus) setDraft(value); }, [value, focus]);
  return (
    <label className="vtt-field">
      {label ? <span>{label}</span> : null}
      <input
        type="text" value={focus ? draft : value} maxLength={maxLength} disabled={disabled} placeholder={placeholder}
        onFocus={() => { setDraft(value); setFocus(true); }}
        onBlur={() => { setFocus(false); if (draft !== value) onChange(draft); }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
    </label>
  );
}

/** Многострочное поле: отправляет изменение с задержкой, не мешая печатать, и сразу при потере фокуса. */
export function Area({ label, value, onChange, rows = 5, disabled, placeholder }: Common & { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  const [draft, setDraft] = useState(value);
  const [dirty, setDirty] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { if (!dirty) setDraft(value); }, [value, dirty]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flush = (next: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setDirty(false);
    onChange(next);
  };
  const change = (next: string) => {
    setDraft(next);
    setDirty(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(next), 600);
  };
  return (
    <label className="vtt-field vtt-area">
      {label ? <span>{label}</span> : null}
      <textarea rows={rows} value={draft} disabled={disabled} placeholder={placeholder} onChange={(e) => change(e.target.value)} onBlur={() => { if (dirty) flush(draft); }} />
    </label>
  );
}
