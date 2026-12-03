'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';
import { UPLOAD_MAX_FILES, partitionUploads } from '@/lib/upload';

interface Options {
  workspaceId: string;
  branch: string;
  canWrite: boolean;
  refresh(): Promise<void>;
  onError(error: Error): void;
  /** Dipanggil setelah pohon dimuat ulang, dengan path file yang berhasil diunggah. */
  onUploaded(dir: string, paths: string[]): void;
}

/** Unggah file ke explorer: lewat pemilih file (`pickFiles`) atau drop (`startUpload`). */
export function useExplorerUpload({
  workspaceId,
  branch,
  canWrite,
  refresh,
  onError,
  onUploaded,
}: Options) {
  const t = useTranslations();
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadDir = useRef('docs');

  const upload = useMutation({
    mutationFn: ({ dir, files }: { dir: string; files: File[] }) =>
      api.uploadFiles(workspaceId, { files, dir, branch }),
    onSuccess: async (result, { dir }) => {
      await refresh();
      toast.success(t('explorer.uploaded', { count: result.files.length }));
      onUploaded(
        dir,
        result.files.map((f) => f.path),
      );
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return onError(error);
      const file = String(error.body.file ?? '');
      if (error.body.error === 'files_exist') {
        const paths = Array.isArray(error.body.paths) ? error.body.paths.join(', ') : '';
        toast.error(t('explorer.uploadExists', { paths }));
      } else if (error.status === 415) {
        toast.error(t('explorer.uploadUnsupported', { name: file }));
      } else if (error.status === 413) {
        toast.error(t('explorer.uploadTooLarge', { name: file }));
      } else {
        onError(error);
      }
    },
  });

  const startUpload = (dir: string, list: Iterable<File>) => {
    if (!canWrite || upload.isPending) return;
    const { accepted, rejected } = partitionUploads(list);
    if (rejected.length > 0) {
      toast.warning(t('explorer.uploadSkipped', { names: rejected.map((f) => f.name).join(', ') }));
    }
    if (accepted.length === 0) return;
    if (accepted.length > UPLOAD_MAX_FILES) {
      toast.error(t('explorer.uploadTooMany', { max: UPLOAD_MAX_FILES }));
      return;
    }
    upload.mutate({ dir, files: accepted });
  };

  const pickFiles = (dir: string) => {
    uploadDir.current = dir;
    fileInput.current?.click();
  };

  const onFilesPicked = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ''; // pilih file yang sama lagi tetap memicu change
    startUpload(uploadDir.current, files);
  };

  return {
    isPending: upload.isPending,
    startUpload,
    pickFiles,
    inputProps: { ref: fileInput, onChange: onFilesPicked },
  };
}
