import { describe, expect, it } from 'vitest';
import { pathPieces } from './path-pieces';

describe('a folder path cut where a line may end', () => {
  it('ends every piece but the last on its separator, so the path joins back exactly', () => {
    const windows = 'C:\\Matters\\Ashford v. Halverson\\Discovery-Set-One';
    expect(pathPieces(windows)).toEqual([
      'C:\\',
      'Matters\\',
      'Ashford v. Halverson\\',
      'Discovery-Set-One',
    ]);
    expect(pathPieces(windows).join('')).toBe(windows);
  });

  it('handles forward slashes, a root, a UNC share and a trailing separator', () => {
    expect(pathPieces('/home/ashford/cases')).toEqual(['/', 'home/', 'ashford/', 'cases']);
    expect(pathPieces('\\\\server\\share\\x')).toEqual(['\\\\', 'server\\', 'share\\', 'x']);
    expect(pathPieces('C:\\')).toEqual(['C:\\']);
  });
});
