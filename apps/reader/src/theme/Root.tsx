import Link from '@docusaurus/Link';
import { MdxKitProvider, type LinkProps } from '@knowledge-arch/mdx-kit';
import type { ReactNode } from 'react';

// Tautan di komponen mdx-kit memakai router Docusaurus (navigasi SPA, baseUrl).
function DocusaurusLink({ href, className, children }: LinkProps) {
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
}

export default function Root({ children }: { children: ReactNode }) {
  return <MdxKitProvider link={DocusaurusLink}>{children}</MdxKitProvider>;
}
