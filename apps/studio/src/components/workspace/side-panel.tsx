'use client';

import { cn } from '@knowledge-arch/ui/react';
import { useTranslations } from 'next-intl';
import type { Dispatch, SetStateAction } from 'react';
import type { Role } from '@/lib/api';
import { isDocument } from '@/lib/paths';
import { CommentsPanel } from './comments-panel';
import type { EditorActions, Inspect } from './file-editor';
import { FrontmatterPanel } from './frontmatter-panel';
import { HistoryPanel } from './history-panel';
import { Outline } from './outline';
import { ProblemsPanel, useProblems } from './problems-panel';

export const SIDE_TABS = ['outline', 'properties', 'history', 'comments', 'problems'] as const;
export type SideTab = (typeof SIDE_TABS)[number];

interface Props {
  workspaceId: string;
  branch: string;
  selectedPath: string | null;
  /** Isi editor saat ini (belum tentu tersimpan). */
  content: string;
  canWrite: boolean;
  role: Role | undefined;
  tab: SideTab;
  onTabChange(tab: SideTab): void;
  inspect: Inspect;
  onInspectChange: Dispatch<SetStateAction<Inspect>>;
  actions(): EditorActions | null;
  activeComment: string | null;
  onActiveCommentChange(id: string | null): void;
  onOpen(path: string, line: number | null): void;
}

/** Panel kanan workspace: outline, properti (frontmatter), riwayat, komentar, masalah. */
export function SidePanel({
  workspaceId,
  branch,
  selectedPath,
  content,
  canWrite,
  role,
  tab: sideTab,
  onTabChange,
  inspect,
  onInspectChange,
  actions,
  activeComment,
  onActiveCommentChange,
  onOpen,
}: Props) {
  const t = useTranslations();
  const problemCount = useProblems(workspaceId, branch).data?.problems.length ?? 0;
  const isDoc = selectedPath !== null && isDocument(selectedPath);
  return (
    <aside aria-label={t('side.title')} className="flex h-full flex-col">
      <div
        role="tablist"
        aria-label={t('side.title')}
        className="flex h-10 shrink-0 items-end gap-1 overflow-x-auto border-b border-border px-2"
      >
        {SIDE_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`side-tab-${tab}`}
            aria-selected={sideTab === tab}
            aria-controls="side-panel"
            onClick={() => onTabChange(tab)}
            className={cn(
              '-mb-px flex shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-1.5 pb-2 text-xs font-medium text-muted-foreground hover:text-foreground',
              sideTab === tab && 'border-accent text-foreground',
            )}
          >
            {t(`side.${tab}`)}
            {tab === 'problems' && problemCount > 0 ? (
              <span
                className="ml-1 rounded-full bg-danger/15 px-1.5 text-[10px] text-danger"
                data-testid="problem-count"
              >
                {problemCount}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div
        id="side-panel"
        role="tabpanel"
        aria-labelledby={`side-tab-${sideTab}`}
        className="min-h-0 flex-1 overflow-auto"
      >
        {sideTab === 'outline' ? (
          <Outline source={selectedPath ? content : ''} onJump={(line) => actions()?.jump(line)} />
        ) : sideTab === 'properties' ? (
          isDoc ? (
            <FrontmatterPanel
              key={`${branch}:${selectedPath}`}
              source={content}
              readOnly={!canWrite}
              onChange={(next) => actions()?.change(next)}
            />
          ) : (
            <p className="p-3 text-sm text-muted-foreground">{t('frontmatter.notDocument')}</p>
          )
        ) : sideTab === 'problems' ? (
          <ProblemsPanel
            workspaceId={workspaceId}
            branch={branch}
            selectedPath={selectedPath}
            onOpen={onOpen}
          />
        ) : sideTab === 'comments' ? (
          <CommentsPanel
            key={`${branch}:${selectedPath}`}
            workspaceId={workspaceId}
            branch={branch}
            path={selectedPath}
            content={selectedPath ? content : ''}
            role={role}
            actions={actions}
            activeId={activeComment}
            onActiveChange={onActiveCommentChange}
          />
        ) : (
          <HistoryPanel
            workspaceId={workspaceId}
            branch={branch}
            path={selectedPath}
            selected={inspect?.kind === 'version' ? inspect.entry.commit : null}
            blameActive={inspect?.kind === 'blame'}
            onSelect={(entry) => onInspectChange({ kind: 'version', entry })}
            onBlame={() =>
              onInspectChange((cur) => (cur?.kind === 'blame' ? null : { kind: 'blame' }))
            }
          />
        )}
      </div>
    </aside>
  );
}
