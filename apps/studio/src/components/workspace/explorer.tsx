'use client';

import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Input,
  cn,
} from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Copy,
  File,
  FileCode2,
  FileJson,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useMemo,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';
import {
  basename,
  dirname,
  fileKind,
  isDocument,
  isSameOrInside,
  joinPath,
  newDocumentContent,
  validateName,
} from '@/lib/paths';
import { ancestorDirs, buildTree, type TreeNode } from '@/lib/tree';

interface Props {
  workspaceId: string;
  selectedPath: string | null;
  canWrite: boolean;
  onSelect(path: string): void;
  onMoved(from: string, to: string): void;
  onDeleted(path: string): void;
}

type NameDialog = { kind: 'file' | 'folder'; dir: string };

const DRAG_TYPE = 'application/x-ka-path';

function NodeIcon({ node, open }: { node: TreeNode; open: boolean }) {
  if (node.type === 'dir') return open ? <FolderOpen /> : <Folder />;
  const kind = fileKind(node.path);
  if (kind === 'markdown') return <FileText />;
  if (kind === 'mdx') return <FileCode2 />;
  if (kind === 'image') return <ImageIcon />;
  if (kind === 'json') return <FileJson />;
  return <File />;
}

export function Explorer({
  workspaceId,
  selectedPath,
  canWrite,
  onSelect,
  onMoved,
  onDeleted,
}: Props) {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const treeQuery = useQuery({
    queryKey: ['tree', workspaceId],
    queryFn: () => api.tree(workspaceId),
  });
  const nodes = useMemo(() => buildTree(treeQuery.data?.entries ?? []), [treeQuery.data]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['docs']));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [toDelete, setToDelete] = useState<TreeNode | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  // Buka folder leluhur dari file yang dipilih.
  useEffect(() => {
    if (!selectedPath) return;
    setExpanded((prev) => new Set([...prev, ...ancestorDirs(selectedPath)]));
  }, [selectedPath]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tree', workspaceId] });
  const onError = (error: Error) => {
    if (error instanceof ApiError && error.isConflict) {
      toast.warning(t('explorer.changedOnServer', { path: String(error.body.path ?? '') }));
      void refresh();
    } else {
      toast.error(t('common.errorGeneric', { message: error.message }));
    }
  };

  const createEntry = useMutation({
    mutationFn: async ({ kind, dir, name }: NameDialog & { name: string }) => {
      const path = joinPath(dir, name);
      if (kind === 'folder') {
        // Git tidak menyimpan folder kosong: folder baru = _category_.json Docusaurus.
        const content = `${JSON.stringify({ label: name }, null, 2)}\n`;
        await api.writeFile(workspaceId, `${path}/_category_.json`, { content, baseSha: null });
        return { kind, path };
      }
      const fileName = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`;
      const filePath = joinPath(dir, fileName);
      await api.writeFile(workspaceId, filePath, {
        content: isDocument(filePath) ? newDocumentContent(fileName) : '',
        baseSha: null,
      });
      return { kind, path: filePath };
    },
    onSuccess: async ({ kind, path }) => {
      setNameDialog(null);
      await refresh();
      if (kind === 'file') onSelect(path);
      else setExpanded((prev) => new Set([...prev, path]));
    },
    onError,
  });

  const move = useMutation({
    mutationFn: ({ from, to }: { from: string; to: string }) => api.move(workspaceId, from, to),
    onSuccess: async (_r, { from, to }) => {
      setRenaming(null);
      await refresh();
      onMoved(from, to);
    },
    onError,
  });

  const copy = useMutation({
    mutationFn: (node: TreeNode) => {
      const name = node.name.replace(/(\.[^.]+)?$/, (ext) => `-salinan${ext}`);
      return api.copy(workspaceId, node.path, joinPath(dirname(node.path), name));
    },
    onSuccess: () => refresh(),
    onError,
  });

  const remove = useMutation({
    mutationFn: (node: TreeNode) => api.deleteEntry(workspaceId, node.path, node.sha),
    onSuccess: async (_r, node) => {
      setToDelete(null);
      await refresh();
      onDeleted(node.path);
    },
    onError: (error) => {
      setToDelete(null);
      onError(error);
    },
  });

  const toggle = (path: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const moveInto = (from: string, dir: string) => {
    const to = joinPath(dir, basename(from));
    if (to === from || isSameOrInside(dir, from)) return; // ke diri sendiri / anaknya
    move.mutate({ from, to });
  };

  const rowDrag = (node: TreeNode) =>
    canWrite
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.setData(DRAG_TYPE, node.path);
            e.dataTransfer.effectAllowed = 'move';
          },
        }
      : {};

  const dropZone = (dir: string) =>
    canWrite
      ? {
          onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.stopPropagation();
            setDropTarget(dir);
          },
          onDragLeave: () => setDropTarget((d) => (d === dir ? null : d)),
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setDropTarget(null);
            const from = e.dataTransfer.getData(DRAG_TYPE);
            if (from) moveInto(from, dir);
          },
        }
      : {};

  const onRowKey = (e: KeyboardEvent, node: TreeNode) => {
    if (!canWrite) return;
    if (e.key === 'F2') {
      e.preventDefault();
      setRenaming(node.path);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      setToDelete(node);
    }
  };

  const menuItems = (node: TreeNode | null) => {
    const dir = node ? (node.type === 'dir' ? node.path : dirname(node.path)) : '';
    return (
      <>
        <ContextMenuItem disabled={!canWrite} onSelect={() => setNameDialog({ kind: 'file', dir })}>
          <FilePlus />
          {t('explorer.newFile')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!canWrite}
          onSelect={() => setNameDialog({ kind: 'folder', dir })}
        >
          <FolderPlus />
          {t('explorer.newFolder')}
        </ContextMenuItem>
        {node ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              disabled={!canWrite}
              shortcut="F2"
              onSelect={() => setRenaming(node.path)}
            >
              <Pencil />
              {t('common.rename')}
            </ContextMenuItem>
            <ContextMenuItem disabled={!canWrite} onSelect={() => copy.mutate(node)}>
              <Copy />
              {t('explorer.copy')}
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!canWrite}
              variant="danger"
              shortcut="Del"
              onSelect={() => setToDelete(node)}
            >
              <Trash2 />
              {t('common.delete')}
            </ContextMenuItem>
          </>
        ) : null}
      </>
    );
  };

  const renderNodes = (list: TreeNode[], depth: number) =>
    list.map((node) => {
      const open = node.type === 'dir' && expanded.has(node.path);
      const selected = node.path === selectedPath;
      const padding = { paddingLeft: `${depth * 12 + 8}px` };
      return (
        <li
          key={node.path}
          role="treeitem"
          aria-expanded={node.type === 'dir' ? open : undefined}
          aria-selected={selected}
        >
          {renaming === node.path ? (
            <RenameInput
              node={node}
              style={padding}
              pending={move.isPending}
              onCancel={() => setRenaming(null)}
              onSubmit={(name) =>
                move.mutate({ from: node.path, to: joinPath(dirname(node.path), name) })
              }
            />
          ) : (
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  style={padding}
                  data-path={node.path}
                  className={cn(
                    'flex h-7 w-full items-center gap-1.5 rounded-sm pr-2 text-left text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0',
                    selected &&
                      'bg-accent-subtle font-medium text-accent hover:bg-accent-subtle hover:text-accent',
                    dropTarget === node.path && 'outline-2 outline-accent outline-dashed',
                  )}
                  onClick={() => (node.type === 'dir' ? toggle(node.path) : onSelect(node.path))}
                  onKeyDown={(e) => onRowKey(e, node)}
                  {...rowDrag(node)}
                  {...(node.type === 'dir' ? dropZone(node.path) : {})}
                >
                  {node.type === 'dir' ? (
                    <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
                  ) : (
                    <span className="w-4" />
                  )}
                  <NodeIcon node={node} open={open} />
                  <span className="truncate">{node.name}</span>
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>{menuItems(node)}</ContextMenuContent>
            </ContextMenu>
          )}
          {open && node.children.length > 0 ? (
            <ul role="group">{renderNodes(node.children, depth + 1)}</ul>
          ) : null}
        </li>
      );
    });

  return (
    <nav aria-label={t('explorer.title')} className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('explorer.title')}
        </span>
        <div className="flex items-center">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('explorer.newFile')}
            title={t('explorer.newFile')}
            disabled={!canWrite}
            onClick={() => setNameDialog({ kind: 'file', dir: 'docs' })}
          >
            <FilePlus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('explorer.newFolder')}
            title={t('explorer.newFolder')}
            disabled={!canWrite}
            onClick={() => setNameDialog({ kind: 'folder', dir: 'docs' })}
          >
            <FolderPlus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('explorer.refresh')}
            title={t('explorer.refresh')}
            onClick={() => void refresh()}
          >
            <RefreshCw className={cn(treeQuery.isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="min-h-0 flex-1 overflow-auto p-1.5" {...dropZone('')}>
            {treeQuery.isPending ? (
              <div className="space-y-1.5 p-2" aria-busy="true">
                {[70, 55, 80, 45].map((w) => (
                  <div
                    key={w}
                    className="h-4 animate-pulse rounded bg-muted"
                    style={{ width: `${w}%` }}
                  />
                ))}
              </div>
            ) : nodes.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">{t('explorer.empty')}</p>
            ) : (
              <ul role="tree" aria-label={t('explorer.title')}>
                {renderNodes(nodes, 0)}
              </ul>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>{menuItems(null)}</ContextMenuContent>
      </ContextMenu>

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent>
          {nameDialog ? (
            <NameForm
              title={t(nameDialog.kind === 'file' ? 'explorer.newFileIn' : 'explorer.newFolderIn', {
                dir: nameDialog.dir || t('explorer.root'),
              })}
              placeholder={nameDialog.kind === 'file' ? 'catatan.md' : 'panduan'}
              pending={createEntry.isPending}
              onCancel={() => setNameDialog(null)}
              onSubmit={(name) => createEntry.mutate({ ...nameDialog, name })}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <DialogContent>
          <DialogTitle>
            {t('explorer.confirmDeleteTitle', { name: toDelete?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>
            {t(
              toDelete?.type === 'dir'
                ? 'explorer.confirmDeleteFolder'
                : 'explorer.confirmDeleteFile',
            )}
          </DialogDescription>
          <DialogFooter>
            <Button onClick={() => setToDelete(null)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => toDelete && remove.mutate(toDelete)}
            >
              {t('common.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </nav>
  );
}

function NameForm({
  title,
  placeholder,
  pending,
  onCancel,
  onSubmit,
}: {
  title: string;
  placeholder: string;
  pending: boolean;
  onCancel(): void;
  onSubmit(name: string): void;
}) {
  const t = useTranslations();
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const problem = validateName(value);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!problem) onSubmit(value.trim());
  };
  return (
    <form onSubmit={submit}>
      <DialogTitle>{title}</DialogTitle>
      <Input
        className="mt-4"
        value={value}
        placeholder={placeholder}
        aria-label={t('explorer.nameLabel')}
        aria-invalid={touched && !!problem}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
      />
      {touched && problem ? (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {t(`explorer.invalid.${problem}`)}
        </p>
      ) : null}
      <DialogFooter>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {t('common.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}

function RenameInput({
  node,
  style,
  pending,
  onCancel,
  onSubmit,
}: {
  node: TreeNode;
  style: { paddingLeft: string };
  pending: boolean;
  onCancel(): void;
  onSubmit(name: string): void;
}) {
  const t = useTranslations();
  const [value, setValue] = useState(node.name);
  const problem = validateName(value);
  return (
    <form
      style={style}
      className="py-0.5 pr-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        if (value.trim() === node.name) onCancel();
        else onSubmit(value.trim());
      }}
    >
      <Input
        className="h-7 text-[13px]"
        value={value}
        disabled={pending}
        aria-label={t('common.rename')}
        aria-invalid={!!problem}
        autoFocus
        onFocus={(e) => {
          // Pilih nama tanpa ekstensi, seperti editor desktop.
          const dot = node.type === 'file' ? node.name.lastIndexOf('.') : -1;
          e.target.setSelectionRange(0, dot > 0 ? dot : node.name.length);
        }}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        onBlur={onCancel}
      />
    </form>
  );
}
