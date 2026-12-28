/**
 * What main remembers about each signature request it created, and the
 * attorney's say-so that lets one leave the computer.
 *
 * The page asks; main decides. A request names its signers and its covering
 * note, so a page taken over by a hostile PDF could otherwise upload the open
 * document and email anyone from the firm's mailbox. Two rules stop that:
 *
 *   - nothing is uploaded or emailed until the attorney answers a NATIVE
 *     prompt, raised here, that lists exactly who will be emailed;
 *   - the request emails are built from the receipt kept here – recipients,
 *     links and wording – so the page names only which request, never to whom
 *     or what. Every link must be https on the signing service's own address.
 */

import { carriedPromptDetail } from '@shared/carried';
import type { CarriedItem } from '@shared/carried';
import type {
  EsignEmailRequest,
  EsignReceipt,
  EsignRequestOptions,
  EsignSigner,
} from '@shared/types';
import type { YesNoPrompt } from './native-dialogs';
import { RateLimit } from './rate-limit';

/** A minute's worth of real use is one or two requests; this stops a flood, not an attorney. */
export const REQUESTS_PER_MINUTE = 5;
export const EMAIL_RUNS_PER_MINUTE = 3;
const MINUTE_MS = 60_000;
const NAMES_SHOWN = 12;

export const NOT_SENT_MESSAGE = 'You chose not to send it. Nothing left this computer.';
export const TOO_FAST_MESSAGE =
  'Too many signature requests in a minute. Wait a moment, then try again.';

interface HeldRequest {
  receipt: EsignReceipt;
  message: string;
  requesterName: string;
  /** True while the prompt answered at creation still covers one email run. */
  emailApproved: boolean;
}

export interface EsignRequestDeps {
  confirm(prompt: YesNoPrompt): Promise<boolean>;
  now?: () => number;
}

/** One line of a prompt: a name or address can never add lines of its own. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function recipientLines(signers: readonly Pick<EsignSigner, 'name' | 'email'>[]): string {
  const lines = signers
    .slice(0, NAMES_SHOWN)
    .map((signer) => `    ${oneLine(signer.name)} <${oneLine(signer.email)}>`);
  const more = signers.length - NAMES_SHOWN;
  if (more > 0) lines.push(`    and ${more} more`);
  return lines.join('\n');
}

function hostOf(baseUrl: string): string {
  return new URL(baseUrl).host;
}

function courierLine(options: EsignRequestOptions, host: string, mailbox: string | null): string {
  if (options.delivery === 'links') return 'Nobody is emailed. You get a signing link for:';
  if (options.delivery === 'service') return `${host} emails a signing link to:`;
  return `A signing link is emailed from ${mailbox ?? 'your mailbox'} to:`;
}

function onService(link: string, host: string): boolean {
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && url.host === host;
  } catch {
    return false;
  }
}

/** Every link the service hands back must be https on the service's own address. */
function assertLinksOnService(receipt: EsignReceipt, serviceUrl: string): void {
  const host = hostOf(serviceUrl);
  if (receipt.signers.every((signer) => onService(signer.url, host))) return;
  throw new Error(
    `The signing service answered with a link that is not on ${host}. ` +
      'The request was not kept and nothing was emailed.'
  );
}

export class EsignRequests {
  private readonly held = new Map<string, HeldRequest>();
  private readonly createLimit: RateLimit;
  private readonly emailLimit: RateLimit;

  constructor(private readonly deps: EsignRequestDeps) {
    this.createLimit = new RateLimit(REQUESTS_PER_MINUTE, MINUTE_MS, deps.now);
    this.emailLimit = new RateLimit(EMAIL_RUNS_PER_MINUTE, MINUTE_MS, deps.now);
  }

  /** Asks the attorney before anything is uploaded. Throws when they say no. */
  async approveCreate(
    options: EsignRequestOptions,
    serviceUrl: string,
    mailbox: string | null,
    carried: { items: readonly CarriedItem[]; unsaved: boolean } = { items: [], unsaved: false }
  ): Promise<void> {
    if (!this.createLimit.take()) throw new Error(TOO_FAST_MESSAGE);
    const host = hostOf(serviceUrl);
    const approved = await this.deps.confirm({
      title: 'Send for signature',
      message: `Send “${oneLine(options.title)}” for signature?`,
      detail:
        `The document is uploaded to ${host}.\n\n` +
        `${courierLine(options, host, mailbox)}\n${recipientLines(options.signers)}` +
        // Main's own survey of the bytes about to go: the page cannot leave it out.
        carriedPromptDetail(carried.items, carried.unsaved),
      yes: 'Send',
      no: 'Do not send',
    });
    if (!approved) throw new Error(NOT_SENT_MESSAGE);
  }

  /** Keeps what the request emails will be built from. Refuses a link off the service. */
  hold(options: EsignRequestOptions, receipt: EsignReceipt, serviceUrl: string): EsignReceipt {
    assertLinksOnService(receipt, serviceUrl);
    this.held.set(receipt.envelopeId, {
      receipt,
      message: options.message,
      requesterName: options.requesterName,
      emailApproved: options.delivery === 'outreach',
    });
    return receipt;
  }

  /**
   * The emails for one request, built only from what main holds. The prompt
   * answered at creation covers the first run for a request that asked for
   * email from the attorney's mailbox; anything else (a second run, a request
   * made for links only) asks again.
   */
  async emailRequestFor(envelopeId: string, mailbox: string): Promise<EsignEmailRequest> {
    const request = this.held.get(envelopeId);
    if (request === undefined) {
      throw new Error(
        'That signature request was not made in this session, so it was not emailed.'
      );
    }
    if (!this.emailLimit.take()) throw new Error(TOO_FAST_MESSAGE);
    if (!request.emailApproved && !(await this.confirmEmail(request, mailbox))) {
      throw new Error(NOT_SENT_MESSAGE);
    }
    request.emailApproved = false;
    return {
      title: request.receipt.title,
      message: request.message,
      requesterName: request.requesterName,
      recipients: request.receipt.signers,
    };
  }

  private confirmEmail(request: HeldRequest, mailbox: string): Promise<boolean> {
    return this.deps.confirm({
      title: 'Email the signing links',
      message: `Email the signing links for “${oneLine(request.receipt.title)}”?`,
      detail: `Sent from ${mailbox} to:\n${recipientLines(request.receipt.signers)}`,
      yes: 'Send',
      no: 'Do not send',
    });
  }
}

/** The prompt before the signing service or the mail relay is pointed somewhere new. */
export function connectPrompt(kind: 'service' | 'mail', address: string): YesNoPrompt {
  const what =
    kind === 'service'
      ? 'Documents you send for signature, and your signers’ names and email addresses, go to this server.'
      : 'Signing links and your signers’ email addresses go through this server.';
  return {
    title: 'Connect e-signatures',
    message: `Connect to ${oneLine(address)}?`,
    detail: `${what}\n\nContinue only if you typed this address yourself and you trust it.`,
    yes: 'Connect',
    no: 'Do not connect',
  };
}
