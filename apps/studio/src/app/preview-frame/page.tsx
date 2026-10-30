'use client';

import {
  previewComponents,
  renderPreview,
  type PreviewContent,
} from '@knowledge-arch/mdx-kit/preview';
import {
  Component,
  isValidElement,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { MermaidDiagram } from '@/components/mermaid-diagram';
import { isToPreview, type FromPreview } from '@/lib/preview-protocol';
import './preview.css';

/** Error saat render (mis. komponen melempar) tidak boleh mematikan iframe. */
class RenderBoundary extends Component<
  { children: ReactNode; onError(message: string): void; resetKey: unknown },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error.message);
  }
  override componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed)
      this.setState({ failed: false });
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Origin studio yang menyematkan iframe ini. Penyematan dibatasi CSP `frame-ancestors`,
 * jadi nilai ini hanya dipakai untuk memvalidasi dan membalas pesan secara spesifik.
 */
function parentOrigin(): string | null {
  const value = new URLSearchParams(window.location.search).get('parent');
  try {
    return value ? new URL(value).origin : null;
  } catch {
    return null;
  }
}

function reply(message: FromPreview) {
  const target = parentOrigin();
  if (target) window.parent.postMessage(message, target);
}

function scrollToLine(line: number) {
  const blocks = Array.from(document.querySelectorAll<HTMLElement>('[data-line]'));
  let target: HTMLElement | undefined;
  for (const block of blocks) {
    if (Number(block.dataset.line) <= line) target = block;
    else break;
  }
  if (target) window.scrollTo({ top: target.offsetTop - 16 });
  else window.scrollTo({ top: 0 });
}

type Theme = 'light' | 'dark';

/** Blok ```mermaid dirender sebagai diagram (sama seperti @docusaurus/theme-mermaid di reader). */
function createPre(theme: Theme, errorLabel: string) {
  return function Pre(props: ComponentProps<'pre'>) {
    const child = props.children;
    if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      const { className, children } = child.props;
      if (className?.split(' ').includes('language-mermaid') && typeof children === 'string') {
        const line = (props as Record<string, unknown>)['data-line'];
        return (
          <div data-line={typeof line === 'number' ? line : undefined}>
            <MermaidDiagram code={children} theme={theme} delay={0} errorLabel={errorLabel} />
          </div>
        );
      }
    }
    return <pre {...props} />;
  };
}

export default function PreviewFrame() {
  const [content, setContent] = useState<{ Content: PreviewContent; version: number } | null>(null);
  const [theme, setTheme] = useState<Theme>('light');
  const t = useTranslations('preview');
  const errorLabel = t('mermaidError');
  const components = useMemo(
    () => ({ ...previewComponents, pre: createPre(theme, errorLabel) }),
    [theme, errorLabel],
  );

  useEffect(() => {
    let version = 0;
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== parentOrigin()) return;
      if (!isToPreview(event.data)) return;
      const message = event.data;
      if (message.type === 'scroll') {
        scrollToLine(message.line);
        return;
      }
      document.documentElement.classList.toggle('dark', message.theme === 'dark');
      setTheme(message.theme);
      const current = ++version;
      try {
        const Content = await renderPreview(message.source, message.format);
        if (current !== version) return; // ada render yang lebih baru
        setContent({ Content, version: current });
        reply({ type: 'rendered', error: null });
      } catch (error) {
        if (current === version) {
          reply({
            type: 'rendered',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    };
    window.addEventListener('message', onMessage);
    reply({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!content) return null;
  const { Content, version } = content;
  return (
    <main className="ka-prose">
      <RenderBoundary resetKey={version} onError={(m) => reply({ type: 'rendered', error: m })}>
        <Content components={components} />
      </RenderBoundary>
    </main>
  );
}
