/**
 * Turning what the render test saw into verdicts, and laying a kept finding
 * over a page's reading.
 *
 * The drawing of the page overrules the reading of the file in one direction
 * only when it matters: a thing the reading calls hidden that changed the page
 * when it was taken out is NOT removed – it becomes a doubt the attorney is
 * shown. The other way round (the reading saw nothing wrong, the drawing shows
 * no ink at all) the thing is called hidden, and the removal must then prove,
 * by drawing the page again, that nothing changed.
 */

import type { Atom, AtomState } from './scrub-render-atoms';
import type { PageFinding } from './scrub-render-book';
import type { Trial } from './scrub-render-trial';
import type { Doubt, PageVerdicts, Verdict } from './scrub-text-classify';
import { isDoubt } from './scrub-text-show';

/** Doubts that do not come from a glyph of the page's own text: the drawing cannot lift them. */
const STRUCTURAL_ONLY: ReadonlySet<Doubt> = new Set<Doubt>(['in-form', 'unreadable']);

function verdictAfter(structural: Verdict, state: AtomState): Verdict {
  if (state === 'hidden') return 'hidden';
  if (state === 'slivers') return 'barely-shows';
  if (state === 'seen') {
    if (structural === 'hidden') return 'shows-when-drawn';
    // Faint by the file's numbers and it shows: named for what it is, never as another reader's doing.
    if (structural === 'too-faint') return 'faint-shows';
    // Piled letters ARE seen – as a blot. What they spell still cannot be read.
    return structural === 'piled-letters' ? structural : 'visible';
  }
  if (state === 'blank') return isDoubt(structural) ? 'visible' : structural;
  return structural === 'visible' ? 'render-unsure' : structural;
}

function glyphVerdicts(verdicts: PageVerdicts, atoms: readonly Atom[]): Verdict[][][] {
  const glyphs = verdicts.shows.map((entry) => entry.glyphs.map((list) => [...list]));
  for (const atom of atoms) {
    const list = atom.paint === null ? glyphs[atom.show]?.[atom.item] : undefined;
    if (list === undefined) continue;
    list[atom.index] = verdictAfter(list[atom.index] ?? 'visible', atom.state);
  }
  return glyphs;
}

/** What one finished trial says about its page. */
function fullFinding(verdicts: PageVerdicts, trial: Trial): PageFinding {
  const paints = trial.atoms.filter((atom) => atom.paint !== null);
  const unseen = new Set(verdicts.unseenPaints.map((paint) => paint.start));
  const hidden = paints.filter((atom) => atom.state === 'hidden');
  return {
    glyphs: glyphVerdicts(verdicts, trial.atoms),
    hiddenPaints: hidden.flatMap((atom) => (atom.paint === null ? [] : [atom.paint.start])),
    seenPaints: paints
      .filter((atom) => atom.state === 'seen' && unseen.has(atom.paint?.start ?? -1))
      .flatMap((atom) => (atom.paint === null ? [] : [atom.paint.start])),
    hiddenAreas: hidden.flatMap((atom) => atom.areas),
  };
}

function sameShape(verdicts: PageVerdicts, finding: PageFinding): boolean {
  return (
    finding.glyphs.length === verdicts.shows.length &&
    verdicts.shows.every((entry, show) =>
      entry.glyphs.every((list, item) => finding.glyphs[show]?.[item]?.length === list.length)
    )
  );
}

function doubtsAfter(verdicts: PageVerdicts, finding: PageFinding): Set<Doubt> {
  const doubts = new Set<Doubt>([...verdicts.doubts].filter((doubt) => STRUCTURAL_ONLY.has(doubt)));
  for (const verdict of finding.glyphs.flat(2)) if (isDoubt(verdict)) doubts.add(verdict);
  if (finding.seenPaints.length > 0) doubts.add('shows-when-drawn');
  return doubts;
}

/**
 * Shows the reading called too faint to judge and the drawing found unseeable:
 * hidden, but of a kind the attorney is told about apart (text one or two
 * brightness levels off its ground can be made out on a calibrated screen).
 */
function faintRuns(verdicts: PageVerdicts, finding: PageFinding): number {
  return verdicts.shows.filter((entry, show) =>
    entry.glyphs.some((list, item) =>
      list.some(
        (verdict, index) =>
          verdict === 'too-faint' && finding.glyphs[show]?.[item]?.[index] === 'hidden'
      )
    )
  ).length;
}

/**
 * The page's verdicts with the finding laid over them. A finding that does not
 * fit the reading glyph for glyph is not this page's: the reading stands.
 */
export function withFinding(verdicts: PageVerdicts, finding: PageFinding | null): PageVerdicts {
  if (finding === null || !sameShape(verdicts, finding)) return verdicts;
  const seen = new Set(finding.seenPaints);
  const hidden = new Set(finding.hiddenPaints);
  const already = new Set(verdicts.unseenPaints.map((paint) => paint.start));
  const added = verdicts.paints.filter(
    (paint, index, all) =>
      paint.own &&
      hidden.has(paint.start) &&
      !already.has(paint.start) &&
      all.findIndex((other) => other.start === paint.start) === index
  );
  return {
    ...verdicts,
    faintRuns: faintRuns(verdicts, finding),
    shows: verdicts.shows.map((entry, index) => ({
      ...entry,
      glyphs: finding.glyphs[index] ?? entry.glyphs,
    })),
    unseenPaints: [...verdicts.unseenPaints.filter((paint) => !seen.has(paint.start)), ...added],
    paintDoubts: verdicts.unseenPaints
      .filter((paint) => seen.has(paint.start))
      .flatMap((paint) => (paint.box === null ? [] : [paint.box])),
    doubts: doubtsAfter(verdicts, finding),
  };
}

function changesNothing(verdicts: PageVerdicts, finding: PageFinding): boolean {
  if (finding.hiddenPaints.length > 0 || finding.seenPaints.length > 0) return false;
  return verdicts.shows.every((entry, show) =>
    entry.glyphs.every((list, item) =>
      list.every((verdict, index) => finding.glyphs[show]?.[item]?.[index] === verdict)
    )
  );
}

/**
 * What one finished trial says about its page, or null when drawing only
 * confirmed the reading of the file – which is nearly every page, and is why
 * a long document's findings stay small.
 */
export function findingOf(verdicts: PageVerdicts, trial: Trial): PageFinding | null {
  const finding = fullFinding(verdicts, trial);
  return changesNothing(verdicts, finding) ? null : finding;
}
