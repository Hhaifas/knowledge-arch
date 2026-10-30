'use client';

import '@mdxeditor/editor/style.css';
import '@knowledge-arch/mdx-kit/styles.css';
import './visual.css';
import type { DocFormat } from '@knowledge-arch/mdx-kit/format';
import { MDXEditor, type MDXEditorMethods } from '@mdxeditor/editor';
import { useTheme } from 'next-themes';
import { useEffect, useMemo, useRef, useState } from 'react';
import { VisualSession } from '@/lib/visual-session';
import { visualPlugins } from './plugins';
import { RawSegmentsContext } from './raw-directive';

export interface UnsafeInfo {
  line: number;
  reason: string;
}

interface Props {
  /** Isi dokumen saat editor dibuka. Komponen di-key ulang bila isi berubah dari luar. */
  value: string;
  format: DocFormat;
  readOnly: boolean;
  /** Dipanggil hanya bila pengguna benar-benar mengubah isi. */
  onChange(next: string): void;
  /** Dokumen tidak bisa dibuka aman di visual: pemanggil beralih ke mode source. */
  onUnsafe(info: UnsafeInfo): void;
  onSave(): void;
  /** Unggah gambar → URL relatif untuk dokumen; tanpa ini hanya URL yang bisa dimasukkan. */
  onUploadImage?: (file: File) => Promise<string>;
  /** URL tampilan untuk `src` gambar (path relatif dokumen → endpoint API). */
  resolveImage?: (src: string) => string;
  /** Toolbar bisa dimatikan (test headless). */
  toolbar?: boolean;
}

export function VisualEditor({
  value,
  format,
  readOnly,
  onChange,
  onUnsafe,
  onSave,
  onUploadImage,
  resolveImage,
  toolbar = true,
}: Props) {
  // Satu sesi per nilai awal; komponen di-key ulang untuk dokumen/versi lain.
  const [session] = useState(() => new VisualSession(value, format));
  const editor = useRef<MDXEditorMethods>(null);
  const callbacks = useRef({ onChange, onUnsafe, onSave, onUploadImage, resolveImage });
  callbacks.current = { onChange, onUnsafe, onSave, onUploadImage, resolveImage };
  const canUpload = Boolean(onUploadImage) && !readOnly;
  const { resolvedTheme } = useTheme();
  const plugins = useMemo(
    () =>
      visualPlugins({
        format,
        toolbar: toolbar && !readOnly,
        // Handler stabil (lewat ref): plugin hanya dibuat sekali per editor.
        imageUploadHandler: canUpload
          ? (file) => callbacks.current.onUploadImage?.(file) ?? Promise.reject(new Error('upload'))
          : null,
        imagePreviewHandler: (src) => Promise.resolve(callbacks.current.resolveImage?.(src) ?? src),
      }),
    [format, toolbar, readOnly, canUpload],
  );

  useEffect(() => {
    const { prepared } = session;
    if (!prepared.ok) {
      callbacks.current.onUnsafe(prepared);
      return;
    }
    // Cadangan bila event normalisasi awal tidak datang (ekspor identik dengan masukan).
    const exported = editor.current?.getMarkdown();
    if (exported === undefined) return;
    const result = session.init(exported, 'mount');
    if (!result.ok) callbacks.current.onUnsafe(result);
  }, [session]);

  const { prepared } = session;
  if (!prepared.ok) return null;

  return (
    <div
      className="ka-visual h-full min-h-0 overflow-auto"
      data-testid="visual-editor"
      onKeyDownCapture={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          e.stopPropagation();
          callbacks.current.onSave();
        }
      }}
    >
      <RawSegmentsContext.Provider value={prepared.raws}>
        <MDXEditor
          ref={editor}
          markdown={prepared.markdown}
          plugins={plugins}
          readOnly={readOnly}
          suppressHtmlProcessing={format === 'md'}
          className={resolvedTheme === 'dark' ? 'dark-theme ka-mdxeditor' : 'ka-mdxeditor'}
          contentEditableClassName="ka-prose ka-visual-content"
          onChange={(markdown, initialNormalize) => {
            if (initialNormalize) {
              // Ekspor pertama editor atas dokumen yang belum diedit = baseline (D-032).
              const result = session.init(markdown, 'editor');
              if (!result.ok) callbacks.current.onUnsafe(result);
              return;
            }
            const next = session.update(markdown);
            if (next !== null) callbacks.current.onChange(next);
          }}
          onError={({ error }) => callbacks.current.onUnsafe({ line: 1, reason: error })}
        />
      </RawSegmentsContext.Provider>
    </div>
  );
}
