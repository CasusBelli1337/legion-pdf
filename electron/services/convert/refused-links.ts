/**
 * What a converted page asked for and did not get, counted for the receipt.
 * Files beside the page are not counted here: they are named, one by one
 * (local-files.ts).
 *
 * Counted by address: Chromium can ask for the same picture twice (an early
 * look-ahead request, then the real one), and the attorney is told about
 * links in the page, not about how often the browser engine tried them.
 *
 * Plain Node on purpose: no `electron` import (#seam:convert-electron-lazy).
 */

import { countOf } from '@shared/plural';
import type { Refusal } from './offline-requests';

type CountedRefusal = Exclude<Refusal, 'unseen' | 'beside'>;

function verb(count: number): string {
  return count === 1 ? 'was' : 'were';
}

/** Most telling first: what was kept off the disk, then frames, then the internet. */
const SENTENCES: ReadonlyArray<[CountedRefusal, (count: number) => string]> = [
  [
    'outside',
    (count) =>
      `${countOf(count, 'linked item')} elsewhere on this computer ${verb(count)} not loaded.`,
  ],
  [
    'frame',
    (count) =>
      `${countOf(count, 'framed page or embedded object', 'framed pages or embedded objects')} ` +
      `${verb(count)} not loaded.`,
  ],
  [
    'internet',
    (count) => `${countOf(count, 'linked item')} from the internet ${verb(count)} not loaded.`,
  ],
];

/** One address written two ways (`a/../b`, `%2e%2e`) is still one link. */
function canonical(address: string): string {
  try {
    return new URL(address).href;
  } catch {
    return address;
  }
}

export class RefusedLinks {
  private readonly addresses = new Map<CountedRefusal, Set<string>>();

  add(refusal: Refusal, address: string): void {
    if (refusal === 'unseen' || refusal === 'beside') return;
    const seen = this.addresses.get(refusal) ?? new Set<string>();
    seen.add(canonical(address));
    this.addresses.set(refusal, seen);
  }

  /** One receipt sentence per kind of refusal; empty when nothing was left out. */
  notes(): string[] {
    return SENTENCES.flatMap(([refusal, sentence]) => {
      const count = this.addresses.get(refusal)?.size ?? 0;
      return count === 0 ? [] : [sentence(count)];
    });
  }
}
