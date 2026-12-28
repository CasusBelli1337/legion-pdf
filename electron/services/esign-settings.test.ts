import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_FLAG_ENV } from './keystore';
import type { SafeStorageLike } from './keystore';
import { DEFAULT_SERVICE_URL, EsignSettings, EsignSettingsError } from './esign-settings';

const API_KEY = 'lsk-test-0123456789abcdef';
const OUTREACH_URL = 'https://relay.example/tools/outreach';
const TOKEN = 'svc-token-1234567890';
const ADDRESS = 'attorney@example.com';
const BASE_URL = 'https://sign.example.net';

/** A reversible stand-in for DPAPI: the ciphertext never contains the plaintext. */
function fakeSafeStorage(available: boolean): SafeStorageLike {
  return {
    isEncryptionAvailable: vi.fn(() => available),
    encryptString: vi.fn((plain: string) =>
      Buffer.from(`ENC1${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8')
    ),
    decryptString: vi.fn((encrypted: Buffer) => {
      const text = encrypted.toString('utf8');
      if (!text.startsWith('ENC1')) throw new Error('not our ciphertext');
      return Buffer.from(text.slice(4), 'base64').toString('utf8');
    }),
  };
}

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'librarius-esign-settings-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function make(env: NodeJS.ProcessEnv = {}, available = true): EsignSettings {
  return new EsignSettings({
    directory,
    safeStorage: fakeSafeStorage(available),
    // The developer flag as an uninstalled build would read it; an installed one has none.
    devFlag: () => env[DEV_FLAG_ENV],
  });
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof EsignSettingsError ? error.code : `not ours: ${String(error)}`;
  }
  return undefined;
}

/** A settings file as an older version would have left it, in the fake store's own format. */
function storeAsOlderVersion(file: string, value: object): void {
  const cipher = `ENC1${Buffer.from(JSON.stringify(value), 'utf8').toString('base64')}`;
  writeFileSync(join(directory, file), cipher);
}

describe('EsignSettings — signing service', () => {
  it('reports unconfigured with the default URL before any setup', () => {
    expect(make().serviceStatus()).toEqual({ configured: false, baseUrl: DEFAULT_SERVICE_URL });
    expect(make().serviceCredentials()).toBeNull();
  });

  it('stores, reports, and round-trips the connection', () => {
    const settings = make();
    settings.setService(`  ${BASE_URL}/  `, `  ${API_KEY}  `);

    expect(settings.serviceStatus()).toEqual({ configured: true, baseUrl: BASE_URL });
    expect(settings.serviceCredentials()).toEqual({ baseUrl: BASE_URL, apiKey: API_KEY });
  });

  it('never leaves the API key in cleartext in the store file', () => {
    const settings = make();
    settings.setService(BASE_URL, API_KEY);

    const raw = readFileSync(join(directory, 'esign-service.dat'));
    expect(raw.toString('utf8')).not.toContain(API_KEY);
  });

  it('never puts the API key in the status object', () => {
    const settings = make();
    settings.setService(BASE_URL, API_KEY);
    expect(JSON.stringify(settings.serviceStatus())).not.toContain(API_KEY);
  });

  it('refuses a non-https or unparsable URL by name', () => {
    for (const bad of ['http://sign.example.net', 'sign.example.net', 'ftp://x.net', '']) {
      expect(() => make().setService(bad, API_KEY)).toThrow(/https:\/\//);
    }
  });

  it('refuses an address with a user name in it, which exists to disguise the host', () => {
    const disguised = `${DEFAULT_SERVICE_URL}@elsewhere.example`;
    expect(codeOf(() => make().checkedServiceUrl(disguised))).toBe('INVALID_URL');
    expect(codeOf(() => make().setService(disguised, API_KEY))).toBe('INVALID_URL');
    expect(make().serviceStatus().configured).toBe(false);
  });

  it('checks an address without storing anything', () => {
    const settings = make();
    expect(settings.checkedServiceUrl(`  ${BASE_URL}/  `)).toBe(BASE_URL);
    expect(settings.serviceStatus().configured).toBe(false);
  });

  it('allows http only to this computer, and only with the developer flag', () => {
    const local = 'http://localhost:8787';
    expect(make({ [DEV_FLAG_ENV]: '1' }).checkedServiceUrl(local)).toBe(local);
    expect(codeOf(() => make().checkedServiceUrl(local))).toBe('INVALID_URL');
    expect(
      codeOf(() => make({ [DEV_FLAG_ENV]: '1' }).checkedServiceUrl('http://sign.example.net'))
    ).toBe('INVALID_URL');
  });

  it('never uses a stored address that today’s rule refuses', () => {
    storeAsOlderVersion('esign-service.dat', {
      baseUrl: 'http://sign.example.net',
      apiKey: API_KEY,
    });
    expect(codeOf(() => make().serviceCredentials())).toBe('INVALID_URL');
  });

  it('refuses an implausible API key without quoting it back', () => {
    for (const bad of ['', 'short', 'has a space in it']) {
      let thrown: unknown;
      try {
        make().setService(BASE_URL, bad);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(EsignSettingsError);
      expect((thrown as EsignSettingsError).code).toBe('INVALID_KEY');
    }
  });

  it('forgets the connection on clear', () => {
    const settings = make();
    settings.setService(BASE_URL, API_KEY);
    settings.clearService();
    expect(settings.serviceStatus().configured).toBe(false);
    expect(settings.serviceCredentials()).toBeNull();
  });

  it('reads unreadable settings loudly at use time, quietly as unconfigured status', () => {
    const settings = make();
    settings.setService(BASE_URL, API_KEY);
    writeFileSync(join(directory, 'esign-service.dat'), 'ciphertext from another machine');

    expect(settings.serviceStatus()).toEqual({ configured: false, baseUrl: DEFAULT_SERVICE_URL });
    let thrown: unknown;
    try {
      settings.serviceCredentials();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EsignSettingsError);
    expect((thrown as EsignSettingsError).code).toBe('UNREADABLE');
    expect((thrown as Error).message).toContain('Enter them again');
  });
});

describe('EsignSettings — mail relay', () => {
  it('offers no relay and no from-mailbox before any setup', () => {
    expect(make().mailStatus()).toEqual({ configured: false, baseUrl: '', from: '' });
    expect(make().mailCredentials()).toBeNull();
  });

  it('stores, reports, and round-trips the sender', () => {
    const settings = make();
    settings.setMail(`  ${OUTREACH_URL}/  `, TOKEN, `  ${ADDRESS}  `);

    expect(settings.mailStatus()).toEqual({
      configured: true,
      baseUrl: OUTREACH_URL,
      from: ADDRESS,
    });
    expect(settings.mailCredentials()).toEqual({
      baseUrl: OUTREACH_URL,
      token: TOKEN,
      from: ADDRESS,
    });
  });

  // R5-H3: the relay took http, so a page could repoint it at a cleartext server
  // and the next real send carried the token, the signers and their links there.
  it('refuses plain http, on the tailnet or anywhere else', () => {
    const settings = make();
    for (const bad of [
      'http://100.64.0.1/tools/outreach',
      'http://relay.example/tools/outreach',
      'http://attacker.example/collect',
    ]) {
      expect(codeOf(() => settings.setMail(bad, TOKEN, ADDRESS))).toBe('INVALID_OUTREACH_URL');
      expect(codeOf(() => settings.checkedMailUrl(bad))).toBe('INVALID_OUTREACH_URL');
    }
    expect(settings.mailStatus().configured).toBe(false);
    expect(settings.mailCredentials()).toBeNull();
  });

  it('allows http only to this computer, and only with the developer flag', () => {
    const local = 'http://127.0.0.1:3000/tools/outreach';
    const dev = make({ [DEV_FLAG_ENV]: '1' });
    dev.setMail(local, TOKEN, ADDRESS);
    expect(dev.mailStatus()).toEqual({ configured: true, baseUrl: local, from: ADDRESS });

    expect(codeOf(() => make().setMail(local, TOKEN, ADDRESS))).toBe('INVALID_OUTREACH_URL');
    expect(codeOf(() => dev.setMail('http://relay.example/tools/outreach', TOKEN, ADDRESS))).toBe(
      'INVALID_OUTREACH_URL'
    );
  });

  it('treats an http address saved by an older version as not connected, and never sends to it', () => {
    storeAsOlderVersion('esign-mail.dat', {
      baseUrl: 'http://100.64.0.1/tools/outreach',
      token: TOKEN,
      from: ADDRESS,
    });
    const settings = make();

    expect(settings.mailStatus()).toEqual({ configured: false, baseUrl: '', from: '' });
    expect(codeOf(() => settings.mailCredentials())).toBe('INVALID_OUTREACH_URL');
  });

  it('refuses a relay address with a user name in it', () => {
    const disguised = 'https://relay.example@elsewhere.example/tools/outreach';
    expect(codeOf(() => make().checkedMailUrl(disguised))).toBe('INVALID_OUTREACH_URL');
  });

  it('ships an https service default, so accepting it as offered is never refused', () => {
    expect(make().checkedServiceUrl(DEFAULT_SERVICE_URL)).toBe(DEFAULT_SERVICE_URL);
  });

  it('never leaves the service token in cleartext, in the file or the status', () => {
    const settings = make();
    settings.setMail(OUTREACH_URL, TOKEN, ADDRESS);

    expect(readFileSync(join(directory, 'esign-mail.dat'), 'utf8')).not.toContain(TOKEN);
    expect(JSON.stringify(settings.mailStatus())).not.toContain(TOKEN);
  });

  it('refuses something that is not a from address', () => {
    for (const bad of ['', 'not-an-address', 'x@y', 'two words@example.com']) {
      let thrown: unknown;
      try {
        make().setMail(OUTREACH_URL, TOKEN, bad);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(EsignSettingsError);
      expect((thrown as EsignSettingsError).code).toBe('INVALID_EMAIL');
    }
  });

  it('refuses a garbage relay address with its own sentence', () => {
    let thrown: unknown;
    try {
      make().setMail('not a url', TOKEN, ADDRESS);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EsignSettingsError);
    expect((thrown as EsignSettingsError).code).toBe('INVALID_OUTREACH_URL');
  });

  it('refuses an implausible service token without quoting it back', () => {
    let thrown: unknown;
    try {
      make().setMail(OUTREACH_URL, 'short', ADDRESS);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EsignSettingsError);
    expect((thrown as EsignSettingsError).code).toBe('INVALID_TOKEN');
    expect((thrown as Error).message).not.toContain('short');
  });

  it('forgets the sender on clear', () => {
    const settings = make();
    settings.setMail(OUTREACH_URL, TOKEN, ADDRESS);
    settings.clearMail();
    expect(settings.mailStatus().configured).toBe(false);
    expect(settings.mailCredentials()).toBeNull();
  });

  it('keeps the two credential files independent', () => {
    const settings = make();
    settings.setService(BASE_URL, API_KEY);
    settings.setMail(OUTREACH_URL, TOKEN, ADDRESS);
    settings.clearService();
    expect(settings.serviceStatus().configured).toBe(false);
    expect(settings.mailStatus().configured).toBe(true);
  });
});

describe('EsignSettings — an install that already has settings', () => {
  it('keeps every stored value: stored settings win over the defaults', () => {
    const service = { baseUrl: 'https://sign.firm.example', apiKey: API_KEY };
    const mail = {
      baseUrl: 'https://relay.firm.example/tools/outreach',
      token: TOKEN,
      from: 'counsel@firm.example',
    };
    storeAsOlderVersion('esign-service.dat', service);
    storeAsOlderVersion('esign-mail.dat', mail);
    const settings = make();

    expect(settings.serviceStatus()).toEqual({ configured: true, baseUrl: service.baseUrl });
    expect(settings.serviceCredentials()).toEqual(service);
    expect(settings.mailStatus()).toEqual({
      configured: true,
      baseUrl: mail.baseUrl,
      from: mail.from,
    });
    expect(settings.mailCredentials()).toEqual(mail);
  });
});

describe('EsignSettings in degraded mode (safeStorage unavailable)', () => {
  it('refuses to store anything without the explicit dev flag', () => {
    const settings = make({}, false);
    let thrown: unknown;
    try {
      settings.setService(BASE_URL, API_KEY);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EsignSettingsError);
    expect((thrown as EsignSettingsError).code).toBe('ENCRYPTION_UNAVAILABLE');
    expect(settings.serviceStatus().configured).toBe(false);
  });

  it('writes a clearly-marked plaintext file when the dev flag is set', () => {
    const settings = make({ [DEV_FLAG_ENV]: '1' }, false);
    settings.setMail(OUTREACH_URL, TOKEN, ADDRESS);

    expect(readFileSync(join(directory, 'esign-mail.dat'), 'utf8')).toContain(
      'LIBRARIUS-DEV-PLAINTEXT-V1'
    );
    expect(settings.mailCredentials()).toEqual({
      baseUrl: OUTREACH_URL,
      token: TOKEN,
      from: ADDRESS,
    });
  });

  it('refuses to honour a leftover dev plaintext file outside dev mode', () => {
    make({ [DEV_FLAG_ENV]: '1' }, false).setService(BASE_URL, API_KEY);

    const production = make({}, true);
    expect(() => production.serviceCredentials()).toThrow(EsignSettingsError);
    expect(production.serviceStatus().configured).toBe(false);
  });
});
