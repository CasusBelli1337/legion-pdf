/**
 * Every content stream optional content can reach, read once: each page's own
 * streams, the form XObjects and tiling patterns drawn from them (nested ones
 * too), and annotation appearances. Reading changes nothing: what each stream
 * needs comes back as a job, carried out only once every stream has been
 * checked, so a file with one stream that cannot be checked is left untouched.
 *
 * A stream is read only when its resources can name optional content (a
 * /Properties entry that is a layer, or an XObject on a switched-off layer):
 * `/OC` must name its layer through /Properties, so a stream whose resources
 * hold none cannot use one.
 */

import { PDFArray, PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFDocument, PDFObject, PDFPage } from 'pdf-lib';
import { operationsOf, type Edit, type Operation } from './scrub-layers-lex';
import {
  planStream,
  type SpanAction,
  type StreamLookup,
  type StreamPlan,
} from './scrub-layers-plan';
import { readStreamWith, type StreamSource } from './scrub-layers-streams';
import {
  dictAt,
  entry,
  nameAt,
  optionalKind,
  readLayerState,
  visibilityOf,
  type LayerKind,
  type LayerState,
} from './scrub-layers-state';

export interface StreamJob {
  content: Uint8Array;
  operations: Operation[];
  resources: PDFDict | undefined;
  plan: StreamPlan;
  commit(edits: readonly Edit[]): void;
}

export interface Verdict {
  /** The kinds of content here that do not show somewhere (scrub-layers-state.ts). */
  found: ReadonlySet<LayerKind>;
  /** Something here could not be checked. */
  unknown: boolean;
  /** Removing layers rewrites something here. */
  changed: boolean;
}

/** How each XObject dictionary's names are used once the hidden spans are gone. */
export interface PaintUse {
  painted: Set<string>;
  unpainted: Set<string>;
}

export interface Survey {
  state: LayerState;
  /** The kinds of layer content this survey plans to take out; the rest stays on its layer. */
  take: ReadonlySet<LayerKind>;
  /** What marks content that stays on its layer: these layers must keep working. */
  kept: PDFObject[];
  pages: Verdict[];
  jobs: StreamJob[];
  hiddenAnnotations: Set<PDFDict>;
  /** XObject dictionaries and their names whose object is on a switched-off layer. */
  hiddenXObjects: Map<PDFDict, Set<string>>;
  paint: Map<PDFDict, PaintUse>;
  /** XObject dictionaries some stream uses without being read: never pruned. */
  unread: Set<PDFDict>;
}

interface Reader {
  survey: Survey;
  streams: Map<PDFObject, Verdict>;
  resources: Map<PDFDict, Verdict>;
}

const NONE: ReadonlySet<LayerKind> = new Set();
const NOTHING: Verdict = { found: NONE, unknown: false, changed: false };
const UNKNOWN: Verdict = { found: NONE, unknown: true, changed: false };
/** Forms nest; a file nesting them deeper than this is malformed, not careful. */
const MAX_DEPTH = 32;

function merge(...verdicts: Verdict[]): Verdict {
  return {
    found: new Set(verdicts.flatMap((verdict) => [...verdict.found])),
    unknown: verdicts.some((verdict) => verdict.unknown),
    changed: verdicts.some((verdict) => verdict.changed),
  };
}

interface Mark {
  action: SpanAction;
  /** Set when the content does not show somewhere. */
  kind: LayerKind | null;
}

/** What the survey does with content marked by `value`; content that stays is noted as kept. */
function markOf(survey: Survey, value: PDFObject | undefined): Mark {
  const visibility = visibilityOf(survey.state, value);
  if (visibility === 'unknown') return { action: 'unknown', kind: null };
  if (visibility === 'visible') return { action: 'merge', kind: null };
  if (survey.take.has(visibility)) return { action: 'take', kind: visibility };
  if (value !== undefined) survey.kept.push(value);
  return { action: 'keep', kind: visibility };
}

function lookupFor(
  survey: Survey,
  resources: PDFDict | undefined,
  found: Set<LayerKind>
): StreamLookup | null {
  const properties = dictAt(resources, 'Properties');
  const xobjects = dictAt(resources, 'XObject');
  const hidden = xobjects === undefined ? undefined : survey.hiddenXObjects.get(xobjects);
  const named = properties
    ?.values()
    .some((value) => optionalKind(survey.state.context, value) !== '');
  if (named !== true && hidden === undefined) {
    if (xobjects !== undefined) survey.unread.add(xobjects);
    return null;
  }
  return {
    property: (name) => {
      const mark = markOf(survey, properties?.get(PDFName.of(name)));
      if (mark.kind !== null) found.add(mark.kind);
      return mark.action;
    },
    hiddenXObject: (name) => hidden?.has(name) === true,
  };
}

function notePaint(survey: Survey, resources: PDFDict | undefined, plan: StreamPlan): void {
  const xobjects = dictAt(resources, 'XObject');
  if (xobjects === undefined) return;
  const use = survey.paint.get(xobjects) ?? { painted: new Set(), unpainted: new Set() };
  for (const name of plan.painted) use.painted.add(name);
  for (const name of plan.unpainted) use.unpainted.add(name);
  survey.paint.set(xobjects, use);
}

/** Plans one stream; `source` is only read when the resources can name a layer. */
function readStream(reader: Reader, source: StreamSource, resources: PDFDict | undefined): Verdict {
  const found = new Set<LayerKind>();
  const lookup = lookupFor(reader.survey, resources, found);
  if (lookup === null) return NOTHING;
  const read = readStreamWith(source);
  if (read === null) return UNKNOWN;
  const operations = operationsOf(read.content);
  const plan = planStream(operations, lookup, read.content.length);
  notePaint(reader.survey, resources, plan);
  if (plan.edits.length > 0) {
    reader.survey.jobs.push({ ...read, operations, resources, plan });
  }
  // A painted XObject on a taken layer is found where it is defined; here it only counts as hidden.
  if (plan.hidden > 0 && found.size === 0) found.add('hidden');
  return { found, unknown: plan.unknown > 0, changed: plan.edits.length > 0 };
}

/** A form XObject, tiling pattern or appearance: its own content and what it draws in turn. */
function readForm(
  reader: Reader,
  holder: PDFDict,
  key: PDFName,
  parent: PDFDict | undefined,
  depth: number
): Verdict {
  const stream = entry(holder, key.decodeText());
  if (!(stream instanceof PDFStream)) return NOTHING;
  const known = reader.streams.get(stream);
  if (known !== undefined) return known;
  if (depth > MAX_DEPTH) return UNKNOWN;
  reader.streams.set(stream, NOTHING);
  const resources = dictAt(stream.dict, 'Resources') ?? parent;
  const nested = readResources(reader, resources, depth);
  const own = readStream(reader, { kind: 'form', holder, key, stream }, resources);
  const verdict = merge(nested, own);
  reader.streams.set(stream, verdict);
  return verdict;
}

/** The verdict for a whole XObject or annotation that carries the mark itself. */
function foundHere(mark: Mark, changed: boolean): Verdict {
  if (mark.action === 'unknown') return UNKNOWN;
  return mark.kind === null ? NOTHING : { found: new Set([mark.kind]), unknown: false, changed };
}

function readXObject(
  reader: Reader,
  xobjects: PDFDict,
  key: PDFName,
  parent: PDFDict,
  depth: number
): Verdict {
  const stream = entry(xobjects, key.decodeText());
  if (!(stream instanceof PDFStream)) return NOTHING;
  const mark = markOf(reader.survey, stream.dict.get(PDFName.of('OC')));
  if (mark.action === 'take') {
    const names = reader.survey.hiddenXObjects.get(xobjects) ?? new Set<string>();
    reader.survey.hiddenXObjects.set(xobjects, names.add(key.decodeText()));
    return foundHere(mark, true);
  }
  const own = foundHere(mark, false);
  if (nameAt(stream.dict, 'Subtype') !== 'Form') return own;
  return merge(own, readForm(reader, xobjects, key, parent, depth + 1));
}

function readResources(reader: Reader, resources: PDFDict | undefined, depth: number): Verdict {
  if (resources === undefined) return NOTHING;
  const known = reader.resources.get(resources);
  if (known !== undefined) return known;
  reader.resources.set(resources, NOTHING);
  const xobjects = dictAt(resources, 'XObject') ?? resources.context.obj({});
  const patterns = dictAt(resources, 'Pattern') ?? resources.context.obj({});
  const verdict = merge(
    NOTHING,
    ...xobjects.keys().map((key) => readXObject(reader, xobjects, key, resources, depth)),
    ...patterns.keys().map((key) => readForm(reader, patterns, key, resources, depth + 1))
  );
  reader.resources.set(resources, verdict);
  return verdict;
}

/** An appearance is a stream, or a dictionary of streams by state (/N, /R and /D each). */
function readAppearances(reader: Reader, annotation: PDFDict): Verdict {
  const appearances = dictAt(annotation, 'AP');
  const verdicts: Verdict[] = [NOTHING];
  for (const [key, value] of appearances?.entries() ?? []) {
    const target = reader.survey.state.context.lookup(value);
    if (appearances !== undefined && target instanceof PDFStream) {
      verdicts.push(readForm(reader, appearances, key, undefined, 1));
    } else if (target instanceof PDFDict) {
      for (const state of target.keys())
        verdicts.push(readForm(reader, target, state, undefined, 1));
    }
  }
  return merge(...verdicts);
}

function readAnnotation(reader: Reader, annotation: PDFObject | undefined): Verdict {
  if (!(annotation instanceof PDFDict)) return NOTHING;
  const mark = markOf(reader.survey, annotation.get(PDFName.of('OC')));
  if (mark.action === 'take') {
    reader.survey.hiddenAnnotations.add(annotation);
    return foundHere(mark, true);
  }
  return merge(foundHere(mark, false), readAppearances(reader, annotation));
}

/** The page's resources, inherited ones included; pdf-lib throws when they are not a dictionary. */
function pageResources(page: PDFPage): PDFDict | undefined {
  try {
    return page.node.Resources();
  } catch {
    return undefined;
  }
}

function readPage(reader: Reader, page: PDFPage, pageNumber: number): Verdict {
  const resources = pageResources(page);
  const nested = readResources(reader, resources, 0);
  const own = readStream(reader, { kind: 'page', page, pageNumber }, resources);
  const annots = entry(page.node, 'Annots');
  const annotations = (annots instanceof PDFArray ? annots.asArray() : []).map((value) =>
    readAnnotation(reader, reader.survey.state.context.lookup(value))
  );
  return merge(nested, own, ...annotations);
}

export const HIDDEN_EVERYWHERE: ReadonlySet<LayerKind> = new Set<LayerKind>(['hidden']);

/**
 * Reads every page of the document for optional content. Changes nothing.
 * `take` names the kinds a removal would take out: by default only what no
 * reading of the file shows.
 */
export function surveyLayers(
  document: PDFDocument,
  take: ReadonlySet<LayerKind> = HIDDEN_EVERYWHERE
): Survey {
  const survey: Survey = {
    state: readLayerState(document),
    take,
    kept: [],
    pages: [],
    jobs: [],
    hiddenAnnotations: new Set(),
    hiddenXObjects: new Map(),
    paint: new Map(),
    unread: new Set(),
  };
  const reader: Reader = { survey, streams: new Map(), resources: new Map() };
  survey.pages = document.getPages().map((page, index) => readPage(reader, page, index + 1));
  return survey;
}
