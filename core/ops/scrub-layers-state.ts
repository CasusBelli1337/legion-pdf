/**
 * How content on an optional-content layer shows: on Legion PDF's screen, and
 * in every other way the file can be read (scrub-layers-readers.ts).
 *
 * The screen rules are the ones pdf.js applies, because pdf.js is the viewer
 * the attorney looked at the file in. A group is switched off by the default
 * configuration (/D) through /OFF, or through /BaseState /OFF without an /ON
 * entry, or by its own usage saying it is not for viewing. A membership
 * dictionary (OCMD) hides content by its policy over its groups, or by its
 * visibility expression (/VE), which replaces the policy when present.
 *
 * Off on screen is not the same as hidden. Content is 'hidden' only when every
 * reading leaves it off; content off on screen that prints, exports or shows
 * in another reader is 'elsewhere'; content on screen that some reading leaves
 * off the paper is 'screen-only'. Only 'hidden' is ever removed unasked.
 *
 * Two situations get no guess: an expression that cannot be evaluated (an
 * unknown operator, an operand that is not a group, `Not` with more than one
 * operand, nesting past pdf.js's limit) and a membership dictionary that lists
 * no groups or names an unknown policy. Readers disagree on those, so they are
 * 'unknown' and the caller says so instead of deciding for the attorney.
 *
 * /Intent is not consulted: no reading here switches a layer by it.
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { dictAt, entry, nameAt, refsIn, resolve } from './scrub-layers-dict';
import { readersOf, type Readers } from './scrub-layers-readers';

export { dictAt, entry, nameAt, optionalKind, refsIn, resolve } from './scrub-layers-dict';

/** Off in every reading; off on screen only; on screen but off some paper; shown; not known. */
export type Visibility = 'hidden' | 'elsewhere' | 'screen-only' | 'visible' | 'unknown';

/** The three ways a layer can fail to show somewhere. */
export type LayerKind = Exclude<Visibility, 'visible' | 'unknown'>;

type Shown = 'hidden' | 'visible' | 'unknown';

export interface LayerState {
  context: PDFContext;
  /** Tags of the groups /OCProperties lists: the only ones a viewer switches. */
  known: ReadonlySet<string>;
  /** The listed groups Legion PDF's screen starts switched off. */
  off: ReadonlySet<string>;
  /** The same for every other reading of the file. */
  readers: Readers;
  /** Membership dictionaries met while reading the file, with how their content shows. */
  rules: Map<PDFDict, Visibility>;
}

/** One reading of the file: the groups it starts switched off. */
interface Reading {
  context: PDFContext;
  off: ReadonlySet<string>;
}

/** pdf.js stops evaluating a visibility expression nested deeper than this. */
const MAX_NESTING = 10;

/** An OCMD's /OCGs: an array of groups, or a single group. */
function groupsNamed(context: PDFContext, value: PDFObject | undefined): PDFRef[] {
  if (value instanceof PDFRef && context.lookup(value) instanceof PDFDict) return [value];
  return refsIn(context, value);
}

/** The groups the file lists and which of them each reading starts switched off. */
export function readLayerState(document: PDFDocument): LayerState {
  const { context } = document;
  const rules = new Map<PDFDict, Visibility>();
  const properties = dictAt(document.catalog, 'OCProperties');
  const config = dictAt(properties, 'D');
  // pdf.js shows everything when the file has no default configuration or group list.
  if (config === undefined || !(entry(properties, 'OCGs') instanceof PDFArray)) {
    const none = new Set<string>();
    return { context, known: none, off: none, readers: { screen: none, others: [] }, rules };
  }
  const groups = refsIn(context, properties?.get(PDFName.of('OCGs')));
  const readers = readersOf(context, groups, config);
  const known = new Set(groups.map((group) => group.tag));
  return { context, known, off: readers.screen, readers, rules };
}

/** Groups the file does not list have no effect, so they count as on. */
function isOn(state: Reading, group: PDFRef): boolean {
  return !state.off.has(group.tag);
}

function combine(operator: string, values: readonly boolean[]): boolean | null {
  if (operator === 'And') return values.every(Boolean);
  if (operator === 'Or') return values.some(Boolean);
  if (operator === 'Not') return values.length === 1 ? !values[0] : null;
  return null;
}

function operandValue(state: Reading, operand: PDFObject, depth: number): boolean | null {
  const target = resolve(state.context, operand);
  if (target instanceof PDFArray) return evaluate(state, target, depth + 1);
  if (operand instanceof PDFRef && target instanceof PDFDict) return isOn(state, operand);
  return null;
}

/** A /VE expression's value, or null when it cannot be evaluated. */
function evaluate(state: Reading, expression: PDFArray, depth: number): boolean | null {
  if (depth > MAX_NESTING || expression.size() < 2) return null;
  const operator = resolve(state.context, expression.get(0));
  const values = expression
    .asArray()
    .slice(1)
    .map((operand) => operandValue(state, operand, depth));
  if (!(operator instanceof PDFName) || values.some((value) => value === null)) return null;
  return combine(operator.decodeText(), values as boolean[]);
}

const POLICIES = new Map<string, (states: readonly boolean[]) => boolean>([
  ['AnyOn', (states) => states.some(Boolean)],
  ['AllOn', (states) => states.every(Boolean)],
  ['AnyOff', (states) => states.some((on) => !on)],
  ['AllOff', (states) => states.every((on) => !on)],
]);

function asShown(visible: boolean | null): Shown {
  if (visible === null) return 'unknown';
  return visible ? 'visible' : 'hidden';
}

function membership(state: Reading, rule: PDFDict): Shown {
  if (rule.has(PDFName.of('VE'))) {
    const expression = entry(rule, 'VE');
    return asShown(expression instanceof PDFArray ? evaluate(state, expression, 1) : null);
  }
  const listed = rule.get(PDFName.of('OCGs'));
  if (listed === undefined) return 'visible';
  const members = groupsNamed(state.context, listed);
  const policy = POLICIES.get(nameAt(rule, 'P') ?? 'AnyOn');
  if (members.length === 0 || policy === undefined) return 'unknown';
  return asShown(policy(members.map((group) => isOn(state, group))));
}

/** How content shows, given how it shows under one reading at a time. */
function judge(state: LayerState, under: (reading: Reading) => Shown): Visibility {
  const { context } = state;
  const screen = under({ context, off: state.off });
  if (screen === 'unknown') return 'unknown';
  const others = state.readers.others.map((reader) => ({
    paper: reader.paper,
    shown: under({ context, off: reader.off }),
  }));
  if (screen === 'hidden') {
    return others.every((other) => other.shown === 'hidden') ? 'hidden' : 'elsewhere';
  }
  return others.some((other) => other.paper && other.shown === 'hidden')
    ? 'screen-only'
    : 'visible';
}

/**
 * How content marked with `value` (a group, a membership dictionary, or a
 * reference to one) shows. Anything that is not optional content, or a file
 * with no layer configuration, shows.
 */
export function visibilityOf(state: LayerState, value: PDFObject | undefined): Visibility {
  if (state.known.size === 0) return 'visible';
  const target = resolve(state.context, value);
  if (!(target instanceof PDFDict)) return 'visible';
  const type = nameAt(target, 'Type');
  if (type === 'OCG') {
    const tag = value instanceof PDFRef ? value.tag : '';
    return judge(state, (reading) => (reading.off.has(tag) ? 'hidden' : 'visible'));
  }
  if (type !== 'OCMD') return 'visible';
  const verdict = judge(state, (reading) => membership(reading, target));
  state.rules.set(target, verdict);
  return verdict;
}

/** True when the content does not show on Legion PDF's screen, whatever it does elsewhere. */
export function offOnScreen(state: LayerState, value: PDFObject | undefined): boolean {
  const visibility = visibilityOf(state, value);
  return visibility === 'hidden' || visibility === 'elsewhere';
}

function expressionGroups(
  context: PDFContext,
  value: PDFObject | undefined,
  depth: number
): PDFRef[] {
  const held = resolve(context, value);
  if (!(held instanceof PDFArray) || depth > MAX_NESTING) return [];
  return held.asArray().flatMap((operand) => {
    if (resolve(context, operand) instanceof PDFArray)
      return expressionGroups(context, operand, depth + 1);
    return operand instanceof PDFRef ? [operand] : [];
  });
}

/** Every group a membership rule decides by. */
export function ruleGroups(context: PDFContext, rule: PDFDict): PDFRef[] {
  return [
    ...groupsNamed(context, rule.get(PDFName.of('OCGs'))),
    ...expressionGroups(context, rule.get(PDFName.of('VE')), 1),
  ];
}

/**
 * The layers of one kind, plus each membership rule that made content that
 * kind although none of its groups is (`AllOff` over groups that are on, `Not`
 * of a visible group): those hide something just as surely, and a count that
 * left them out would offer nothing to remove.
 */
export function layerCount(state: LayerState, kind: LayerKind): number {
  const kindOf = (tag: string): Visibility =>
    judge(state, (reading) => (reading.off.has(tag) ? 'hidden' : 'visible'));
  const groups = new Set([...state.known].filter((tag) => kindOf(tag) === kind));
  const ownRules = [...state.rules].filter(
    ([rule, verdict]) =>
      verdict === kind && !ruleGroups(state.context, rule).some((group) => groups.has(group.tag))
  );
  return groups.size + ownRules.length;
}
