// FICTIONAL exhibits for Combine, and a "production" file that carries hidden
// information (properties, XMP, a reviewer note, an attachment, white text,
// text off the page, a switched-off layer, a link) for Remove hidden information.
import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFOperator,
  rgb,
  fonts,
  centre,
  wrap,
  annotate,
  bookmarks,
  W,
  H,
} from './pleading.mjs';

function letterPage(pdf, f, head, paras, { top = 640 } = {}) {
  const p = pdf.addPage([W, H]);
  head.forEach(([text, font, size], i) => p.drawText(text, { x: 72, y: 720 - i * 16, size, font }));
  let y = top;
  for (const para of paras) {
    for (const row of wrap(f.roman, para, 11.5, 468)) {
      p.drawText(row, { x: 72, y, size: 11.5, font: f.roman });
      y -= 16;
    }
    y -= 10;
  }
  return p;
}

export async function makeAgreement() {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  const p = letterPage(
    pdf,
    f,
    [],
    [
      'This Supply Agreement is made on January 9, 2026, between Ashford Holdings LLC, a California limited liability company ("Buyer"), and Meridian Fabrication Corp., a Delaware corporation ("Supplier").',
      "1. Goods. Supplier shall manufacture and deliver 2,400 rolled-steel housings conforming to Buyer's drawing AH-220, revision C.",
      '2. Price. The price is $412.50 per housing, $990,000 in total. Buyer shall pay a deposit of $180,000 within sixty days of signing.',
      "3. Inspection. Buyer may inspect the goods at Supplier's plant on two business days' notice.",
      "4.1 Delivery point. Supplier shall deliver the goods to Buyer's warehouse at 14 Nowhere Lane, Sampleton, California.",
      '4.2 Delivery date. Supplier shall deliver all goods no later than April 14, 2026. Time is of the essence.',
      '4.3 Late delivery. If Supplier fails to deliver by the delivery date, Buyer may cancel this Agreement by written notice and Supplier shall return the deposit within ten days.',
    ],
    { top: 680 }
  );
  centre(p, f.bold, 'SUPPLY AGREEMENT', 14, 730, 72, 540);
  letterPage(
    pdf,
    f,
    [],
    [
      '9. Force majeure. A party is excused from performance only to the extent prevented by fire, flood, war or an act of government, and only if it gives written notice within ten days of the event. A shortage of materials is not force majeure.',
      '12. Entire agreement. This Agreement is the entire agreement of the parties and may be changed only in a writing signed by both.',
      '13. Governing law. California law governs this Agreement.',
      'ASHFORD HOLDINGS LLC                    MERIDIAN FABRICATION CORP.',
      'By: Dana Whitlock, Chief Operating Officer      By: Raymond T. Bexley, Operations Manager',
    ],
    { top: 720 }
  );
  pdf.setTitle('Supply Agreement');
  return pdf;
}

export async function makePurchaseOrder() {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  const p = pdf.addPage([W, H]);
  p.drawText('ASHFORD HOLDINGS LLC', { x: 72, y: 720, size: 15, font: f.sansBold });
  p.drawText('Purchase Order 4471', { x: 72, y: 700, size: 11, font: f.sans });
  const rows = [
    ['Date', 'January 12, 2026'],
    ['Supplier', 'Meridian Fabrication Corp.'],
    ['Item', 'Rolled-steel housing, drawing AH-220 rev. C'],
    ['Quantity', '2,400'],
    ['Unit price', '$412.50'],
    ['Total', '$990,000.00'],
    ['Deliver by', 'April 14, 2026 (Supply Agreement section 4.2)'],
  ];
  rows.forEach(([k, v], i) => {
    p.drawText(k, { x: 72, y: 660 - i * 24, size: 11, font: f.sansBold });
    p.drawText(v, { x: 200, y: 660 - i * 24, size: 11, font: f.sans });
  });
  pdf.setTitle('Purchase Order 4471');
  return pdf;
}

const EMAILS = [
  [
    'From: Raymond T. Bexley <rbexley@meridian-fab.example>',
    'To: Dana Whitlock <dwhitlock@ashford-holdings.example>',
    'Sent: Monday, April 13, 2026 5:47 PM',
    'Subject: RE: Housings - delivery tomorrow?',
  ],
  [
    'Dana,',
    'We will not make tomorrow. The mill has us on hold and I do not have a firm date for the steel. I expect to have an update by the end of next week.',
    'Ray',
  ],
];

export async function makeEmails() {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  letterPage(
    pdf,
    f,
    EMAILS[0].map((t) => [t, f.roman, 11.5]),
    EMAILS[1]
  );
  letterPage(
    pdf,
    f,
    [
      ['From: Dana Whitlock <dwhitlock@ashford-holdings.example>', f.roman, 11.5],
      ['To: Raymond T. Bexley <rbexley@meridian-fab.example>', f.roman, 11.5],
      ['Sent: Tuesday, April 21, 2026 9:02 AM', f.roman, 11.5],
      ['Subject: Supply Agreement - notice of cancellation', f.roman, 11.5],
    ],
    [
      'Ray,',
      'The delivery date in section 4.2 passed a week ago. Under section 4.3, Ashford cancels the Supply Agreement and asks that the $180,000 deposit be returned within ten days.',
      'Dana Whitlock',
    ]
  );
  pdf.setTitle('Meridian emails');
  return pdf;
}

function hiddenLayer(pdf, page, font) {
  const off = pdf.context.register(
    pdf.context.obj({ Type: 'OCG', Name: PDFString.of('Reviewer notes') })
  );
  pdf.catalog.set(
    PDFName.of('OCProperties'),
    pdf.context.obj({ OCGs: [off], D: { Order: [off], OFF: [off] } })
  );
  page.node.Resources().set(PDFName.of('Properties'), pdf.context.obj({ L0: off }));
  page.pushOperators(PDFOperator.of('BDC', [PDFName.of('OC'), PDFName.of('L0')]));
  page.drawText('Reviewer: hold back the April 13 email if we can argue it is not responsive.', {
    x: 72,
    y: 300,
    size: 10,
    font,
    color: rgb(0.6, 0, 0),
  });
  page.pushOperators(PDFOperator.of('EMC'));
}

/** A comment, white text, text off the page and a switched-off layer. */
function hideThings(pdf, page, f) {
  page.drawText('Internal: steel PO never placed - see credit hold memo.', {
    x: 72,
    y: 420,
    size: 10,
    font: f.roman,
    color: rgb(1, 1, 1),
  });
  page.drawText('Draft privilege log entry 14 - withheld', {
    x: 72,
    y: -40,
    size: 10,
    font: f.roman,
  });
  hiddenLayer(pdf, page, f.roman);
  annotate(pdf, page, {
    Subtype: 'Text',
    Rect: [500, 700, 520, 720],
    Open: false,
    Name: 'Comment',
    Contents: PDFString.of('Check with Ray before this goes out; he may not want the mill named.'),
    T: PDFString.of('J. Pruitt'),
    C: [1, 0.85, 0],
    M: PDFString.of("D:20261201093000-08'00'"),
  });
}

function setProperties(pdf) {
  pdf.setTitle('Meridian production - vendor correspondence');
  pdf.setAuthor('J. Pruitt');
  pdf.setSubject('Responsive to RFP No. 7 - review copy');
  pdf.setKeywords(['credit hold', 'privilege review']);
  pdf.setCreator('Fictional review platform 9');
}

export async function makeProduction() {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  const p1 = letterPage(
    pdf,
    f,
    EMAILS[0].map((t) => [t, f.roman, 11.5]),
    EMAILS[1]
  );
  hideThings(pdf, p1, f);
  const p2 = letterPage(
    pdf,
    f,
    [
      ['MERIDIAN FABRICATION CORP. - CREDIT HOLD NOTICE', f.bold, 12],
      ["From the mill's account desk, March 30, 2026", f.italic, 11],
    ],
    [
      "Meridian's account is on credit hold until the balance of $214,880.12 is paid. No new orders will be scheduled while the hold is in place.",
      'Questions: accounts@mill.example or https://mill.example/accounts',
    ]
  );
  annotate(pdf, p2, {
    Subtype: 'Link',
    Rect: [72, 560, 300, 574],
    Border: [0, 0, 0],
    A: { S: 'URI', URI: PDFString.of('https://mill.example/accounts?ref=meridian-hold-2026') },
  });
  await pdf.attach(
    new TextEncoder().encode('Custodian,Date\nR. Bexley,2026-11-20\n'),
    'collection-notes.csv',
    {
      mimeType: 'text/csv',
      description: 'Collection notes',
    }
  );
  bookmarks(pdf, [
    { title: 'Bexley email, April 13', page: 1 },
    { title: 'Credit hold notice', page: 2 },
  ]);
  setProperties(pdf);
  return pdf;
}
