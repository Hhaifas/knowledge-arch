'use client';

import { cn } from '@knowledge-arch/ui/react';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { extractHeadings } from '@/lib/headings';

export function Outline({ source, onJump }: { source: string; onJump(line: number): void }) {
  const t = useTranslations('outline');
  const headings = useMemo(() => extractHeadings(source), [source]);
  const minLevel = Math.min(...headings.map((h) => h.level));

  return (
    <nav aria-label={t('title')} className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center border-b border-border px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('title')}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {headings.length === 0 ? (
          <p className="p-1 text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="space-y-0.5">
            {headings.map((h) => (
              <li key={`${h.line}-${h.text}`}>
                <button
                  type="button"
                  onClick={() => onJump(h.line)}
                  style={{ paddingLeft: `${(h.level - minLevel) * 12 + 6}px` }}
                  className={cn(
                    'w-full truncate rounded-sm py-1 pr-1.5 text-left text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground',
                    h.level === minLevel && 'font-medium text-foreground',
                  )}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
}
