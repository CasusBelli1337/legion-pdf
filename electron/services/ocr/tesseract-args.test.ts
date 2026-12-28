import { describe, expect, it } from 'vitest';
import {
  OcrArgumentError,
  checkedDpi,
  checkedImagePath,
  checkedLanguage,
  installedLanguages,
  listedLanguages,
} from './tesseract-args';
import { tesseractArguments } from './tesseract-cli';

const HOSTILE_LANGUAGES: readonly unknown[] = [
  '../../../../Users/Public/evil',
  '..\\..\\evil',
  '/etc/passwd',
  'eng/../../x',
  '-c',
  '--tessdata-dir',
  'eng --psm 0',
  'eng\0',
  'ENG',
  'eng+',
  '+eng',
  'e',
  '',
  ' eng',
  'eng;calc',
  'script/Latin',
  `eng${'+eng'.repeat(8)}`,
  42,
  null,
  undefined,
  ['eng'],
];

describe('checkedLanguage', () => {
  it.each(HOSTILE_LANGUAGES)('refuses %j', (language) => {
    expect(() => checkedLanguage(language, null)).toThrow(OcrArgumentError);
  });

  it('accepts plain names and plus-joined names', () => {
    expect(checkedLanguage('eng', null)).toBe('eng');
    expect(checkedLanguage('chi_sim+eng', null)).toBe('chi_sim+eng');
  });

  it('refuses a well-formed language that is not installed', () => {
    expect(checkedLanguage('eng', ['eng', 'osd'])).toBe('eng');
    expect(() => checkedLanguage('spa', ['eng', 'osd'])).toThrow(/spa/);
    expect(() => checkedLanguage('eng+spa', ['eng'])).toThrow(/spa/);
    expect(() => checkedLanguage('eng', [])).toThrow(OcrArgumentError);
  });
});

describe('installedLanguages', () => {
  it('lists the .traineddata names and nothing else', () => {
    const list = (): string[] => ['eng.traineddata', 'osd.traineddata', 'configs', 'X.traineddata'];
    expect(installedLanguages('/bundle/tessdata', list)).toEqual(['eng', 'osd']);
  });

  it('answers null when the data folder is not known, and none when it cannot be read', () => {
    expect(installedLanguages(null)).toBeNull();
    expect(
      installedLanguages('/gone', () => {
        throw new Error('ENOENT');
      })
    ).toEqual([]);
  });
});

describe('checkedDpi', () => {
  it.each([0, -300, 69, 1201, 1e9, Number.NaN, Number.POSITIVE_INFINITY, '300', null])(
    'refuses %j',
    (dpi) => {
      expect(() => checkedDpi(dpi)).toThrow(OcrArgumentError);
    }
  );

  it('rounds to a whole number inside the range', () => {
    expect(checkedDpi(300)).toBe(300);
    expect(checkedDpi(299.6)).toBe(300);
  });
});

describe('checkedImagePath', () => {
  it.each(['-l', 'page-1.png', '--tessdata-dir=/x/a.png', '/tmp/a.txt', '/tmp/a\0.png', 7])(
    'refuses %j',
    (path) => {
      expect(() => checkedImagePath(path)).toThrow(OcrArgumentError);
    }
  );

  it('accepts the absolute .png this app writes', () => {
    expect(checkedImagePath('/tmp/librarius-ocr-abc/page-3.png')).toBe(
      '/tmp/librarius-ocr-abc/page-3.png'
    );
  });
});

describe('tesseractArguments (the last step before the spawn)', () => {
  const request = {
    command: 'tesseract',
    imagePath: '/tmp/librarius-ocr-abc/page-1.png',
    language: 'eng',
    dpi: 300,
    tessdataPrefix: null,
  };

  it('builds the fixed argument list', () => {
    expect(tesseractArguments(request)).toEqual([
      '/tmp/librarius-ocr-abc/page-1.png',
      'stdout',
      '-l',
      'eng',
      '--dpi',
      '300',
      'hocr',
    ]);
  });

  it('refuses a language that is a path (R5 low: ocr -l unvalidated)', () => {
    expect(() => tesseractArguments({ ...request, language: '../../evil' })).toThrow(
      OcrArgumentError
    );
  });

  it('refuses a DPI or an image path that is not what the app itself would pass', () => {
    expect(() => tesseractArguments({ ...request, dpi: 1e9 })).toThrow(OcrArgumentError);
    expect(() => tesseractArguments({ ...request, imagePath: '-psm' })).toThrow(OcrArgumentError);
  });
});

describe('a Tesseract with no data folder of its own', () => {
  it('is asked which languages it has, once', () => {
    let asked = 0;
    const run = (): string => {
      asked += 1;
      return 'List of available languages in "/usr/share/tessdata/" (3):\neng\nosd\nspa\n';
    };

    expect(listedLanguages('/qa/tesseract-a', run)).toEqual(['eng', 'osd', 'spa']);
    expect(listedLanguages('/qa/tesseract-a', run)).toEqual(['eng', 'osd', 'spa']);
    expect(asked).toBe(1);
  });

  it('answers null when it cannot be asked, so the shape check still stands alone', () => {
    const broken = (): string => {
      throw new Error('ENOENT');
    };

    expect(listedLanguages('/qa/tesseract-b', broken)).toBeNull();
  });

  it('refuses a language the binary did not list', () => {
    const listed = listedLanguages('/qa/tesseract-c', () => 'List of languages:\neng\n');

    expect(() => checkedLanguage('xx_notalanguage', listed)).toThrow(/no text recognition data/);
    expect(checkedLanguage('eng', listed)).toBe('eng');
  });
});
