'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  cn,
} from '@knowledge-arch/ui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Import } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';

type Source = 'zip' | 'github';

/** Buat workspace dari ZIP atau repo GitHub publik (SPEC 5.4 no. 13). */
export function ImportDialog() {
  const t = useTranslations('import');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source>('zip');

  const run = useMutation({
    mutationFn: (form: FormData) => api.importWorkspace(form),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setOpen(false);
      toast.success(
        t('done', { count: result.fileCount, skipped: result.skipped.length }) +
          (result.movedIntoDocs ? ` ${t('movedIntoDocs')}` : ''),
      );
      router.push(`/w/${result.workspace.id}`);
    },
    onError: (error) => {
      const code = error instanceof ApiError ? error.body.error : undefined;
      const known = [
        'invalid_zip',
        'invalid_url',
        'invalid_ref',
        'empty',
        'subdir_not_found',
        'clone_failed',
        'too_large',
        'too_many_files',
        'payload_too_large',
      ];
      toast.error(code && known.includes(code) ? t(`error.${code}`) : error.message);
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set('source', source);
    for (const key of ['url', 'ref', 'subdir']) {
      if (!String(form.get(key) ?? '').trim()) form.delete(key);
    }
    run.mutate(form);
  };

  const tab = (value: Source) => (
    <button
      type="button"
      role="tab"
      aria-selected={source === value}
      onClick={() => setSource(value)}
      className={cn(
        'flex-1 rounded-sm px-2 py-1 text-xs text-muted-foreground',
        source === value && 'bg-background text-foreground shadow-sm',
      )}
    >
      {t(`source.${value}`)}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Import />
          {t('open')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </div>
          <div role="tablist" className="flex gap-1 rounded-md bg-muted p-0.5">
            {tab('zip')}
            {tab('github')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="import-name">{t('name')}</Label>
            <Input id="import-name" name="name" required maxLength={100} autoFocus />
          </div>
          {source === 'zip' ? (
            <div className="space-y-1">
              <Label htmlFor="import-file">{t('file')}</Label>
              <Input
                id="import-file"
                name="file"
                type="file"
                accept=".zip,application/zip"
                required
              />
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <Label htmlFor="import-url">{t('url')}</Label>
                <Input
                  id="import-url"
                  name="url"
                  required
                  placeholder="https://github.com/pemilik/repo"
                  pattern="https://github\.com/.+/.+"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="import-ref">{t('ref')}</Label>
                <Input id="import-ref" name="ref" placeholder="main" />
              </div>
            </>
          )}
          <div className="space-y-1">
            <Label htmlFor="import-subdir">{t('subdir')}</Label>
            <Input id="import-subdir" name="subdir" placeholder="website" />
            <p className="text-xs text-muted-foreground">{t('subdirHint')}</p>
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={run.isPending}>
              {run.isPending ? t('running') : t('submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
