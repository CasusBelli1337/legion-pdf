/**
 * Which layers each way of reading the file starts switched off.
 *
 * "Hidden" used to mean hidden on Legion PDF's screen. That is not the whole
 * of it: a layer can be off for viewing and ON for printing ("print-only
 * notes"), and readers do not agree on which settings they honour. A layer is
 * hidden EVERYWHERE only when every reading below leaves it off; anything less
 * is content somebody would have seen, on paper or in another reader, and is
 * never removed without the attorney ticking it.
 *
 * The readings:
 *   - screen: pdf.js drawing for the screen, which is what the attorney looked
 *     at. Off by the default configuration, or by the layer's own
 *     /Usage /View /ViewState /OFF.
 *   - pdf.js drawing for print: off by the default configuration, or by
 *     /Usage /Print /PrintState /OFF.
 *   - a reader that ignores usage (poppler, Ghostscript): the default
 *     configuration alone, on screen and on paper.
 *   - a reader that follows the standard's automatic states (Acrobat): for
 *     viewing, printing and exporting, a layer that an /AS rule of that event
 *     names takes the state its usage gives for that event.
 *   - a reader that applies a layer's usage without an /AS rule.
 */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFContext, PDFRef } from 'pdf-lib';
import { dictAt, entry, nameAt, refsIn, resolve } from './scrub-layers-dict';

type Event = 'View' | 'Print' | 'Export';
type Stated = 'ON' | 'OFF' | undefined;

interface GroupFacts {
  tag: string;
  /** Off by the default configuration: /OFF, or /BaseState /OFF without /ON. */
  baseOff: boolean;
  usage: Record<Event, Stated>;
  /** The events whose /AS rule names this layer for that event's own usage. */
  auto: ReadonlySet<Event>;
}

export interface Reader {
  /** The layers this reading starts switched off. */
  off: ReadonlySet<string>;
  /** This reading produces paper or an exported copy, not a screen picture. */
  paper: boolean;
}

export interface Readers {
  screen: ReadonlySet<string>;
  others: readonly Reader[];
}

const STATE_KEYS: Record<Event, string> = {
  View: 'ViewState',
  Print: 'PrintState',
  Export: 'ExportState',
};

const EVENTS = new Set<string>(Object.keys(STATE_KEYS));

function stated(usage: PDFDict | undefined, event: Event): Stated {
  const state = nameAt(dictAt(usage, event), STATE_KEYS[event]);
  return state === 'ON' || state === 'OFF' ? state : undefined;
}

function tags(refs: readonly PDFRef[]): Set<string> {
  return new Set(refs.map((ref) => ref.tag));
}

/** The event one /AS rule applies its own usage category for, or null. */
function eventOf(rule: PDFDict): Event | null {
  const event = nameAt(rule, 'Event');
  const categories = entry(rule, 'Category');
  if (event === undefined || !EVENTS.has(event) || !(categories instanceof PDFArray)) return null;
  const named = categories
    .asArray()
    .some((name) => name instanceof PDFName && name.decodeText() === event);
  return named ? (event as Event) : null;
}

/** /AS: each rule names an event, the layers it governs and the usage categories it applies. */
function autoStates(context: PDFContext, config: PDFDict): Map<string, Set<Event>> {
  const found = new Map<string, Set<Event>>();
  const rules = entry(config, 'AS');
  for (const item of rules instanceof PDFArray ? rules.asArray() : []) {
    const rule = resolve(context, item);
    const event = rule instanceof PDFDict ? eventOf(rule) : null;
    if (!(rule instanceof PDFDict) || event === null) continue;
    for (const tag of tags(refsIn(context, rule.get(PDFName.of('OCGs'))))) {
      found.set(tag, (found.get(tag) ?? new Set<Event>()).add(event));
    }
  }
  return found;
}

function factsOf(context: PDFContext, groups: readonly PDFRef[], config: PDFDict): GroupFacts[] {
  const startsOff = nameAt(config, 'BaseState') === 'OFF';
  const on = tags(refsIn(context, config.get(PDFName.of('ON'))));
  const off = tags(refsIn(context, config.get(PDFName.of('OFF'))));
  const auto = autoStates(context, config);
  return groups.map((group) => {
    const target = resolve(context, group);
    const usage = target instanceof PDFDict ? dictAt(target, 'Usage') : undefined;
    return {
      tag: group.tag,
      baseOff: off.has(group.tag) || (startsOff && !on.has(group.tag)),
      usage: {
        View: stated(usage, 'View'),
        Print: stated(usage, 'Print'),
        Export: stated(usage, 'Export'),
      },
      auto: auto.get(group.tag) ?? new Set<Event>(),
    };
  });
}

type OffTest = (group: GroupFacts) => boolean;

/** The layer's usage for the event decides, when it states one; else the default configuration. */
function byUsage(event: Event, needsRule: boolean): OffTest {
  return (group) => {
    const state = group.usage[event];
    if (state === undefined || (needsRule && !group.auto.has(event))) return group.baseOff;
    return state === 'OFF';
  };
}

/** Every reading of the file's layers; the file comment says what each one is. */
export function readersOf(
  context: PDFContext,
  groups: readonly PDFRef[],
  config: PDFDict
): Readers {
  const facts = factsOf(context, groups, config);
  const offWhere = (isOff: OffTest): Set<string> =>
    new Set(facts.filter(isOff).map((group) => group.tag));
  const reading = (paper: boolean, isOff: OffTest): Reader => ({ off: offWhere(isOff), paper });
  return {
    screen: offWhere((group) => group.baseOff || group.usage.View === 'OFF'),
    others: [
      reading(true, (group) => group.baseOff || group.usage.Print === 'OFF'),
      reading(false, (group) => group.baseOff),
      reading(false, byUsage('View', true)),
      reading(false, byUsage('View', false)),
      reading(true, byUsage('Print', true)),
      reading(true, byUsage('Print', false)),
      reading(true, byUsage('Export', true)),
      reading(true, byUsage('Export', false)),
    ],
  };
}
