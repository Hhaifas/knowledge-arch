'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, type BuildStatus } from '@/lib/api';

const isBuildActive = (status: BuildStatus | undefined) =>
  status?.state === 'queued' || status?.state === 'building';

/** Status build situs workspace, pemicu build, dan toast saat build yang dipantau selesai. */
export function useBuild(workspaceId: string) {
  const t = useTranslations('header');
  const queryClient = useQueryClient();
  const [watching, setWatching] = useState(false);
  // Toast hanya untuk build yang terlihat berjalan sejak dipantau, bukan status lama di cache.
  const sawActive = useRef(false);
  const idlePolls = useRef(0);
  // Selalu diambil: status build terakhir tampil di header dan menentukan tombol reader.
  const status = useQuery({
    queryKey: ['build', workspaceId],
    queryFn: () => api.buildStatus(workspaceId),
    refetchInterval: (query) => (watching || isBuildActive(query.state.data) ? 2000 : false),
  });
  const request = useMutation({
    mutationFn: () => api.requestBuild(workspaceId),
    onSuccess: (result) => {
      toast.info(t('buildQueued'));
      queryClient.setQueryData(['build', workspaceId], result);
      sawActive.current = true;
      setWatching(true);
    },
    onError: (e) => toast.error(t('buildFailed', { message: e.message })),
  });
  const data = status.data;
  useEffect(() => {
    if (!watching || !data) return;
    if (isBuildActive(data)) {
      sawActive.current = true;
      return;
    }
    if (!sawActive.current) {
      // Build yang dipicu server (publish) belum terlihat: tunggu beberapa polling saja.
      idlePolls.current += 1;
      if (idlePolls.current > 5) setWatching(false);
      return;
    }
    if (data.state === 'success') toast.success(t('buildSuccess'));
    if (data.state === 'failed') {
      toast.error(t('buildFailed', { message: data.error?.split('\n')[0] ?? '' }));
    }
    setWatching(false);
  }, [watching, data, status.dataUpdatedAt, t]);
  return {
    status: data,
    start: () => request.mutate(),
    /** Pantau build yang sudah dipicu di server (mis. setelah publish). */
    watch: () => {
      sawActive.current = false;
      idlePolls.current = 0;
      setWatching(true);
      void queryClient.invalidateQueries({ queryKey: ['build', workspaceId] });
    },
    busy: request.isPending || isBuildActive(data) || (watching && sawActive.current),
  };
}
