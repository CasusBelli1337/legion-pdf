/** Realistic `stamp:*`, `ocr:*`, `redact:*` and `ai:*` requests, as the renderer builds them. */

import type { InvokeChannel, InvokeRequest } from '@shared/ipc';
import { DOC, MATCH, OTHER_TOKEN, RECEIPT, RECT, REQUEST, TOKEN } from './fixture-values.testkit';

export const STAMP_AND_PIPELINE = {
  'stamp:bates': [
    DOC,
    {
      prefix: 'ASHFORD',
      startNumber: 1,
      padWidth: 6,
      suffix: '-CONF',
      pages: [1, 2],
      position: 'bottom-right',
      fontSize: 10,
      margin: 36,
      whiteBackingBox: true,
    },
  ],
  'stamp:exhibit': [
    DOC,
    {
      label: 'EXHIBIT A',
      pages: [1],
      position: 'bottom-center',
      fontSize: 14,
      margin: 36,
      bordered: true,
      bookmarkTitle: 'Exhibit A',
    },
  ],
  'stamp:slipSheet': [DOC, { label: 'Exhibit A', atPage: 1, position: 'center' }],
  'stamp:watermark': [
    DOC,
    {
      text: 'DRAFT',
      pages: [1],
      orientation: 'diagonal',
      opacity: 0.25,
      fontSize: 72,
      color: '#808080',
    },
  ],
  'stamp:pageNumbers': [
    DOC,
    {
      template: 'Page {n} of {total}',
      pages: [1, 2],
      placement: 'footer',
      alignment: 'center',
      fontSize: 10,
      margin: 36,
      startNumber: 1,
    },
  ],
  'stamp:signatureList': [],
  'stamp:signatureAddBytes': [new Uint8Array([137, 80, 78, 71]), 'My signature'],
  'stamp:signatureRemove': [DOC],
  'stamp:signaturePlace': [
    DOC,
    {
      signatureId: DOC,
      page: 2,
      at: { x: 100, y: 120 },
      widthPt: 160,
      heightPt: 48,
      withDate: true,
      dateFormat: 'MM/DD/YYYY',
    },
  ],
  'stamp:textBox': [
    DOC,
    {
      page: 1,
      at: { x: 72, y: 700 },
      text: 'Received',
      fontSize: 12,
      color: '#000000',
      maxWidthPt: 200,
      font: { family: 'times', bold: true },
      underline: false,
    },
  ],
  'stamp:whiteout': [DOC, { page: 1, rect: RECT, color: '#FFFFFF', removeCoveredText: true }],
  'stamp:highlight': [DOC, { page: 1, rects: [RECT], color: '#FFFF00' }],
  'ocr:detect': [DOC],
  'ocr:run': [DOC, { pages: [1, 2], language: 'eng', dpi: 300 }],
  'ocr:cancel': [DOC],
  'ocr:bulk': [[TOKEN, OTHER_TOKEN], { outputDir: TOKEN, overwrite: false }],
  'ocr:bulkPages': [[TOKEN, OTHER_TOKEN]],
  'ocr:bulkCancel': [],
  'redact:apply': [
    DOC,
    {
      boxes: [
        {
          id: 'mark-1',
          page: 3,
          rect: RECT,
          sourceMatch: MATCH,
          made: { revision: 0, page: 3 },
        },
        { id: 'mark-2', page: 3, rect: RECT, made: { revision: 0, page: 1 } },
      ],
      dpi: 300,
      reOcr: true,
      verifyStrings: ['Ashford'],
      keepQuotingComments: false,
      revision: 0,
    },
  ],
  'redact:verify': [DOC, ['Ashford']],
  'redact:saveReport': [
    { docId: DOC, sourceFileName: 'Deposition.pdf', receipt: RECEIPT, includeTerms: false },
  ],
  'ai:settings': [],
  'ai:setKey': ['anthropic', 'sk-ant-example-not-a-real-key'],
  'ai:clearKey': ['openai'],
  'ai:setModel': ['claude-opus-5-6'],
  'ai:cancel': [],
  'ai:ask': [
    {
      docId: DOC,
      messages: [{ role: 'user', content: 'Summarise the lease.' }],
      contextPages: [1, 2],
      maxTokens: 16000,
      documentText: '[Page 1]\nLease',
      contextLabel: 'pages 1-2 of 12',
      toolsEnabled: true,
    },
  ],
  'ai:toolDecision': [
    REQUEST,
    'toolu_01A9bCdEfGhIjKlMnOpQrStU',
    { verdict: 'approved', detail: 'Marked 12 instances on 4 pages.' },
  ],
} satisfies Partial<{ readonly [C in InvokeChannel]: InvokeRequest<C> }>;
