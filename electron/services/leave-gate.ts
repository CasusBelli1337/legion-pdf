// #seam:document-exits
/**
 * The "before it leaves" gate, on the main side: what an open document still
 * carries, and whether the attorney has been told.
 *
 * The page asks (`leave:survey`), shows the strip, and reports the answer
 * (`leave:allow`). The exit's own handler then calls `answered` with the bytes
 * it is about to let go, and is refused when the file carries something nobody
 * was shown. An answer belongs to the exact bytes that were surveyed: edit the
 * document and it is asked again. "Do not ask again for this document" is kept
 * here, in memory only, so it ends with the session.
 *
 * WHY in main: the page that draws a stranger's PDF may be taken over. It can
 * still answer for the attorney, which is why the e-sign handler also puts
 * `answered`'s list into its native prompt – that one the page cannot touch.
 */

import { surveyCarried } from '@core/exits/carried';
import type { CarriedItem, LeaveSurvey } from '@shared/carried';
import { DOCUMENT_EXITS } from '@shared/document-exits';
import type { GatedExit } from '@shared/document-exits';

export const NOT_ANSWERED: Record<GatedExit, string> = {
  esign:
    'Legion PDF has not shown you what this document still carries, so nothing was sent. ' +
    'Click Send for signature again.',
  print:
    'Legion PDF has not asked you about the comments in this document, so nothing was printed. ' +
    'Click Print again.',
};

type Survey = (bytes: Uint8Array) => Promise<CarriedItem[]>;

function keyOf(docId: string, exit: GatedExit): string {
  return `${exit}:${docId}`;
}

function note(ledger: WeakMap<Uint8Array, Set<string>>, bytes: Uint8Array, key: string): void {
  const keys = ledger.get(bytes) ?? new Set<string>();
  keys.add(key);
  ledger.set(bytes, keys);
}

export class LeaveGate {
  /** One survey per version of a document: asking, answering and leaving read the same one. */
  private readonly surveys = new WeakMap<Uint8Array, Promise<CarriedItem[]>>();
  /** The exits each exact version was surveyed for, at the page's request: what was shown. */
  private readonly shown = new WeakMap<Uint8Array, Set<string>>();
  /** "Send as it is", per exact bytes: gone as soon as the document changes. */
  private readonly allowed = new WeakMap<Uint8Array, Set<string>>();
  /** "Do not ask again for this document." Never written to disk. */
  private readonly silenced = new Set<string>();

  constructor(private readonly surveyBytes: Survey = surveyCarried) {}

  private async itemsFor(exit: GatedExit, bytes: Uint8Array): Promise<CarriedItem[]> {
    let survey = this.surveys.get(bytes);
    if (survey === undefined) {
      survey = this.surveyBytes(bytes);
      this.surveys.set(bytes, survey);
    }
    const shows: readonly string[] = DOCUMENT_EXITS[exit].shows;
    return (await survey).filter((item) => shows.includes(item.kind));
  }

  /** What the strip shows. `ask` is false with nothing to say, or after "do not ask again". */
  async survey(
    docId: string,
    exit: GatedExit,
    bytes: Uint8Array,
    unsaved: boolean
  ): Promise<LeaveSurvey> {
    const items = await this.itemsFor(exit, bytes);
    note(this.shown, bytes, keyOf(docId, exit));
    return {
      items,
      unsaved,
      ask: items.length > 0 && !this.silenced.has(keyOf(docId, exit)),
    };
  }

  /** The attorney chose to let these bytes go as they are. */
  allow(docId: string, exit: GatedExit, bytes: Uint8Array, remember: boolean): void {
    const key = keyOf(docId, exit);
    // An answer to a question that was never put is not an answer.
    if (this.shown.get(bytes)?.has(key) !== true) throw new Error(NOT_ANSWERED[exit]);
    note(this.allowed, bytes, key);
    if (remember) this.silenced.add(key);
  }

  /**
   * Called by the exit's handler with the bytes about to leave. Resolves with
   * what they carry (empty: nothing) once the attorney has answered for them;
   * throws when they carry something and nobody was asked.
   */
  async answered(docId: string, exit: GatedExit, bytes: Uint8Array): Promise<CarriedItem[]> {
    const items = await this.itemsFor(exit, bytes);
    if (items.length === 0) return items;
    const key = keyOf(docId, exit);
    if (this.silenced.has(key) || this.allowed.get(bytes)?.has(key) === true) return items;
    throw new Error(NOT_ANSWERED[exit]);
  }
}

/** The one gate of the running app, shared by every exit's handler. */
export const leaveGate = new LeaveGate();
