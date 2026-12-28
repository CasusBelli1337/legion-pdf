/**
 * The four stores a tool button reads to show itself pressed, gathered into one
 * `QuickState` – live for components, and as a snapshot for click handlers and
 * the one-time hints, which need to know what is on without re-rendering.
 */

import { useMarkupTool } from '@renderer/features/markup/markup-tool';
import { usePanelRequest } from '@renderer/features/stamps/panel-request';
import { useStampsTabRequest } from '@renderer/features/stamps/tab-request';
import { useAppStore } from '../store';
import type { QuickState } from './quick-tools-config';

export function useQuickState(): QuickState {
  return {
    markup: useMarkupTool((state) => state.armed),
    text: usePanelRequest((state) => state.armed),
    toolId: useAppStore((state) => state.activeToolId),
    stampsTab: useStampsTabRequest((state) => state.showing),
  };
}

export function readQuickState(): QuickState {
  return {
    markup: useMarkupTool.getState().armed,
    text: usePanelRequest.getState().armed,
    toolId: useAppStore.getState().activeToolId,
    stampsTab: useStampsTabRequest.getState().showing,
  };
}
