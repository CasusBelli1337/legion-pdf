/**
 * Would anything after a hidden span use the text settings made inside it?
 *
 * The font, size and spacing outlive `ET`: they are graphics state, kept until
 * a `Q` restores an earlier state. Writers that do not wrap each layer in
 * `q … Q` set them in every text object, so a hidden `BT /F2 9 Tf … ET` changes
 * nothing that follows when the next text object sets its own. That is worth
 * proving rather than assuming: keeping the hidden span's `Tf` "just in case"
 * would also keep the hidden text's font in the file, and a subset font holds
 * the very characters the hidden text was set in.
 */

import type { Operation } from './scrub-layers-lex';

/** Text-state parameters each operator sets. `TD` sets the leading; `"` sets both spacings. */
export const SETS = new Map<string, readonly string[]>([
  ['Tc', ['Tc']],
  ['Tw', ['Tw']],
  ['Tz', ['Tz']],
  ['TL', ['TL']],
  ['Tf', ['Tf']],
  ['Tr', ['Tr']],
  ['Ts', ['Ts']],
  ['TD', ['TL']],
  ['"', ['Tw', 'Tc']],
]);

const SHOWN = ['Tf', 'Tc', 'Tw', 'Tz', 'Tr', 'Ts'];
const MOVED = [...SHOWN, 'TL'];

/** What each operator reads. A form XObject inherits the state, so `Do` reads it all. */
const USES = new Map<string, readonly string[]>([
  ['Tj', SHOWN],
  ['TJ', SHOWN],
  ["'", MOVED],
  ['"', MOVED],
  ['T*', ['TL']],
  ['Do', MOVED],
]);

interface Watch {
  /** Parameters still holding the span's value at the level the span ended at. */
  live: Set<string>;
  /** One set per `q` opened since: parameters overridden until its `Q`. */
  shadows: Set<string>[];
  observed: Set<string>;
}

function step(watch: Watch, operator: string): void {
  if (operator === 'q') {
    watch.shadows.push(new Set());
    return;
  }
  const top = watch.shadows.at(-1);
  for (const parameter of SETS.get(operator) ?? []) {
    if (top === undefined) watch.live.delete(parameter);
    else top.add(parameter);
  }
  for (const parameter of USES.get(operator) ?? []) {
    const shadowed = watch.shadows.some((shadow) => shadow.has(parameter));
    if (!watch.live.has(parameter) || shadowed) continue;
    watch.observed.add(parameter);
    watch.live.delete(parameter);
  }
  if (operator === 'Q') watch.shadows.pop();
}

/**
 * Which of `parameters` the operations from index `from` on read before they
 * are set again or restored away. A `Q` below the span's own level restores
 * the state from before the span, so nothing set in it is seen after that.
 */
export function observedAfter(
  operations: readonly Operation[],
  from: number,
  parameters: ReadonlySet<string>
): Set<string> {
  const watch: Watch = { live: new Set(parameters), shadows: [], observed: new Set() };
  for (let index = from; index < operations.length && watch.live.size > 0; index += 1) {
    const operator = operations[index]?.operator ?? '';
    if (operator === 'Q' && watch.shadows.length === 0) break;
    step(watch, operator);
  }
  return watch.observed;
}
