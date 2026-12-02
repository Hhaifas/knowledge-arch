import { useLocation } from '@docusaurus/router';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import DocItem from '@theme-original/DocItem';
import type { Props } from '@theme/DocItem';
import { useEffect, type ReactNode } from 'react';
import { buildHit, notifyParent, readerPageMessage, sendHit } from '../../analytics/hit';

// Referrer luar hanya berlaku untuk halaman pertama; navigasi SPA berikutnya bukan rujukan baru.
let firstHit = true;

const field = (fields: Record<string, unknown>, key: string) =>
  typeof fields[key] === 'string' ? fields[key] : null;

/**
 * Bungkus DocItem: catat kunjungan setiap halaman dokumen dibuka (D-057) dan, bila situs
 * disematkan studio, beri tahu halaman induk dokumen mana yang sedang dibuka (D-059).
 */
export default function DocItemWithAnalytics(props: Props): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  const { pathname } = useLocation();
  const fields = siteConfig.customFields ?? {};
  const siteId = field(fields, 'kaSiteId');
  const url = field(fields, 'kaAnalyticsUrl');
  const studioOrigin = field(fields, 'kaStudioOrigin');
  const docsPrefix = field(fields, 'kaDocsSource') ?? '';
  const { source, title } = props.content.metadata;

  useEffect(() => {
    // Disematkan (panel Reader studio): tidak dihitung sebagai kunjungan pembaca.
    if (!siteId || !url || window.parent !== window) return;
    const referrer = firstHit ? document.referrer : '';
    firstHit = false;
    sendHit(url, buildHit({ siteId, pathname, metadataSource: source, docsPrefix, referrer }));
  }, [siteId, url, docsPrefix, pathname, source]);

  useEffect(() => {
    if (!studioOrigin) return;
    notifyParent(
      studioOrigin,
      readerPageMessage({ siteId, pathname, metadataSource: source, docsPrefix, title }),
    );
  }, [studioOrigin, siteId, docsPrefix, pathname, source, title]);

  return <DocItem {...props} />;
}
