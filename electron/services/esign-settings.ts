/**
 * The E-Sign secrets' only home: the Legion Sign connection ({baseUrl,
 * apiKey}) and the optional mail relay that sends request emails from the
 * attorney's own mailbox ({baseUrl, token, from}), each in its own
 * safeStorage-encrypted file under the directory given at construction
 * (app.getPath('userData') in production). Stored values always win over the
 * defaults below, so an install that already has settings keeps them.
 *
 * Engineering rule 4, same as ./keystore: neither secret ever reaches a log,
 * an error message, a status object, or the renderer. The renderer's whole
 * view is `configured` plus the non-secret halves (base URLs / from address).
 * Electron's safeStorage is injected so this class unit-tests in plain Node.
 */

import { platformWords } from '@shared/platform';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EsignMailStatus, EsignServiceStatus } from '@shared/types';
import { devOverride } from './dev-overrides';
import { DEV_FLAG_ENV } from './keystore';
import type { SafeStorageLike } from './keystore';

/**
 * Legion Sign, the hosted signing service; what the panel shows before any
 * setup. Nothing goes to it without an account's API key, which the attorney
 * enters and confirms in a native prompt naming this address.
 */
export const DEFAULT_SERVICE_URL = 'https://sign.legionarmory.net';

/*
 * The mail relay and its from-mailbox have NO defaults: a public install must
 * never send as, or through, someone else's mailbox. The panel asks for both,
 * and sending through the relay is refused until they are stored.
 */

const SERVICE_FILE = 'esign-service.dat';
const MAIL_FILE = 'esign-mail.dat';

/** Marks a file written in degraded dev mode — same convention as ./keystore. */
const PLAINTEXT_MARKER = 'LIBRARIUS-DEV-PLAINTEXT-V1\n';

/** Guards against a stray keystroke being stored as a credential. */
const MIN_SECRET_LENGTH = 8;

export type EsignSettingsErrorCode =
  | 'INVALID_URL'
  | 'INVALID_OUTREACH_URL'
  | 'INVALID_KEY'
  | 'INVALID_EMAIL'
  | 'INVALID_TOKEN'
  | 'ENCRYPTION_UNAVAILABLE'
  | 'UNREADABLE';

/** Plain English for the attorney. None of these ever quote a secret. */
const MESSAGES: Record<EsignSettingsErrorCode, string> = {
  INVALID_URL:
    'The service address must be a full https:// URL, for example https://sign.legionarmory.net.',
  INVALID_OUTREACH_URL: 'The mail relay address must be a full https:// URL.',
  INVALID_KEY: 'That does not look like a service API key. Paste the whole key, with no spaces.',
  INVALID_EMAIL:
    'That does not look like an email address. Enter the full address the requests should come from.',
  INVALID_TOKEN:
    'That does not look like a mail relay token. Paste the whole token, with no spaces.',
  ENCRYPTION_UNAVAILABLE:
    'This computer has no secure place to keep these settings, so they were not stored. ' +
    platformWords().unlockAdvice,
  UNREADABLE:
    'The saved e-sign settings could not be unlocked on this computer. ' +
    'Enter them again under Settings in Request e-signatures.',
};

export class EsignSettingsError extends Error {
  constructor(readonly code: EsignSettingsErrorCode) {
    super(MESSAGES[code]);
    this.name = 'EsignSettingsError';
  }
}

export interface EsignServiceCredentials {
  baseUrl: string;
  apiKey: string;
}

export interface EsignMailCredentials {
  /** The mail relay's base URL (https). */
  baseUrl: string;
  /** The bearer token the relay's /service endpoints require. */
  token: string;
  /** The mailbox connected to the relay that requests are sent as. */
  from: string;
}

export interface EsignSettingsOptions {
  /** Directory the two .dat files live in (userData in production). */
  directory: string;
  safeStorage: SafeStorageLike;
  /** Injected for tests; defaults to the developer flag, which an installed build never has. */
  devFlag?: () => string | undefined;
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * https, always. The one exception is a developer's own machine: http to
 * localhost while the dev flag is set, for a service run from source.
 */
function normalizeUrl(
  baseUrl: string,
  code: 'INVALID_URL' | 'INVALID_OUTREACH_URL',
  devMode: boolean
): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new EsignSettingsError(code);
  }
  const localDev = devMode && parsed.protocol === 'http:' && LOCAL_HOSTS.includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !localDev) throw new EsignSettingsError(code);
  // A user name in the address exists to make one host look like another.
  if (parsed.username !== '' || parsed.password !== '') throw new EsignSettingsError(code);
  return trimmed;
}

function normalizeSecret(value: string, code: 'INVALID_KEY' | 'INVALID_TOKEN'): string {
  const trimmed = value.trim();
  if (trimmed.length < MIN_SECRET_LENGTH) throw new EsignSettingsError(code);
  if (/\s/.test(trimmed)) throw new EsignSettingsError(code);
  return trimmed;
}

function normalizeAddress(address: string): string {
  const trimmed = address.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) throw new EsignSettingsError('INVALID_EMAIL');
  return trimmed;
}

export class EsignSettings {
  private readonly servicePath: string;
  private readonly mailPath: string;
  private readonly safeStorage: SafeStorageLike;
  private readonly devFlag: () => string | undefined;

  constructor(options: EsignSettingsOptions) {
    this.servicePath = join(options.directory, SERVICE_FILE);
    this.mailPath = join(options.directory, MAIL_FILE);
    this.safeStorage = options.safeStorage;
    this.devFlag = options.devFlag ?? (() => devOverride(DEV_FLAG_ENV));
  }

  /* ── the signing-service connection ─────────────────────────────────── */

  serviceStatus(): EsignServiceStatus {
    const stored = this.readQuietly<EsignServiceCredentials>(this.servicePath);
    if (stored === null) return { configured: false, baseUrl: DEFAULT_SERVICE_URL };
    return { configured: true, baseUrl: stored.baseUrl };
  }

  setService(baseUrl: string, apiKey: string): void {
    this.write(this.servicePath, {
      baseUrl: this.checkedServiceUrl(baseUrl),
      apiKey: normalizeSecret(apiKey, 'INVALID_KEY'),
    });
  }

  /** The address as it would be stored, or a plain refusal. Stores nothing. */
  checkedServiceUrl(baseUrl: string): string {
    return normalizeUrl(baseUrl, 'INVALID_URL', this.devModeAllowed());
  }

  checkedMailUrl(baseUrl: string): string {
    return normalizeUrl(baseUrl, 'INVALID_OUTREACH_URL', this.devModeAllowed());
  }

  clearService(): void {
    rmSync(this.servicePath, { force: true });
  }

  /** MAIN PROCESS ONLY. Null when nothing is stored; loud when unreadable. */
  serviceCredentials(): EsignServiceCredentials | null {
    const stored = this.read<EsignServiceCredentials>(this.servicePath);
    // Re-checked on every use: a file from an older version may hold an address
    // today's rule refuses, and nothing is ever sent to one.
    if (stored !== null) this.checkedServiceUrl(stored.baseUrl);
    return stored;
  }

  /* ── the mail relay that sends request emails ───────────────────────── */

  mailStatus(): EsignMailStatus {
    const stored = this.usableMail();
    if (stored === null) return { configured: false, baseUrl: '', from: '' };
    return { configured: true, baseUrl: stored.baseUrl, from: stored.from };
  }

  setMail(baseUrl: string, token: string, from: string): void {
    this.write(this.mailPath, {
      baseUrl: this.checkedMailUrl(baseUrl),
      token: normalizeSecret(token, 'INVALID_TOKEN'),
      from: normalizeAddress(from),
    });
  }

  clearMail(): void {
    rmSync(this.mailPath, { force: true });
  }

  /** MAIN PROCESS ONLY. Null when nothing is stored; loud when unreadable. */
  mailCredentials(): EsignMailCredentials | null {
    const stored = this.read<EsignMailCredentials>(this.mailPath);
    // An http address saved by an older version is refused here, loudly, rather than used.
    if (stored !== null) this.checkedMailUrl(stored.baseUrl);
    return stored;
  }

  /** Stored mail settings that today's rules still accept; null reads as "not connected". */
  private usableMail(): EsignMailCredentials | null {
    try {
      return this.mailCredentials();
    } catch {
      return null;
    }
  }

  /* ── storage plumbing (mirrors ./keystore) ──────────────────────────── */

  private write(filePath: string, value: object): void {
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, this.encode(JSON.stringify(value)), { mode: 0o600 });
    chmodSync(filePath, 0o600);
  }

  private read<T>(filePath: string): T | null {
    if (!existsSync(filePath)) return null;
    const decoded = this.decode(readFileSync(filePath));
    try {
      return JSON.parse(decoded) as T;
    } catch {
      // The message is fixed and the parse error is discarded: a corrupt file
      // could hold secret fragments, and neither may reach a log or the UI.
      throw new EsignSettingsError('UNREADABLE');
    }
  }

  /**
   * The status view: a file that cannot be unlocked reports "not configured"
   * so the panel simply asks for the settings again (re-entering overwrites
   * it). The loud UNREADABLE error still fires the moment a request actually
   * needs the credentials, so nothing fails silently at send time.
   */
  private readQuietly<T>(filePath: string): T | null {
    try {
      return this.read<T>(filePath);
    } catch {
      return null;
    }
  }

  private encode(plain: string): Buffer {
    if (this.safeStorage.isEncryptionAvailable()) {
      return this.safeStorage.encryptString(plain);
    }
    if (!this.devModeAllowed()) throw new EsignSettingsError('ENCRYPTION_UNAVAILABLE');
    return Buffer.concat([Buffer.from(PLAINTEXT_MARKER, 'utf8'), Buffer.from(plain, 'utf8')]);
  }

  /** A dev-mode plaintext file is refused outside dev mode, never honoured. */
  private decode(stored: Buffer): string {
    const marker = Buffer.from(PLAINTEXT_MARKER, 'utf8');
    if (stored.subarray(0, marker.byteLength).equals(marker)) {
      if (!this.devModeAllowed()) throw new EsignSettingsError('ENCRYPTION_UNAVAILABLE');
      return stored.subarray(marker.byteLength).toString('utf8');
    }
    try {
      return this.safeStorage.decryptString(stored);
    } catch {
      // Swallow the cause deliberately: it can carry secret material.
      throw new EsignSettingsError('UNREADABLE');
    }
  }

  private devModeAllowed(): boolean {
    const flag = this.devFlag();
    return flag !== undefined && flag !== '' && flag !== '0' && flag !== 'false';
  }
}
