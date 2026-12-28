// #seam:ipc-contract
/**
 * The rows behind `./ipc-policy.ts`, one per channel. Written as data so the
 * guard, the preload and the audit document all read the same sentence.
 */

import type { ChannelPolicy, GuardedChannel } from './ipc-policy';
import { SECRET, changesDoc, readsDoc, row, savesWhereAsked, source } from './ipc-policy-rows';

const FILE: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'file:openDialog': row({
    reads: 'file names in the open dialog',
    pathsFrom: 'main – open dialog; each result becomes a source grant',
  }),
  'file:open': row({
    reads:
      'the granted file; for a web page, its companion folder (`<name>_files`) and the files beside it named in `1.includeLocalFiles`',
    writes: 'the recent list',
    paths: [source('0')],
    pathsFrom:
      'main – dialog, command line, drop, recent list (`1.includeLocalFiles` holds plain file names with no folder, drive or `..`, never paths)',
    checks:
      'token redeemed for source use; reads refused for any path without a grant; an included name loads only a file main itself finds directly beside the page with links followed (`services/convert/page-folder.ts`)',
    verdict:
      'residual: a hard link beside the page or in its companion folder cannot be told from an ordinary file (`convert-to-pdf.md`, Hard links)',
  }),
  'file:read': readsDoc(),
  'file:readPart': readsDoc({
    checks: 'the version must be one the open document still holds; at most 8 MB an answer',
  }),
  'file:save': readsDoc({
    writes: 'the file the document was opened from or last saved to',
    pathsFrom: 'main – the document’s own path',
    checks: '.pdf only; atomic write',
  }),
  'file:saveAs': savesWhereAsked('the document', 'pdf'),
  'file:claimDrops': row({
    reads: 'each claimed file, to compare its SHA-256',
    pathsFrom: 'renderer names the path AND proves it holds the content',
    checks:
      'hash must match the file; .pdf only; an ordinary file the app can open, read through ' +
      'one handle; no device path, stream or device name; the grant is for that content and ' +
      'is checked again on the bytes read at open; a network path asks the attorney first ' +
      '(3 questions a minute); 120 wrong claims a minute for the whole run',
    verdict:
      'residual: confirms whether a local .pdf has content the renderer already knows; ' +
      'a .pdf it knows byte for byte becomes a Save target',
  }),
  'file:chooseFolder': row({
    pathsFrom: 'main – folder dialog; the result becomes an output grant',
  }),
  'file:recent': row({
    reads: 'the recent list',
    pathsFrom: 'main – its own list; each entry becomes a source grant',
  }),
  'file:recentClear': row({ writes: 'the recent list (emptied)' }),
  'file:recentForget': row({
    writes: 'the recent list (one entry removed)',
    paths: [source('0')],
    pathsFrom: 'main – recent list',
    checks: 'the path is only compared with the list, never opened',
  }),
  'file:close': readsDoc({ writes: 'drops the document from memory' }),
  'file:undo': changesDoc(),
  'file:redo': changesDoc(),
  'file:undoState': readsDoc(),
  'file:signatures': readsDoc(),
  'file:underway': readsDoc({ reads: 'whether a change is under way' }),
  'file:settled': readsDoc({ reads: 'nothing; answers once no change is under way' }),
};

const OPS: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'ops:merge': row({
    reads: 'open documents by id, and each granted file',
    writes: 'a new document in memory',
    paths: [source('0.sources[].filePath')],
    pathsFrom: 'main – dialog, command line, drop',
    checks: 'every source token redeemed for source use',
  }),
  'ops:split': changesDoc({ writes: 'new documents in memory' }),
  'ops:reorder': changesDoc(),
  'ops:rotate': changesDoc(),
  'ops:delete': changesDoc(),
  'ops:extract': changesDoc({ writes: 'a new document in memory' }),
  'ops:insertBlank': changesDoc(),
  'ops:insertFrom': changesDoc({
    reads: 'the open document and the granted file',
    paths: [source('1.sourceFilePath')],
    pathsFrom: 'main – dialog',
    checks: 'token redeemed for source use; PDF only',
  }),
  'ops:bookmarksGet': readsDoc(),
  'ops:unseenText': readsDoc(),
  'ops:bookmarksSet': changesDoc(),
  'ops:scrubMetadata': changesDoc(),
  'ops:inspectHidden': readsDoc(),
  'ops:cancelHidden': row({}),
  'ops:flatten': changesDoc(),
  'ops:fillForm': changesDoc(),
};

const STAMP: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'stamp:bates': changesDoc(),
  'stamp:exhibit': changesDoc(),
  'stamp:slipSheet': changesDoc(),
  'stamp:watermark': changesDoc(),
  'stamp:pageNumbers': changesDoc(),
  'stamp:signatureList': row({
    reads: 'the signature library in userData',
    pathsFrom: 'main – a fixed folder; file names are ids main minted',
  }),
  'stamp:signatureAddBytes': row({
    writes: 'one PNG and the index in the signature library',
    pathsFrom: 'main – a fixed folder; the name is a new id',
    checks: 'bytes must be a PNG of sane size',
  }),
  'stamp:signatureRemove': row({
    writes: 'removes one PNG from the signature library',
    pathsFrom: 'main – a fixed folder; the id must be in the index',
    checks: 'the file removed is rebuilt from the id, never read from the index',
  }),
  'stamp:signaturePlace': changesDoc({ reads: 'the open document and a library signature' }),
  'stamp:textBox': changesDoc(),
  'stamp:whiteout': changesDoc(),
  'stamp:highlight': changesDoc(),
};

const PIPELINE: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'ocr:detect': readsDoc(),
  'ocr:run': changesDoc({
    writes: 'the open document in memory; page pictures in a temp folder, removed after',
    checks: 'language must be installed; Tesseract arguments are numbers and fixed words',
  }),
  'ocr:cancel': row({}),
  'ocr:bulk': row({
    reads: 'each granted PDF',
    writes: 'one searchable .pdf per input, beside it or in the granted folder',
    paths: [source('0[]'), { at: '1.outputDir', use: 'output' }],
    pathsFrom: 'main – open dialog and folder dialog',
    checks: 'tokens redeemed; output names built by main; .pdf only',
    verdict: 'residual: with Overwrite on, replaces an earlier searchable copy of the same name',
  }),
  'ocr:bulkPages': row({
    reads: 'each granted PDF, to count its pages',
    paths: [source('0[]')],
    pathsFrom: 'main – open dialog',
    checks: 'tokens redeemed for source use; only a page count is returned',
  }),
  'ocr:bulkCancel': row({}),
  'redact:apply': changesDoc({ writes: 'a new, redacted document in memory' }),
  'redact:verify': readsDoc(),
  'redact:saveReport': savesWhereAsked('the redaction report', 'pdf'),
  'ai:settings': row({ reads: 'which providers have a stored API key, and the chosen model' }),
  'ai:setKey': row({ writes: "one provider's API key", checks: SECRET }),
  'ai:clearKey': row({ writes: "removes one provider's API key" }),
  'ai:setModel': row({ writes: 'the chosen model', checks: 'a model on the built-in list' }),
  'ai:ask': readsDoc({
    reads: 'the open document and the text the renderer sends',
    network: 'the chosen model’s provider only: api.anthropic.com or api.openai.com',
    checks: 'stop reason checked; tools run only after the attorney confirms each one',
  }),
  'ai:toolDecision': row({ checks: 'matched to a pending request id' }),
  'ai:cancel': row({ checks: 'ends the request in flight; pending cards never run' }),
};

const ESIGN: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'esign:createRequest': readsDoc({
    network: 'the signing service the attorney connected (https)',
    checks:
      'signers and fields validated; refused until the attorney has answered what the file ' +
      'still carries; the native prompt lists it; the receipt is kept in main',
  }),
  'esign:emailRequests': row({
    reads: 'the receipt main kept for that request',
    network: 'the mail relay the attorney connected (https)',
    checks:
      'recipients, links and wording come from main’s receipt; links must be https on the ' +
      'service host; the attorney confirms the recipients in a native prompt; 3 sends a minute',
  }),
  'esign:status': row({ network: 'the signing service (https)' }),
  'esign:exportFillable': savesWhereAsked('a fillable copy', 'pdf'),
  'esign:serviceStatus': row({ reads: 'the service address (never the key)' }),
  'esign:setService': row({
    writes: 'the service address and key',
    checks: `https only; the attorney confirms the address in a native prompt; ${SECRET}`,
  }),
  'esign:clearService': row({ writes: 'removes the service settings' }),
  'esign:mailStatus': row({ reads: 'the relay address and mailbox (never the token)' }),
  'esign:setMail': row({
    writes: 'the relay address, token and mailbox',
    checks: `https only; the attorney confirms the address in a native prompt; ${SECRET}`,
  }),
  'esign:clearMail': row({ writes: 'removes the mail settings' }),
};

const APP: Partial<Record<GuardedChannel, ChannelPolicy>> = {
  'app:print': row({
    reads: 'the window as shown',
    writes: 'the system print dialog',
    checks: 'refused until the attorney has answered whether the comments should print',
  }),
  'app:openPath': row({
    writes: 'asks the operating system to open a file or show a folder',
    paths: [{ at: '0', use: 'open' }],
    pathsFrom: 'main – files it saved after a dialog, folders picked in a dialog, its own notices',
    checks:
      'the ledger is asked again; safe file types only (.pdf .docx .txt .png .jpg .tif); an ' +
      'ordinary file that is still there, never a link; folders are shown, not opened',
  }),
  'app:showInFolder': row({
    writes: 'asks the file manager to show a file or folder',
    paths: [{ at: '0', use: 'open' }],
    pathsFrom: 'main – files it saved after a dialog, folders picked in a dialog',
    checks:
      'the ledger is asked again; the item must still be there; no device path, stream or ' +
      'device name; selected in its folder, never opened',
  }),
  'app:openExternal': row({
    network: 'the default browser or mail program opens the link',
    checks: 'parsed URL; https only; no user name in the address',
    verdict: 'residual: can open any web address in the browser, as a link in a PDF can',
  }),
  'app:version': row({ reads: 'version numbers; the path of the notices file' }),
  'app:confirmClose': row({ checks: 'the file name is shown as text in a native prompt' }),
  'convert:support': row({ reads: 'whether Word and the other converters are installed' }),
  'export:chooseOutput': row({
    pathsFrom: 'main – save or folder dialog; the result becomes an output grant',
    checks: 'the dialog opens on a bare, cleaned name; extension forced to the format’s own',
  }),
  'export:plan': readsDoc(),
  'export:run': readsDoc({
    writes: 'the exported file, or page files inside the granted folder',
    paths: [{ at: '1.outputPath', use: 'output' }],
    pathsFrom: 'main – save or folder dialog',
    checks: 'token redeemed (a file grant works once); extension must match the format',
  }),
  'export:cancel': row({}),
  'edit:inspect': readsDoc(),
  'edit:blocks': readsDoc(),
  'edit:replaceText': changesDoc(),
  'edit:setCopies': changesDoc(),
  'comments:list': readsDoc(),
  'comments:add': changesDoc(),
  'comments:update': changesDoc(),
  'comments:remove': changesDoc(),
  'comments:exportSummary': savesWhereAsked('the comments summary', 'docx or .pdf'),
  'update:getState': row({}),
  'update:check': row({ network: 'the release feed (fixed in an installed build)' }),
  'update:download': row({
    writes: 'the installer, in the updater’s own cache',
    network: 'the release feed',
    checks: 'publisher signature verified by the updater',
  }),
  'update:install': row({
    writes: 'runs the verified installer',
    checks: 'refused with unsaved work',
  }),
  'feedback:preview': row({}),
  'feedback:send': row({
    writes: 'the feedback outbox in userData',
    network: 'the feedback address (fixed in an installed build)',
    checks: 'the preview shows exactly what is sent',
  }),
  'feedback:status': row({ reads: 'the feedback outbox' }),
  'raster:response': row({ checks: 'matched to a pending request id main issued' }),
  'layout:response': row({ checks: 'matched to a pending request id main issued' }),
  'app:exitResponse': row({ checks: 'matched to the pending exit question' }),
  'app:closeWindow': row({ checks: 'raises the same unsaved-work question as the X' }),
  'leave:survey': readsDoc({ checks: 'only counts, pages, and the author and title come back' }),
  'leave:allow': readsDoc({
    writes: 'the attorney’s answer for those bytes, in memory until the app closes',
    checks: 'refused unless those bytes were surveyed first',
    verdict:
      'residual: a taken-over page can answer for the attorney, so the native Send prompt ' +
      'lists what the file carries whatever was answered here',
  }),
};

/** Typed as total: a channel with no row is a compile error where this is consumed. */
export const IPC_POLICY_ROWS = {
  ...FILE,
  ...OPS,
  ...STAMP,
  ...PIPELINE,
  ...ESIGN,
  ...APP,
} as Record<GuardedChannel, ChannelPolicy>;
