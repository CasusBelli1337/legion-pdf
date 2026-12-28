import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { useFormStore } from '../../features/forms/form-store';
import { useAppStore } from '../store';
import { StatusFooter } from './status-footer';
import { TabBar } from './tab-bar';

vi.mock('zustand', () => import('@renderer/lib/live-store.testkit'));
// The viewer draws with pdf.js, which needs a real page; the tab bar only takes a constant from it.
vi.mock('../../components/viewer', () => ({ TAB_DRAG_TYPE: 'test' }));

const FORM: DocumentSession = {
  id: 'form',
  filePath: '/matters/Declaration form.pdf',
  fileName: 'Declaration form.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 1,
  dirty: false,
};

const tab = (): string => renderToStaticMarkup(createElement(TabBar, { onClose: () => undefined }));
const footer = (): string => renderToStaticMarkup(createElement(StatusFooter));

beforeEach(() => {
  useFormStore.getState().clearDocument(FORM.id);
  useAppStore.setState({ sessions: [FORM], activeId: FORM.id });
});

describe('typed form answers that are not in the file yet', () => {
  it('put the unsaved dot on the tab and "Unsaved changes" in the footer', () => {
    useFormStore.getState().replaceEdits(FORM.id, { 'party.name': 'Daniel R. Ashford' });
    expect(tab()).toContain('title="Unsaved changes"');
    expect(footer()).toContain('Unsaved changes');
  });

  it('leave a document with nothing typed reading as saved', () => {
    expect(tab()).not.toContain('Unsaved changes');
    expect(footer()).toContain('Saved');
    expect(footer()).not.toContain('Unsaved changes');
  });
});
