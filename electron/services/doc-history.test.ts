import { describe, expect, it } from 'vitest';
import { DocumentHistory, EmptySnapshotError, UNDO_DEPTH } from './doc-history';

/** Stand-ins for PDF byte arrays; identity is what the history moves around. */
function version(marker: number): Uint8Array {
  return new Uint8Array([marker]);
}

describe('DocumentHistory.record', () => {
  it('starts with nothing to step to in either direction', () => {
    expect(new DocumentHistory().state).toEqual({ canUndo: false, canRedo: false });
  });

  it('makes an undo available once a version has been recorded', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    expect(history.state).toMatchObject({ canUndo: true, canRedo: false });
  });

  it('keeps the ten most recent versions and drops the oldest', () => {
    const history = new DocumentHistory();
    for (let index = 0; index <= UNDO_DEPTH; index += 1) history.record(version(index));

    // Version 0 fell off the back; stepping all the way lands on version 1.
    const restored: number[] = [];
    let current = version(99);
    for (let step = 0; step < UNDO_DEPTH; step += 1) {
      const previous = history.stepBack(current);
      expect(previous).not.toBeNull();
      if (previous === null) return;
      restored.push(previous.bytes[0] ?? -1);
      current = previous.bytes;
    }
    expect(restored).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(history.stepBack(current)).toBeNull();
  });

  it('refuses to record an empty version rather than storing a hole', () => {
    expect(() => new DocumentHistory().record(new Uint8Array(0))).toThrow(EmptySnapshotError);
  });
});

describe('DocumentHistory stepping', () => {
  it('returns null when there is nothing to undo or redo', () => {
    const history = new DocumentHistory();
    expect(history.stepBack(version(1))).toBeNull();
    expect(history.stepForward(version(1))).toBeNull();
  });

  it('hands back the recorded version and offers a redo of what was current', () => {
    const history = new DocumentHistory();
    const before = version(1);
    const after = version(2);
    history.record(before);

    expect(history.stepBack(after)?.bytes).toBe(before);
    expect(history.state).toEqual({ canUndo: false, canRedo: true });
    expect(history.stepForward(before)?.bytes).toBe(after);
    expect(history.state).toMatchObject({ canUndo: true, canRedo: false });
  });

  it('walks back through several edits in order', () => {
    const history = new DocumentHistory();
    const [first, second, third] = [version(1), version(2), version(3)];
    history.record(first);
    history.record(second);

    expect(history.stepBack(third)?.bytes).toBe(second);
    expect(history.stepBack(second)?.bytes).toBe(first);
    expect(history.stepBack(first)).toBeNull();
  });

  // The classic redo trap: undo, then make a new edit — the branch that was
  // undone can no longer be reached, and offering it would restore the wrong PDF.
  it('drops the redo stack as soon as a new edit is recorded', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    history.stepBack(version(2));
    expect(history.state.canRedo).toBe(true);

    history.record(version(3));

    expect(history.state).toMatchObject({ canUndo: true, canRedo: false });
    expect(history.stepForward(version(4))).toBeNull();
  });

  it('clear drops both directions', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    history.stepBack(version(2));
    history.clear();
    expect(history.state).toEqual({ canUndo: false, canRedo: false });
  });

  it('refuses to step away from empty current bytes', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    expect(() => history.stepBack(new Uint8Array(0))).toThrow(EmptySnapshotError);
  });
});

/**
 * The tag labels the CHANGE, not either version around it. A lane rolls its
 * panel back off that string, so undoing 'exhibit:A' and then redoing it have
 * to report the same tag — a tag that drifted onto the neighbouring version
 * would restore the wrong exhibit letter on the way forward.
 */
describe('DocumentHistory tags', () => {
  it('hands back the tag of the change an undo takes back', () => {
    const history = new DocumentHistory();
    history.record(version(1), 'exhibit:A');
    expect(history.stepBack(version(2))?.tag).toBe('exhibit:A');
  });

  it('leaves the tag undefined when the change was recorded without one', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    expect(history.stepBack(version(2))?.tag).toBeUndefined();
  });

  it('keeps every change under its own tag, walking back and forward again', () => {
    const history = new DocumentHistory();
    const [oldest, middle, newest] = [version(0), version(1), version(2)];
    history.record(oldest, 'exhibit:A');
    history.record(middle, 'watermark');

    expect(history.stepBack(newest)).toMatchObject({ bytes: middle, tag: 'watermark' });
    expect(history.stepBack(middle)).toMatchObject({ bytes: oldest, tag: 'exhibit:A' });

    // Forward through the same two boundaries, in the same order they were made.
    expect(history.stepForward(oldest)).toMatchObject({ bytes: middle, tag: 'exhibit:A' });
    expect(history.stepForward(middle)).toMatchObject({ bytes: newest, tag: 'watermark' });
  });

  it('peeks the tag without moving the history', () => {
    const history = new DocumentHistory();
    history.record(version(1), 'bates:ASHFORD000001');

    expect(history.peekBack()?.tag).toBe('bates:ASHFORD000001');
    expect(history.state).toMatchObject({ canUndo: true, canRedo: false });
  });
});

/**
 * The mark is how the footer's "Undo" link knows the change at the top of the
 * history is still the one its line describes. It must name the change, not a
 * position: a position is reused after an undo and a new edit, a mark never is.
 */
describe('DocumentHistory marks', () => {
  it('names the change an undo would take back, and nothing when there is none', () => {
    const history = new DocumentHistory();
    expect(history.state.undoMark).toBeUndefined();
    history.record(version(1));
    const first = history.state.undoMark;
    history.record(version(2));
    expect(first).toBeTypeOf('number');
    expect(history.state.undoMark).not.toBe(first);
  });

  it('carries the mark across undo and redo with its change', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    const older = history.state.undoMark;
    history.record(version(2));
    const newer = history.state.undoMark;

    history.stepBack(version(3));
    expect(history.state.undoMark).toBe(older);
    history.stepForward(version(2));
    expect(history.state.undoMark).toBe(newer);
  });

  it('never hands an old mark to a new change made after an undo', () => {
    const history = new DocumentHistory();
    history.record(version(1));
    const undone = history.state.undoMark;
    history.stepBack(version(2));
    history.record(version(1));
    expect(history.state.undoMark).not.toBe(undone);
  });
});

/** Ten copies of a 200 MB scan held 2 GB: the total is capped as well as the count. */
describe('DocumentHistory size', () => {
  const sized = (size: number): Uint8Array => new Uint8Array(size).fill(1);

  it('lets the oldest steps go once their total passes the budget', () => {
    const history = new DocumentHistory(10, 100);
    for (let edit = 0; edit < 5; edit += 1) history.record(sized(40));

    let steps = 0;
    while (history.stepBack(sized(40)) !== null) steps += 1;
    expect(steps).toBe(2);
  });

  it('always keeps one step, however large the document', () => {
    const history = new DocumentHistory(10, 100);
    history.record(sized(5));
    history.record(sized(500));
    expect(history.peekBack()?.bytes.byteLength).toBe(500);
    expect(history.stepBack(sized(500))).not.toBeNull();
    expect(history.stepBack(sized(500))).toBeNull();
  });

  it('keeps all ten steps of an ordinary document', () => {
    const history = new DocumentHistory();
    for (let edit = 0; edit < UNDO_DEPTH; edit += 1) history.record(sized(1000));
    expect(history.state.lostMark).toBeUndefined();
  });

  it('names the latest step it let go, until a fresh start makes it moot', () => {
    const history = new DocumentHistory(10, 100);
    history.record(sized(80));
    const first = history.state.undoMark;
    history.record(sized(80));
    expect(history.state.lostMark).toBe(first);

    history.stepBack(sized(80));
    expect(history.state).toMatchObject({ canUndo: false, lostMark: first });
    history.record(sized(80));
    expect(history.state.lostMark).toBeUndefined();
  });

  it('says nothing about steps dropped for their number, as before', () => {
    const history = new DocumentHistory(2, 100);
    for (let edit = 0; edit < 4; edit += 1) history.record(sized(1));
    expect(history.state.lostMark).toBeUndefined();
  });
});
