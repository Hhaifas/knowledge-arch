import { useLocation } from '@docusaurus/router';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import DocItem from '@theme-original/DocItem';
import type { Props } from '@theme/DocItem';
import { useEffect, type ReactNode } from 'react';
import { buildHit, sendHit } from '../../analytics/hit';

// Referrer luar hanya berlaku untuk halaman pertama; navigasi SPA berikutnya bukan rujukan baru.
let firstHit = true;

/** Bungkus DocItem: catat kunjungan setiap halaman dokumen dibuka (D-057). */
export default function DocItemWithAnalytics(props: Props): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  const { pathname } = useLocation();
  const fields = siteConfig.customFields ?? {};
  const siteId = typeof fields.kaSiteId === 'string' ? fields.kaSiteId : null;
  const url = typeof fields.kaAnalyticsUrl === 'string' ? fields.kaAnalyticsUrl : null;
  const docsPrefix = typeof fields.kaDocsSource === 'string' ? fields.kaDocsSource : '';
  const source = props.content.metadata.source;

  useEffect(() => {
    if (!siteId || !url) return;
    const referrer = firstHit ? document.referrer : '';
    firstHit = false;
    sendHit(url, buildHit({ siteId, pathname, metadataSource: source, docsPrefix, referrer }));
  }, [siteId, url, docsPrefix, pathname, source]);

  return <DocItem {...props} />;
}
