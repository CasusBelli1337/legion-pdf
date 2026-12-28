import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { disarmTextTool, requestTextTool, usePanelRequest } from './panel-request';

beforeEach(() => {
  usePanelRequest.setState({ armed: 'off', seq: 0 });
  useAppStore.setState({ activeToolId: null });
});

describe('requestTextTool', () => {
  it('arms the tool and opens no side panel', () => {
    requestTextTool('edit');
    expect(usePanelRequest.getState().armed).toBe('edit');
    // The whole point: editing text must not push the document aside.
    expect(useAppStore.getState().activeToolId).toBeNull();
  });

  it('leaves whatever panel is already open exactly as it was', () => {
    useAppStore.setState({ activeToolId: 'redact' });
    requestTextTool('edit');
    expect(useAppStore.getState().activeToolId).toBe('redact');
  });

  it('toggles: asking for the tool that is already armed puts it away', () => {
    requestTextTool('edit');
    requestTextTool('edit');
    expect(usePanelRequest.getState().armed).toBe('off');
  });

  it('swaps one tool for another, and numbers every request', () => {
    requestTextTool('text');
    requestTextTool('cover');
    expect(usePanelRequest.getState().armed).toBe('cover');
    expect(usePanelRequest.getState().seq).toBe(2);
  });
});

describe('disarmTextTool', () => {
  it('puts the armed tool away as a request the host hears', () => {
    requestTextTool('edit');
    disarmTextTool();
    expect(usePanelRequest.getState()).toMatchObject({ armed: 'off', seq: 2 });
  });

  it('is silent when nothing is armed', () => {
    disarmTextTool();
    expect(usePanelRequest.getState().seq).toBe(0);
  });

  it('does not count the host putting a tool away as a request', () => {
    requestTextTool('cover');
    usePanelRequest.getState().setArmed('off');
    expect(usePanelRequest.getState()).toMatchObject({ armed: 'off', seq: 1 });
  });
});
