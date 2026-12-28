import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FeedbackPayload } from '@shared/options-feedback';
import { FeedbackOutbox, OUTBOX_WAITING_MAX, OutboxFullError } from './outbox';
import { readOrCreateInstallId } from './install-id';

function piece(id: string): FeedbackPayload {
  return {
    v: 1,
    product: 'legion-pdf',
    id,
    install: '0123456789abcdef0123456789abcdef',
    written: '2026-12-14T18:30:00.000Z',
    rating: 5,
    topic: null,
    words: `words of ${id}`,
    email: null,
    app: '0.8.0',
    os: 'Windows 10.0.26100 (x64)',
    window: '1440x900',
    theme: 'light',
    tool: null,
    panel: null,
  };
}

let dir: string;
let file: string;
const NOW = (): Date => new Date('2026-12-14T19:00:00.000Z');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feedback-outbox-'));
  file = join(dir, 'feedback', 'outbox.json');
});

const ids = async (outbox: FeedbackOutbox): Promise<string[]> =>
  (await outbox.waiting()).map((waiting) => waiting.payload.id);

describe('the feedback outbox', () => {
  it('keeps a piece on disk until it is removed, across restarts', async () => {
    const first = new FeedbackOutbox(file, NOW);
    await first.add(piece('a'));
    await first.add(piece('b'));
    expect(await ids(new FeedbackOutbox(file, NOW))).toEqual(['a', 'b']);
    await first.remove('a');
    expect(await ids(new FeedbackOutbox(file, NOW))).toEqual(['b']);
  });

  it('never holds the same piece twice', async () => {
    const outbox = new FeedbackOutbox(file, NOW);
    await outbox.add(piece('a'));
    await outbox.add(piece('a'));
    expect(await ids(outbox)).toEqual(['a']);
  });

  it('loses nothing when many changes are asked for at once', async () => {
    const outbox = new FeedbackOutbox(file, NOW);
    await Promise.all(Array.from({ length: 20 }, (_, n) => outbox.add(piece(`p${n}`))));
    await Promise.all([outbox.remove('p3'), outbox.countTry('p4'), outbox.remove('p5')]);
    const waiting = await outbox.waiting();
    expect(waiting).toHaveLength(18);
    expect(waiting.find((entry) => entry.payload.id === 'p4')?.tries).toBe(1);
  });

  it('leaves no temporary file behind', async () => {
    const outbox = new FeedbackOutbox(file, NOW);
    await outbox.add(piece('a'));
    expect(readdirSync(join(dir, 'feedback'))).toEqual(['outbox.json']);
  });

  it('keeps a refused piece aside with the reason instead of dropping it', async () => {
    const outbox = new FeedbackOutbox(file, NOW);
    await outbox.add(piece('a'));
    await outbox.setAside('a', 'Too long.');
    expect(await ids(outbox)).toEqual([]);
    const stored = JSON.parse(readFileSync(file, 'utf8')) as { setAside: unknown[] };
    expect(stored.setAside).toEqual([
      { payload: piece('a'), why: 'Too long.', at: '2026-12-14T19:00:00.000Z' },
    ]);
  });

  it('keeps one e-signatures answer: a changed one takes the place of the one still waiting', async () => {
    const answer = (id: string): FeedbackPayload => ({ ...piece(id), topic: 'esign-interest' });
    const outbox = new FeedbackOutbox(file, NOW);
    await outbox.add(piece('note'));
    await outbox.add(answer('first'));
    await outbox.add({ ...piece('signing note'), topic: 'signing' });
    await outbox.add(answer('changed'));
    expect(await ids(outbox)).toEqual(['note', 'signing note', 'changed']);
  });

  it('refuses a new piece out loud once the outbox is full', async () => {
    const outbox = new FeedbackOutbox(file, NOW);
    for (let n = 0; n < OUTBOX_WAITING_MAX; n += 1) await outbox.add(piece(`p${n}`));
    await expect(outbox.add(piece('one-too-many'))).rejects.toBeInstanceOf(OutboxFullError);
    expect(await outbox.waiting()).toHaveLength(OUTBOX_WAITING_MAX);
  });

  it.each([
    ['cut-off JSON', '{"version":1,"waiting":[{"payl'],
    ['another shape', '{"version":1,"waiting":"none","setAside":[]}'],
    ['a newer version', '{"version":2,"waiting":[],"setAside":[]}'],
  ])('moves a damaged file aside (%s) and starts a new one', async (_name, text) => {
    const seeded = new FeedbackOutbox(file, NOW);
    await seeded.add(piece('seed'));
    writeFileSync(file, text);

    const outbox = new FeedbackOutbox(file, NOW);
    expect(await ids(outbox)).toEqual([]);
    const aside = 'outbox.json.unreadable-2026-12-14T19-00-00-000Z';
    expect(readdirSync(join(dir, 'feedback'))).toContain(aside);
    expect(readFileSync(join(dir, 'feedback', aside), 'utf8')).toBe(text);
    expect(outbox.problem).toContain(aside);

    await outbox.add(piece('after'));
    expect(await ids(new FeedbackOutbox(file, NOW))).toEqual(['after']);
  });
});

describe('the install id', () => {
  it('is 32 random hex characters, made once and then kept', async () => {
    const path = join(dir, 'feedback', 'install-id');
    const first = await readOrCreateInstallId(path);
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(await readOrCreateInstallId(path)).toBe(first);
  });

  it('is different on another install, and remade if the file is damaged', async () => {
    const one = await readOrCreateInstallId(join(dir, 'one', 'install-id'));
    const two = await readOrCreateInstallId(join(dir, 'two', 'install-id'));
    expect(one).not.toBe(two);
    writeFileSync(join(dir, 'one', 'install-id'), 'not an id');
    expect(await readOrCreateInstallId(join(dir, 'one', 'install-id'))).toMatch(/^[0-9a-f]{32}$/);
  });
});
