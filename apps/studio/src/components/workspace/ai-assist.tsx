'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, type AiAction } from '@/lib/api';

/** Batas seleksi yang diterima API (karakter). */
const MAX_CHARS = 20_000;

type Language = 'id' | 'en';

export interface AiTarget {
  selection(): { from: number; to: number } | null;
  textAt(from: number, to: number): string;
  replace(from: number, to: number, insert: string): void;
}

interface Suggestion {
  action: AiAction;
  from: number;
  to: number;
  original: string;
  text: string;
}

/** Fitur opsional dari API (feature flag). */
export function useFeatures() {
  return useQuery({ queryKey: ['features'], queryFn: api.features, staleTime: Infinity });
}

/**
 * AI assist (SPEC 5.4 no. 15, D-047): usulan untuk seleksi di editor source. Hasil hanya
 * disisipkan bila pengguna menekan "Ganti seleksi" (tanpa perubahan diam-diam).
 */
export function AiAssistMenu({
  workspaceId,
  target,
  disabled,
}: {
  workspaceId: string;
  target: () => AiTarget | null;
  disabled: boolean;
}) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  const run = async (action: AiAction, language: Language) => {
    const editor = target();
    const range = editor?.selection();
    if (!editor || !range) {
      toast.info(t('selectFirst'));
      return;
    }
    const original = editor.textAt(range.from, range.to);
    if (original.length > MAX_CHARS) {
      toast.error(t('tooLong', { max: MAX_CHARS.toLocaleString(locale) }));
      return;
    }
    setPending(true);
    try {
      const { text } = await api.aiAssist(workspaceId, { action, text: original, language });
      setSuggestion({ action, ...range, original, text });
    } catch (error) {
      const code = error instanceof ApiError ? error.status : 0;
      toast.error(code === 429 ? t('rateLimited') : t('failed'));
    } finally {
      setPending(false);
    }
  };

  const accept = () => {
    const editor = target();
    if (!editor || !suggestion) return;
    // Dokumen bisa berubah selama menunggu (kolaborasi): cari ulang teks aslinya.
    let { from, to } = suggestion;
    if (editor.textAt(from, to) !== suggestion.original) {
      const doc = editor.textAt(0, Number.MAX_SAFE_INTEGER);
      const at = doc.indexOf(suggestion.original);
      if (at < 0) {
        toast.error(t('stale'));
        setSuggestion(null);
        return;
      }
      from = at;
      to = at + suggestion.original.length;
    }
    editor.replace(from, to, suggestion.text);
    setSuggestion(null);
  };

  const other: Language = locale === 'en' ? 'id' : 'en';
  const current: Language = locale === 'en' ? 'en' : 'id';

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" disabled={disabled || pending} data-testid="ai-menu">
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {t('label')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void run('improve', current)}>
            {t('improve')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run('summarize', current)}>
            {t('summarize')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run('translate', other)}>
            {t('translateTo', { language: t(`language.${other}`) })}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run('translate', current)}>
            {t('translateTo', { language: t(`language.${current}`) })}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={suggestion !== null} onOpenChange={(open) => !open && setSuggestion(null)}>
        <DialogContent className="max-w-3xl">
          <DialogTitle>{suggestion ? t(suggestion.action) : ''}</DialogTitle>
          <DialogDescription>{t('reviewHint')}</DialogDescription>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <section aria-labelledby="ai-original">
              <h3 id="ai-original" className="mb-1 text-xs font-medium text-muted-foreground">
                {t('original')}
              </h3>
              <pre className="max-h-80 overflow-auto rounded-md border border-border bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
                {suggestion?.original}
              </pre>
            </section>
            <section aria-labelledby="ai-result">
              <h3 id="ai-result" className="mb-1 text-xs font-medium text-muted-foreground">
                {t('result')}
              </h3>
              <pre
                data-testid="ai-result"
                className="max-h-80 overflow-auto rounded-md border border-accent bg-surface p-3 font-mono text-xs whitespace-pre-wrap"
              >
                {suggestion?.text}
              </pre>
            </section>
          </div>
          <DialogFooter>
            <Button onClick={() => setSuggestion(null)}>{t('discard')}</Button>
            <Button variant="primary" onClick={accept}>
              {t('accept')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
