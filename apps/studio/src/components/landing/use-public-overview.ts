'use client';

import { useQuery } from '@tanstack/react-query';
import { api, type AnalyticsDays } from '@/lib/api';
import { READER_URL, readerSiteUrl } from '@/lib/reader-url';

/** Statistik publik landing (D-065). Menu dokumentasi dan section statistik berbagi cache ini. */
export function usePublicOverview(days: AnalyticsDays = 30) {
  return useQuery({
    queryKey: ['public-overview', days],
    queryFn: () => api.publicOverview(days),
    staleTime: 60_000,
  });
}

/** Beranda situs Docusaurus hasil build sebuah workspace. */
export const siteHome = (workspaceId: string) => readerSiteUrl(READER_URL, workspaceId, '/');
