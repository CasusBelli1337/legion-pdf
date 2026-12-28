/** The values the request fixtures are built from. Fictional parties only. */

export const DOC = '3f0c1f0e-7a52-4c8e-9a51-0d6f3c1b2a44';
export const REQUEST = '9b2d6c1a-0f3e-4d5b-8c7a-1e2f3a4b5c6d';
export const TOKEN = `pt_${'A'.repeat(32)}`;
export const OTHER_TOKEN = `pt_${'b'.repeat(32)}`;

export const RECT = { x: 72, y: 600, width: 180, height: 14 };
export const SIGNERS = [
  { id: 'signer-1', name: 'Daniel R. Ashford', email: 'dashford@example.com' },
];
export const FIELDS = [
  {
    id: 'field-1',
    kind: 'signature' as const,
    signerId: 'signer-1',
    page: 2,
    rect: RECT,
    required: true,
  },
  {
    id: 'field-2',
    kind: 'text' as const,
    signerId: 'signer-1',
    page: 2,
    rect: RECT,
    label: 'Title',
    required: false,
  },
];
export const MATCH = { page: 3, text: 'Ashford', index: 0, quads: [RECT] };
export const RECEIPT = {
  verified: true,
  pagesRebuilt: [3],
  instancesDestroyed: 2,
  survivingStrings: [],
  pagesStillCarryingText: [],
  terms: [{ text: 'Ashford', before: 2, remaining: 0, marked: 2 }],
  docId: DOC,
  carriers: [
    { kind: 'form-field' as const, term: 'Ashford', page: 1, where: 'the form field "Name"' },
  ],
  carryOver: {
    annotationsRemoved: [{ kind: 'comment' as const, page: 3, reason: 'quotes-term' as const }],
    infoKept: ['Title'],
    infoDropped: ['Author'],
    notCarried: ['Bookmarks were not carried over.'],
  },
};
export const BLOCK = {
  page: 1,
  rect: RECT,
  lines: [{ text: 'The parties agree', origin: { x: 72, y: 600 }, width: 180 }],
  text: 'The parties agree',
  font: {
    documentFont: 'Helvetica',
    sizePt: 12,
    colorHex: '#000000',
    bold: false,
    italic: false,
    designFamily: 'sans-serif' as const,
    reusable: true,
  },
  leadingPt: 14,
  alignment: 'left' as const,
  measure: { left: 72, right: 540 },
  angle: 0,
};
export const EXPORT = {
  format: 'png' as const,
  pages: '1-5, 8',
  dpi: 300,
  color: 'grayscale' as const,
};
export const DRAFT = {
  rating: 4 as const,
  topic: 'redaction' as const,
  words: 'Works well.',
  contactEmail: null,
};
export const CONTEXT = {
  windowWidth: 1400,
  windowHeight: 900,
  theme: 'light' as const,
  tool: 'redact',
  panel: null,
};
