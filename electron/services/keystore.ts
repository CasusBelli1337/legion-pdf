/**
 * One provider's API key's only home (one Keystore per provider, see
 * `centurion-settings.ts`). It lives in ONE file under
 * app.getPath('userData'), encrypted by the OS keychain (DPAPI on Windows, Keychain on a Mac)
 * through Electron safeStorage, and it is read only here in the main process.
 *
 * Engineering rule 4: the key never touches a log, an error message, the
 * renderer, or any file in this repo. `getKey()` is main-process internal and
 * is deliberately NOT wired to any IPC channel - the renderer's whole view of
 * the key is the boolean from `hasKey()`.
 *
 * Electron is injected (`SafeStorageLike`) rather than imported so this file
 * is unit-testable in plain Node.
 */

import { platformWords } from '@shared/platform';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { devOverride } from './dev-overrides';

/** The slice of Electron's `safeStorage` this store needs. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** Set to opt a development copy into its conveniences. Ignored by an installed build. */
export const DEV_FLAG_ENV = 'LIBRARIUS_DEV';

/** Marks a file written in degraded dev mode so it is never fed to decryptString. */
const PLAINTEXT_MARKER = 'LIBRARIUS-DEV-PLAINTEXT-V1\n';

/** Shortest thing accepted as a key. Guards against a stray keystroke. */
const MIN_KEY_LENGTH = 8;

export type KeystoreErrorCode = 'INVALID_KEY' | 'ENCRYPTION_UNAVAILABLE' | 'UNREADABLE_KEY';

/** Plain English for the attorney. None of these ever quote the key itself. */
const MESSAGES: Record<KeystoreErrorCode, string> = {
  INVALID_KEY: 'That does not look like an API key. Paste the whole key, with no spaces.',
  ENCRYPTION_UNAVAILABLE:
    'This computer has no secure place to keep the key, so Centurion will not store it. ' +
    platformWords().unlockAdvice,
  UNREADABLE_KEY:
    'The saved key could not be unlocked on this computer. Remove the key in Centurion settings, then enter the key again.',
};

export class KeystoreError extends Error {
  constructor(readonly code: KeystoreErrorCode) {
    super(MESSAGES[code]);
    this.name = 'KeystoreError';
  }
}

export interface KeystoreOptions {
  /** Absolute path of the key file (inside app.getPath('userData') in production). */
  keyFilePath: string;
  safeStorage: SafeStorageLike;
  /** Development only: the variable whose key wins over the stored one while LIBRARIUS_DEV is set. */
  devKeyEnv: string;
  /**
   * How a developer override is read. Defaults to `devOverride` – the one door
   * to the environment, shut in an installed build – so the installed program
   * never takes a key from the environment (engineering rule 4). Injected in tests.
   */
  override?: (name: string) => string | undefined;
}

/** Trim and sanity-check user input before it ever reaches disk or the API. */
function normalizeKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length < MIN_KEY_LENGTH || /\s/.test(trimmed)) {
    throw new KeystoreError('INVALID_KEY');
  }
  return trimmed;
}

export class Keystore {
  private readonly keyFilePath: string;
  private readonly safeStorage: SafeStorageLike;
  private readonly devKeyEnv: string;
  private readonly override: (name: string) => string | undefined;

  constructor(options: KeystoreOptions) {
    this.keyFilePath = options.keyFilePath;
    this.safeStorage = options.safeStorage;
    this.devKeyEnv = options.devKeyEnv;
    this.override = options.override ?? devOverride;
  }

  /** The only thing the renderer is ever told about the key. */
  hasKey(): boolean {
    return this.devKey() !== null || existsSync(this.keyFilePath);
  }

  /**
   * Encrypt and store. Refuses outright when the OS cannot encrypt, unless a
   * development copy has explicitly opted into the degraded mode with LIBRARIUS_DEV.
   */
  setKey(key: string): void {
    const normalized = normalizeKey(key);
    mkdirSync(dirname(this.keyFilePath), { recursive: true });
    writeFileSync(this.keyFilePath, this.encode(normalized), { mode: 0o600 });
    chmodSync(this.keyFilePath, 0o600);
  }

  clearKey(): void {
    rmSync(this.keyFilePath, { force: true });
  }

  /**
   * MAIN PROCESS ONLY. Never expose this over IPC, never log the return value.
   * Returns null when no key has been stored yet.
   */
  getKey(): string | null {
    const devKey = this.devKey();
    if (devKey !== null) return devKey;
    if (!existsSync(this.keyFilePath)) return null;
    return this.decode(readFileSync(this.keyFilePath));
  }

  /** Ciphertext when the OS can encrypt; a clearly-marked plaintext blob in dev mode. */
  private encode(key: string): Buffer {
    if (this.safeStorage.isEncryptionAvailable()) {
      return this.safeStorage.encryptString(key);
    }
    if (!this.devModeAllowed()) throw new KeystoreError('ENCRYPTION_UNAVAILABLE');
    return Buffer.concat([Buffer.from(PLAINTEXT_MARKER, 'utf8'), Buffer.from(key, 'utf8')]);
  }

  /**
   * A dev-mode plaintext file is refused outside dev mode rather than silently
   * honoured, so a leftover dev key can never authenticate a packaged build.
   */
  private decode(stored: Buffer): string {
    const marker = Buffer.from(PLAINTEXT_MARKER, 'utf8');
    if (stored.subarray(0, marker.byteLength).equals(marker)) {
      if (!this.devModeAllowed()) throw new KeystoreError('ENCRYPTION_UNAVAILABLE');
      return stored.subarray(marker.byteLength).toString('utf8');
    }
    try {
      return this.safeStorage.decryptString(stored);
    } catch {
      // Swallow the cause deliberately: it can carry key material.
      throw new KeystoreError('UNREADABLE_KEY');
    }
  }

  /** True only for a development copy started with LIBRARIUS_DEV set. */
  private devModeAllowed(): boolean {
    const flag = this.override(DEV_FLAG_ENV);
    return flag !== undefined && flag !== '0' && flag !== 'false';
  }

  /** A development copy's key from the environment; always null in an installed build. */
  private devKey(): string | null {
    if (!this.devModeAllowed()) return null;
    const candidate = this.override(this.devKeyEnv);
    if (candidate === undefined || candidate.length < MIN_KEY_LENGTH) return null;
    return /\s/.test(candidate) ? null : candidate;
  }
}
