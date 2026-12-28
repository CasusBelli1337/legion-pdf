import { beforeEach, describe, expect, it } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { useTextPresenceStore, type TextPresence } from '@renderer/features/text/text-presence';
import { usePanelRequest } from './panel-request';
import { useStampsTabRequest } from './tab-request';
import { requestEditText } from './text-edit-request';

const scan: DocumentSession = {
  id: 'doc-scan',
  filePath: '/matters/Deposition Scan.pdf',
  fileName: 'Deposition Scan.pdf',
  bytes: new Uint8Array([1, 2, 3]),
  pageCount: 60,
  dirty: false,
};

function inFront(presence: TextPresence, bytes = scan.bytes): void {
  useAppStore.setState({ sessions: [scan], activeId: scan.id, activeToolId: null });
  useTextPresenceStore.setState({ bytes, presence });
}

beforeEach(() => {
  usePanelRequest.setState({ armed: 'off', seq: 0 });
  useStampsTabRequest.setState({ seq: 0, tab: 'exhibit', showing: null });
});

describe('requestEditText', () => {
  it('does not arm on a scan; it opens Add or cover text, where the scan is explained', () => {
    inFront('none');
    requestEditText();
    expect(usePanelRequest.getState().armed).toBe('off');
    expect(useAppStore.getState().activeToolId).toBe('stamps');
    expect(useStampsTabRequest.getState().tab).toBe('text');
  });

  it('leaves that explanation up when asked again, rather than shutting it', () => {
    inFront('none');
    useAppStore.setState({ activeToolId: 'stamps' });
    useStampsTabRequest.setState({ showing: 'text' });
    requestEditText();
    expect(useAppStore.getState().activeToolId).toBe('stamps');
    expect(usePanelRequest.getState().armed).toBe('off');
  });

  it('arms at once on a document with words, and opens no panel', () => {
    inFront('text');
    requestEditText();
    expect(usePanelRequest.getState().armed).toBe('edit');
    expect(useAppStore.getState().activeToolId).toBeNull();
  });

  it('arms while the answer is still coming, or when it is about other bytes', () => {
    inFront('checking');
    requestEditText();
    expect(usePanelRequest.getState().armed).toBe('edit');
    usePanelRequest.setState({ armed: 'off' });
    inFront('none', new Uint8Array([9]));
    requestEditText();
    expect(usePanelRequest.getState().armed).toBe('edit');
  });

  it('always puts an armed Edit text away', () => {
    inFront('none');
    usePanelRequest.setState({ armed: 'edit' });
    requestEditText();
    expect(usePanelRequest.getState().armed).toBe('off');
  });
});
