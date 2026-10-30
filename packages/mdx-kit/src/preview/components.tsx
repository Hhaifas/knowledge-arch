import {
  Children,
  isValidElement,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import styles from './preview.module.css';

/**
 * Padanan komponen tema Docusaurus untuk preview studio (Tabs, TabItem, Admonition).
 * Tampilannya mendekati reader; hasil akhir tetap dilihat di reader (D-007).
 */

const ADMONITION_LABELS: Record<string, string> = {
  note: 'Catatan',
  tip: 'Tip',
  info: 'Info',
  warning: 'Peringatan',
  danger: 'Bahaya',
  important: 'Penting',
};

export function Admonition({
  type = 'note',
  title,
  children,
}: {
  type?: string;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.admonition} data-type={type} role="note">
      <div className={styles.admonitionTitle}>{title ?? ADMONITION_LABELS[type] ?? type}</div>
      <div className={styles.admonitionBody}>{children}</div>
    </div>
  );
}

interface TabItemProps {
  value: string;
  label?: string;
  default?: boolean;
  children?: ReactNode;
}

export function TabItem({ children }: TabItemProps) {
  return <>{children}</>;
}

export function Tabs({ children }: { children?: ReactNode; groupId?: string }) {
  const items = Children.toArray(children).filter(
    (child): child is ReactElement<TabItemProps> =>
      isValidElement(child) && !!(child.props as TabItemProps).value,
  );
  const initial = items.find((i) => i.props.default) ?? items[0];
  const [active, setActive] = useState(initial?.props.value);
  const id = useId();

  return (
    <div className={styles.tabs}>
      <div role="tablist" className={styles.tabList}>
        {items.map((item) => (
          <button
            key={item.props.value}
            type="button"
            role="tab"
            id={`${id}-${item.props.value}`}
            aria-selected={item.props.value === active}
            className={styles.tab}
            onClick={() => setActive(item.props.value)}
          >
            {item.props.label ?? item.props.value}
          </button>
        ))}
      </div>
      {items.map((item) =>
        item.props.value === active ? (
          <div key={item.props.value} role="tabpanel" aria-labelledby={`${id}-${item.props.value}`}>
            {item.props.children}
          </div>
        ) : null,
      )}
    </div>
  );
}
