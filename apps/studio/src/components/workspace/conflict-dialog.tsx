'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@knowledge-arch/ui/react';
import { useTranslations } from 'next-intl';

interface Props {
  open: boolean;
  path: string;
  onUseServer(): void;
  onOverwrite(): void;
  onKeepEditing(): void;
}

/** Konflik simpan (409): pengguna yang memilih; tidak ada penimpaan diam-diam. */
export function ConflictDialog({ open, path, onUseServer, onOverwrite, onKeepEditing }: Props) {
  const t = useTranslations('conflict');
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onKeepEditing()}>
      <DialogContent>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('description', { path })}</DialogDescription>
        <DialogFooter className="flex-col items-stretch sm:flex-row sm:items-center">
          <Button onClick={onKeepEditing}>{t('keepEditing')}</Button>
          <Button variant="danger" onClick={onOverwrite}>
            {t('overwrite')}
          </Button>
          <Button variant="primary" onClick={onUseServer}>
            {t('useServer')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
