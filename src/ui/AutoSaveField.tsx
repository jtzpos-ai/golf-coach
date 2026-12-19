import { useEffect, useRef, useState } from 'preact/hooks';

interface Props {
  value: string;
  /** Called with the trimmed text; the caller ignores values it can't use yet. */
  onCommit: (v: string) => void;
  multiline?: boolean;
  type?: 'text' | 'number';
  placeholder?: string;
  min?: number;
  max?: number;
}

const DELAY_MS = 600;

/**
 * Input that saves shortly after typing stops, on blur, and on unmount.
 * Blur alone isn't reliable: switching tabs or backgrounding the app can skip it.
 */
export function AutoSaveField({ value, onCommit, multiline, type = 'text', ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const lastValue = useRef(value);

  useEffect(() => { lastValue.current = value; if (pending.current === null) setDraft(value); }, [value]);

  const flush = () => {
    clearTimeout(timer.current);
    const v = pending.current;
    pending.current = null;
    if (v !== null && v !== lastValue.current) commitRef.current(v);
  };
  useEffect(() => flush, []); // save on unmount

  const props = {
    value: draft,
    placeholder: rest.placeholder,
    onInput: (e: Event) => {
      const raw = (e.currentTarget as HTMLInputElement).value;
      setDraft(raw);
      pending.current = raw.trim();
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, DELAY_MS);
    },
    onBlur: flush,
  };
  if (multiline) return <textarea rows={3} {...props} />;
  return type === 'number'
    ? <input type="number" inputMode="numeric" min={rest.min} max={rest.max} {...props} />
    : <input type="text" {...props} />;
}
