// #seam:ipc-contract
/**
 * The typed surface the preload exposes as `window.librarius`.
 * The renderer NEVER touches ipcRenderer directly — this interface is the
 * whole contract between src/ and electron/.
 */

import type { LeaveSurvey } from './carried';
import type { GatedExit } from './document-exits';
import type { ExitRequest, ExitResponse, UnsavedWork } from './exit-work';
import type { UnseenPage } from './unseen-text';
import type { IpcMainToRendererContract, ProgressChannel, PushChannel } from './ipc';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackPreview,
  FeedbackSendResult,
  FeedbackStatus,
} from './options-feedback';
import type { SignatureStatus } from './signed-pdf';
import type {
  AddCommentOptions,
  AiAskRequest,
  AiAskResult,
  AiProvider,
  AiChunk,
  AiSettings,
  AppVersionInfo,
  BatesDetail,
  BatesOptions,
  BookmarkNode,
  BulkOcrOptions,
  BulkOcrPages,
  BulkOcrResult,
  CenturionToolDecision,
  CloseChoice,
  CommentChangeDetail,
  CommentSummaryOptions,
  CommentSummaryResult,
  CommentNote,
  ConvertSupport,
  DeletePagesOptions,
  PageOpNotes,
  DocumentSession,
  OpenFileOptions,
  OpenedDocument,
  EsignEmailResult,
  EsignEnvelopeStatus,
  EsignMailStatus,
  EsignReceipt,
  EsignRequestOptions,
  EsignServiceStatus,
  ExhibitDetail,
  ExhibitOptions,
  ExportFormat,
  ExportOptions,
  ExportPlan,
  ExportResult,
  FillableFormDetail,
  FillableFormOptions,
  ExtractDetail,
  ExtractOptions,
  FlattenDetail,
  FillFormDetail,
  FillFormOptions,
  FlattenOptions,
  HighlightOptions,
  InsertBlankOptions,
  InsertFromDetail,
  InsertFromOptions,
  LayoutRequest,
  LayoutResponse,
  MenuAction,
  MergeDetail,
  MergeOptions,
  OcrDetectResult,
  OcrOptions,
  OcrRunReceipt,
  OpenFilesEvent,
  OpResult,
  PagesMovedEvent,
  PageNumberDetail,
  PageNumberOptions,
  ProgressEvent,
  RasterRequest,
  RasterResponse,
  RecentFile,
  RedactApplyOptions,
  RedactReportRequest,
  RedactVerifyResult,
  RemoveCommentOptions,
  ReplaceTextDetail,
  ReplaceTextOptions,
  SetWordCopiesDetail,
  SetWordCopiesRequest,
  ReorderOptions,
  RotateOptions,
  SaveResult,
  ScrubDetail,
  HiddenInfoSummary,
  ScrubMetadataOptions,
  SignatureAsset,
  SignaturePlacement,
  SlipSheetOptions,
  SplitDetail,
  SplitOptions,
  TextBoxOptions,
  PageTextBlocks,
  TextEditBlock,
  TextEditProbe,
  UndoResult,
  UndoState,
  UpdateCommentOptions,
  UpdateCheckOutcome,
  UpdateInstallOutcome,
  UpdateState,
  WatermarkOptions,
  WhiteoutDetail,
  WhiteoutOptions,
} from './types';

/** Call to stop receiving a subscribed event. Always call it on unmount. */
export type Unsubscribe = () => void;

export interface FileBridge {
  /** Shows the open dialog; resolves the chosen absolute paths (empty if cancelled). */
  openDialog(): Promise<string[]>;
  /**
   * A converted file's session carries the conversion's receipt: its `notes`, and for a web
   * page the `localFiles` it asked for. `options` names the ones to load on a second pass.
   */
  open(filePath: string, options?: OpenFileOptions): Promise<OpenedDocument>;
  /** Re-pull the store's current bytes for a document (after a main-side op). */
  read(docId: string): Promise<DocumentSession>;
  /** The bytes of a large document, from `offset` on (`#seam:document-parts`). */
  readPart(docId: string, version: number, offset: number): Promise<Uint8Array>;
  save(docId: string): Promise<SaveResult>;
  saveAs(docId: string, suggestedName?: string): Promise<SaveResult | null>;
  /** Asks for an output folder; resolves null when the attorney cancels. */
  chooseFolder(): Promise<string | null>;
  recent(): Promise<RecentFile[]>;
  recentClear(): Promise<RecentFile[]>;
  /** Takes one file off the recent list for good (main process forgets it too). */
  recentForget(filePath: string): Promise<RecentFile[]>;
  close(docId: string): Promise<void>;
  /** Steps back one edit. `applied: false` means there was nothing to undo. */
  undo(docId: string): Promise<UndoResult>;
  redo(docId: string): Promise<UndoResult>;
  /** Current history position — what the Undo/Redo controls enable off. */
  undoState(docId: string): Promise<UndoState>;
  /** Digital signatures in the document as it stands, and any a change removed. */
  signatures(docId: string): Promise<SignatureStatus>;
  /** The change main is making right now, as the end of "Finishing …"; null at rest. */
  underway(docId: string): Promise<string | null>;
  /** Resolves once no change is under way in main. */
  settled(docId: string): Promise<void>;
  /**
   * The paths of dropped files, once main has accepted them. A file main does
   * not accept (a type the app cannot open, or one whose content does not
   * match what was dropped) is simply left out.
   */
  claimDrops(files: File[]): Promise<string[]>;
  /** A change renumbered a document's pages: follow it or drop what was pinned to them. */
  onPagesMoved(callback: (event: PagesMovedEvent) => void): Unsubscribe;
}

export interface OpsBridge {
  merge(options: MergeOptions): Promise<OpResult<MergeDetail>>;
  split(docId: string, options: SplitOptions): Promise<OpResult<SplitDetail>>;
  reorder(docId: string, options: ReorderOptions): Promise<OpResult>;
  rotate(docId: string, options: RotateOptions): Promise<OpResult>;
  delete(docId: string, options: DeletePagesOptions): Promise<OpResult<PageOpNotes>>;
  extract(docId: string, options: ExtractOptions): Promise<OpResult<ExtractDetail>>;
  insertBlank(docId: string, options: InsertBlankOptions): Promise<OpResult>;
  insertFrom(docId: string, options: InsertFromOptions): Promise<OpResult<InsertFromDetail>>;
  bookmarksGet(docId: string): Promise<BookmarkNode[]>;
  /**
   * The glyphs nobody can see, page by page; Copy leaves text on them out. Changes nothing.
   * `pages` answers for those alone, ahead of the rest of a long file.
   */
  unseenText(docId: string, pages?: number[]): Promise<UnseenPage[]>;
  bookmarksSet(docId: string, tree: BookmarkNode[]): Promise<OpResult>;
  scrubMetadata(docId: string, options: ScrubMetadataOptions): Promise<OpResult<ScrubDetail>>;
  inspectHidden(docId: string): Promise<HiddenInfoSummary>;
  /** Stops the look or removal running on a document. Nothing is changed. */
  cancelHidden(docId: string): Promise<void>;
  flatten(docId: string, options: FlattenOptions): Promise<OpResult<FlattenDetail>>;
  /** All-or-throw: a fill that cannot land every value lands none of them. */
  fillForm(docId: string, options: FillFormOptions): Promise<OpResult<FillFormDetail>>;
}

export interface StampBridge {
  bates(docId: string, options: BatesOptions): Promise<OpResult<BatesDetail>>;
  exhibit(docId: string, options: ExhibitOptions): Promise<OpResult<ExhibitDetail>>;
  slipSheet(docId: string, options: SlipSheetOptions): Promise<OpResult>;
  watermark(docId: string, options: WatermarkOptions): Promise<OpResult>;
  pageNumbers(docId: string, options: PageNumberOptions): Promise<OpResult<PageNumberDetail>>;
  signatureList(): Promise<SignatureAsset[]>;
  /** Same library entry from bytes in hand — a pasted or drawn signature. */
  signatureAddBytes(data: Uint8Array, label: string): Promise<SignatureAsset>;
  signatureRemove(signatureId: string): Promise<SignatureAsset[]>;
  signaturePlace(docId: string, placement: SignaturePlacement): Promise<OpResult>;
  textBox(docId: string, options: TextBoxOptions): Promise<OpResult>;
  whiteout(docId: string, options: WhiteoutOptions): Promise<OpResult<WhiteoutDetail>>;
  /** Translucent marker over the given boxes; the text underneath is untouched. */
  highlight(docId: string, options: HighlightOptions): Promise<OpResult>;
}

export interface OcrBridge {
  detect(docId: string): Promise<OcrDetectResult>;
  run(docId: string, options: OcrOptions): Promise<OcrRunReceipt>;
  cancel(docId: string): Promise<void>;
  /** OCRs files on disk without opening them; one result per input path. */
  bulk(paths: string[], options: BulkOcrOptions): Promise<BulkOcrResult>;
  /** The pages the chosen files hold together, read before a run so a long one can say so. */
  bulkPages(paths: string[]): Promise<BulkOcrPages>;
  /** Stops after the file in flight; finished files keep their output. */
  bulkCancel(): Promise<void>;
}

export interface RedactBridge {
  /** Destroys content. Always followed by a forced Save As in the UI. */
  apply(docId: string, options: RedactApplyOptions): Promise<OpResult<RedactVerifyResult>>;
  verify(docId: string, strings: string[]): Promise<RedactVerifyResult>;
  saveReport(request: RedactReportRequest): Promise<SaveResult | null>;
}

export interface AiBridge {
  /** Which providers have a key, and the model in use. Never a key. */
  settings(): Promise<AiSettings>;
  setKey(provider: AiProvider, key: string): Promise<AiSettings>;
  clearKey(provider: AiProvider): Promise<AiSettings>;
  setModel(modelId: string): Promise<AiSettings>;
  /** Stops the answer in flight. The pending `ask` then rejects as cancelled. */
  cancel(): Promise<void>;
  /** Streams deltas to `onChunk`; resolves with the finished, stop_reason-checked answer. */
  ask(request: AiAskRequest): Promise<AiAskResult>;
  onChunk(callback: (chunk: AiChunk) => void): Unsubscribe;
  /** Answers a tool confirm card. Nothing runs until this carries 'approved'. */
  toolDecision(
    requestId: string,
    toolUseId: string,
    decision: CenturionToolDecision
  ): Promise<void>;
}

export interface EsignBridge {
  /** Uploads the document + fields to the signing service; resolves signer links. */
  createRequest(docId: string, options: EsignRequestOptions): Promise<EsignReceipt>;
  /** Emails each signer of that request their link; main asks the attorney to confirm first. */
  emailRequests(envelopeId: string): Promise<EsignEmailResult>;
  status(envelopeId: string): Promise<EsignEnvelopeStatus>;
  /** Writes a fillable-AcroForm COPY for Acrobat et al. Null when cancelled. */
  exportFillable(
    docId: string,
    options: FillableFormOptions
  ): Promise<(SaveResult & { detail: FillableFormDetail }) | null>;
  serviceStatus(): Promise<EsignServiceStatus>;
  setService(baseUrl: string, apiKey: string): Promise<EsignServiceStatus>;
  clearService(): Promise<EsignServiceStatus>;
  mailStatus(): Promise<EsignMailStatus>;
  /** Connects the mail relay: its URL, its token, and the mailbox to send as. */
  setMail(baseUrl: string, token: string, from: string): Promise<EsignMailStatus>;
  clearMail(): Promise<EsignMailStatus>;
}

export interface AppBridge {
  print(docId: string): Promise<void>;
  /**
   * Opens a file this app saved, or shows a folder the attorney chose. Only a
   * path main itself announced works; anything else is refused.
   */
  openPath(target: string): Promise<void>;
  /** Shows a file this app saved, selected in its folder. */
  showInFolder(target: string): Promise<void>;
  /** A web link, handed to the default browser. Only https gets out. */
  openExternal(url: string): Promise<void>;
  version(): Promise<AppVersionInfo>;
  /**
   * Asks about unsaved work before a tab is closed. Native, main-process, and
   * three-way: save and close, close without saving, or cancel. Pass `work`
   * when marks are pending, so the prompt can say so.
   */
  confirmClose(fileName: string, work?: UnsavedWork): Promise<CloseChoice>;
  /** Quit or window close: main asks what unsaved work is held here, or for a save. */
  onExitRequest(callback: (request: ExitRequest) => void): Unsubscribe;
  answerExit(response: ExitResponse): void;
  /** A close the page asks for (window.close()): main closes the window the guarded way. */
  closeWindow(): void;
  /** File/View/Help menu items arrive here as plain actions. */
  onMenuAction(callback: (action: MenuAction) => void): Unsubscribe;
  /**
   * Files the OS handed the app — double-clicked, dropped on the icon, or on the
   * command line. Subscribe early: the first batch can arrive during startup.
   */
  onOpenFiles(callback: (event: OpenFilesEvent) => void): Unsubscribe;
}

export interface RasterBridge {
  /** Main asks the renderer (the only zone with a canvas) for a page raster. */
  onRequest(callback: (request: RasterRequest) => void): Unsubscribe;
  respond(response: RasterResponse): void;
}

export interface ConvertBridge {
  /** Which non-PDF file types can be opened (converted) on this computer, and how. */
  support(): Promise<ConvertSupport>;
}

export interface ExportBridge {
  /** Asks where the export goes (folder or file by format). Null when cancelled. */
  chooseOutput(format: ExportFormat, suggestedName: string): Promise<string | null>;
  /** What the export is about to do (scans to recognise, pleading paper to rebuild). */
  plan(docId: string, options: ExportOptions): Promise<ExportPlan>;
  /** Writes the document out in another format; streams `export:progress`. */
  run(docId: string, options: ExportOptions): Promise<ExportResult>;
  /** Stops after the page in flight; files already written stay. */
  cancel(docId: string): Promise<void>;
}

export interface EditBridge {
  /** The paragraph of existing text under a click, or null when there is none. */
  inspect(docId: string, probe: TextEditProbe): Promise<TextEditBlock | null>;
  /** Every paragraph on a page that Edit text can open. Read-only. */
  blocks(docId: string, page: number): Promise<PageTextBlocks>;
  /** Rewrites that paragraph in place. `dryRun` reports the plan without changing bytes. */
  replaceText(docId: string, options: ReplaceTextOptions): Promise<OpResult<ReplaceTextDetail>>;
  /** Changes the bookmarks and tooltips still holding old words, as the attorney chose. */
  setCopies(docId: string, request: SetWordCopiesRequest): Promise<OpResult<SetWordCopiesDetail>>;
}

export interface LayoutBridge {
  /** Main asks the renderer (the zone holding pdfjs) for one page's layout. */
  onRequest(callback: (request: LayoutRequest) => void): Unsubscribe;
  respond(response: LayoutResponse): void;
}

/** Comments, written as real annotations Acrobat shows too, and their summary. */
export interface CommentsBridge {
  list(docId: string): Promise<CommentNote[]>;
  add(docId: string, options: AddCommentOptions): Promise<OpResult<CommentChangeDetail>>;
  update(docId: string, options: UpdateCommentOptions): Promise<OpResult<CommentChangeDetail>>;
  remove(docId: string, options: RemoveCommentOptions): Promise<OpResult<CommentChangeDetail>>;
  exportSummary(docId: string, options: CommentSummaryOptions): Promise<CommentSummaryResult>;
}
/** The self-updater. Nothing here ever raises a dialog or downloads on its own. */
export interface UpdateBridge {
  getState(): Promise<UpdateState>;
  check(): Promise<UpdateCheckOutcome>;
  download(): Promise<void>;
  install(): Promise<UpdateInstallOutcome>;
  onState(callback: (state: UpdateState) => void): Unsubscribe;
}

/** Send feedback. `send` is the only call that reaches the feedback endpoint. */
export interface FeedbackBridge {
  preview(draft: FeedbackDraft, context: FeedbackContext): Promise<FeedbackPreview>;
  send(draft: FeedbackDraft, context: FeedbackContext): Promise<FeedbackSendResult>;
  status(): Promise<FeedbackStatus>;
}

/** The "before it leaves" gate: main surveys the bytes and keeps the attorney's answer. */
export interface LeaveBridge {
  survey(docId: string, exit: GatedExit): Promise<LeaveSurvey>;
  allow(docId: string, exit: GatedExit, remember: boolean): Promise<void>;
}

export interface LibrariusBridge {
  /** Node's name for the system ('win32', 'darwin'); shared/platform.ts reads it. */
  readonly platform: string;
  file: FileBridge;
  ops: OpsBridge;
  stamp: StampBridge;
  ocr: OcrBridge;
  redact: RedactBridge;
  ai: AiBridge;
  esign: EsignBridge;
  app: AppBridge;
  raster: RasterBridge;
  convert: ConvertBridge;
  export: ExportBridge;
  edit: EditBridge;
  layout: LayoutBridge;
  comments: CommentsBridge;
  update: UpdateBridge;
  feedback: FeedbackBridge;
  leave: LeaveBridge;
  /** Subscribe to a batch op's page-level progress. Returns an unsubscribe fn. */
  onProgress(channel: ProgressChannel, callback: (event: ProgressEvent) => void): Unsubscribe;
  /** Escape hatch for any main→renderer push channel, still fully typed. */
  on<C extends PushChannel>(
    channel: C,
    callback: (payload: IpcMainToRendererContract[C]) => void
  ): Unsubscribe;
}
