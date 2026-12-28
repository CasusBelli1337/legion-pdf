// #seam:ipc-contract
/**
 * The only door between renderer and main. Every method is a thin, typed
 * pass-through to a channel declared in shared/ipc.ts, and no raw ipcRenderer
 * ever reaches the renderer. The one piece of logic is the path-token swap
 * below (`#seam:path-grants`). Handlers that a feature lane has
 * not built yet reject with `NotImplemented: <channel>` from the main side.
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { IPC, PUSH_CHANNELS } from '@shared/ipc';
import type {
  InvokeChannel,
  InvokeRequest,
  InvokeResponse,
  IpcMainToRendererContract,
  ProgressChannel,
  PushChannel,
} from '@shared/ipc';
import type { LibrariusBridge, Unsubscribe } from '@shared/bridge';
import { policyOf } from '@shared/ipc-policy';
import { NOT_GRANTED_MESSAGE, PUSHES_WITH_GRANTS, mapPathArgs } from '@shared/path-grants';
import type {
  DropClaim,
  InvokeReply,
  PathUse,
  PushWithGrants,
  WireGrant,
} from '@shared/path-grants';
import type { ExitRequest, ExitResponse } from '@shared/exit-work';
import type {
  AiChunk,
  LayoutRequest,
  LayoutResponse,
  MenuAction,
  OpenFilesEvent,
  ProgressEvent,
  RasterRequest,
  RasterResponse,
  PagesMovedEvent,
  UpdateState,
} from '@shared/types';

/**
 * The renderer works in paths (it shows them); the wire carries only tokens.
 * This table is every token main has announced, by use and path, and is the
 * whole of the preload's logic: swap a path for its token on the way out.
 * A path with no token here was never granted, so the call is refused before
 * it is sent, and main would refuse it anyway (`electron/ipc/guard.ts`).
 */
const tokens: Record<PathUse, Map<string, string>> = {
  source: new Map(),
  output: new Map(),
  open: new Map(),
};

function learn(grants: readonly WireGrant[]): void {
  for (const grant of grants) tokens[grant.use].set(grant.path, grant.token);
}

function tokenFor(use: PathUse, path: string): string {
  const token = tokens[use].get(path);
  if (token === undefined) throw new Error(NOT_GRANTED_MESSAGE);
  return token;
}

async function invoke<C extends InvokeChannel>(
  channel: C,
  ...args: InvokeRequest<C>
): Promise<InvokeResponse<C>> {
  let wire: unknown[] = args;
  for (const { at, use } of policyOf(channel)?.paths ?? []) {
    wire = mapPathArgs(wire, at, (path) => tokenFor(use, path));
  }
  const reply = (await ipcRenderer.invoke(channel, ...wire)) as InvokeReply<InvokeResponse<C>>;
  learn(reply.grants);
  return reply.value;
}

function subscribe<C extends PushChannel>(
  channel: C,
  callback: (payload: IpcMainToRendererContract[C]) => void
): Unsubscribe {
  if (!PUSH_CHANNELS.includes(channel)) {
    throw new Error(`Refusing to subscribe to unlisted channel: ${channel}`);
  }
  const carriesGrants = PUSHES_WITH_GRANTS.includes(channel);
  const listener = (_event: IpcRendererEvent, payload: unknown): void => {
    if (!carriesGrants) return callback(payload as IpcMainToRendererContract[C]);
    const { pushed, grants } = payload as PushWithGrants<IpcMainToRendererContract[C]>;
    learn(grants);
    callback(pushed);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.off(channel, listener);
  };
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * A dropped file's path together with the hash of its content. The hash is the
 * proof main asks for: only a page that really holds the file can produce it.
 */
async function claimFor(file: File): Promise<DropClaim> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return { path: webUtils.getPathForFile(file), sha256: hex(digest) };
}

async function claimDrops(files: File[]): Promise<string[]> {
  const claims = (await Promise.all(files.map(claimFor))).filter((claim) => claim.path.length > 0);
  return claims.length === 0 ? [] : invoke(IPC.file.claimDrops, claims);
}

const bridge: LibrariusBridge = {
  platform: process.platform,
  file: {
    openDialog: () => invoke(IPC.file.openDialog),
    // An absent option is not sent: the wire carries the token and nothing else.
    open: (filePath, options) =>
      options === undefined
        ? invoke(IPC.file.open, filePath)
        : invoke(IPC.file.open, filePath, options),
    read: (docId) => invoke(IPC.file.read, docId),
    readPart: (docId, version, offset) => invoke(IPC.file.readPart, docId, version, offset),
    save: (docId) => invoke(IPC.file.save, docId),
    saveAs: (docId, suggestedName) => invoke(IPC.file.saveAs, docId, suggestedName),
    chooseFolder: () => invoke(IPC.file.chooseFolder),
    recent: () => invoke(IPC.file.recent),
    recentClear: () => invoke(IPC.file.recentClear),
    recentForget: (filePath) => invoke(IPC.file.recentForget, filePath),
    close: (docId) => invoke(IPC.file.close, docId),
    undo: (docId) => invoke(IPC.file.undo, docId),
    redo: (docId) => invoke(IPC.file.redo, docId),
    undoState: (docId) => invoke(IPC.file.undoState, docId),
    signatures: (docId) => invoke(IPC.file.signatures, docId),
    underway: (docId) => invoke(IPC.file.underway, docId),
    settled: (docId) => invoke(IPC.file.settled, docId),
    onPagesMoved: (callback: (event: PagesMovedEvent) => void) =>
      subscribe(IPC.file.pagesMoved, callback),
    claimDrops,
  },
  ops: {
    merge: (options) => invoke(IPC.ops.merge, options),
    split: (docId, options) => invoke(IPC.ops.split, docId, options),
    reorder: (docId, options) => invoke(IPC.ops.reorder, docId, options),
    rotate: (docId, options) => invoke(IPC.ops.rotate, docId, options),
    delete: (docId, options) => invoke(IPC.ops.delete, docId, options),
    extract: (docId, options) => invoke(IPC.ops.extract, docId, options),
    insertBlank: (docId, options) => invoke(IPC.ops.insertBlank, docId, options),
    insertFrom: (docId, options) => invoke(IPC.ops.insertFrom, docId, options),
    bookmarksGet: (docId) => invoke(IPC.ops.bookmarksGet, docId),
    unseenText: (docId, pages) => invoke(IPC.ops.unseenText, docId, pages),
    bookmarksSet: (docId, tree) => invoke(IPC.ops.bookmarksSet, docId, tree),
    scrubMetadata: (docId, options) => invoke(IPC.ops.scrubMetadata, docId, options),
    inspectHidden: (docId) => invoke(IPC.ops.inspectHidden, docId),
    cancelHidden: (docId) => invoke(IPC.ops.cancelHidden, docId),
    flatten: (docId, options) => invoke(IPC.ops.flatten, docId, options),
    fillForm: (docId, options) => invoke(IPC.ops.fillForm, docId, options),
  },
  stamp: {
    bates: (docId, options) => invoke(IPC.stamp.bates, docId, options),
    exhibit: (docId, options) => invoke(IPC.stamp.exhibit, docId, options),
    slipSheet: (docId, options) => invoke(IPC.stamp.slipSheet, docId, options),
    watermark: (docId, options) => invoke(IPC.stamp.watermark, docId, options),
    pageNumbers: (docId, options) => invoke(IPC.stamp.pageNumbers, docId, options),
    signatureList: () => invoke(IPC.stamp.signatureList),
    signatureAddBytes: (data, label) => invoke(IPC.stamp.signatureAddBytes, data, label),
    signatureRemove: (signatureId) => invoke(IPC.stamp.signatureRemove, signatureId),
    signaturePlace: (docId, placement) => invoke(IPC.stamp.signaturePlace, docId, placement),
    textBox: (docId, options) => invoke(IPC.stamp.textBox, docId, options),
    whiteout: (docId, options) => invoke(IPC.stamp.whiteout, docId, options),
    highlight: (docId, options) => invoke(IPC.stamp.highlight, docId, options),
  },
  ocr: {
    detect: (docId) => invoke(IPC.ocr.detect, docId),
    run: (docId, options) => invoke(IPC.ocr.run, docId, options),
    cancel: (docId) => invoke(IPC.ocr.cancel, docId),
    bulk: (paths, options) => invoke(IPC.ocr.bulk, paths, options),
    bulkPages: (paths) => invoke(IPC.ocr.bulkPages, paths),
    bulkCancel: () => invoke(IPC.ocr.bulkCancel),
  },
  redact: {
    apply: (docId, options) => invoke(IPC.redact.apply, docId, options),
    verify: (docId, strings) => invoke(IPC.redact.verify, docId, strings),
    saveReport: (request) => invoke(IPC.redact.saveReport, request),
  },
  ai: {
    settings: () => invoke(IPC.ai.settings),
    setKey: (provider, key) => invoke(IPC.ai.setKey, provider, key),
    clearKey: (provider) => invoke(IPC.ai.clearKey, provider),
    setModel: (modelId) => invoke(IPC.ai.setModel, modelId),
    cancel: () => invoke(IPC.ai.cancel),
    ask: (request) => invoke(IPC.ai.ask, request),
    onChunk: (callback: (chunk: AiChunk) => void) => subscribe(IPC.ai.chunk, callback),
    toolDecision: (requestId, toolUseId, decision) =>
      invoke(IPC.ai.toolDecision, requestId, toolUseId, decision),
  },
  esign: {
    createRequest: (docId, options) => invoke(IPC.esign.createRequest, docId, options),
    emailRequests: (envelopeId) => invoke(IPC.esign.emailRequests, envelopeId),
    status: (envelopeId) => invoke(IPC.esign.status, envelopeId),
    exportFillable: (docId, options) => invoke(IPC.esign.exportFillable, docId, options),
    serviceStatus: () => invoke(IPC.esign.serviceStatus),
    setService: (baseUrl, apiKey) => invoke(IPC.esign.setService, baseUrl, apiKey),
    clearService: () => invoke(IPC.esign.clearService),
    mailStatus: () => invoke(IPC.esign.mailStatus),
    setMail: (baseUrl, token, from) => invoke(IPC.esign.setMail, baseUrl, token, from),
    clearMail: () => invoke(IPC.esign.clearMail),
  },
  app: {
    print: (docId) => invoke(IPC.app.print, docId),
    openPath: (target) => invoke(IPC.app.openPath, target),
    showInFolder: (target) => invoke(IPC.app.showInFolder, target),
    openExternal: (url) => invoke(IPC.app.openExternal, url),
    version: () => invoke(IPC.app.version),
    confirmClose: (fileName, work) => invoke(IPC.app.confirmClose, fileName, work),
    onMenuAction: (callback: (action: MenuAction) => void) => subscribe(IPC.app.menu, callback),
    onOpenFiles: (callback: (event: OpenFilesEvent) => void) =>
      subscribe(IPC.app.openFiles, callback),
    onExitRequest: (callback: (request: ExitRequest) => void) =>
      subscribe(IPC.app.exitRequest, callback),
    answerExit: (response: ExitResponse) => ipcRenderer.send(IPC.app.exitResponse, response),
    closeWindow: () => ipcRenderer.send(IPC.app.closeWindow),
  },
  raster: {
    onRequest: (callback: (request: RasterRequest) => void) =>
      subscribe(IPC.raster.request, callback),
    respond: (response: RasterResponse) => ipcRenderer.send(IPC.raster.response, response),
  },
  convert: {
    support: () => invoke(IPC.convert.support),
  },
  export: {
    chooseOutput: (format, suggestedName) => invoke(IPC.export.chooseOutput, format, suggestedName),
    plan: (docId, options) => invoke(IPC.export.plan, docId, options),
    run: (docId, options) => invoke(IPC.export.run, docId, options),
    cancel: (docId) => invoke(IPC.export.cancel, docId),
  },
  edit: {
    inspect: (docId, probe) => invoke(IPC.edit.inspect, docId, probe),
    blocks: (docId, page) => invoke(IPC.edit.blocks, docId, page),
    replaceText: (docId, options) => invoke(IPC.edit.replaceText, docId, options),
    setCopies: (docId, request) => invoke(IPC.edit.setCopies, docId, request),
  },
  layout: {
    onRequest: (callback: (request: LayoutRequest) => void) =>
      subscribe(IPC.layout.request, callback),
    respond: (response: LayoutResponse) => ipcRenderer.send(IPC.layout.response, response),
  },
  comments: {
    list: (docId) => invoke(IPC.comments.list, docId),
    add: (docId, options) => invoke(IPC.comments.add, docId, options),
    update: (docId, options) => invoke(IPC.comments.update, docId, options),
    remove: (docId, options) => invoke(IPC.comments.remove, docId, options),
    exportSummary: (docId, options) => invoke(IPC.comments.exportSummary, docId, options),
  },
  update: {
    getState: () => invoke(IPC.update.getState),
    check: () => invoke(IPC.update.check),
    download: () => invoke(IPC.update.download),
    install: () => invoke(IPC.update.install),
    onState: (callback: (state: UpdateState) => void) => subscribe(IPC.update.state, callback),
  },
  feedback: {
    preview: (draft, context) => invoke(IPC.feedback.preview, draft, context),
    send: (draft, context) => invoke(IPC.feedback.send, draft, context),
    status: () => invoke(IPC.feedback.status),
  },
  leave: {
    survey: (docId, exit) => invoke(IPC.leave.survey, docId, exit),
    allow: (docId, exit, remember) => invoke(IPC.leave.allow, docId, exit, remember),
  },
  onProgress: (channel: ProgressChannel, callback: (event: ProgressEvent) => void) =>
    subscribe(channel, callback),
  on: subscribe,
};

contextBridge.exposeInMainWorld('librarius', bridge);
