import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionFor, type Decision } from './offline-requests';
import { pageFolderOf, type PageFolder } from './page-folder';

/*
 * The second gate (red team R6-M1): a page may show the pictures and styles a
 * browser saved with it, from its own companion folder, and nothing else. A
 * real folder on disk, so links are followed by the real resolver. `matter`
 * stands in for a Downloads folder: other files sit beside the page.
 *
 *   matter/statement.html                     the page
 *   matter/statement_files/logo.png           its own picture
 *   matter/statement_files/fonts/serif.woff2  its own font, a folder down
 *   matter/statement_files/to-beside.png  -> ../other-client-scan.png
 *   matter/statement_files/to-outside.png -> ../../elsewhere/secret.txt
 *   matter/other-client-scan.png              someone else's file, beside the page
 *   matter/hard.png                           a hard link to elsewhere/photo.png
 *   matter/alias.png        -> other-client-scan.png
 *   matter/link-in.png      -> statement_files/logo.png
 *   matter/link-out.png     -> ../elsewhere/secret.txt
 *   matter/images/chart.png                   a subfolder that is not the companion
 *   matter/exhibit_files/seal.png             another page's companion folder
 *   matter/based.html, matter/based_files -> ../elsewhere
 *   matter-old/exhibit.png                    a sibling whose name starts the same
 *   elsewhere/secret.txt, elsewhere/photo.png
 */
let workspace = '';
let place: PageFolder;

const at = (...parts: string[]): string => pathToFileURL(join(workspace, ...parts)).href;
const page = (...include: string[]): Promise<PageFolder> =>
  pageFolderOf(join(workspace, 'matter', 'statement.html'), { includeLocalFiles: include });
const verdict = (url: string, resourceType = 'image', where = place): Promise<Decision> =>
  decisionFor({ url, resourceType }, where);
const loaded = (localFile: string | null): Decision => ({ load: true, localFile });
const beside = (localFile: string): Decision => ({ load: false, refusal: 'beside', localFile });
const OUTSIDE: Decision = { load: false, refusal: 'outside' };
const UNSEEN: Decision = { load: false, refusal: 'unseen' };
const FRAME: Decision = { load: false, refusal: 'frame' };
const INTERNET: Decision = { load: false, refusal: 'internet' };

async function buildMatterFolder(): Promise<void> {
  const matter = join(workspace, 'matter');
  await mkdir(join(matter, 'statement_files', 'fonts'), { recursive: true });
  await mkdir(join(matter, 'images'));
  await mkdir(join(matter, 'exhibit_files'));
  await mkdir(join(workspace, 'matter-old'));
  await mkdir(join(workspace, 'elsewhere'));
  await writeFile(join(matter, 'statement.html'), '<p>Perrin Vale</p>');
  await writeFile(join(matter, 'based.html'), '<p>Perrin Vale</p>');
  await writeFile(join(matter, 'statement_files', 'logo.png'), 'png');
  await writeFile(join(matter, 'statement_files', 'fonts', 'serif.woff2'), 'font');
  await writeFile(join(matter, 'other-client-scan.png'), 'png');
  await writeFile(join(matter, 'images', 'chart.png'), 'png');
  await writeFile(join(matter, 'exhibit_files', 'seal.png'), 'png');
  await writeFile(join(workspace, 'matter-old', 'exhibit.png'), 'png');
  await writeFile(join(workspace, 'elsewhere', 'secret.txt'), 'ZQX-ASHFORD-SECRET');
  await writeFile(join(workspace, 'elsewhere', 'photo.png'), 'png');
  await link(join(workspace, 'elsewhere', 'photo.png'), join(matter, 'hard.png'));
  await symlink('other-client-scan.png', join(matter, 'alias.png'));
  await symlink(join('statement_files', 'logo.png'), join(matter, 'link-in.png'));
  await symlink(join('..', 'elsewhere', 'secret.txt'), join(matter, 'link-out.png'));
  await symlink(join('..', 'elsewhere'), join(matter, 'based_files'));
  const companion = join(matter, 'statement_files');
  await symlink(join('..', 'other-client-scan.png'), join(companion, 'to-beside.png'));
  await symlink(join('..', '..', 'elsewhere', 'secret.txt'), join(companion, 'to-outside.png'));
}

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'legion-pdf-page-folder-'));
  await buildMatterFolder();
  place = await page();
});

afterAll(async () => {
  if (workspace !== '') await rm(workspace, { recursive: true, force: true });
});

describe('a web page is held to its own companion folder', () => {
  it('loads what a browser saved with the page, and names each file', async () => {
    expect(await verdict(at('matter', 'statement_files', 'logo.png'))).toEqual(
      loaded('statement_files/logo.png')
    );
    expect(await verdict(at('matter', 'statement_files', 'fonts', 'serif.woff2'), 'font')).toEqual(
      loaded('statement_files/fonts/serif.woff2')
    );
    expect(await verdict('data:image/png;base64,iVBORw0KGgo=')).toEqual(loaded(null));
  });

  // R6-M1: the page's folder is Downloads, and these are not the page's files.
  it('does not load a file that only sits beside the page, and names it', async () => {
    const scan = beside('other-client-scan.png');
    expect(await verdict(at('matter', 'other-client-scan.png'))).toEqual(scan);
    expect(await verdict(at('matter', 'other-client-scan.png'), 'stylesheet')).toEqual(scan);
    // A hard link has no target to follow: it is asked about like any file there.
    expect(await verdict(at('matter', 'hard.png'))).toEqual(beside('hard.png'));
    // A link to a file beside the page is named as the file it really is.
    expect(await verdict(at('matter', 'alias.png'))).toEqual(scan);
    expect(await verdict(`${at('matter')}/statement_files/../hard.png`)).toEqual(
      beside('hard.png')
    );
  });

  it('never offers a subfolder, another page’s folder, or a link between the two', async () => {
    for (const url of [
      at('matter', 'images', 'chart.png'),
      at('matter', 'exhibit_files', 'seal.png'),
      at('matter', 'link-in.png'),
      at('matter', 'statement_files', 'to-beside.png'),
      at('matter', 'statement_files', 'to-outside.png'),
    ]) {
      expect(await verdict(url), url).toEqual(OUTSIDE);
    }
  });

  it('refuses a companion folder that is a link leading out', async () => {
    const based = await pageFolderOf(join(workspace, 'matter', 'based.html'));
    expect(await verdict(at('matter', 'based_files', 'photo.png'), 'image', based)).toEqual(
      OUTSIDE
    );
  });

  it('refuses every file outside the folder, however the page names it', async () => {
    for (const url of [
      at('elsewhere', 'secret.txt'),
      at('matter-old', 'exhibit.png'),
      `${at('matter')}/../elsewhere/secret.txt`,
      `${at('matter')}/%2e%2e/elsewhere/secret.txt`,
      `${at('matter')}/statement_files/../../elsewhere/secret.txt`,
      at('matter', 'link-out.png'),
      'file:///etc/passwd',
      'file:///proc/self/environ',
      'file:///dev/urandom',
    ]) {
      expect(await verdict(url), url).toEqual(OUTSIDE);
    }
  });

  it('refuses file links that name another computer, or hide a slash', async () => {
    for (const url of [
      'file://fileserver/share/logo.png',
      'file:////fileserver/share/logo.png',
      'file:///%5C%5Cfileserver/share/logo.png',
      `${at('matter')}/statement_files%2F..%2F..%2Felsewhere%2Fsecret.txt`,
    ]) {
      expect(await verdict(url), url).toEqual(OUTSIDE);
    }
  });

  it('refuses a file that is not there without counting it', async () => {
    expect(await verdict(at('matter', 'statement_files', 'missing.png'))).toEqual(UNSEEN);
    expect(await verdict(at('matter', 'missing.png'))).toEqual(UNSEEN);
    // The page shown inside itself is nothing a reader would miss.
    expect(await verdict(at('matter', 'statement.html'))).toEqual(UNSEEN);
  });

  it('refuses framed pages and embedded objects even from the companion folder', async () => {
    expect(await verdict(at('matter', 'statement_files', 'logo.png'), 'subFrame')).toEqual(FRAME);
    expect(await verdict(at('elsewhere', 'secret.txt'), 'object')).toEqual(FRAME);
    expect(await verdict('file:///etc/passwd', 'subFrame')).toEqual(FRAME);
  });

  it('lets the window show the page it was given and nothing else', async () => {
    expect(await verdict(at('matter', 'statement.html'), 'mainFrame')).toEqual(loaded(null));
    expect(await verdict(at('matter', 'link-in.png'), 'mainFrame')).toEqual(UNSEEN);
    expect(await verdict('file:///etc/passwd', 'mainFrame')).toEqual(UNSEEN);
    expect(await verdict('http://tracker.example.com/', 'mainFrame')).toEqual(UNSEEN);
  });

  it('refuses the internet as before, and says so', async () => {
    expect(await verdict('https://tracker.example.com/pixel.gif?doc=7')).toEqual(INTERNET);
    expect(await verdict('http://fonts.example.com/font.woff2', 'font')).toEqual(INTERNET);
    expect(await verdict('chrome://settings')).toEqual(UNSEEN);
    expect(await verdict('not a url')).toEqual(UNSEEN);
  });
});

describe('when the attorney includes files beside the page', () => {
  it('loads exactly the files named, and still asks about the rest', async () => {
    const including = await page('other-client-scan.png');
    const scan = loaded('other-client-scan.png');
    expect(await verdict(at('matter', 'other-client-scan.png'), 'image', including)).toEqual(scan);
    expect(await verdict(at('matter', 'alias.png'), 'image', including)).toEqual(scan);
    expect(await verdict(at('matter', 'hard.png'), 'image', including)).toEqual(beside('hard.png'));
  });

  it('keeps frames, the internet and everything outside the folder refused', async () => {
    const including = await page('other-client-scan.png', 'hard.png');
    expect(await verdict(at('matter', 'hard.png'), 'subFrame', including)).toEqual(FRAME);
    expect(await verdict(at('matter', 'hard.png'), 'mainFrame', including)).toEqual(UNSEEN);
    expect(await verdict('https://tracker.example.com/p.gif', 'image', including)).toEqual(
      INTERNET
    );
    expect(await verdict(at('elsewhere', 'photo.png'), 'image', including)).toEqual(OUTSIDE);
  });

  // The names come back from the renderer: nothing they say may widen the rule.
  it('cannot be talked into a link leading out, a subfolder or a path', async () => {
    const including = await page(
      'link-out.png',
      'secret.txt',
      'chart.png',
      'images/chart.png',
      'images',
      '../elsewhere/secret.txt',
      join(workspace, 'elsewhere', 'secret.txt'),
      'link-in.png',
      'logo.png',
      'seal.png',
      'to-beside.png',
      '..',
      '.'
    );
    for (const url of [
      at('matter', 'link-out.png'),
      at('matter', 'images', 'chart.png'),
      `${at('matter')}/../elsewhere/secret.txt`,
      at('elsewhere', 'secret.txt'),
      at('matter', 'link-in.png'),
      at('matter', 'exhibit_files', 'seal.png'),
      at('matter', 'statement_files', 'to-outside.png'),
      at('matter', 'statement_files', 'to-beside.png'),
    ]) {
      expect(await verdict(url, 'image', including), url).toEqual(OUTSIDE);
    }
  });
});
