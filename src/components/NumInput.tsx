import { useEffect, useRef, useState } from 'react';

/** Numeric input that keeps its own text while focused so "80." or "" don't get clobbered by live DB updates. */
export function NumInput({
  value,
  onCommit,
  placeholder,
  decimals = true,
  className,
  ariaLabel,
}: {
  value: number | null;
  onCommit: (v: number | null) => void;
  placeholder?: string;
  decimals?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(value == null ? '' : String(value));
  }, [value]);

  return (
    <input
      className={className}
      aria-label={ariaLabel}
      inputMode={decimals ? 'decimal' : 'numeric'}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        focused.current = true;
        e.target.select();
      }}
      onBlur={() => {
        focused.current = false;
        setText(value == null ? '' : String(value));
      }}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.');
        if (!/^\d*\.?\d*$/.test(t)) return;
        if (!decimals && t.includes('.')) return;
        setText(t);
        if (t === '' || t === '.') onCommit(null);
        else onCommit(Number(t));
      }}
    />
  );
}
