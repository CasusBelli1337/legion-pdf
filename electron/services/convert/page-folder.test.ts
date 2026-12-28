import { describe, expect, it } from 'vitest';
import { decisionFor, type Decision } from './offline-requests';
import { isWithin, pageFolderOf, placementOf, type ResolveLinks } from './page-folder';

/**
 * The folder rule under both platforms' path rules. Windows is simulated by
 * passing the platform in, and links by a resolver that knows a few of them,
 * so the Windows half runs on any machine.
 */

describe('isWithin', () => {
  it('is a folder relation, not a name prefix', () => {
    expect(isWithin('/matters/ashford', '/matters/ashford/exhibit.png', 'linux')).toBe(true);
    expect(isWithin('/matters/ashford', '/matters/ashford', 'linux')).toBe(true);
    expect(isWithin('/matters/ashford', '/matters/ashford-old/exhibit.png', 'linux')).toBe(false);
    expect(isWithin('/matters/ashford', '/matters/ashford/../vale/x.png', 'linux')).toBe(false);
    expect(isWithin('/matters/ashford', '/matters/ashford/..notes.png', 'linux')).toBe(true);
  });

  it('tells case apart on Linux and not on Windows', () => {
    expect(isWithin('/matters/Ashford', '/matters/ashford/x.png', 'linux')).toBe(false);
    expect(isWithin('C:\\Matters\\Ashford', 'c:\\matters\\ashford\\x.png', 'win32')).toBe(true);
    expect(isWithin('C:\\Matters\\Ashford', 'D:\\Matters\\Ashford\\x.png', 'win32')).toBe(false);
    expect(isWithin('C:\\Matters\\Ashford', '\\\\server\\share\\x.png', 'win32')).toBe(false);
  });
});

const PAGE = 'C:\\Users\\Ashford\\Exhibits\\Statement.html';
const OUTSIDE: Decision = { load: false, refusal: 'outside' };

/** A Windows disk where two shortcuts inside the folder point out of it. */
function windowsDisk(asked: string[]): ResolveLinks {
  const links: Record<string, string> = {
    'C:\\Users\\Ashford\\Exhibits\\photo.png': 'C:\\Users\\Ashford\\Private\\photo.png',
    'C:\\Users\\Ashford\\Exhibits\\Statement_files\\photo.png':
      'C:\\Users\\Ashford\\Private\\photo.png',
  };
  return (path) => {
    asked.push(path);
    if (path.toLowerCase().endsWith('missing.png')) {
      return Promise.reject(new Error('ENOENT'));
    }
    return Promise.resolve(links[path] ?? path);
  };
}

async function onWindows(
  url: string,
  resourceType = 'image',
  includeLocalFiles: string[] = []
): Promise<Decision> {
  const place = await pageFolderOf(PAGE, {
    platform: 'win32',
    resolveLinks: windowsDisk([]),
    includeLocalFiles,
  });
  return decisionFor({ url, resourceType }, place);
}

describe('the companion folder rule on Windows', () => {
  it("loads the page and its companion folder, whatever case the page's links use", async () => {
    const page = 'file:///C:/Users/Ashford/Exhibits/Statement.html';
    expect(await onWindows(page, 'mainFrame')).toEqual({ load: true, localFile: null });
    const logo = 'file:///c:/users/ashford/exhibits/statement_files/logo.png';
    expect(await onWindows(logo)).toEqual({ load: true, localFile: 'statement_files/logo.png' });
    const german = 'file:///C:/Users/Ashford/Exhibits/Statement-Dateien/Logo.png';
    expect(await onWindows(german, 'font')).toEqual({
      load: true,
      localFile: 'Statement-Dateien/Logo.png',
    });
  });

  it('names a file beside the page and loads it only when it is included', async () => {
    const url = 'file:///C:/USERS/ASHFORD/EXHIBITS/Scan.PNG';
    const asked: Decision = { load: false, refusal: 'beside', localFile: 'Scan.PNG' };
    expect(await onWindows(url)).toEqual(asked);
    expect(await onWindows(url, 'image', ['other.png'])).toEqual(asked);
    expect(await onWindows(url, 'image', ['scan.png'])).toEqual({
      load: true,
      localFile: 'Scan.PNG',
    });
  });

  it('refuses everything else on this computer, included by name or not', async () => {
    const included = ['photo.png', 'logo.png', 'letter.png', '..\\Documents\\letter.png'];
    for (const url of [
      'file:///C:/Users/Ashford/Documents/Perrin%20Vale%20letter.png',
      'file:///C:/Users/Ashford/Exhibits/../Documents/letter.png',
      'file:///D:/Users/Ashford/Exhibits/logo.png',
      'file:///C:/Users/Ashford/Exhibits/photo.png',
      'file:///C:/Users/Ashford/Exhibits/Statement_files/photo.png',
      'file:///C:/Users/Ashford/Exhibits/Images/logo.png',
      'file:///C:/Users/Ashford/Exhibits/Other_files/logo.png',
      'file:///C:/Users/Ashford/Exhibits/%5C..%5C..%5CDocuments%5Cletter.png',
      'file:///home/ashford/exhibits/logo.png',
    ]) {
      expect(await onWindows(url), url).toEqual(OUTSIDE);
      expect(await onWindows(url, 'image', included), url).toEqual(OUTSIDE);
    }
  });

  it('refuses every way of naming another computer', async () => {
    for (const url of [
      'file://fileserver/share/logo.png',
      'file:////fileserver/share/logo.png',
      'file:///%5C%5Cfileserver%5Cshare%5Clogo.png',
      'file:///%5C%5C%3F%5CUNC%5Cfileserver%5Cshare',
      'file://10.0.0.5/C$/Users/Ashford/logo.png',
    ]) {
      expect(await onWindows(url), url).toEqual(OUTSIDE);
    }
  });

  it('refuses a file that is not there', async () => {
    expect(await onWindows('file:///C:/Users/Ashford/Exhibits/missing.png')).toEqual({
      load: false,
      refusal: 'unseen',
    });
  });

  it('never looks on disk for a path outside the folder (a mapped network drive)', async () => {
    const asked: string[] = [];
    const place = await pageFolderOf(PAGE, { platform: 'win32', resolveLinks: windowsDisk(asked) });
    asked.length = 0;

    const decision = await decisionFor(
      { url: 'file:///Z:/Shared/Ashford/logo.png', resourceType: 'image' },
      place
    );

    expect(decision).toEqual(OUTSIDE);
    expect(asked).toEqual([]);
  });
});

describe('where a path sits in the page folder', () => {
  it('tells the companion folder of this page from every other folder', async () => {
    const place = await pageFolderOf('/downloads/Exhibit A.html', {
      platform: 'linux',
      resolveLinks: (path) => Promise.resolve(path),
    });
    const where = async (path: string): Promise<string> => (await placementOf(path, place)).where;

    expect(await where('/downloads/Exhibit A_files/logo.png')).toBe('companion');
    expect(await where('/downloads/Exhibit A.files/logo.png')).toBe('companion');
    expect(await where('/downloads/Exhibit A-Dateien/css/site.css')).toBe('companion');
    // Linux tells case apart, and so does Explorer's own rule for these folders.
    expect(await where('/downloads/exhibit a_files/logo.png')).toBe('outside');
    expect(await where('/downloads/Exhibit A_stuff/logo.png')).toBe('outside');
    expect(await where('/downloads/Exhibit B_files/logo.png')).toBe('outside');
    expect(await where('/downloads/Exhibit_files/logo.png')).toBe('outside');
    expect(await where('/downloads/scan.png')).toBe('beside');
    expect(await where('/downloads/Exhibit A.html')).toBe('missing');
    expect(await where('/elsewhere/Exhibit A_files/logo.png')).toBe('outside');
  });
});
