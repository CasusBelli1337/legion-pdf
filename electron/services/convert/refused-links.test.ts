import { describe, expect, it } from 'vitest';
import { RefusedLinks } from './refused-links';

describe('what a converted page was refused, as the attorney reads it', () => {
  it('says nothing when nothing was left out', () => {
    const refused = new RefusedLinks();
    refused.add('unseen', 'file:///home/ashford/matter/missing.png');
    // Named one by one in local-files.ts, so not counted here as well.
    refused.add('beside', 'file:///home/ashford/matter/scan.png');

    expect(refused.notes()).toEqual([]);
  });

  it('counts each address once, however often it was asked for', () => {
    const refused = new RefusedLinks();
    refused.add('outside', 'file:///etc/passwd');
    refused.add('outside', 'file:///etc/passwd');
    refused.add('outside', 'file:///home/ashford/other/secret.txt');
    refused.add('outside', 'file:///home/ashford/other/photo.png');

    expect(refused.notes()).toEqual(['3 linked items elsewhere on this computer were not loaded.']);
  });

  it('names each kind, most telling first, with the verb agreeing', () => {
    const refused = new RefusedLinks();
    refused.add('internet', 'https://tracker.example.com/pixel.gif');
    refused.add('internet', 'https://fonts.example.com/font.woff2');
    refused.add('frame', 'file:///etc/passwd');
    refused.add('outside', 'file:///home/ashford/other/photo.png');

    expect(refused.notes()).toEqual([
      '1 linked item elsewhere on this computer was not loaded.',
      '1 framed page or embedded object was not loaded.',
      '2 linked items from the internet were not loaded.',
    ]);
  });
});
