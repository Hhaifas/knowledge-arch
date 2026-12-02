// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/id.json';
import { ReaderPanel } from './reader-panel';

const WS = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';
const ORIGIN = 'http://reader.test';
const page = {
  type: 'ka:reader-page',
  version: 1,
  site: WS,
  path: `/sites/${WS}/panduan`,
  source: 'docs/panduan.md',
  title: 'Panduan Menulis',
};

function wrap(children: ReactNode) {
  return (
    <NextIntlClientProvider locale="id" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

function setup(siteBuilt: boolean | undefined = true) {
  const onPage = vi.fn();
  render(
    wrap(
      <ReaderPanel
        workspaceId={WS}
        origin={ORIGIN}
        homeUrl={`${ORIGIN}/sites/${WS}/`}
        target={null}
        siteBuilt={siteBuilt}
        viewsFor={(path) => (path === page.path ? 12 : null)}
        onPage={onPage}
      />,
    ),
  );
  return onPage;
}

function post(data: unknown, origin = ORIGIN, source?: MessageEventSource | null) {
  const frame = screen.getByTestId('reader-frame') as HTMLIFrameElement;
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data, origin, source: source ?? frame.contentWindow }),
    );
  });
}

afterEach(cleanup);

describe('ReaderPanel', () => {
  it('iframe tersandbox tanpa navigasi top-level', () => {
    setup();
    const frame = screen.getByTestId('reader-frame');
    expect(frame.getAttribute('src')).toBe(`${ORIGIN}/sites/${WS}/`);
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation');
  });

  it('pesan valid dari iframe: judul, jumlah kunjungan, dan tombol edit', () => {
    const onPage = setup();
    post(page);
    expect(screen.getByText('Panduan Menulis')).toBeTruthy();
    expect(screen.getByText('12 kunjungan di rentang ini')).toBeTruthy();
    expect(screen.getByTestId('reader-edit').getAttribute('href')).toBe(
      `/w/${WS}?path=docs%2Fpanduan.md`,
    );
    expect(onPage).toHaveBeenCalledWith(page);
  });

  it('mengabaikan origin lain, sumber selain iframe, dan bentuk yang salah', () => {
    const onPage = setup();
    post(page, 'https://evil.example');
    post(page, ORIGIN, window);
    post({ ...page, source: '../.env' });
    expect(onPage).not.toHaveBeenCalled();
    expect(screen.queryByTestId('reader-edit')).toBeNull();
  });

  it('situs belum dibangun: petunjuk, tanpa iframe', () => {
    setup(false);
    expect(screen.queryByTestId('reader-frame')).toBeNull();
    expect(screen.getByText(/belum dibangun/)).toBeTruthy();
  });
});
