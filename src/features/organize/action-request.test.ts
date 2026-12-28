import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { pendingRequestFor, requestPageAction, useOrganizeActionRequest } from './action-request';

beforeEach(() => {
  useOrganizeActionRequest.setState({ seq: 0, action: null, answered: 0 });
  useAppStore.setState({ activeToolId: null });
});

const pending = (actionId: string): number =>
  pendingRequestFor(useOrganizeActionRequest.getState(), actionId);

describe('Ctrl+Shift+D, I and R', () => {
  it('open Organize pages – and never shut it when it is already open', () => {
    requestPageAction('delete');
    expect(useAppStore.getState().activeToolId).toBe('organize');
    requestPageAction('rotate-cw');
    expect(useAppStore.getState().activeToolId).toBe('organize');
  });

  it('ask exactly the matching button to take the keyboard', () => {
    requestPageAction('insert-from');
    expect(pending('insert-from')).toBeGreaterThan(0);
    expect(pending('delete')).toBe(0);
  });

  // A panel that remounts later (switching tools and back) must not grab the
  // keyboard again for a request it already answered.
  it('are answered once', () => {
    requestPageAction('delete');
    useOrganizeActionRequest.getState().answer(pending('delete'));
    expect(pending('delete')).toBe(0);
    requestPageAction('delete');
    expect(pending('delete')).toBeGreaterThan(0);
  });
});
