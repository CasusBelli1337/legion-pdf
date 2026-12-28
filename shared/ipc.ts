// #seam:ipc-contract
/**
 * Single source of truth for every IPC channel name and payload type.
 * The invoke map itself lives in `./ipc-contract.ts` (it grows with every
 * feature lane) and is re-exported here, so `@shared/ipc` stays the one import
 * path. Every handler-registration site in electron/ipc/ carries the same
 * `#seam:ipc-contract` marker so the contract and its handlers stay greppable
 * together: `grep -rn "#seam:ipc-contract"`.
 */

import type { ExitRequest, ExitResponse } from './exit-work';
import type { IpcInvokeContract } from './ipc-contract';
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
} from './types';

export type { IpcInvokeContract } from './ipc-contract';

/** Channel names, grouped exactly as the architecture doc groups them. */
export const IPC = {
  file: {
    openDialog: 'file:openDialog',
    open: 'file:open',
    read: 'file:read',
    readPart: 'file:readPart',
    save: 'file:save',
    saveAs: 'file:saveAs',
    claimDrops: 'file:claimDrops',
    chooseFolder: 'file:chooseFolder',
    recent: 'file:recent',
    recentClear: 'file:recentClear',
    recentForget: 'file:recentForget',
    close: 'file:close',
    undo: 'file:undo',
    redo: 'file:redo',
    undoState: 'file:undoState',
    signatures: 'file:signatures',
    underway: 'file:underway',
    settled: 'file:settled',
    /** main → renderer: a change renumbered a document's pages (`#seam:page-moves`). */
    pagesMoved: 'file:pagesMoved',
  },
  ops: {
    merge: 'ops:merge',
    split: 'ops:split',
    reorder: 'ops:reorder',
    rotate: 'ops:rotate',
    delete: 'ops:delete',
    extract: 'ops:extract',
    insertBlank: 'ops:insertBlank',
    insertFrom: 'ops:insertFrom',
    bookmarksGet: 'ops:bookmarksGet',
    unseenText: 'ops:unseenText',
    bookmarksSet: 'ops:bookmarksSet',
    scrubMetadata: 'ops:scrubMetadata',
    inspectHidden: 'ops:inspectHidden',
    cancelHidden: 'ops:cancelHidden',
    flatten: 'ops:flatten',
    fillForm: 'ops:fillForm',
    progress: 'ops:progress',
  },
  stamp: {
    bates: 'stamp:bates',
    exhibit: 'stamp:exhibit',
    slipSheet: 'stamp:slipSheet',
    watermark: 'stamp:watermark',
    pageNumbers: 'stamp:pageNumbers',
    signatureList: 'stamp:signatureList',
    signatureAddBytes: 'stamp:signatureAddBytes',
    signatureRemove: 'stamp:signatureRemove',
    signaturePlace: 'stamp:signaturePlace',
    textBox: 'stamp:textBox',
    whiteout: 'stamp:whiteout',
    highlight: 'stamp:highlight',
    progress: 'stamp:progress',
  },
  ocr: {
    detect: 'ocr:detect',
    run: 'ocr:run',
    cancel: 'ocr:cancel',
    bulk: 'ocr:bulk',
    bulkPages: 'ocr:bulkPages',
    bulkCancel: 'ocr:bulkCancel',
    progress: 'ocr:progress',
  },
  redact: {
    apply: 'redact:apply',
    verify: 'redact:verify',
    saveReport: 'redact:saveReport',
    progress: 'redact:progress',
  },
  ai: {
    settings: 'ai:settings',
    setKey: 'ai:setKey',
    clearKey: 'ai:clearKey',
    setModel: 'ai:setModel',
    ask: 'ai:ask',
    chunk: 'ai:chunk',
    toolDecision: 'ai:toolDecision',
    cancel: 'ai:cancel',
  },
  app: {
    print: 'app:print',
    openPath: 'app:openPath',
    showInFolder: 'app:showInFolder',
    openExternal: 'app:openExternal',
    version: 'app:version',
    confirmClose: 'app:confirmClose',
    menu: 'app:menu',
    openFiles: 'app:openFiles',
    exitRequest: 'app:exitRequest',
    exitResponse: 'app:exitResponse',
    closeWindow: 'app:closeWindow',
  },
  raster: {
    request: 'raster:request',
    response: 'raster:response',
  },
  esign: {
    createRequest: 'esign:createRequest',
    emailRequests: 'esign:emailRequests',
    status: 'esign:status',
    exportFillable: 'esign:exportFillable',
    serviceStatus: 'esign:serviceStatus',
    setService: 'esign:setService',
    clearService: 'esign:clearService',
    mailStatus: 'esign:mailStatus',
    setMail: 'esign:setMail',
    clearMail: 'esign:clearMail',
  },
  convert: {
    support: 'convert:support',
    progress: 'convert:progress',
  },
  export: {
    chooseOutput: 'export:chooseOutput',
    plan: 'export:plan',
    run: 'export:run',
    cancel: 'export:cancel',
    progress: 'export:progress',
  },
  edit: {
    inspect: 'edit:inspect',
    blocks: 'edit:blocks',
    replaceText: 'edit:replaceText',
    setCopies: 'edit:setCopies',
  },
  layout: {
    request: 'layout:request',
    response: 'layout:response',
  },
  comments: {
    add: 'comments:add',
    list: 'comments:list',
    update: 'comments:update',
    remove: 'comments:remove',
    exportSummary: 'comments:exportSummary',
  },
  update: {
    getState: 'update:getState',
    check: 'update:check',
    download: 'update:download',
    install: 'update:install',
    state: 'update:state',
  },
  feedback: {
    preview: 'feedback:preview',
    send: 'feedback:send',
    status: 'feedback:status',
  },
  leave: {
    survey: 'leave:survey',
    allow: 'leave:allow',
  },
} as const;

export type InvokeChannel = keyof IpcInvokeContract;
export type InvokeRequest<C extends InvokeChannel> = IpcInvokeContract[C]['request'];
export type InvokeResponse<C extends InvokeChannel> = IpcInvokeContract[C]['response'];

/** Main → renderer pushes. Subscribed through the bridge, never raw ipcRenderer. */
export interface IpcMainToRendererContract {
  'ops:progress': ProgressEvent;
  'stamp:progress': ProgressEvent;
  'ocr:progress': ProgressEvent;
  'redact:progress': ProgressEvent;
  'convert:progress': ProgressEvent;
  'export:progress': ProgressEvent;
  'ai:chunk': AiChunk;
  'app:menu': MenuAction;
  /** Paths the OS handed the app (double-click, drop on icon, command line). */
  'app:openFiles': OpenFilesEvent;
  /** Quit or window close: main asks what unsaved work the renderer holds, or has it save. */
  'app:exitRequest': ExitRequest;
  'raster:request': RasterRequest;
  /** Main asks the renderer (the zone holding pdfjs) for a page's layout. */
  'layout:request': LayoutRequest;
  /** The updater's state, every time it changes (the footer's warning triangle). */
  'update:state': UpdateState;
  'file:pagesMoved': PagesMovedEvent;
}

/** Renderer → main fire-and-forget sends. */
export interface IpcRendererToMainContract {
  'raster:response': RasterResponse;
  'layout:response': LayoutResponse;
  'app:exitResponse': ExitResponse;
  'app:closeWindow': undefined;
}

export type PushChannel = keyof IpcMainToRendererContract;
export type SendChannel = keyof IpcRendererToMainContract;

/** Channels that stream `ProgressEvent`s — what the UI subscribes to for "Page 37/214". */
export type ProgressChannel =
  | 'ops:progress'
  | 'stamp:progress'
  | 'ocr:progress'
  | 'redact:progress'
  | 'convert:progress'
  | 'export:progress';

/** Every channel the preload is allowed to relay. Anything else is rejected. */
export const PUSH_CHANNELS: readonly PushChannel[] = [
  'ops:progress',
  'stamp:progress',
  'ocr:progress',
  'redact:progress',
  'convert:progress',
  'export:progress',
  'ai:chunk',
  'app:menu',
  'app:openFiles',
  'app:exitRequest',
  'raster:request',
  'layout:request',
  'update:state',
  'file:pagesMoved',
];

type ChannelGroup = keyof typeof IPC;
type ChannelLiteral = { [G in ChannelGroup]: (typeof IPC)[G][keyof (typeof IPC)[G]] }[ChannelGroup];
type DeclaredInvokeChannel = Exclude<ChannelLiteral, PushChannel | SendChannel>;

/**
 * Drift guards for `#seam:ipc-contract`: the IPC constant here and
 * IpcInvokeContract in ./ipc-contract.ts must describe exactly the same set of
 * invokable channels. Adding a channel to one without the other is a compile
 * error, not a runtime surprise — which is what keeps the split honest.
 */
type Assert<T extends true> = T;
type IsNever<T> = [T] extends [never] ? true : false;
export type ContractCoversEveryChannel = Assert<
  IsNever<Exclude<DeclaredInvokeChannel, InvokeChannel>>
>;
export type EveryContractEntryHasAChannel = Assert<
  IsNever<Exclude<InvokeChannel, DeclaredInvokeChannel>>
>;

const NON_INVOKE_CHANNELS: readonly string[] = [
  ...PUSH_CHANNELS,
  'raster:response',
  'layout:response',
  'app:exitResponse',
  'app:closeWindow',
];

/** The invokable channels of one group — what a lane's handler module registers. */
export function invokeChannelsOf(group: ChannelGroup): InvokeChannel[] {
  return Object.values(IPC[group]).filter(
    (channel): channel is InvokeChannel => !NON_INVOKE_CHANNELS.includes(channel)
  );
}
