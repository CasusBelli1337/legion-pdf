/**
 * The "Remove hidden information" checklist as data: what each kind of hidden
 * information is called, how much of it was found and where, and the one set
 * of scrub options the ticked lines become. Pure, so the strip can only list
 * what main actually found.
 */

import type {
  HiddenCategory,
  HiddenFinding,
  HiddenInfoSummary,
  ScrubMetadataOptions,
  PassagePlace,
  UncheckedPages,
} from '@shared/types';
import type { CheckLine } from './document-prompt';

export const CHECKLIST_HEADING = 'Remove hidden information';

export const ALWAYS_REMOVED =
  'Properties and metadata, unused fonts and search indexes are always removed.';

interface CategoryWords {
  /** The checklist line. */
  label: string;
  /** The same thing, short enough for a sentence in the receipt. */
  name: string;
  /**
   * False where main counts pieces of text, a number that means nothing to a
   * reader: the pages say how much there is instead.
   */
  counted: boolean;
}

function words(label: string, name = label, counted = true): CategoryWords {
  return { label, name, counted };
}

const CATEGORY_WORDS: Record<HiddenCategory, CategoryWords> = {
  comments: words('Comments and markup'),
  attachments: words('Attached files'),
  scripts: words('Scripts and automatic actions'),
  'hidden-layers': words(
    'Hidden layers – content on layers that are switched off',
    'Hidden layers'
  ),
  'print-layers': words(
    'Content that shows only when printed – on layers that are off on screen',
    'Content that shows only when printed'
  ),
  'screen-layers': words(
    'Content that shows on screen but is set not to print',
    'Content that does not print'
  ),
  'hidden-text': words(
    'Text nobody can see (invisible, in the background color, tiny, covered or clipped away)',
    'Text nobody can see',
    false
  ),
  'outside-page': words('Content outside the visible page', undefined, false),
  'ocr-text': words(
    'Searchable text of a scan (text recognition)',
    'Searchable text of a scan',
    false
  ),
  bookmarks: words('Bookmarks'),
  'alt-text': words('Accessibility descriptions'),
  'link-addresses': words('Web addresses in links'),
  'unused-destinations': words('Named places nothing links to'),
  'page-labels': words('Page labels'),
  'hidden-fields': words('Form fields nobody can see'),
  'page-templates': words('Hidden page templates'),
};

/** A scattered list stops after this many runs and says how many pages are left. */
const MAX_RUNS = 6;

type PageRun = [from: number, to: number];

function pageRuns(pages: readonly number[]): PageRun[] {
  const runs: PageRun[] = [];
  for (const page of [...new Set(pages)].sort((left, right) => left - right)) {
    const last = runs[runs.length - 1];
    if (last !== undefined && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  return runs;
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}

/** "page 4", "pages 2–3", "pages 2–3, 7 and 9"; a long scatter ends "and 14 more". */
export function pagesPhrase(pages: readonly number[]): string {
  const runs = pageRuns(pages);
  const first = runs[0];
  if (first === undefined) return '';
  const shown = runs
    .slice(0, MAX_RUNS)
    .map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`));
  const rest = runs.slice(MAX_RUNS).reduce((sum, [from, to]) => sum + to - from + 1, 0);
  const single = runs.length === 1 && first[0] === first[1];
  return `${single ? 'page' : 'pages'} ${joinAnd(rest > 0 ? [...shown, `${rest} more`] : shown)}`;
}

/** How much and where: "4 on pages 2–3", "4", or just "pages 2–3". */
export function amountOf(finding: HiddenFinding): string {
  const where = pagesPhrase(finding.pages);
  if (!CATEGORY_WORDS[finding.category].counted && where !== '') return where;
  const count = finding.count.toLocaleString('en-US');
  return where === '' ? count : `${count} on ${where}`;
}

/** The receipt's words for a finding: "Bookmarks (4)". */
export function findingName(finding: HiddenFinding): string {
  return `${CATEGORY_WORDS[finding.category].name} (${amountOf(finding)})`;
}

/** One line per finding, in main's order, ticked as main suggests. */
export function checklistLines(summary: HiddenInfoSummary): CheckLine[] {
  return summary.findings.map((finding) => ({
    id: finding.category,
    label: CATEGORY_WORDS[finding.category].label,
    aside: amountOf(finding),
    note: finding.note,
    on: finding.defaultOn,
  }));
}

function uncheckedLine({ reason, pages }: UncheckedPages): string {
  const where = pagesPhrase(pages);
  return `Could not check: ${reason}${where === '' ? '' : ` (${where})`}`;
}

/**
 * "Could not check: <reason> (pages …)", one per gap main reported that has no
 * place on a page to show. The gaps that do are listed by `uncheckedSpots`.
 */
export function couldNotCheckLines(summary: HiddenInfoSummary): string[] {
  return summary.couldNotCheck
    .map((gap) => {
      const shown = summary.passages.filter((passage) => passage.reason === gap.reason);
      if (shown.length === 0) return gap;
      // Pages the reason names that have no passage to show still get their line.
      const pages = gap.pages.filter((page) => !shown.some((passage) => passage.page === page));
      return pages.length === 0 ? null : { ...gap, pages };
    })
    .filter((gap): gap is UncheckedPages => gap !== null)
    .map(uncheckedLine);
}

/** What the attorney decided: everything found, and the part of it to remove. */
export interface HiddenChoice {
  findings: readonly HiddenFinding[];
  remove: HiddenCategory[];
  /** Passages that could not be checked, which the attorney chose to remove all the same. */
  removePassages?: PassagePlace[];
}

/** The ticked ids as categories main found, in checklist order – nothing else gets through. */
export function choiceFrom(
  findings: readonly HiddenFinding[],
  ticked: readonly string[]
): HiddenChoice {
  const remove = findings
    .map((finding) => finding.category)
    .filter((category) => ticked.includes(category));
  return { findings, remove };
}

/** The one scrub call: always-removed items, plus exactly the ticked lines. */
export function scrubOptionsFor(choice: HiddenChoice): ScrubMetadataOptions {
  return {
    clearInfoDict: true,
    clearXmp: true,
    removeAttachments: choice.remove.includes('attachments'),
    removeComments: choice.remove.includes('comments'),
    remove: [...choice.remove],
    ...((choice.removePassages ?? []).length > 0 ? { removePassages: choice.removePassages } : {}),
  };
}

/** The findings left unticked: what stays in the file by the attorney's choice. */
export function keptByChoice(choice: HiddenChoice): HiddenFinding[] {
  return choice.findings.filter((finding) => !choice.remove.includes(finding.category));
}
