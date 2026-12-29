import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { inside, sheetBytes } from '../ops/visible-frame.testkit';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { fakePageRaster } from './raster.testkit';

const plain = { x: 0, y: 0, width: 320, height: 550 };
const inset = { x: 20, y: 40, width: 260, height: 410 };

// SHA-256 of the complete serialized PDFs on 62910d176a3da2df29ad4fe312cb255f5bed452c.
it('keeps ordinary files byte identical for absent and inset crops', async () => {
  const digests: string[] = [];
  for (const rotation of [0, 90, 180, 270, -90, 450]) {
    for (const crop of [plain, inset]) {
      const bytes = await sheetBytes(
        { name: 'ordinary', rotation, ...(crop === inset ? { crop: inside } : {}) },
        (p) => p.drawText('Dune', { x: 42, y: 320, size: 14 })
      );
      const ports = {
        render: nodeRenderPort,
        rasterize: async () => fakePageRaster({ crop, rotation, dpi: 72, band: true }),
      };
      const { result } = await applyRedactions(
        bytes,
        {
          boxes: [{ id: 'a', page: 1, rect: { x: 35, y: 310, width: 160, height: 35 } }],
          dpi: 72,
          reOcr: false,
          verifyStrings: [],
        },
        ports
      );
      digests.push(createHash('sha256').update(result.bytes).digest('hex'));
    }
  }
  expect(digests).toMatchInlineSnapshot(`
    [
      "f74ed0c23f343c0c722af93cd5cbaace454841840e4903f71cea5baedd7c2386",
      "beefbab9729d8310f63ee130c03bcbbb4dd77196b889491af086300d6d5cd056",
      "3a999ff931456ee0dd4f47d20ea859083d11ecf8251dcd7fd235fc6e0ef24d72",
      "64a03b76e74dda700c39be0404474b66cd16ca2019f701ebf7a9a4e77adf980e",
      "36f6a5b1468d9d319286bc79fa8f040085f4386582e2f4ad57c61d238e1ee5f4",
      "0b7ac8ecf96eec5a974d5e440d9c74d070a6657d46b098bc9bb176bd211ec126",
      "923ea124a2c2a7f89696954098e677d6cfa92e48ad39dd5b7a6335cf33829ef8",
      "2da062852871a1f852e4c13b5e9ceec0de8ea2489042c11830607503a7477f30",
      "32fd48d5c0eb1b4e4dfa87ed2909decbe230852dd1bc19196acb9c6c8099cef0",
      "4e6136300761083962929f73c8340518ac0d9086edd9f80a0afb892232b9a53a",
      "01c1ff3e7c17b3a2d046898a215a2c1180ada49a67a7e94269f2370efa4645cf",
      "25941fb334644a5f08cc58220bb3dc878b4a9813019e085262f195a53a4b59ba",
    ]
  `);
});
