/**
 * One realistic request per channel, shaped the way the renderer really builds
 * it (the call sites under src/). Fictional parties only.
 */

import type { InvokeChannel, InvokeRequest, SendChannel } from '@shared/ipc';
import type { SendArgs } from './contract';

import {
  BLOCK,
  CONTEXT,
  DOC,
  DRAFT,
  EXPORT,
  FIELDS,
  RECT,
  REQUEST,
  SIGNERS,
  TOKEN,
} from './fixture-values.testkit';
import { STAMP_AND_PIPELINE } from './valid-stamp-requests.testkit';

export { DOC, REQUEST, TOKEN } from './fixture-values.testkit';

type ValidRequests = { readonly [C in InvokeChannel]: InvokeRequest<C> };

const FILE_AND_OPS = {
  'file:openDialog': [],
  'file:open': [TOKEN],
  'file:read': [DOC],
  'file:readPart': [DOC, 1, 8_388_608],
  'file:save': [DOC],
  'file:saveAs': [DOC, 'Ashford v. Calloway - Motion.pdf'],
  'file:claimDrops': [[{ path: 'C:\\Matters\\Ashford\\Exhibit A.pdf', sha256: 'ab'.repeat(32) }]],
  'file:chooseFolder': [],
  'file:recent': [],
  'file:recentClear': [],
  'file:recentForget': [TOKEN],
  'file:close': [DOC],
  'file:undo': [DOC],
  'file:redo': [DOC],
  'file:undoState': [DOC],
  'file:signatures': [DOC],
  'file:underway': [DOC],
  'file:settled': [DOC],
  'convert:support': [],
  'ops:merge': [
    {
      sources: [{ docId: DOC }, { filePath: TOKEN }],
      preserveBookmarks: true,
      bookmarkEachFile: true,
    },
  ],
  'ops:split': [DOC, { ranges: ['1-30', '31-60'] }],
  'ops:reorder': [DOC, { order: [2, 1, 3] }],
  'ops:rotate': [DOC, { pages: [1], degrees: 90 }],
  'ops:delete': [DOC, { pages: [2] }],
  'ops:extract': [DOC, { pages: [1, 2], removeFromSource: false }],
  'ops:insertBlank': [DOC, { atPage: 1, count: 1, size: { width: 612, height: 792 } }],
  'ops:insertFrom': [DOC, { atPage: 4, sourceFilePath: TOKEN, sourcePages: [1, 2] }],
  'ops:bookmarksGet': [DOC],
  'ops:unseenText': [DOC],
  'ops:bookmarksSet': [
    DOC,
    [{ title: 'Exhibit A', page: 1, children: [{ title: 'Cover', page: 1, children: [] }] }],
  ],
  'ops:scrubMetadata': [
    DOC,
    {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: false,
      removeComments: true,
      remove: ['comments', 'hidden-text'],
    },
  ],
  'ops:inspectHidden': [DOC],
  'ops:cancelHidden': [DOC],
  'ops:flatten': [DOC, {}],
  'ops:fillForm': [
    DOC,
    {
      values: [
        { name: 'form1[0].Name[0]', value: 'Daniel R. Ashford' },
        { name: 'Agree', value: true },
      ],
    },
  ],
} satisfies Partial<ValidRequests>;

const REST = {
  'esign:createRequest': [
    DOC,
    {
      title: 'Engagement letter',
      message: 'Please sign.',
      requesterName: 'Daniel R. Ashford',
      requesterEmail: 'dashford@example.com',
      signers: SIGNERS,
      fields: FIELDS,
      delivery: 'outreach',
    },
  ],
  'esign:emailRequests': ['env_01HZX3K9'],
  'esign:status': ['env_01HZX3K9'],
  'esign:exportFillable': [DOC, { signers: SIGNERS, fields: FIELDS }],
  'esign:serviceStatus': [],
  'esign:setService': ['https://sign.example.com', 'key-0123456789'],
  'esign:clearService': [],
  'esign:mailStatus': [],
  'esign:setMail': [
    'https://mail.example.com/outreach',
    'token-0123456789',
    'dashford@example.com',
  ],
  'esign:clearMail': [],
  'app:print': [DOC],
  'app:openPath': [TOKEN],
  'app:showInFolder': [TOKEN],
  'app:openExternal': ['https://example.com/releases'],
  'app:version': [],
  'app:confirmClose': ['Motion.pdf', { edits: true, pendingMarks: 2 }],
  'update:getState': [],
  'update:check': [],
  'update:download': [],
  'update:install': [],
  'feedback:preview': [DRAFT, CONTEXT],
  'feedback:send': [DRAFT, CONTEXT],
  'feedback:status': [],
  'leave:survey': [DOC, 'esign'],
  'leave:allow': [DOC, 'print', true],
  'export:chooseOutput': ['docx', 'Motion.docx'],
  'export:plan': [DOC, { format: 'docx', outputPath: '', pages: '1-5' }],
  'export:run': [DOC, { ...EXPORT, outputPath: TOKEN, quality: 85, scanPictures: 'omit' }],
  'export:cancel': [DOC],
  'comments:list': [DOC],
  'comments:add': [
    DOC,
    {
      page: 1,
      quads: [RECT],
      quote: 'the closing date',
      text: 'Check this.',
      author: 'D. Ashford',
    },
  ],
  'comments:update': [DOC, { id: '12-0', text: 'Checked.' }],
  'comments:remove': [DOC, { id: 'p3-a2' }],
  'comments:exportSummary': [DOC, { format: 'docx', filter: '', expectedRows: 3 }],
  'edit:inspect': [DOC, { page: 1, at: { x: 100, y: 290 } }],
  'edit:blocks': [DOC, 1],
  'edit:replaceText': [DOC, { page: 1, block: BLOCK, text: 'The parties agreed', dryRun: true }],
  'edit:setCopies': [
    DOC,
    {
      changes: [{ kind: 'bookmark', id: '12 0 R', text: 'I. INTRODUCTION', proposed: 'I.' }],
      joinMark: 3,
    },
  ],
} satisfies Partial<ValidRequests>;

export const VALID_REQUESTS: ValidRequests = { ...FILE_AND_OPS, ...STAMP_AND_PIPELINE, ...REST };

export const VALID_SENDS: { readonly [C in SendChannel]: SendArgs<C> } = {
  'raster:response': [
    { requestId: REQUEST, png: new Uint8Array([137, 80]), widthPx: 2550, heightPx: 3300 },
  ],
  'layout:response': [{ requestId: REQUEST, layout: null, error: 'The page could not be read.' }],
  'app:exitResponse': [
    {
      requestId: REQUEST,
      kind: 'inventory',
      documents: [{ docId: DOC, edits: true, pendingMarks: 0 }],
    },
  ],
  'app:closeWindow': [],
};
