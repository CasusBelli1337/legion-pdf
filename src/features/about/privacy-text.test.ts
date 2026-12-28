import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { FEEDBACK_ENDPOINT } from '@shared/product';
import { parseMarkdown } from './markdown-lite';
import { PRIVACY_MARKDOWN } from './privacy-text';

const ROOT = join(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const DOC = read('docs/PRIVACY.md');
const IT_HEADING = '## For IT staff';
const ATTORNEY_PART = DOC.split(IT_HEADING)[0] ?? '';

/** Every shipped source file the program is built from (tests and test kits left out). */
function shippedFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'node_modules' || name === 'public' ? [] : shippedFiles(path);
    }
    return /\.(tsx?|html)$/.test(name) && !/\.test\.tsx?$|testkit/.test(name) ? [path] : [];
  });
}

const MAIN_PROCESS = shippedFiles(join(ROOT, 'electron'));
const SHIPPED = [
  ...MAIN_PROCESS,
  ...['shared', 'src', 'core'].flatMap((zone) => shippedFiles(join(ROOT, zone))),
];

/** XML namespace names are identifiers inside files; nothing ever contacts them. */
const NOT_CONTACTED = new Set([
  'www.w3.org',
  'schemas.openxmlformats.org',
  'schemas.microsoft.com',
  'ns.adobe.com',
  'purl.org',
  'www.xfa.org',
]);

const URL_HOST = /\b(?:https?|wss?):\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*)/gi;

/** Every host written into the source: a default address, a link, a policy entry. */
function hostsInSource(): string[] {
  const hosts = SHIPPED.flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(URL_HOST)].map((match) =>
      (match[1] ?? '').toLowerCase()
    )
  );
  return [...new Set(hosts)].filter((host) => !NOT_CONTACTED.has(host)).sort();
}

/** Where Centurion sends: the SDK's own default, with no override and no environment. */
function anthropicHost(): string {
  return new URL(new Anthropic({ apiKey: 'privacy-test', baseURL: null }).baseURL).host;
}

/** The update feed, from the `publish` block electron-builder writes into the installed app. */
function updateFeed(): { provider: string; path: string } {
  const block = /^publish:\n((?:[ \t]+\S.*\n)+)/m.exec(read('electron-builder.yml'))?.[1] ?? '';
  const field = (name: string): string =>
    new RegExp(`^\\s+${name}:\\s*(\\S+)`, 'm').exec(block)?.[1] ?? '';
  return { provider: field('provider'), path: `github.com/${field('owner')}/${field('repo')}` };
}

/**
 * Electron would fetch a spell-check word list from Google on its own (PRIVACY.md, "Spell-check
 * dictionary"). `electron/services/quiet-engine.ts` switches that off for every session as it is
 * made; while main.ts does that, the note must neither list the host among the places the
 * program reaches nor tell the attorney it happens.
 */
const DICTIONARY_HOST = 'redirector.gvt1.com';
const DICTIONARY_OFF = "app.on('session-created', quietSession)";

/** The lines of one section, from its heading to the next heading of any level. */
function section(heading: string): string {
  const start = DOC.indexOf(`\n${heading}\n`);
  if (start < 0) return '';
  const rest = DOC.slice(start + heading.length + 2);
  const end = rest.search(/^#/m);
  return end < 0 ? rest : rest.slice(0, end);
}

/**
 * The American-spelling list lives in shared/ui-wording.test.ts; it is read from there so the
 * app's words and this page are held to one list.
 */
function britishStarts(): string[] {
  const source = read('shared/ui-wording.test.ts');
  const table = /const AMERICAN[^{]*\{([^}]*)\}/.exec(source)?.[1] ?? '';
  return [...table.matchAll(/^\s*(\w+):/gm)].map((match) => match[1] ?? '');
}

/** Words for developers; the IT section may use them, the attorney part may not. */
const DEVELOPER_WORDS =
  /\b(telemetry|analytics|IPC|renderer|main process|CSP|content-security|endpoint|payload|DNS|HTTP request)\b/i;

describe('the privacy note inside the app', () => {
  it('is docs/PRIVACY.md, word for word', () => {
    expect(PRIVACY_MARKDOWN).toBe(DOC);
  });

  it('reads as headings, paragraphs and lists, with nothing lost', () => {
    const blocks = parseMarkdown(PRIVACY_MARKDOWN);
    expect(blocks[0]).toEqual({
      kind: 'heading',
      level: 1,
      text: 'What Legion PDF sends, and when',
    });
    const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;
    const shown = blocks
      .flatMap((block) =>
        block.kind === 'list' ? block.items.map((item) => item.text) : [block.text]
      )
      .reduce((sum, text) => sum + words(text), 0);
    const written = DOC.replace(/^#+ |^ *- /gm, '');
    expect(shown).toBe(words(written));
  });
});

describe('who the privacy note is written for', () => {
  it('speaks to the attorney first, and ends with one section for IT staff', () => {
    expect(DOC.split('\n').filter((line) => line === IT_HEADING)).toHaveLength(1);
    const sections = parseMarkdown(DOC).flatMap((block) =>
      block.kind === 'heading' && block.level === 2 ? [block.text] : []
    );
    expect(sections.length).toBeGreaterThan(3);
    expect(sections.at(-1)).toBe('For IT staff');
  });

  it('keeps developer words and code out of the attorney part', () => {
    expect(ATTORNEY_PART.match(DEVELOPER_WORDS)?.[0]).toBeUndefined();
    expect(ATTORNEY_PART).not.toContain('`');
  });

  it('uses no em dash and no British spelling', () => {
    expect(DOC).not.toContain('—');
    const starts = britishStarts();
    expect(starts.length).toBeGreaterThan(20);
    const british = new RegExp(`\\b(${starts.join('|')})`, 'gi');
    expect(DOC.match(british) ?? []).toEqual([]);
  });
});

describe('every place the program can reach, named in the privacy note', () => {
  it('names every host written into the source', () => {
    const hosts = hostsInSource();
    expect(hosts).toContain('github.com');
    expect(hosts.filter((host) => !DOC.includes(host))).toEqual([]);
  });

  it("names Centurion's host, as the Anthropic library sets it", () => {
    expect(DOC).toContain(anthropicHost());
  });

  it("names the update feed from electron-builder.yml's publish block", () => {
    const feed = updateFeed();
    expect(feed.provider).toBe('github');
    expect(DOC).toContain(feed.path);
  });

  it('names the feedback host once there is one, and says there is none until then', () => {
    if (FEEDBACK_ENDPOINT === '') {
      expect(DOC).toMatch(/`FEEDBACK_ENDPOINT`[^\n]*empty/);
    } else {
      const address = new URL(FEEDBACK_ENDPOINT);
      expect(address.protocol).toBe('https:');
      expect(DOC).toContain(address.host);
      // Setting the address makes these sentences false; they change in the same commit.
      const promises = section('## When you press Send on feedback') + read('README.md');
      expect(promises).not.toMatch(/nothing is sent|no address yet|sends nothing|nowhere to send/i);
    }
  });

  it('lists the spelling word list download exactly while the code allows it', () => {
    const switchedOff = read('electron/main.ts').includes(DICTIONARY_OFF);
    const atAGlance = section('### Hosts at a glance');
    expect(atAGlance).toContain('github.com');
    expect(atAGlance.includes(DICTIONARY_HOST)).toBe(!switchedOff);
    expect(/spelling word list/i.test(ATTORNEY_PART)).toBe(!switchedOff);
  });

  it('names the update check as the one thing that happens on its own', () => {
    const onItsOwn = DOC.split('\n').filter((line) => line.startsWith('## On its own'));
    expect(onItsOwn).toEqual(['## On its own: the update check']);
  });
});
