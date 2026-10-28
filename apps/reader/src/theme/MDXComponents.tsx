import { Card, Cards, Steps } from '@knowledge-arch/mdx-kit';
import Admonition from '@theme/Admonition';
import TabItem from '@theme/TabItem';
import Tabs from '@theme/Tabs';
import MDXComponents from '@theme-original/MDXComponents';

// Swizzle "wrap": tambahkan komponen allowlist (mdx-kit/allowlist.ts) sebagai komponen global,
// sehingga dokumen bisa memakainya tanpa import.
export default {
  ...MDXComponents,
  Tabs,
  TabItem,
  Admonition,
  Cards,
  Card,
  Steps,
};
