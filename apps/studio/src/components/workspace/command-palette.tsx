'use client';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import {
  CircleAlert,
  Columns2,
  Download,
  Eye,
  File,
  FilePlus,
  FolderPlus,
  GitBranch,
  GitBranchPlus,
  GitCompareArrows,
  Hammer,
  History,
  Moon,
  PanelLeft,
  PanelRight,
  Rocket,
  Search,
  Settings,
  SquareCode,
  Sun,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { DEFAULT_BRANCH, api } from '@/lib/api';
import { isDocument } from '@/lib/paths';
import type { EditorMode } from './file-editor';

export interface PaletteActions {
  openFile(path: string): void;
  newFile(): void;
  newFolder(): void;
  switchBranch(name: string): void;
  newBranch(): void;
  publish(): void;
  setMode(mode: EditorMode): void;
  showHistory(): void;
  toggleExplorer(): void;
  togglePanel(): void;
  build(): void;
  search(): void;
  showProblems(): void;
  exportZip(): void;
  settings(): void;
}

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  workspaceId: string;
  branch: string;
  canWrite: boolean;
  hasFile: boolean;
  actions: PaletteActions;
}

const MODE_ICONS = { visual: Eye, source: SquareCode, split: Columns2, diff: GitCompareArrows };

/** Command palette (Ctrl/Cmd+K, SPEC 5.4 no. 2): cari file dan jalankan aksi studio. */
export function CommandPalette({
  open,
  onOpenChange,
  workspaceId,
  branch,
  canWrite,
  hasFile,
  actions,
}: Props) {
  const t = useTranslations('palette');
  const tm = useTranslations('editor.mode');
  const { resolvedTheme, setTheme } = useTheme();
  const [search, setSearch] = useState('');
  // Data yang sama dengan explorer dan menu branch (cache TanStack Query).
  const tree = useQuery({
    queryKey: ['tree', workspaceId, branch],
    queryFn: () => api.tree(workspaceId, branch),
    enabled: open,
  });
  const branches = useQuery({
    queryKey: ['branches', workspaceId],
    queryFn: () => api.branches(workspaceId),
    enabled: open,
  });
  const files = (tree.data?.entries ?? [])
    .filter((e) => e.type === 'file')
    .sort((a, b) => Number(isDocument(b.path)) - Number(isDocument(a.path)));

  const run = (fn: () => void) => () => {
    onOpenChange(false);
    setSearch('');
    fn();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setSearch('');
      }}
      title={t('title')}
    >
      <CommandInput value={search} onValueChange={setSearch} placeholder={t('placeholder')} />
      <CommandList>
        <CommandEmpty>{t('empty')}</CommandEmpty>
        <CommandGroup heading={t('actions')}>
          <CommandItem value={`search ${t('search')}`} onSelect={run(actions.search)}>
            <Search />
            {t('search')}
          </CommandItem>
          <CommandItem disabled={!canWrite} onSelect={run(actions.newFile)}>
            <FilePlus />
            {t('newFile')}
          </CommandItem>
          <CommandItem disabled={!canWrite} onSelect={run(actions.newFolder)}>
            <FolderPlus />
            {t('newFolder')}
          </CommandItem>
          <CommandItem disabled={!canWrite} onSelect={run(actions.newBranch)}>
            <GitBranchPlus />
            {t('newBranch')}
          </CommandItem>
          {branch !== DEFAULT_BRANCH ? (
            <CommandItem disabled={!canWrite} onSelect={run(actions.publish)}>
              <Rocket />
              {t('publish', { branch })}
            </CommandItem>
          ) : null}
          <CommandItem onSelect={run(actions.settings)}>
            <Settings />
            {t('settings')}
          </CommandItem>
          <CommandItem onSelect={run(actions.exportZip)}>
            <Download />
            {t('exportZip', { branch })}
          </CommandItem>
          <CommandItem onSelect={run(actions.showProblems)}>
            <CircleAlert />
            {t('problems')}
          </CommandItem>
          <CommandItem disabled={!hasFile} onSelect={run(actions.showHistory)}>
            <History />
            {t('history')}
          </CommandItem>
          <CommandItem
            value={`theme ${t('toggleTheme')}`}
            onSelect={run(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'))}
          >
            {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
            {t('toggleTheme')}
          </CommandItem>
          <CommandItem onSelect={run(actions.toggleExplorer)}>
            <PanelLeft />
            {t('toggleExplorer')}
          </CommandItem>
          <CommandItem onSelect={run(actions.togglePanel)}>
            <PanelRight />
            {t('togglePanel')}
          </CommandItem>
          <CommandItem disabled={!canWrite} onSelect={run(actions.build)}>
            <Hammer />
            {t('build')}
          </CommandItem>
        </CommandGroup>
        {hasFile ? (
          <CommandGroup heading={t('modes')}>
            {(['visual', 'source', 'split', 'diff'] as const).map((mode) => {
              const Icon = MODE_ICONS[mode];
              return (
                <CommandItem
                  key={mode}
                  value={`mode ${tm(mode)}`}
                  onSelect={run(() => actions.setMode(mode))}
                >
                  <Icon />
                  {t('mode', { mode: tm(mode) })}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ) : null}
        <CommandGroup heading={t('branches')}>
          {(branches.data?.branches ?? []).map((b) => (
            <CommandItem
              key={b.name}
              value={`branch ${b.name}`}
              onSelect={run(() => actions.switchBranch(b.name))}
            >
              <GitBranch />
              <span className="font-mono text-xs">{b.name}</span>
              {b.name === branch ? (
                <span className="text-xs text-muted-foreground">{t('current')}</span>
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading={t('files')}>
          {files.map((f) => (
            <CommandItem
              key={f.path}
              value={`file ${f.path}`}
              onSelect={run(() => actions.openFile(f.path))}
            >
              <File />
              <span className="truncate font-mono text-xs">{f.path}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
