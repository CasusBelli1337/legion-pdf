import { describe, expect, it } from 'vitest';
import { browserUrl, externalWebUrl, isBrowserLink, isExternalWebLink } from './external-link';

describe('what may leave the app as a web link', () => {
  it('lets an https URL through', () => {
    expect(isExternalWebLink('https://www.legion.law')).toBe(true);
    expect(isExternalWebLink('https://legion.law/some/page?q=1')).toBe(true);
  });

  it('refuses every other scheme', () => {
    for (const target of [
      'http://www.legion.law',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'mailto:someone@example.com',
      'ms-word:ofe|u|C:\\x.docx',
      'data:text/html,<h1>hi</h1>',
    ]) {
      expect(isExternalWebLink(target)).toBe(false);
    }
  });

  it('treats file paths as paths, drive letter and all', () => {
    expect(isExternalWebLink('C:\\Users\\counsel\\Exhibit A.pdf')).toBe(false);
    expect(isExternalWebLink('/home/user/exhibit.pdf')).toBe(false);
    expect(isExternalWebLink('Exhibit A.pdf')).toBe(false);
    expect(isExternalWebLink('')).toBe(false);
  });

  it('is not fooled by an https-looking prefix that is not a scheme', () => {
    expect(isExternalWebLink('https:/www.legion.law')).toBe(true);
    expect(isExternalWebLink('nothttps://www.legion.law')).toBe(false);
    expect(isExternalWebLink('  https://www.legion.law')).toBe(true);
  });
});

describe('what a link that navigates the window may open', () => {
  it('lets http and https through, nothing else', () => {
    expect(isBrowserLink('https://www.legion.law')).toBe(true);
    expect(isBrowserLink('http://www.legion.law')).toBe(true);
    for (const target of ['file:///C:/x.exe', 'javascript:void 0', 'ms-msdt:/id x', 'C:\\x.pdf']) {
      expect(isBrowserLink(target)).toBe(false);
    }
  });
});

describe('the address handed to the operating system', () => {
  it('is the parsed, re-written address', () => {
    expect(externalWebUrl('  https://www.legion.law  ')).toBe('https://www.legion.law/');
    expect(externalWebUrl('https:/www.legion.law')).toBe('https://www.legion.law/');
    expect(browserUrl('http://example.com/a b')).toBe('http://example.com/a%20b');
  });

  it('is nothing for an address with a user name, an empty host, or another scheme', () => {
    for (const target of [
      'https://www.courts.ca.gov@attacker.example/',
      'https://user:secret@example.com/',
      'https://',
      'mailto:someone@example.com',
      'file:///C:/Windows/System32/calc.exe',
      'ms-msdt:/id PCWDiagnostic',
      'search-ms:query=x',
      '\\\\attacker.example\\share\\x.pdf',
      'C:\\Users\\counsel\\x.pdf',
    ]) {
      expect(browserUrl(target)).toBeNull();
      expect(externalWebUrl(target)).toBeNull();
    }
    expect(externalWebUrl('http://example.com/')).toBeNull();
  });
});
