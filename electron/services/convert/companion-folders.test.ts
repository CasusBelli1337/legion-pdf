import { describe, expect, it } from 'vitest';
import { COMPANION_FOLDER_ENDINGS, companionFolderNames } from './companion-folders';

describe('the folder a browser saves beside a page', () => {
  it('is the page name without its extension, then a known ending', () => {
    const names = companionFolderNames('Exhibit A.html');

    for (const name of [
      'Exhibit A_files',
      'Exhibit A.files',
      'Exhibit A-Dateien',
      'Exhibit A_dateien',
      'Exhibit A_archivos',
      'Exhibit A_fichiers',
      'Exhibit A_file',
      'Exhibit A-filer',
    ]) {
      expect(names, name).toContain(name);
    }
    expect(names).toHaveLength(COMPANION_FOLDER_ENDINGS.length);
  });

  it('keeps every dot but the last in the page name', () => {
    expect(companionFolderNames('Ashford v. Vale.htm')).toContain('Ashford v. Vale_files');
    expect(companionFolderNames('statement')).toContain('statement_files');
    expect(companionFolderNames('.html')).toContain('.html_files');
  });

  it('never names the page folder itself or a bare ending', () => {
    for (const name of companionFolderNames('statement.html')) {
      expect(name.startsWith('statement')).toBe(true);
      expect(name.length).toBeGreaterThan('statement'.length);
      expect(name).not.toMatch(/[\\/]/);
    }
  });

  it('lists each ending once', () => {
    expect(new Set(COMPANION_FOLDER_ENDINGS).size).toBe(COMPANION_FOLDER_ENDINGS.length);
  });
});
