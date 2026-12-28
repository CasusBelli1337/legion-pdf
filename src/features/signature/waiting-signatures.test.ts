import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PdfRect } from '@shared/types';
import type { PageOverlayContext, PageOverlayRenderer } from '@renderer/components/viewer';
import { waitingFields } from '@renderer/features/esign/use-waiting-fields';
import type { RequestField, RequestSigner } from '@renderer/features/esign/request-store';
import type { LivePlacement } from './placement-store';
import { waitingSignatures } from './use-waiting-signatures';

vi.mock('@renderer/components/viewer', () => ({ useViewerApi: () => null }));

const context = {
  page: 2,
  scale: 2,
  toLocalBox: ({ x, y, width, height }: PdfRect) => ({ left: x, top: y, width, height }),
} as unknown as PageOverlayContext;

function pageTwo(render: PageOverlayRenderer | null): string {
  return render === null ? '' : renderToStaticMarkup(createElement('div', null, render(context)));
}

const placementOn = (page: number): LivePlacement => ({
  id: `p${page}`,
  docId: 'd1',
  signature: {
    id: 'sig-1',
    label: 'Full signature',
    filePath: '/signatures/sig-1.png',
    dataUrl: 'data:image/png;base64,AAAA',
    widthPx: 300,
    heightPx: 100,
    createdAt: '2026-12-27T18:00:00.000Z',
  },
  page,
  at: { x: 100, y: 300 },
  widthPt: 90,
  heightPt: 30,
  withDate: false,
  dateFormat: 'us-short',
});

const SIGNER: RequestSigner = {
  id: 's1',
  docId: 'd1',
  name: 'Dana Whitlock',
  email: 'dana@whitlock.example',
};
const fieldOn = (page: number): RequestField => ({
  id: `f${page}`,
  docId: 'd1',
  signerId: 's1',
  kind: 'signature',
  page,
  rect: { x: 50, y: 60, width: 120, height: 24 },
  required: true,
});

describe('a placed signature while its panel is shut', () => {
  it('stays on its own page, where it was put, labelled as not saved', () => {
    const html = pageTwo(waitingSignatures(false, [placementOn(1), placementOn(2)]));
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain('left:100px;top:240px;width:180px;height:60px');
    expect(html).toContain('outline-dashed');
    expect(html.match(/Placed – not saved yet/g)).toHaveLength(1);
    // Off the paper, where it cannot hide words.
    expect(html).toMatch(/<span class="absolute bottom-full [^"]*">Placed – not saved yet/);
  });

  it('has no handles and is never in the way of a click', () => {
    const html = pageTwo(waitingSignatures(false, [placementOn(2)]));
    expect(html).not.toMatch(/pointer-events-auto|role="slider"|<button|cursor-move/);
  });

  it('is left to the panel while that is open', () => {
    expect(waitingSignatures(true, [placementOn(2)])).toBeNull();
    expect(waitingSignatures(false, [])).toBeNull();
  });
});

describe('a placed e-signature field while its panel is shut', () => {
  it('stays on its page with its signer’s name, and without handles', () => {
    const html = pageTwo(waitingFields(false, [SIGNER], [fieldOn(1), fieldOn(2)]));
    expect(html.match(/border-dashed/g)).toHaveLength(1);
    expect(html).toContain('Dana Whitlock');
    expect(html.match(/E-signature fields – not sent yet/g)).toHaveLength(1);
    expect(html).toMatch(/<span class="absolute bottom-full right-0 [^"]*">E-signature fields/);
    expect(html).not.toMatch(/pointer-events-auto|role="slider"|<button|cursor-move/);
  });

  it('is left to the panel while that is open', () => {
    expect(waitingFields(true, [SIGNER], [fieldOn(2)])).toBeNull();
  });
});
