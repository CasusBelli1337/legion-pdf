import { describe, expect, it } from 'vitest';
import { planEngine } from './engine';

describe('planEngine: whether this copy updates itself', () => {
  it('runs the release feed in the installed Windows app', () => {
    expect(planEngine({ isPackaged: true, platform: 'win32', devFeedUrl: undefined })).toEqual({
      kind: 'release',
      installer: 'nsis',
    });
  });

  it('runs it in the installed Mac app too, through the Mac installer', () => {
    expect(planEngine({ isPackaged: true, platform: 'darwin', devFeedUrl: undefined })).toEqual({
      kind: 'release',
      installer: 'mac',
    });
  });

  it('ignores a test feed in an installed copy, so nothing can re-point it', () => {
    const plan = planEngine({
      isPackaged: true,
      platform: 'win32',
      devFeedUrl: 'http://127.0.0.1:9/',
    });
    expect(plan).toEqual({ kind: 'release', installer: 'nsis' });
  });

  it('is silent in a development copy with no test feed (and in the QA driver)', () => {
    for (const devFeedUrl of [undefined, '', '   ']) {
      expect(planEngine({ isPackaged: false, platform: 'linux', devFeedUrl }).kind).toBe('off');
    }
  });

  it('uses a local test feed when one is given', () => {
    expect(
      planEngine({ isPackaged: false, platform: 'linux', devFeedUrl: 'http://127.0.0.1:8765' })
    ).toEqual({ kind: 'dev-feed', url: 'http://127.0.0.1:8765/' });
  });

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'not a url', 'ftp://host/'])(
    'refuses %s as a feed and stays off',
    (devFeedUrl) => {
      expect(planEngine({ isPackaged: false, platform: 'win32', devFeedUrl }).kind).toBe('off');
    }
  );

  it('stays off in an installed copy on a platform that does not ship', () => {
    expect(planEngine({ isPackaged: true, platform: 'linux', devFeedUrl: undefined }).kind).toBe(
      'off'
    );
  });
});
