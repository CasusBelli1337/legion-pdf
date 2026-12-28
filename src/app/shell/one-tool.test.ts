import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMarkupTool } from '@renderer/features/markup/markup-tool';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { requestTextTool, usePanelRequest } from '@renderer/features/stamps/panel-request';
import { useStampsTabRequest } from '@renderer/features/stamps/tab-request';
import { useAppStore } from '../store';
import { armHighlight, armText, openStamps, toggleTool } from '../tool-actions';
import { keepOneToolOn } from './one-tool';
import { QUICK_TOOLS } from './quick-tools-config';
import { readQuickState } from './use-quick-state';

// The viewer draws with pdf.js, which needs a real page; no tool button does.
vi.mock('@renderer/components/viewer', () => ({}));

const lit = (): string[] =>
  QUICK_TOOLS.filter((tool) => tool.isOn(readQuickState())).map((tool) => tool.id);

/** What the Stamps panel does once a request has put a tab on screen. */
function openTab(tab: 'exhibit' | 'signature' | 'text'): void {
  openStamps(tab);
  useStampsTabRequest.getState().noteShowing(tab);
}

let stop: () => void;
beforeEach(() => {
  useAppStore.setState({ activeToolId: null });
  useMarkupTool.setState({ armed: 'off' });
  usePanelRequest.setState({ armed: 'off', status: { typing: 'none', note: null } });
  useStampsTabRequest.setState({ showing: null });
  useRedactionStore.setState({ drawing: false });
  stop = keepOneToolOn();
});
afterEach(() => stop());

describe('one tool at a time', () => {
  it('puts Add text away when Redact is opened: only Redact reads as on', () => {
    armText('text');
    expect(lit()).toEqual(['add-text']);
    toggleTool('redact');
    expect(usePanelRequest.getState().armed).toBe('off');
    expect(lit()).toEqual(['redact']);
  });

  it.each(['exhibit', 'signature'] as const)('puts it away when the %s tab opens', (tab) => {
    armText('text');
    openTab(tab);
    expect(usePanelRequest.getState().armed).toBe('off');
    expect(lit()).toEqual([tab]);
  });

  it('keeps it on when its own tab opens', () => {
    armText('text');
    openTab('text');
    expect(usePanelRequest.getState().armed).toBe('text');
  });

  it('shows only the armed tool as on over an open panel, and goes back to the panel', () => {
    toggleTool('redact');
    armHighlight();
    expect(lit()).toEqual(['highlight']);
    toggleTool('redact');
    expect(useAppStore.getState().activeToolId).toBe('redact');
    expect(lit()).toEqual(['redact']);
  });

  it('never has the redaction box and another tool waiting for the same drag', () => {
    toggleTool('redact');
    useRedactionStore.getState().setDrawing(true);
    armText('text');
    expect(useRedactionStore.getState().drawing).toBe(false);
    useRedactionStore.getState().setDrawing(true);
    expect(usePanelRequest.getState().armed).toBe('off');
  });

  it('drops no words that are being typed', () => {
    requestTextTool('edit');
    const { seq } = usePanelRequest.getState();
    usePanelRequest.getState().setStatus({ typing: 'block', note: null });
    toggleTool('redact');
    // Off, but not as a request: a request empties whatever is open.
    expect(usePanelRequest.getState()).toMatchObject({ armed: 'off', seq });
  });
});
