'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';
import {
  altFromPath,
  assetDirFor,
  isUploadableImage,
  pastedImageName,
  rawFileUrl,
  relativeLink,
  resolveImagePath,
} from '@/lib/assets';

/**
 * Gambar di dokumen yang sedang diedit: unggah ke folder aset dokumen (satu commit) untuk
 * editor visual dan source, dan URL pratinjau untuk path gambar relatif.
 */
export function useImageUpload(workspaceId: string, branch: string, path: string) {
  const t = useTranslations();
  const queryClient = useQueryClient();

  /** Unggah lalu kembalikan URL relatif untuk dokumen; melempar bila gagal (toast sudah tampil). */
  const uploadImage = useCallback(
    async (file: File): Promise<string> => {
      if (!isUploadableImage(file)) {
        toast.error(t('assets.unsupported'));
        throw new Error('unsupported');
      }
      const id = toast.loading(t('assets.uploading', { name: file.name }));
      try {
        const asset = await api.uploadAsset(workspaceId, {
          file,
          name: pastedImageName(file),
          dir: assetDirFor(path),
          branch,
        });
        toast.success(t('assets.uploaded', { path: asset.path }), { id });
        void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
        return relativeLink(path, asset.path);
      } catch (error) {
        const body = error instanceof ApiError ? error.body : null;
        const message =
          body?.error === 'file_too_large' || body?.error === 'payload_too_large'
            ? t('assets.tooLarge')
            : body?.error === 'unsupported_type'
              ? t('assets.unsupported')
              : t('common.errorGeneric', { message: (error as Error).message });
        toast.error(message, { id });
        throw error;
      }
    },
    [workspaceId, path, branch, t, queryClient],
  );

  /** Untuk editor source: sintaks gambar Markdown siap sisip, atau null bila gagal. */
  const uploadForSource = useCallback(
    async (file: File) => {
      try {
        const link = await uploadImage(file);
        return `![${altFromPath(link)}](${link})`;
      } catch {
        return null;
      }
    },
    [uploadImage],
  );

  /** URL pratinjau untuk `src` gambar di dokumen (path relatif → file mentah di branch ini). */
  const resolveImage = useCallback(
    (src: string) => {
      const target = resolveImagePath(path, src);
      return target ? rawFileUrl(workspaceId, target, branch) : src;
    },
    [path, workspaceId, branch],
  );

  return { uploadImage, uploadForSource, resolveImage };
}
