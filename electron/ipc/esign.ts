// #seam:ipc-contract
/**
 * LANE G (E-Sign) — every esign:* channel. Credentials live in EsignSettings
 * (safeStorage, main process only); the renderer's whole view of them is
 * `configured` plus the non-secret half. Bytes go OUT to the signing service
 * only here, and every failure crosses IPC as one plain-English sentence.
 */

import { app, dialog, safeStorage } from 'electron';
import type { SaveDialogOptions } from 'electron';
import { IPC } from '@shared/ipc';
import type {
  DocumentSession,
  EsignEmailResult,
  EsignReceipt,
  EsignRequestOptions,
  FillableFormDetail,
  FillableFormOptions,
  SaveResult,
} from '@shared/types';
import { buildFillableForm } from '@core/esign';
import { writeFileAtomic } from '../services/atomic-write';
import { sendRequestEmails } from '../services/esign-mailer';
import { EsignRequests, connectPrompt } from '../services/esign-requests';
import { EsignServiceClient } from '../services/esign-service';
import type { EsignEnvelopePayload } from '../services/esign-service';
import { EsignSettings } from '../services/esign-settings';
import { leaveGate } from '../services/leave-gate';
import type { EsignMailCredentials } from '../services/esign-settings';
import { askYesNo, confirmedSaveTarget } from '../services/native-dialogs';
import { safeSuggestedName } from '../services/safe-file-names';
import type { YesNoPrompt } from '../services/native-dialogs';
import { pathGrants } from '../services/path-grants';
import { assertPlacementsValid } from './esign-validate';
import type { IpcContext } from './context';
import { handle } from './guard';

const NEEDS_SERVICE =
  'Connect your Legion Sign account under Settings in Request e-signatures first.';
const NEEDS_MAIL =
  'Connect your mail relay and the mailbox to send from under Settings in Request e-signatures first.';

export function registerEsignHandlers(context: IpcContext): void {
  const settings = new EsignSettings({ directory: app.getPath('userData'), safeStorage });
  const confirm = (prompt: YesNoPrompt): Promise<boolean> => askYesNo(context.getWindow(), prompt);
  registerRequestHandlers(context, settings, new EsignRequests({ confirm }));
  registerSettingsHandlers(settings, confirm);
}

/**
 * Electron flattens a thrown Error to its message across IPC. Every message
 * built in this lane is already written for an attorney; anything else (a
 * pdf-lib internal, a non-Error throw) is replaced rather than leaked.
 */
function plainError(error: unknown): Error {
  if (error instanceof Error && error.message.length > 0) return new Error(error.message);
  return new Error('Something went wrong with the e-sign request. Try again.');
}

/** Wraps a handler so every failure leaves as ONE plain-English sentence. */
function guarded<A extends unknown[], R>(
  handler: (...args: A) => R | Promise<R>
): (event: unknown, ...args: A) => Promise<R> {
  return async (_event, ...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      throw plainError(error);
    }
  };
}

function requireSession(context: IpcContext, docId: string): DocumentSession {
  if (!context.store.has(docId)) {
    throw new Error('That document is no longer open.');
  }
  return context.store.session(docId);
}

function serviceClient(settings: EsignSettings): EsignServiceClient {
  const credentials = settings.serviceCredentials();
  if (credentials === null) throw new Error(NEEDS_SERVICE);
  return new EsignServiceClient(credentials);
}

/**
 * Validate → the "before it leaves" gate → ask the attorney (native prompt
 * naming the server, every recipient and what the file still carries) → upload. The receipt is kept main-side: it is what the request
 * emails are later built from.
 */
async function handleCreateRequest(
  context: IpcContext,
  settings: EsignSettings,
  requests: EsignRequests,
  docId: string,
  options: EsignRequestOptions
): Promise<EsignReceipt> {
  const session = requireSession(context, docId);
  assertPlacementsValid(options.signers, options.fields, session.pageCount);
  const client = serviceClient(settings);
  const serviceUrl = settings.serviceStatus().baseUrl;
  const mailbox = options.delivery === 'outreach' ? mailCredentials(settings).from : null;
  // Read once: what is surveyed, what the prompt describes and what is uploaded
  // are the same bytes, whatever the page does to the document meanwhile.
  const bytes = context.store.bytes(docId);
  const carried = await leaveGate.answered(docId, 'esign', bytes);
  await requests.approveCreate(options, serviceUrl, mailbox, {
    items: carried,
    unsaved: session.dirty,
  });
  const payload: EsignEnvelopePayload = {
    title: options.title,
    message: options.message,
    requester: { name: options.requesterName, email: options.requesterEmail },
    signers: options.signers,
    fields: options.fields,
    pdfBase64: Buffer.from(bytes).toString('base64'),
    // The service emails the links itself only on 'service' delivery; for
    // 'gmail' and 'links' the receipt comes back with the links unsent.
    sendEmails: options.delivery === 'service',
  };
  return requests.hold(options, await client.createEnvelope(payload), serviceUrl);
}

function mailCredentials(settings: EsignSettings): EsignMailCredentials {
  const credentials = settings.mailCredentials();
  if (credentials === null) throw new Error(NEEDS_MAIL);
  return credentials;
}

/** The page names the request; who is emailed, and what, comes from main's own record. */
async function handleEmailRequests(
  settings: EsignSettings,
  requests: EsignRequests,
  envelopeId: string
): Promise<EsignEmailResult> {
  const credentials = mailCredentials(settings);
  return sendRequestEmails(
    await requests.emailRequestFor(envelopeId, credentials.from),
    credentials
  );
}

/** The same Save As the file lane raises, aimed at the fillable copy. */
async function askFillablePath(context: IpcContext, fileName: string): Promise<string | null> {
  const window = context.getWindow();
  const options: SaveDialogOptions = {
    title: 'Export a fillable copy',
    // The document's own name can be a hostile file's: only a bare, cleaned name reaches the dialog.
    defaultPath: safeSuggestedName(`${fileName.replace(/\.pdf$/i, '')} (fillable).pdf`, 'pdf'),
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
  };
  const result = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || result.filePath === undefined) return null;
  return confirmedSaveTarget(result.filePath, ['pdf']);
}

/**
 * Validate → ask where → build → atomic write, in that order: a bad placement
 * is refused before the dialog ever opens, and a cancel costs nothing. The
 * document itself is untouched — the fillable copy is a new file on disk.
 */
async function handleExportFillable(
  context: IpcContext,
  docId: string,
  options: FillableFormOptions
): Promise<(SaveResult & { detail: FillableFormDetail }) | null> {
  const session = requireSession(context, docId);
  assertPlacementsValid(options.signers, options.fields, session.pageCount);
  const filePath = await askFillablePath(context, session.fileName);
  if (filePath === null) return null;
  const result = await buildFillableForm(context.store.bytes(docId), options);
  const byteLength = await writeFileAtomic(filePath, result.bytes);
  pathGrants.noteWritten(filePath);
  return { filePath, byteLength, savedAt: new Date().toISOString(), detail: result.detail };
}

function registerRequestHandlers(
  context: IpcContext,
  settings: EsignSettings,
  requests: EsignRequests
): void {
  handle(
    IPC.esign.createRequest,
    guarded((docId: string, options: EsignRequestOptions) =>
      handleCreateRequest(context, settings, requests, docId, options)
    )
  );

  handle(
    IPC.esign.emailRequests,
    guarded((envelopeId: string) => handleEmailRequests(settings, requests, envelopeId))
  );

  handle(
    IPC.esign.status,
    guarded((envelopeId: string) => serviceClient(settings).status(envelopeId))
  );

  handle(
    IPC.esign.exportFillable,
    guarded((docId: string, options: FillableFormOptions) =>
      handleExportFillable(context, docId, options)
    )
  );
}

type Confirm = (prompt: YesNoPrompt) => Promise<boolean>;

const NOT_CONNECTED = 'You chose not to connect. The e-sign settings were left as they were.';

/**
 * Pointing the service or the mail relay somewhere new sends documents and
 * signer addresses there from then on, so the attorney confirms the address in
 * a native prompt. The address is checked first: a bad one never reaches it.
 */
function registerSettingsHandlers(settings: EsignSettings, confirm: Confirm): void {
  handle(
    IPC.esign.serviceStatus,
    guarded(() => settings.serviceStatus())
  );

  handle(
    IPC.esign.setService,
    guarded(async (baseUrl: string, apiKey: string) => {
      const address = settings.checkedServiceUrl(baseUrl);
      if (!(await confirm(connectPrompt('service', address)))) throw new Error(NOT_CONNECTED);
      settings.setService(baseUrl, apiKey);
      return settings.serviceStatus();
    })
  );

  handle(
    IPC.esign.clearService,
    guarded(() => {
      settings.clearService();
      return settings.serviceStatus();
    })
  );

  handle(
    IPC.esign.mailStatus,
    guarded(() => settings.mailStatus())
  );

  handle(
    IPC.esign.setMail,
    guarded(async (baseUrl: string, token: string, from: string) => {
      const address = settings.checkedMailUrl(baseUrl);
      if (!(await confirm(connectPrompt('mail', address)))) throw new Error(NOT_CONNECTED);
      settings.setMail(baseUrl, token, from);
      return settings.mailStatus();
    })
  );

  handle(
    IPC.esign.clearMail,
    guarded(() => {
      settings.clearMail();
      return settings.mailStatus();
    })
  );
}
