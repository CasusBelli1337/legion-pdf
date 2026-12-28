/**
 * What a web page being converted may read from disk: its own companion
 * folder, the one a browser writes beside a page on "Save page as"
 * ("Exhibit A_files", companion-folders.ts), and the folders inside it.
 *
 * The page's own folder is not the page's own: a .html saved to Downloads sits
 * among other clients' scans, and a hostile page that names one would get it
 * printed into the PDF (red team R6-M1). So a file directly beside the page is
 * `beside`: not loaded, named to the attorney, and loaded only when the
 * attorney includes it by name. Everything else on the disk is `outside`.
 *
 * Three checks, in this order:
 *  1. By name: the path, `..` resolved, sits under the page's folder. Nothing
 *     outside it is ever touched on disk, so a page cannot make the app reach
 *     a mapped network drive just by naming it.
 *  2. On disk: the path with every symbolic link followed still sits under the
 *     folder (a link inside the folder that points out is refused), and a path
 *     that does not exist is refused.
 *  3. Where in the folder, by name AND on disk: in the companion folder, or a
 *     file directly beside the page. A link in the companion folder that leads
 *     to a file beside the page is neither, and a subfolder is never `beside`.
 *
 * A hard link cannot be told from the file it shares its contents with: it has
 * no target to follow. The rule above bounds it – a hard link beside the page
 * is asked about by name like any other file there, and one inside the
 * companion folder had to be put there by whoever built that folder.
 *
 * Windows does not tell "Exhibits" from "exhibits", so there the comparison
 * ignores case. The platform and the link resolver are passed in so both rule
 * sets are tested on any machine.
 *
 * Plain Node on purpose: no `electron` import (#seam:convert-electron-lazy).
 */

import { realpath as diskRealpath } from 'node:fs/promises';
import { posix, win32 } from 'node:path';
import { companionFolderNames } from './companion-folders';

export type ResolveLinks = (path: string) => Promise<string>;

export interface PageFolder {
  /** The page itself, links followed: the only thing the window may show. */
  page: string;
  /** The page's folder as its address names it. */
  folder: string;
  /** The same folder with links followed. */
  realFolder: string;
  /** The names a companion folder of this page can have. */
  companions: readonly string[];
  /** Files beside the page the attorney chose to include, by name. */
  included: readonly string[];
  platform: NodeJS.Platform;
  resolveLinks: ResolveLinks;
}

export interface PageFolderOptions {
  platform?: NodeJS.Platform;
  resolveLinks?: ResolveLinks;
  /** Names of files beside the page to load this time; the attorney ticked them. */
  includeLocalFiles?: readonly string[];
}

function pathRules(platform: NodeJS.Platform): typeof posix {
  return platform === 'win32' ? win32 : posix;
}

function comparable(path: string, platform: NodeJS.Platform): string {
  const resolved = pathRules(platform).resolve(path);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** True when `target` is `folder` or anything below it, by name alone. */
export function isWithin(folder: string, target: string, platform: NodeJS.Platform): boolean {
  const rules = pathRules(platform);
  const relation = rules.relative(comparable(folder, platform), comparable(target, platform));
  if (relation === '') return true;
  const leaves = relation === '..' || relation.startsWith(`..${rules.sep}`);
  return !leaves && !rules.isAbsolute(relation);
}

export function isSamePath(left: string, right: string, platform: NodeJS.Platform): boolean {
  return comparable(left, platform) === comparable(right, platform);
}

/** Where the page sits, worked out once before its window loads anything. */
export async function pageFolderOf(
  pagePath: string,
  options: PageFolderOptions = {}
): Promise<PageFolder> {
  const platform = options.platform ?? process.platform;
  const resolveLinks = options.resolveLinks ?? ((path: string) => diskRealpath(path));
  const rules = pathRules(platform);
  const page = rules.resolve(pagePath);
  const folder = rules.dirname(page);
  return {
    page: await resolveLinks(page),
    folder,
    realFolder: await resolveLinks(folder),
    companions: companionFolderNames(rules.basename(page)),
    included: options.includeLocalFiles ?? [],
    platform,
    resolveLinks,
  };
}

function namedInside(target: string, place: PageFolder): boolean {
  return (
    isWithin(place.folder, target, place.platform) ||
    isWithin(place.realFolder, target, place.platform)
  );
}

/** The path with its links followed, or null when there is nothing there. */
async function followLinks(target: string, place: PageFolder): Promise<string | null> {
  try {
    return await place.resolveLinks(target);
  } catch {
    return null;
  }
}

/** A path below `folder` as its folder and file names, in the case the path wrote them. */
function stepsBelow(folder: string, target: string, platform: NodeJS.Platform): string[] {
  const rules = pathRules(platform);
  return rules
    .relative(folder, rules.resolve(target))
    .split(rules.sep)
    .filter((step) => step !== '');
}

function sameName(left: string, right: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function isListed(name: string, names: readonly string[], platform: NodeJS.Platform): boolean {
  return names.some((listed) => sameName(listed, name, platform));
}

function inCompanionFolder(steps: readonly string[], place: PageFolder): boolean {
  const [first] = steps;
  return (
    steps.length >= 2 && first !== undefined && isListed(first, place.companions, place.platform)
  );
}

/**
 * Where a local path the page asks for sits. `name` is the file as the receipt
 * names it: its real name, relative to the page's folder, with forward slashes.
 */
export type Placement =
  { where: 'companion' | 'beside'; name: string } | { where: 'outside' } | { where: 'missing' };

function placeInFolder(named: string[], real: string[], place: PageFolder): Placement {
  if (inCompanionFolder(named, place) && inCompanionFolder(real, place)) {
    return { where: 'companion', name: real.join('/') };
  }
  const [file] = real;
  if (named.length === 1 && real.length === 1 && file !== undefined) {
    return { where: 'beside', name: file };
  }
  return { where: 'outside' };
}

/** Whether a local path the page asks for is the page's own to show. */
export async function placementOf(target: string, place: PageFolder): Promise<Placement> {
  if (!namedInside(target, place)) return { where: 'outside' };
  const real = await followLinks(target, place);
  if (real === null) return { where: 'missing' };
  if (!isWithin(place.realFolder, real, place.platform)) return { where: 'outside' };
  // The page shown inside itself adds nothing a reader would miss.
  if (isSamePath(real, place.page, place.platform)) return { where: 'missing' };
  const base = isWithin(place.folder, target, place.platform) ? place.folder : place.realFolder;
  return placeInFolder(
    stepsBelow(base, target, place.platform),
    stepsBelow(place.realFolder, real, place.platform),
    place
  );
}

/** True when the attorney chose to include this file beside the page. */
export function isIncluded(name: string, place: PageFolder): boolean {
  return isListed(name, place.included, place.platform);
}

/** True only for the page file itself (how the window's own load arrives). */
export async function isThePage(target: string, place: PageFolder): Promise<boolean> {
  if (!namedInside(target, place)) return false;
  const real = await followLinks(target, place);
  return real !== null && isSamePath(real, place.page, place.platform);
}
