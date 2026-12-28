import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession, EsignServiceStatus } from '@shared/types';
import { EsignPanel } from './esign-panel';
import { USE_QUESTION } from './interest';
import { NOT_YET_TITLE } from './not-in-this-version';

const seen = vi.hoisted(() => ({
  service: null as EsignServiceStatus | null,
  isReading: false,
  session: null as DocumentSession | null,
}));

// The viewer draws with pdf.js, which needs a real page; the panel only asks it for its api.
vi.mock('@renderer/components/viewer', () => ({
  useViewerApi: () => null,
  acquireDocument: () => undefined,
  releaseDocument: () => undefined,
}));
vi.mock('./use-esign-overlay', () => ({ useEsignOverlay: () => undefined }));
vi.mock('@renderer/app/store', async (original) => ({
  ...(await original<object>()),
  useActiveSession: () => seen.session,
}));
vi.mock('./use-esign-config', () => ({
  useEsignConfig: () => ({
    service: seen.service,
    isReading: seen.isReading,
    mail: { configured: false, baseUrl: '', from: '' },
  }),
}));

const DOCUMENT: DocumentSession = {
  id: 'd1',
  filePath: 'C:\\Matters\\Settlement Agreement.pdf',
  fileName: 'Settlement Agreement.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 4,
  dirty: false,
};
const CONNECTED: EsignServiceStatus = { configured: true, baseUrl: 'https://sign.example' };

const panel = (): string => renderToStaticMarkup(createElement(EsignPanel));

beforeEach(() => {
  seen.service = CONNECTED;
  seen.isReading = false;
  seen.session = DOCUMENT;
});

/** What the panel holds and says, without the class names a restyle of every panel would change. */
const withoutLooks = (html: string): string =>
  html.replace(/ class="[^"]*"/g, '').replace(/></g, '>\n<');

describe('an install with a signing service connected', () => {
  // The snapshot is the panel as it stood before the "not in this version" notice
  // existed. The owner sends real documents with it, so it must not change by accident.
  it('sees the same request panel as before the notice existed', () => {
    expect(withoutLooks(panel())).toMatchSnapshot();
  });

  it('is never told the tool is missing, and is never asked about it', () => {
    const html = panel();
    expect(html).toContain('Send for signature');
    for (const words of [NOT_YET_TITLE, USE_QUESTION, 'a month']) {
      expect(html).not.toContain(words);
    }
  });

  it('asks for a document first when none is open, as before', () => {
    seen.session = null;
    const html = panel();
    expect(html).toContain('electronic signatures');
    expect(html).not.toContain(NOT_YET_TITLE);
  });

  it('keeps the request panel when the connection cannot be read', () => {
    seen.service = null;
    expect(panel()).toContain('Send for signature');
  });
});

describe('an install with no signing service', () => {
  beforeEach(() => {
    seen.service = { configured: false, baseUrl: 'https://sign.example' };
  });

  it('says so, asks the first question, and shows no form that leads nowhere', () => {
    const html = panel();
    expect(html).toContain(NOT_YET_TITLE);
    expect(html).toContain('legion.law');
    expect(html).toContain(USE_QUESTION);
    expect(html).not.toContain('Send for signature');
    expect(html).not.toContain('Message to signers');
  });

  it('keeps what works without a service, and the place to connect one', () => {
    const html = panel();
    expect(html).toContain('Add my own signature');
    expect(html).toContain('Make a fillable PDF to sign');
    expect(html).toContain('Settings');
  });

  it('says it with no document open too', () => {
    seen.session = null;
    expect(panel()).toContain(NOT_YET_TITLE);
  });
});

it('shows neither panel until the connection has been read, so the wrong one never flashes', () => {
  seen.isReading = true;
  expect(panel()).toBe('');
});
