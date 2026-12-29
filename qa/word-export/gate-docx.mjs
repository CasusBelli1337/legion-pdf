/* global DOMParser */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

async function readXml(zip, name) {
  const entry = zip.file(name);
  if (!entry) throw new Error(`Word package is missing ${name}`);
  return entry.async('string');
}

/** Read placed pictures, editable text and every media payload from the actual Word package. */
export async function readDocx(page, file) {
  const zip = await JSZip.loadAsync(await readFile(file), { checkCRC32: true });
  const names = Object.keys(zip.files).filter((name) =>
    /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name)
  );
  if (!names.includes('word/document.xml')) throw new Error('Word package has no document.xml');
  const parts = await Promise.all(names.map(async (name) => readPart(page, zip, name)));
  const media = new Map(
    await Promise.all(
      zip.file(/^word\/media\//).map(async (entry) => [entry.name, await entry.async('nodebuffer')])
    )
  );
  const placed = parts.flatMap(({ targets }) => targets);
  for (const target of placed) {
    if (!media.has(target)) throw new Error(`Word picture references missing media ${target}`);
  }
  return {
    parts,
    placed: placed.map((target) => media.get(target)),
    media,
    unused: media.size - new Set(placed).size,
  };
}

async function readPart(page, zip, name) {
  const rel = zip.file(`word/_rels/${path.basename(name)}.rels`);
  const xml = await readXml(zip, name);
  const relXml = rel ? await rel.async('string') : '<Relationships/>';
  const part = await page.evaluate(parsePart, { xml, relXml });
  return {
    name,
    xml,
    ...part,
    targets: part.targets.map((target) => path.posix.join('word', target)),
  };
}

function parsePart({ xml, relXml }) {
  const parser = new DOMParser();
  const document = parser.parseFromString(xml, 'application/xml');
  const relationships = parser.parseFromString(relXml, 'application/xml');
  if (document.querySelector('parsererror') || relationships.querySelector('parsererror')) {
    throw new Error('Unreadable Word package XML');
  }
  const byName = (scope, name) => [...scope.getElementsByTagNameNS('*', name)];
  const images = new Map(
    byName(relationships, 'Relationship')
      .filter((element) => element.getAttribute('Type').endsWith('/image'))
      .map((element) => [element.getAttribute('Id'), element.getAttribute('Target')])
  );
  const targets = byName(document, 'blip').map((blip) => {
    const id = blip.getAttribute('r:embed');
    if (!images.has(id)) throw new Error(`No embedded media relationship for ${id}`);
    return images.get(id);
  });
  const paragraphs = byName(document, 'p').map((paragraph) =>
    [...paragraph.getElementsByTagName('*')]
      .map((node) => {
        if (node.localName === 't') return node.textContent;
        if (['tab', 'br', 'cr'].includes(node.localName)) return ' ';
        if (node.localName === 'instrText') return ` [${node.textContent.trim()}] `;
        return '';
      })
      .join('')
  );
  return { targets, paragraphs };
}
