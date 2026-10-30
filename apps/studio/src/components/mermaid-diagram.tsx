'use client';

import { useEffect, useState } from 'react';
import { renderMermaid, type MermaidResult } from '@/lib/mermaid';

interface Props {
  code: string;
  theme: 'light' | 'dark';
  /** Jeda sebelum render ulang saat kode berubah (ms). */
  delay?: number;
  errorLabel: string;
}

/** Diagram Mermaid live; error sintaks ditampilkan apa adanya di bawah diagram terakhir. */
export function MermaidDiagram({ code, theme, delay = 300, errorLabel }: Props) {
  const [result, setResult] = useState<MermaidResult | null>(null);
  const [lastSvg, setLastSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void renderMermaid(code, theme)
        .catch((error: unknown): MermaidResult => ({
          svg: null,
          error: error instanceof Error ? error.message : String(error),
        }))
        .then((next) => {
          if (cancelled) return;
          setResult(next);
          if (next.svg) setLastSvg(next.svg);
        });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, theme, delay]);

  const svg = result?.svg ?? lastSvg;
  return (
    <div className="ka-mermaid" data-state={result ? (result.error ? 'error' : 'ok') : 'loading'}>
      {svg ? (
        // SVG dihasilkan mermaid dengan securityLevel 'strict' (label disanitasi).
        <div className="ka-mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : null}
      {result?.error ? (
        <div role="alert" className="ka-mermaid-error">
          <strong>{errorLabel}</strong>
          <pre>{result.error}</pre>
        </div>
      ) : null}
    </div>
  );
}
