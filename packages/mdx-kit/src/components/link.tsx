import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

export interface LinkProps {
  href: string;
  className?: string;
  children?: ReactNode;
}

function PlainLink({ href, className, children }: LinkProps) {
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

const LinkContext = createContext<ComponentType<LinkProps>>(PlainLink);

/**
 * Komponen mdx-kit tidak bergantung pada router tertentu. Reader memasang
 * `@docusaurus/Link` di sini agar navigasi tetap SPA; studio memakai `<a>` biasa.
 */
export function MdxKitProvider({
  link,
  children,
}: {
  link: ComponentType<LinkProps>;
  children: ReactNode;
}) {
  return <LinkContext value={link}>{children}</LinkContext>;
}

export function useLinkComponent(): ComponentType<LinkProps> {
  return useContext(LinkContext);
}
