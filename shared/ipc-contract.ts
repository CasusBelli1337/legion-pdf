// #seam:ipc-contract
/**
 * The request/response map for every `ipcRenderer.invoke` channel — the half of
 * the IPC contract that grows with every feature lane, split out of
 * `./ipc.ts` so neither file runs past the 300-line limit. Nothing else lives
 * here.
 *
 * `./ipc.ts` re-exports `IpcInvokeContract`, so `@shared/ipc` remains the one
 * import path for the contract, the channel constants, and the drift guards
 * that hold them together. Both files carry the `#seam:ipc-contract` marker,
 * as does every handler-registration site in electron/ipc/.
 */

import type { GatedExit } from './document-exits';
import type { UnsavedWork } from './exit-work';
import type { LeaveSurvey } from './carried';
import type { IpcOcrContract } from './ipc-contract-ocr';
import type { UnseenPage } from './unseen-text';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackPreview,
  FeedbackSendResult,
  FeedbackStatus,
} from './options-feedback';
import type { DropClaim } from './path-grants';
import type { SignatureStatus } from './signed-pdf';
import type {
  AddCommentOptions,
  AiAskRequest,
  AiAskResult,
  AiProvider,
  AiSettings,
  AppVersionInfo,
  BatesDetail,
  BatesOptions,
  BookmarkNode,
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
  MergeDetail,
  MergeOptions,
  OpResult,
  PageNumberDetail,
  PageNumberOptions,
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

/**
 * Request/response map for every `ipcRenderer.invoke` channel.
 * `request` is the argument tuple; `response` is the resolved value.
 */
export interface IpcInvokeContract extends IpcOcrContract {
  'file:openDialog': { request: []; response: string[] };
  'file:open': {
    request: [filePath: string, options?: OpenFileOptions];
    response: OpenedDocument;
  };
  'file:read': { request: [docId: string]; response: DocumentSession };
  /** One part of a large document's bytes, from `offset` on (`#seam:document-parts`). */
  'file:readPart': {
    request: [docId: string, version: number, offset: number];
    response: Uint8Array;
  };
  'file:save': { request: [docId: string]; response: SaveResult };
  /** Resolves null when the user cancels the dialog. */
  'file:saveAs': {
    request: [docId: string, suggestedName?: string];
    response: SaveResult | null;
  };
  /**
   * A file dropped on the window. The renderer proves it holds each file's
   * content (its SHA-256); main checks that against the disk before the path
   * may be used. Resolves with the paths that were accepted.
   */
  'file:claimDrops': { request: [claims: DropClaim[]]; response: string[] };
  /** Folder picker for "where do the output files go". Null when cancelled. */
  'file:chooseFolder': { request: []; response: string | null };
  'file:recent': { request: []; response: RecentFile[] };
  'file:recentClear': { request: []; response: RecentFile[] };
  'file:recentForget': { request: [filePath: string]; response: RecentFile[] };
  'file:close': { request: [docId: string]; response: void };
  /**
   * Steps the document back to the previous state. `applied: false` means the
   * history was already at its end — a no-op, not a failure. The renderer
   * re-reads bytes with `file:read` whenever `applied` is true, and reads
   * `tag` to roll its own state back alongside them.
   */
  'file:undo': { request: [docId: string]; response: UndoResult };
  'file:redo': { request: [docId: string]; response: UndoResult };
  /** Drives the enabled state of the Undo/Redo controls. */
  'file:undoState': { request: [docId: string]; response: UndoState };
  /** The document's digital signatures as its bytes stand now (see `shared/signed-pdf.ts`). */
  'file:signatures': { request: [docId: string]; response: SignatureStatus };
  /** The change main is making to the document, as the end of "Finishing …"; null at rest. */
  'file:underway': { request: [docId: string]; response: string | null };
  /** Answers once no change is under way on the document. */
  'file:settled': { request: [docId: string]; response: void };

  /** Creates a NEW document; `detail.docId` is the tab the renderer opens. */
  'ops:merge': { request: [options: MergeOptions]; response: OpResult<MergeDetail> };
  /** Non-destructive: `bytes` is the unchanged source; the parts are new documents. */
  'ops:split': {
    request: [docId: string, options: SplitOptions];
    response: OpResult<SplitDetail>;
  };
  'ops:reorder': { request: [docId: string, options: ReorderOptions]; response: OpResult };
  'ops:rotate': { request: [docId: string, options: RotateOptions]; response: OpResult };
  'ops:delete': {
    request: [docId: string, options: DeletePagesOptions];
    response: OpResult<PageOpNotes>;
  };
  /** Creates a NEW document from the selected pages; `detail.docId` is its tab. */
  'ops:extract': {
    request: [docId: string, options: ExtractOptions];
    response: OpResult<ExtractDetail>;
  };
  'ops:insertBlank': { request: [docId: string, options: InsertBlankOptions]; response: OpResult };
  'ops:insertFrom': {
    request: [docId: string, options: InsertFromOptions];
    response: OpResult<InsertFromDetail>;
  };
  'ops:bookmarksGet': { request: [docId: string]; response: BookmarkNode[] };
  /** Read-only: the glyphs nobody can see, page by page (Copy leaves them out). */
  'ops:unseenText': { request: [docId: string, pages?: number[]]; response: UnseenPage[] };
  'ops:bookmarksSet': { request: [docId: string, tree: BookmarkNode[]]; response: OpResult };
  'ops:scrubMetadata': {
    request: [docId: string, options: ScrubMetadataOptions];
    response: OpResult<ScrubDetail>;
  };
  /** Counts what "Remove hidden information" can offer to take out. Changes nothing. */
  'ops:inspectHidden': { request: [docId: string]; response: HiddenInfoSummary };
  /** Stops a look for, or removal of, hidden information between pages; the file is untouched. */
  'ops:cancelHidden': { request: [docId: string]; response: void };
  'ops:flatten': {
    request: [docId: string, options: FlattenOptions];
    response: OpResult<FlattenDetail>;
  };
  /** All-or-throw: a fill that cannot land every value lands none of them. */
  'ops:fillForm': {
    request: [docId: string, options: FillFormOptions];
    response: OpResult<FillFormDetail>;
  };

  'stamp:bates': {
    request: [docId: string, options: BatesOptions];
    response: OpResult<BatesDetail>;
  };
  'stamp:exhibit': {
    request: [docId: string, options: ExhibitOptions];
    response: OpResult<ExhibitDetail>;
  };
  'stamp:slipSheet': { request: [docId: string, options: SlipSheetOptions]; response: OpResult };
  'stamp:watermark': { request: [docId: string, options: WatermarkOptions]; response: OpResult };
  'stamp:pageNumbers': {
    request: [docId: string, options: PageNumberOptions];
    response: OpResult<PageNumberDetail>;
  };
  'stamp:signatureList': { request: []; response: SignatureAsset[] };
  /**
   * Adds a signature from its PNG bytes — an imported, pasted or drawn image.
   * There is no by-path variant: the renderer never names a file to read.
   * A Uint8Array crosses structured clone intact; the raster channels already
   * carry PNG bytes both ways.
   */
  'stamp:signatureAddBytes': {
    request: [data: Uint8Array, label: string];
    response: SignatureAsset;
  };
  'stamp:signatureRemove': { request: [signatureId: string]; response: SignatureAsset[] };
  'stamp:signaturePlace': {
    request: [docId: string, placement: SignaturePlacement];
    response: OpResult;
  };
  'stamp:textBox': { request: [docId: string, options: TextBoxOptions]; response: OpResult };
  'stamp:whiteout': {
    request: [docId: string, options: WhiteoutOptions];
    response: OpResult<WhiteoutDetail>;
  };
  /** Translucent marker over the given boxes — the highlight lane draws it. */
  'stamp:highlight': { request: [docId: string, options: HighlightOptions]; response: OpResult };

  /** Destruction. The result carries the verification receipt in `detail`. */
  'redact:apply': {
    request: [docId: string, options: RedactApplyOptions];
    response: OpResult<RedactVerifyResult>;
  };
  'redact:verify': {
    request: [docId: string, strings: string[]];
    response: RedactVerifyResult;
  };
  /** Writes the redaction report as a PDF where the attorney chooses; null = cancelled. */
  'redact:saveReport': { request: [request: RedactReportRequest]; response: SaveResult | null };

  'ai:settings': { request: []; response: AiSettings };
  'ai:setKey': { request: [provider: AiProvider, key: string]; response: AiSettings };
  'ai:clearKey': { request: [provider: AiProvider]; response: AiSettings };
  'ai:setModel': { request: [modelId: string]; response: AiSettings };
  /** Stops the answer in flight, if any: the request to the provider is ended. */
  'ai:cancel': { request: []; response: void };
  /** Streams deltas on `ai:chunk`; resolves with the completed answer. */
  'ai:ask': { request: [request: AiAskRequest]; response: AiAskResult };
  /**
   * The attorney's answer to a tool confirm card. 'rejected' is a normal
   * outcome: the model is told the tool was declined and keeps talking.
   */
  'ai:toolDecision': {
    request: [requestId: string, toolUseId: string, decision: CenturionToolDecision];
    response: void;
  };

  /**
   * Uploads the document + placed fields to the Legion signing service and
   * resolves with each signer's private link. Network + service credentials
   * live main-side only.
   */
  'esign:createRequest': {
    request: [docId: string, options: EsignRequestOptions];
    response: EsignReceipt;
  };
  /**
   * Emails each signer their link from the connected mailbox. The renderer
   * names only the request; main holds the recipients, links and wording from
   * the receipt `esign:createRequest` returned, and asks the attorney first.
   */
  'esign:emailRequests': { request: [envelopeId: string]; response: EsignEmailResult };
  'esign:status': { request: [envelopeId: string]; response: EsignEnvelopeStatus };
  /**
   * Writes a COPY of the document with real AcroForm fields (plus signature
   * guide boxes) so Acrobat or any other viewer can fill and sign it.
   * Resolves null when the user cancels the save dialog.
   */
  'esign:exportFillable': {
    request: [docId: string, options: FillableFormOptions];
    response: (SaveResult & { detail: FillableFormDetail }) | null;
  };
  'esign:serviceStatus': { request: []; response: EsignServiceStatus };
  'esign:setService': {
    request: [baseUrl: string, apiKey: string];
    response: EsignServiceStatus;
  };
  'esign:clearService': { request: []; response: EsignServiceStatus };
  'esign:mailStatus': { request: []; response: EsignMailStatus };
  /** Connects the mail relay: its URL, its token, and the mailbox to send as. */
  'esign:setMail': {
    request: [baseUrl: string, token: string, from: string];
    response: EsignMailStatus;
  };
  'esign:clearMail': { request: []; response: EsignMailStatus };

  'app:print': { request: [docId: string]; response: void };
  /** Opens a file this app saved, or shows a folder the attorney chose. Never a path of the renderer's own. */
  'app:openPath': { request: [target: string]; response: void };
  /** Shows a file this app saved, selected in its folder. Same rule as `app:openPath`. */
  'app:showInFolder': { request: [target: string]; response: void };
  /** An https link, handed to the default browser. */
  'app:openExternal': { request: [url: string]; response: void };
  'app:version': { request: []; response: AppVersionInfo };
  /** Native three-way prompt before a tab with unsaved work is dropped; `work` names pending marks. */
  'app:confirmClose': { request: [fileName: string, work?: UnsavedWork]; response: CloseChoice };

  /**
   * Which non-PDF file types this computer can turn into PDFs, and how. The
   * conversion itself has no channel: `file:open` on a .docx or .png returns an
   * unsaved DocumentSession, and `ops:merge` accepts those paths as sources.
   * Progress streams on `convert:progress` while a conversion runs.
   */
  'convert:support': { request: []; response: ConvertSupport };

  /**
   * Writes the document out in another format — per-page images into a folder,
   * or one TIFF/TXT/DOCX file. Streams `export:progress`; resolves with every
   * file written. The Word format is served by the Word lane's exporter.
   */
  /**
   * Native picker for where an export goes: a folder for per-page formats, a
   * file (filtered to the format's extension) for single-file ones. Resolves
   * null when the attorney cancels.
   */
  'export:chooseOutput': {
    request: [format: ExportFormat, suggestedName: string];
    response: string | null;
  };
  /** What the export will do — scans to recognise, pleading paper to rebuild — before it runs. */
  'export:plan': { request: [docId: string, options: ExportOptions]; response: ExportPlan };
  'export:run': { request: [docId: string, options: ExportOptions]; response: ExportResult };
  /** Stops the run after the page in flight; files already written stay. */
  'export:cancel': { request: [docId: string]; response: void };

  /** The paragraph of existing text under a click, or null when there is none. */
  'edit:inspect': {
    request: [docId: string, probe: TextEditProbe];
    response: TextEditBlock | null;
  };
  /** Every paragraph on a page that Edit text can open, for the outlines. */
  'edit:blocks': { request: [docId: string, page: number]; response: PageTextBlocks };
  /**
   * Rewrites a paragraph the page already carries, re-flowing it in the
   * document's own font when that font can set the new text. `dryRun` reports
   * the plan (font mode, missing characters) without touching the bytes.
   */
  'edit:replaceText': {
    request: [docId: string, options: ReplaceTextOptions];
    response: OpResult<ReplaceTextDetail>;
  };
  /**
   * Changes the bookmarks and tooltips an edit or a cover left holding the old
   * words, as the attorney chose. Joins the edit's own Undo step while that
   * step is still the latest.
   */
  'edit:setCopies': {
    request: [docId: string, request: SetWordCopiesRequest];
    response: OpResult<SetWordCopiesDetail>;
  };

  /**
   * Comments as real annotations (sticky notes, notes on selected words). List
   * and the summary export are read-only; the three changes swap the store's
   * bytes (dirty flag, Undo) like every stamp does.
   */
  'comments:list': { request: [docId: string]; response: CommentNote[] };
  'comments:add': {
    request: [docId: string, options: AddCommentOptions];
    response: OpResult<CommentChangeDetail>;
  };
  'comments:update': {
    request: [docId: string, options: UpdateCommentOptions];
    response: OpResult<CommentChangeDetail>;
  };
  'comments:remove': {
    request: [docId: string, options: RemoveCommentOptions];
    response: OpResult<CommentChangeDetail>;
  };
  /** Asks where to save, then writes the comments summary (.docx or .pdf). */
  'comments:exportSummary': {
    request: [docId: string, options: CommentSummaryOptions];
    response: CommentSummaryResult;
  };
  /** Where the updater is up to; the same value `update:state` pushes on every change. */
  'update:getState': { request: []; response: UpdateState };
  /** Asks the release server now (Help > Check for Updates). Never throws for being offline. */
  'update:check': { request: []; response: UpdateCheckOutcome };
  /** Downloads the release found by the last check; progress arrives as `update:state`. */
  'update:download': { request: []; response: void };
  /** Restarts into the installer, unless a document still has unsaved changes. */
  'update:install': { request: []; response: UpdateInstallOutcome };
  /** Exactly what Send would post for this draft; sends nothing. */
  'feedback:preview': { request: FeedbackRequest; response: FeedbackPreview };
  /** Saves the piece on the PC, then posts it. The only call that reaches the feedback endpoint. */
  'feedback:send': { request: FeedbackRequest; response: FeedbackSendResult };
  'feedback:status': { request: []; response: FeedbackStatus };

  /**
   * What the document's bytes still carry, surveyed in main, for one way out
   * (`shared/document-exits.ts`). `ask` is false when there is nothing to say
   * or the attorney said not to ask again for this document.
   */
  'leave:survey': { request: [docId: string, exit: GatedExit]; response: LeaveSurvey };
  /** The attorney's "send as it is" for the bytes just surveyed; `remember` lasts the session. */
  'leave:allow': { request: [docId: string, exit: GatedExit, remember: boolean]; response: void };
}

type FeedbackRequest = [draft: FeedbackDraft, context: FeedbackContext];
