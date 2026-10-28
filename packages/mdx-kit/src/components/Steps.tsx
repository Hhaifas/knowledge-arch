import type { ReactNode } from 'react';
import styles from './components.module.css';

/**
 * Langkah bernomor. Setiap heading `###` di dalamnya menjadi satu langkah, sehingga
 * isinya tetap markdown biasa (aman untuk round-trip editor):
 *
 * <Steps>
 * ### Pasang
 * ...
 * ### Jalankan
 * ...
 * </Steps>
 */
export function Steps({ children }: { children?: ReactNode }) {
  return <div className={styles.steps}>{children}</div>;
}
