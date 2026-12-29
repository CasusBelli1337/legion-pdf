/**
 * One page's interactive form widgets: the pdfjs AnnotationLayer with
 * renderForms on, drawn above the text layer. Only Widget annotations are
 * handed to it — links, popups and the rest of the annotation zoo stay out of
 * the viewer's behaviour. The canvas render (ENABLE_FORMS) leaves widget
 * appearances off the bitmap, so the HTML input here is each field's single
 * painter; checkbox/radio state appearances arrive through the shared
 * annotationCanvasMap the canvas render filled.
 */

import { AnnotationLayer } from '../../lib/pdfjs';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { shownWidget } from '../../features/forms/field-map';
import type { ShownWidget } from '../../features/forms/field-map';
import {
  formSessionFor,
  isCurrentFormDocument,
  seedAnswers,
  syncStorageIntoStore,
} from '../../features/forms/form-session';

type PageProxy = Awaited<ReturnType<PDFDocumentProxy['getPage']>>;
type PageViewport = ReturnType<PageProxy['getViewport']>;
type LayerParameters = Parameters<AnnotationLayer['render']>[0];

/** pdf.js LinkTarget.BLANK — push-button links open outside the app. */
const LINK_TARGET_BLANK = 2;

/**
 * The slice of pdf.js's link-service interface that Widget annotations can
 * reach. Document navigation is a no-op; external URLs get target=_blank and
 * land in the main process's window-open guard like every other link.
 */
class WidgetLinkService {
  externalLinkEnabled = true;
  externalLinkTarget = LINK_TARGET_BLANK;
  externalLinkRel = 'noopener noreferrer nofollow';
  isInPresentationMode = false;
  page = 1;
  rotation = 0;
  getDestinationHash(): string {
    return '#';
  }
  getAnchorUrl(): string {
    return '#';
  }
  goToDestination(): Promise<void> {
    return Promise.resolve();
  }
  goToPage(): void {}
  setHash(): void {}
  executeNamedAction(): void {}
  executeSetOCGState(): void {}
}

export interface AnnotationDrawTarget {
  container: HTMLDivElement;
  document: PDFDocumentProxy;
  docId: string;
  pdfPage: PageProxy;
  viewport: PageViewport;
  zoom: number;
  /** Filled by the page's canvas render; carries checkbox/radio appearances. */
  canvasMap: Map<string, HTMLCanvasElement>;
}

/** The latest sync closure per container; the one listener relays to it. */
const syncHandlers = new WeakMap<HTMLElement, (typedIn?: string) => void>();

function ensureSyncListener(container: HTMLDivElement): void {
  if (container.dataset['formSync'] === 'on') return;
  container.dataset['formSync'] = 'on';
  const relay = ({ target }: Event): void =>
    syncHandlers.get(container)?.((target as HTMLElement | null)?.dataset['elementId']);
  container.addEventListener('input', relay);
  container.addEventListener('change', relay);
}

type Field = HTMLInputElement | HTMLTextAreaElement;

function fieldIn(layer: HTMLElement, id: string | undefined): Field | null {
  return id === undefined ? null : layer.querySelector(`[data-element-id="${CSS.escape(id)}"]`);
}

/** A key pressed while the new fields were being made is in the store and not yet in them. */
function showLatest(layer: HTMLElement, answers: ReturnType<typeof seedAnswers>): void {
  for (const [id, { value }] of answers) {
    const field = fieldIn(layer, id);
    if (field === null) continue;
    if (typeof value === 'string') field.value = value;
    else if (field instanceof HTMLInputElement) field.checked = value;
  }
}

/** Where the attorney is typing, to be found again in the fields that replace these. */
function caretIn(layer: HTMLElement): ((next: HTMLElement) => void) | null {
  const active = layer.ownerDocument.activeElement as Field | null;
  if (active === null || !layer.contains(active)) return null;
  const { selectionStart, selectionEnd, dataset } = active;
  return (next) => {
    const field = fieldIn(next, dataset['elementId']);
    field?.focus({ preventScroll: true });
    // A list, a tick box and a button take the keyboard and have no caret to place.
    if (typeof selectionStart === 'number') field?.setSelectionRange(selectionStart, selectionEnd);
  };
}

/** Draw the page's widgets. Resolves false when the page has none. */
export async function drawAnnotationLayer(target: AnnotationDrawTarget): Promise<boolean> {
  const { container, document, docId, pdfPage, zoom } = target;
  const annotations = (await pdfPage.getAnnotations()) as Array<ShownWidget & { subtype?: string }>;
  const widgets = annotations.filter((annotation) => annotation.subtype === 'Widget');
  const session = widgets.length === 0 ? null : await formSessionFor(document, docId);
  if (!isCurrentFormDocument(document, docId)) return false;
  if (session === null) {
    container.replaceChildren();
    return false;
  }
  seedAnswers(session, document, docId);
  // Drawn aside and put in place in one step: the old fields take typing until then.
  const fresh = container.cloneNode(false) as HTMLDivElement;

  // pdfjs sizes the layer div itself with calc(var(--scale-factor) * ...) and
  // its inputs with --total-scale-factor; the host supplies both, or the
  // whole layer collapses to zero size at the page corner.
  fresh.style.setProperty('--scale-factor', String(zoom));
  fresh.style.setProperty('--total-scale-factor', String(zoom));
  const linkService = new WidgetLinkService();
  const viewport = target.viewport.clone({ dontFlip: true });
  const layer = new AnnotationLayer({
    div: fresh,
    accessibilityManager: null,
    annotationCanvasMap: target.canvasMap,
    annotationEditorUIManager: null,
    page: pdfPage,
    viewport,
    structTreeLayer: null,
    commentManager: null,
    linkService,
    annotationStorage: document.annotationStorage,
  });
  // The cast bridges our minimal link service to pdf.js's full class type;
  // the layer only calls the methods widgets reach, all of which exist above.
  await layer.render({
    annotations: widgets.map((widget) =>
      shownWidget(widget, document.annotationStorage.has(widget.id))
    ),
    div: fresh,
    viewport,
    page: pdfPage,
    linkService,
    annotationStorage: document.annotationStorage,
    renderForms: true,
  } as unknown as LayerParameters);

  if (!isCurrentFormDocument(document, docId)) return false;
  showLatest(fresh, seedAnswers(session, document, docId));
  const caret = caretIn(container);
  // First of all: whatever fails below, an answer typed from here on must reach the store.
  // A field that is taken away while in use also reports its last value, to this handler.
  syncHandlers.set(container, (typedIn) => syncStorageIntoStore(session, document, docId, typedIn));
  ensureSyncListener(container);
  container.style.cssText = fresh.style.cssText;
  Object.assign(container.dataset, { ...fresh.dataset });
  container.replaceChildren(...fresh.childNodes);
  caret?.(container);
  return true;
}
