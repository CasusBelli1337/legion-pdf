import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC } from '@shared/ipc';
import type { InvokeChannel } from '@shared/ipc';
import { IPC_POLICY } from '@shared/ipc-policy';

type Wrapped = (event: unknown, ...args: unknown[]) => Promise<{ value: unknown }>;
const registered = new Map<string, Wrapped>();
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Wrapped) => registered.set(channel, handler) },
}));

const { handle, trustSender } = await import('./guard');
const { turnKindOf } = await import('./turn-table');

const DOC = '6f1d2c3a-0000-4000-8000-000000000001';
const HIGHLIGHT = { page: 1, rects: [{ x: 1, y: 1, width: 5, height: 5 }] };
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function call(channel: string, ...args: unknown[]): Promise<{ value: unknown }> {
  const wrapped = registered.get(channel);
  if (wrapped === undefined) throw new Error(`${channel} was never registered`);
  return wrapped({}, ...args);
}

beforeEach(() => {
  registered.clear();
  trustSender(() => true);
});

describe('which requests take a turn', () => {
  it('covers every channel the policy says changes an open document', () => {
    const changing = Object.entries(IPC_POLICY)
      .filter(([, policy]) => policy.writes.startsWith('the open document in memory'))
      .map(([channel]) => channel as InvokeChannel);
    expect(changing.length).toBeGreaterThan(20);
    expect(changing.filter((channel) => turnKindOf(channel) !== 'holds')).toEqual([]);
  });

  // The policy is prose; the code is what writes. Every handler file that
  // swaps bytes in the store must go through a channel that holds.
  it('leaves no writer outside the guard: only known files call setBytes', () => {
    const folder = import.meta.dirname;
    const writers = readdirSync(folder)
      .filter((name) => name.endsWith('.ts') && !name.includes('.test'))
      .filter((name) => readFileSync(join(folder, name), 'utf8').includes('store.setBytes('));
    expect(writers.sort()).toEqual([
      'comments.ts',
      'edit.ts',
      'ocr.ts',
      'ops-assembly.ts',
      'ops.ts',
      'stamp.ts',
    ]);
    // Centurion's changes start in main, not from a request: ai.ts holds for them.
    expect(readFileSync(join(folder, 'ai.ts'), 'utf8')).toContain('documentTurns.hold(docId');
  });

  it('has everything that takes the document away wait or hold', () => {
    const exits: InvokeChannel[] = [
      IPC.file.save,
      IPC.file.saveAs,
      IPC.file.close,
      IPC.redact.apply,
      IPC.export.run,
      IPC.esign.exportFillable,
      IPC.esign.createRequest,
      IPC.app.print,
      IPC.ops.split,
      IPC.ops.merge,
    ];
    expect(exits.filter((channel) => turnKindOf(channel) === 'free')).toEqual([]);
    // Drawing the page for a running change reads the document: waiting would deadlock.
    expect(turnKindOf(IPC.file.read)).toBe('free');
  });
});

describe('a save asked for while a change is being written', () => {
  it('runs after it, and holds the whole of it', async () => {
    let bytes = 'page';
    let saved = '';
    handle(IPC.stamp.highlight, async () => {
      const read = bytes;
      await tick();
      bytes = `${read}+highlight`;
      return undefined as never;
    });
    handle(IPC.file.save, () => {
      saved = bytes;
      return undefined as never;
    });

    const change = call(IPC.stamp.highlight, DOC, HIGHLIGHT);
    await call(IPC.file.save, DOC);
    await change;

    expect(saved).toBe('page+highlight');
  });
});
