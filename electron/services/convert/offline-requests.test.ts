import { describe, expect, it } from 'vitest';
import { mayLoadWhileConverting } from './offline-requests';

describe('what the hidden conversion window may load', () => {
  it('loads files on this computer and data written into the page', () => {
    for (const address of [
      'file:///C:/Users/Ashford/Documents/Exhibit%20A.html',
      'file:///C:/Users/Ashford/Documents/Exhibit_files/logo.png',
      'file:///home/ashford/exhibit.html',
      'file://localhost/C:/exhibit.html',
      'data:image/png;base64,iVBORw0KGgo=',
    ]) {
      expect(mayLoadWhileConverting(address), address).toBe(true);
    }
  });

  it('refuses everything from the internet, tracking pictures included', () => {
    for (const address of [
      'https://tracker.example.com/pixel.gif?doc=7',
      'http://fonts.example.com/font.woff2',
      'ws://example.com/socket',
      'wss://example.com/socket',
      'ftp://example.com/file',
    ]) {
      expect(mayLoadWhileConverting(address), address).toBe(false);
    }
  });

  // A file link to another computer is a network connection on Windows, and
  // one that offers the user's sign-in to whoever answers.
  it('refuses file links that name another computer', () => {
    for (const address of [
      'file://fileserver/share/logo.png',
      'file:////fileserver/share/logo.png',
      'file:///%5C%5Cfileserver/share/logo.png',
      'file:///%2F%2Ffileserver/share/logo.png',
      'file:///%5C%5C%3F%5CUNC%5Cfileserver%5Cshare',
      'file://10.0.0.5/share/logo.png',
    ]) {
      expect(mayLoadWhileConverting(address), address).toBe(false);
    }
  });

  it('refuses anything it cannot read, and the browser’s own pages', () => {
    for (const address of ['', 'not a url', 'chrome://settings', 'devtools://x', 'blob:abc']) {
      expect(mayLoadWhileConverting(address), address).toBe(false);
    }
    expect(mayLoadWhileConverting('file:///C:/bad%E0%A4%A.png')).toBe(false);
  });
});
