import type { ReactNode } from 'react';
import styles from './components.module.css';
import { useLinkComponent } from './link';

/** Grid kartu responsif. Isi: satu atau lebih `<Card>`. */
export function Cards({ children, cols }: { children?: ReactNode; cols?: 1 | 2 | 3 }) {
  return (
    <div className={styles.cards} data-cols={cols ?? 2}>
      {children}
    </div>
  );
}

export interface CardProps {
  title: string;
  href?: string;
  /** Ikon singkat (emoji atau karakter), opsional. */
  icon?: string;
  children?: ReactNode;
}

/** Kartu dengan judul, deskripsi (children markdown), dan tautan opsional. */
export function Card({ title, href, icon, children }: CardProps) {
  const Link = useLinkComponent();
  const body = (
    <>
      <div className={styles.cardTitle}>
        {icon ? (
          <span className={styles.cardIcon} aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <span>{title}</span>
        {href ? (
          <span className={styles.cardArrow} aria-hidden="true">
            →
          </span>
        ) : null}
      </div>
      {children ? <div className={styles.cardBody}>{children}</div> : null}
    </>
  );

  return href ? (
    <Link href={href} className={`${styles.card} ${styles.cardLink}`}>
      {body}
    </Link>
  ) : (
    <div className={styles.card}>{body}</div>
  );
}
