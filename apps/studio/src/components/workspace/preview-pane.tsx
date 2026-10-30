'use client';

import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { PREVIEW_ORIGIN, previewSandbox, previewTargetOrigin } from '@/lib/preview-origin';
import { isFromPreview, type ToPreview } from '@/lib/preview-protocol';

interface Props {
  source: string;
  format: 'md' | 'mdx';
  /** Baris teratas yang terlihat di editor (sinkron scroll editor → preview). */
  topLine: number;
}

/**
 * Preview MDX di iframe dari origin terpisah + sandbox (D-029): kode di dokumen tidak bisa
 * membaca cookie sesi, storage, atau DOM studio.
 */
export function PreviewPane({ source, format, topLine }: Props) {
  const t = useTranslations('preview');
  const frame = useRef<HTMLIFrameElement>(null);
  const [studioOrigin, setStudioOrigin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => setStudioOrigin(window.location.origin), []);

  useEffect(() => {
    if (!studioOrigin) return;
    const strict = studioOrigin === PREVIEW_ORIGIN;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !isFromPreview(event.data)) return;
      // Sandbox ketat memberi origin "null"; selain itu origin harus persis origin preview.
      if (event.origin !== (strict ? 'null' : PREVIEW_ORIGIN)) return;
      if (event.data.type === 'ready') setReady(true);
      else setError(event.data.error);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [studioOrigin]);

  useEffect(() => {
    if (!ready || !studioOrigin) return;
    const post = (message: ToPreview) =>
      frame.current?.contentWindow?.postMessage(message, previewTargetOrigin(studioOrigin));
    const timer = setTimeout(
      () =>
        post({
          type: 'render',
          source,
          format,
          theme: resolvedTheme === 'dark' ? 'dark' : 'light',
        }),
      250,
    );
    return () => clearTimeout(timer);
  }, [ready, studioOrigin, source, format, resolvedTheme]);

  useEffect(() => {
    if (!ready || !studioOrigin) return;
    frame.current?.contentWindow?.postMessage(
      { type: 'scroll', line: topLine } satisfies ToPreview,
      previewTargetOrigin(studioOrigin),
    );
  }, [ready, studioOrigin, topLine]);

  if (!studioOrigin) return null;
  return (
    <div className="relative h-full">
      <iframe
        ref={frame}
        src={`${PREVIEW_ORIGIN}/preview-frame?parent=${encodeURIComponent(studioOrigin)}`}
        title={t('title')}
        sandbox={previewSandbox(studioOrigin)}
        referrerPolicy="no-referrer"
        className="size-full border-0 bg-background"
      />
      {error ? (
        <div
          role="status"
          className="absolute inset-x-3 bottom-3 rounded-md border border-danger/40 bg-background p-3 text-xs shadow-md"
        >
          <p className="font-medium text-danger">{t('error')}</p>
          <pre className="mt-1 font-mono whitespace-pre-wrap text-muted-foreground">{error}</pre>
        </div>
      ) : null}
    </div>
  );
}
