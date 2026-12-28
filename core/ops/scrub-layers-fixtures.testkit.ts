/**
 * Layered files for the hidden-layer tests, built by hand: a page whose
 * content marks spans with `/OC /Ln BDC … EMC`, groups named with fictional
 * markers, and the default configuration switching chosen groups off.
 */

import { expect } from 'vitest';
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFDict, PDFObject, PDFPage, PDFRef } from 'pdf-lib';
import { contentStreamsOf, resourcesOf } from '../edit/page-resources';
import { joinStreams } from '../edit/remove-text-in-rect';
import { scanText } from '../edit/text-runs';
import { loadPdf, savePdf } from './pdf-io';
import { CLEAN_STRUCTURE, fileStructure } from './scrub-forensics.testkit';
import { hiddenLayers, removeHiddenLayers, type LayerKind } from './scrub-layers';

export interface Layered {
  document: PDFDocument;
  page: PDFPage;
  /** The groups, in the order the spec lists them; /Properties names them /L0, /L1… */
  groups: PDFRef[];
  /** The page's resources: /Font /F1 is Helvetica. */
  resources: PDFDict;
  font: PDFRef;
}

type Stated = 'ON' | 'OFF';

/** A layer's own /Usage: its state for viewing, printing and exporting. */
export interface LayerUsage {
  view?: Stated;
  print?: Stated;
  export?: Stated;
}

export interface LayeredSpec {
  /** Layer names (fictional markers) and whether the file opens with each switched off. */
  layers: { name: string; off?: boolean; usage?: LayerUsage }[];
  /** Add the /AS rules that make a standard-following reader apply each layer's usage. */
  autoStates?: boolean;
  /** The page's content stream, or the parts of a /Contents array. */
  content: string | string[];
  /** Use /BaseState /OFF instead, with these layer indexes listed in /ON. */
  baseOffExcept?: number[];
  build?: (layered: Layered) => void;
}

function baseConfig(document: PDFDocument, spec: LayeredSpec, groups: PDFRef[]): PDFDict {
  const { context } = document;
  if (spec.baseOffExcept !== undefined) {
    const on = spec.baseOffExcept.map((index) => groups[index]).filter((ref) => ref !== undefined);
    return context.obj({ BaseState: 'OFF', ON: on, Order: groups });
  }
  const off = groups.filter((_group, index) => spec.layers[index]?.off === true);
  return context.obj({ OFF: off, Order: groups });
}

function defaultConfig(document: PDFDocument, spec: LayeredSpec, groups: PDFRef[]): PDFDict {
  const config = baseConfig(document, spec, groups);
  if (spec.autoStates !== true) return config;
  const rules = ['View', 'Print', 'Export'].map((event) =>
    document.context.obj({ Event: event, OCGs: groups, Category: [event] })
  );
  config.set(PDFName.of('AS'), document.context.obj(rules));
  return config;
}

function usageOf(document: PDFDocument, usage: LayerUsage | undefined): PDFDict | undefined {
  if (usage === undefined) return undefined;
  const dict = document.context.obj({});
  if (usage.view !== undefined)
    dict.set(PDFName.of('View'), document.context.obj({ ViewState: usage.view }));
  if (usage.print !== undefined)
    dict.set(PDFName.of('Print'), document.context.obj({ PrintState: usage.print }));
  if (usage.export !== undefined)
    dict.set(PDFName.of('Export'), document.context.obj({ ExportState: usage.export }));
  return dict;
}

/** A one-page document with layers, saved and ready to load. */
export async function layeredPdf(spec: LayeredSpec): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([300, 300]);
  const { context } = document;
  const groups = spec.layers.map((layer) => {
    const group = context.obj({ Type: 'OCG', Name: PDFString.of(layer.name) });
    const usage = usageOf(document, layer.usage);
    if (usage !== undefined) group.set(PDFName.of('Usage'), usage);
    return context.register(group);
  });
  document.catalog.set(
    PDFName.of('OCProperties'),
    context.obj({ OCGs: groups, D: defaultConfig(document, spec, groups) })
  );
  const properties = context.obj({});
  groups.forEach((group, index) => properties.set(PDFName.of(`L${index}`), group));
  const resources = context.obj({ Font: { F1: font.ref }, Properties: properties, XObject: {} });
  page.node.set(PDFName.Resources, resources);
  const parts = [spec.content].flat().map((part) => context.register(context.stream(part)));
  const [only] = parts;
  page.node.set(PDFName.Contents, parts.length === 1 && only ? only : context.obj(parts));
  spec.build?.({ document, page, groups, resources, font: font.ref });
  return document.save({ useObjectStreams: false });
}

function subdict(resources: PDFDict, key: string): PDFDict {
  return resources.lookup(PDFName.of(key)) as PDFDict;
}

/** Names `value` as /`name` in the page's /XObject or /Properties dictionary. */
export function addResource(
  layered: Layered,
  kind: 'XObject' | 'Properties',
  name: string,
  value: PDFObject
): void {
  subdict(layered.resources, kind).set(PDFName.of(name), value);
}

/** A one-row grey picture whose pixels are the marker's bytes. */
export function pictureOf(layered: Layered, marker: string, oc?: PDFObject): PDFRef {
  const { context } = layered.document;
  const dict = context.obj({
    Type: 'XObject',
    Subtype: 'Image',
    Width: marker.length,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
  });
  if (oc !== undefined) dict.set(PDFName.of('OC'), oc);
  return context.register(withDict(layered, marker, dict));
}

function withDict(layered: Layered, data: string, dict: PDFDict): PDFObject {
  const stream = layered.document.context.stream(data);
  for (const [key, value] of dict.entries()) stream.dict.set(key, value);
  return stream;
}

/** A form XObject drawing `content`, with Helvetica as /F1 and its own /Properties. */
export function formOf(
  layered: Layered,
  content: string,
  properties: Record<string, PDFRef>
): PDFRef {
  const { context } = layered.document;
  const named = context.obj({});
  for (const [name, ref] of Object.entries(properties)) named.set(PDFName.of(name), ref);
  const dict = context.obj({
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 300, 300],
    Resources: { Font: { F1: layered.font }, Properties: named },
  });
  return context.register(withDict(layered, content, dict));
}

/** A membership dictionary: a policy over groups, or a visibility expression. */
export function membershipOf(
  layered: Layered,
  rule: { groups?: PDFRef[]; policy?: string; expression?: PDFObject[] }
): PDFRef {
  const { context } = layered.document;
  const dict = context.obj({ Type: 'OCMD' });
  if (rule.groups !== undefined) dict.set(PDFName.of('OCGs'), context.obj(rule.groups));
  if (rule.policy !== undefined) dict.set(PDFName.of('P'), PDFName.of(rule.policy));
  if (rule.expression !== undefined) dict.set(PDFName.of('VE'), context.obj(rule.expression));
  return context.register(dict);
}

/** A sticky note on the page, optionally on a layer, optionally with an appearance. */
export function noteOf(
  layered: Layered,
  marker: string,
  oc?: PDFObject,
  appearance?: PDFRef
): PDFRef {
  const { context } = layered.document;
  const dict = context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: [10, 10, 30, 30],
    Contents: PDFString.of(marker),
  });
  if (oc !== undefined) dict.set(PDFName.of('OC'), oc);
  if (appearance !== undefined) dict.set(PDFName.of('AP'), context.obj({ N: appearance }));
  const ref = context.register(dict);
  layered.page.node.addAnnot(ref);
  return ref;
}

export interface ShownRun {
  text: string;
  /** Where the first glyph lands. */
  x: number;
  y: number;
  /** The face and size it is set in. */
  font: string;
  size: number;
}

/** Each text show on page 1, as a reader places it. */
export async function shownRuns(document: PDFDocument): Promise<ShownRun[]> {
  const page = document.getPage(0);
  const joined = joinStreams(contentStreamsOf(page, 1));
  const scan = scanText(joined.bytes, await resourcesOf(page.node.Resources()));
  return scan.shows.map((show) => {
    const glyphs = show.items.flatMap((item) => (item.kind === 'glyphs' ? item.glyphs : []));
    return {
      text: String.fromCharCode(...glyphs.map((glyph) => glyph.code)),
      x: glyphs[0]?.origin.x ?? Number.NaN,
      y: glyphs[0]?.origin.y ?? Number.NaN,
      font: show.fontName,
      size: show.size,
    };
  });
}

/** Page 1's content, decoded, as text. */
export function pageContent(document: PDFDocument): string {
  return Buffer.from(joinStreams(contentStreamsOf(document.getPage(0), 1)).bytes).toString(
    'latin1'
  );
}

/** The group the spec listed at `index`. */
export function groupAt(layered: Layered, index: number): PDFRef {
  const group = layered.groups[index];
  if (group === undefined) throw new Error(`test fixture: no layer ${index}`);
  return group;
}

/** One line of Helvetica 12 at `y`, in its own text object. */
export function text(marker: string, y: number): string {
  return `BT /F1 12 Tf 20 ${y} Td (${marker}) Tj ET`;
}

export function runOf(runs: readonly ShownRun[], marker: string): ShownRun | undefined {
  return runs.find((run) => run.text === marker);
}

/**
 * Builds the file, removes its hidden layers (or the kinds in `take`), saves it
 * the way every op saves, and proves the written file has one revision and
 * nothing orphaned. Returns what a reader sees before and after.
 */
export async function scrubbed(spec: LayeredSpec, take?: ReadonlySet<LayerKind>) {
  const document = await loadPdf(await layeredPdf(spec));
  const runsBefore = await shownRuns(document);
  const layers = hiddenLayers(document);
  const removal = await removeHiddenLayers(document, take);
  const bytes = await savePdf(document);
  expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
  const saved = await PDFDocument.load(bytes);
  return {
    before: { count: layers.count, pages: layers.pages },
    layers,
    result: { layersRemoved: removal.layersRemoved, pagesChanged: removal.pagesChanged },
    removal,
    bytes,
    saved,
    runsBefore,
    runsAfter: await shownRuns(saved),
  };
}
