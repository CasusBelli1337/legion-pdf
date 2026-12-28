/**
 * The folder a browser writes beside a page on "Save page as – Web page,
 * complete": the page's name, then one of these endings ("Exhibit A.html" and
 * "Exhibit A_files"). It is the only place a converted page may read from
 * without the attorney being asked (page-folder.ts).
 *
 * The one table of endings. Sources:
 *  - Chrome, Edge and Chromium browsers write `_files` in every language.
 *  - Windows "connected files" (Microsoft Learn, "Managing the File System"):
 *    the endings Explorer, Internet Explorer and Office's "Save as Web Page"
 *    use, localized. That list is the first 22 entries, verbatim.
 *  - Firefox localizes the ending per language pack (`filesFolder`); most of
 *    its endings are on the Windows list already, and German Firefox writes
 *    `_dateien`, which is not.
 *  - Safari saves a single .webarchive file and writes no folder.
 *
 * Plain Node on purpose: no `electron` import (#seam:convert-electron-lazy).
 */

export const COMPANION_FOLDER_ENDINGS: readonly string[] = [
  '_archivos',
  '_arquivos',
  '_bestanden',
  '_bylos',
  '-Dateien',
  '_datoteke',
  '_dosyalar',
  '_elemei',
  '_failid',
  '_fails',
  '_fajlovi',
  '_ficheiros',
  '_fichiers',
  '-filer',
  '.files',
  '_files',
  '_file',
  '_fitxers',
  '_fitxategiak',
  '_pliki',
  '_soubory',
  '_tiedostot',
  '_dateien',
];

/** "Exhibit A.html" gives "Exhibit A"; a name with no extension is its own stem. */
function stemOf(pageFileName: string): string {
  const dot = pageFileName.lastIndexOf('.');
  return dot <= 0 ? pageFileName : pageFileName.slice(0, dot);
}

/** Every folder name that counts as this page's own companion folder. */
export function companionFolderNames(pageFileName: string): string[] {
  const stem = stemOf(pageFileName);
  return COMPANION_FOLDER_ENDINGS.map((ending) => `${stem}${ending}`);
}
