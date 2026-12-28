// A FICTIONAL mixed production, the kind a client forwards: an e-mail printout,
// a ledger, a landscape spreadsheet page and a cover memo – carrying what such
// files carry: reviewer comments, an attached spreadsheet, author metadata in
// the Info dictionary AND in XMP, a switched-off layer, and a layer that is
// hidden on screen but set to print. The two redacted terms are on the pages,
// in the comments, in the attachment (name and content) and in the metadata.
import { PDFDocument, PDFName, PDFOperator, PDFString, StandardFonts, rgb } from 'pdf-lib';

/** Text that must be GONE after Remove hidden information (it is on the switched-off layer). */
export const OFF_LAYER_MARKER = 'ZQX-OFF-LAYER privileged draft note';
/** Text that must STAY: its layer prints, so a reader of the paper copy sees it. */
export const PRINT_LAYER_MARKER = 'ZQX-PRINT-ONLY produced subject to protective order';
export const LAYER_PAGE = 4;

const DATE = new Date('2026-09-18T16:30:00Z');
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

function lines(page, font, rows, { x = 72, top = 720, size = 11, gap = 18 } = {}) {
  rows.forEach((row, index) => page.drawText(row, { x, y: top - index * gap, size, font }));
}

function xmp({ name, account }) {
  return `<?xpacket begin="${BYTE_ORDER_MARK}" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${name} production set – internal</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Marcus Ashe</rdf:li></rdf:Seq></dc:creator>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Account ${account} review copy</rdf:li></rdf:Alt></dc:description>
<xmp:CreatorTool>Fictional review platform 9</xmp:CreatorTool>
<pdf:Producer>Fictional review platform 9</pdf:Producer>
<xmpMM:History><rdf:Seq><rdf:li stEvt:action="saved" stEvt:softwareAgent="Fictional review platform 9" stEvt:when="2026-09-18T09:30:00-07:00"/></rdf:Seq></xmpMM:History>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}

function addMetadata(pdf, terms) {
  pdf.setTitle(`${terms.name} production set – internal`);
  pdf.setAuthor('Marcus Ashe');
  pdf.setSubject(`Account ${terms.account} review copy`);
  pdf.setKeywords(['privileged', terms.name]);
  pdf.setCreator('Fictional review platform 9');
  pdf.setProducer('Fictional review platform 9');
  pdf.setCreationDate(DATE);
  pdf.setModificationDate(DATE);
  const stream = pdf.context.stream(Buffer.from(xmp(terms), 'utf8'), {
    Type: 'Metadata',
    Subtype: 'XML',
  });
  pdf.catalog.set(PDFName.of('Metadata'), pdf.context.register(stream));
}

function comment(pdf, page, subtype, rect, contents, extra = {}) {
  const annotation = pdf.context.obj({
    Type: 'Annot',
    Subtype: subtype,
    Rect: rect,
    Contents: PDFString.of(contents),
    T: PDFString.of('M. Ashe'),
    M: PDFString.of("D:20260918093000-07'00'"),
    C: [1, 0.85, 0],
    ...extra,
  });
  const existing = page.node.Annots() ?? pdf.context.obj([]);
  existing.push(pdf.context.register(annotation));
  page.node.set(PDFName.of('Annots'), existing);
}

/** Two layers on one page: one switched off, one on-screen-off but printing. */
function addLayers(pdf, page, font) {
  const off = pdf.context.register(
    pdf.context.obj({ Type: 'OCG', Name: PDFString.of('Draft notes') })
  );
  const printOnly = pdf.context.register(
    pdf.context.obj({
      Type: 'OCG',
      Name: PDFString.of('Print only notes'),
      Usage: { View: { ViewState: 'OFF' }, Print: { PrintState: 'ON' } },
    })
  );
  pdf.catalog.set(
    PDFName.of('OCProperties'),
    pdf.context.obj({
      OCGs: [off, printOnly],
      D: {
        Order: [off, printOnly],
        OFF: [off],
        AS: [
          { Event: 'View', Category: ['View'], OCGs: [printOnly] },
          { Event: 'Print', Category: ['Print'], OCGs: [printOnly] },
        ],
      },
    })
  );
  page.node
    .Resources()
    .set(PDFName.of('Properties'), pdf.context.obj({ LOff: off, LPrint: printOnly }));
  const layered = (layer, text, y) => {
    page.pushOperators(PDFOperator.of('BDC', [PDFName.of('OC'), PDFName.of(layer)]));
    page.drawText(text, { x: 72, y, size: 11, font, color: rgb(0.1, 0.1, 0.5) });
    page.pushOperators(PDFOperator.of('EMC'));
  };
  layered('LOff', OFF_LAYER_MARKER, 560);
  layered('LPrint', PRINT_LAYER_MARKER, 520);
}

function emailPage(pdf, font, { name, account }) {
  const page = pdf.addPage([612, 792]);
  lines(page, font, [
    'From: Marcus Ashe <marcus@vanterpool-ashe.example>',
    'To: Priya N. Vanterpool <priya@vanterpool-ashe.example>',
    'Sent: Thursday, September 17, 2026 4:12 PM',
    `Subject: ${name} statement`,
    '',
    'Priya,',
    `The credit union confirmed that Dana ${name} opened the account in 2019.`,
    `The number on the March statement is ${account}. I flagged the two large`,
    'entries on the ledger (next page). Nothing here is privileged, but her name',
    'and the account number need to come out before this goes to the court.',
    '',
    'Marcus',
  ]);
  comment(
    pdf,
    page,
    'Text',
    [470, 690, 490, 710],
    `Confirm ${name} is a nonparty before filing. Acct ${account}.`,
    { Name: 'Comment' }
  );
}

function ledgerPage(pdf, mono, { name, account }) {
  const page = pdf.addPage([612, 792]);
  const rows = [
    'SALLOWMERE CREDIT UNION (fictional)          STATEMENT',
    `Account ${account}      Member: Dana ${name}`,
    '',
    'Date        Description                         Amount      Balance',
    '03/02/2024  Payroll deposit                    4,210.00     9,880.14',
    `03/09/2024  Transfer ${account}       1,500.00     8,380.14`,
    '03/15/2024  Vendor refund - harness assembly  12,400.00    20,780.14',
    `03/28/2024  Withdrawal - D. ${name}        12,000.00     8,780.14`,
  ];
  lines(page, mono, rows, { size: 10 });
  comment(
    pdf,
    page,
    'Highlight',
    [72, 608, 540, 622],
    `${name} withdrawal – ask about this at deposition`,
    {
      QuadPoints: [72, 622, 540, 622, 72, 608, 540, 608],
    }
  );
}

function spreadsheetPage(pdf, mono, { name, account }) {
  const rows = [
    'Vendor refunds 2024 (exported from spreadsheet)',
    '',
    'Row  Vendor                 Invoice     Refund      Paid to',
    `  1  Kestrel Harness Co.    KH-20417    12,400.00   ${account}`,
    '  2  Kestrel Harness Co.    KH-20488     3,150.00   operating account',
    `  3  Delmar Plastics        DP-7731      1,980.00   ${name}, D.`,
  ];
  lines(pdf.addPage([792, 612]), mono, rows, { top: 540, size: 10 });
}

function memoPage(pdf, font) {
  const page = pdf.addPage([612, 792]);
  lines(page, font, [
    'PRODUCTION COVER MEMO',
    '',
    'Documents HALV-0001 through HALV-0003 are produced in response to',
    'Request for Production No. 14. No documents are withheld.',
  ]);
  addLayers(pdf, page, font);
}

/** The production's bytes. `name` and `account` are the terms the proof redacts. */
export async function productionPdf(terms) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  emailPage(pdf, font, terms);
  ledgerPage(pdf, mono, terms);
  spreadsheetPage(pdf, mono, terms);
  memoPage(pdf, font);
  const sheet = Buffer.from(`member,account\nDana ${terms.name},${terms.account}\n`, 'utf8');
  await pdf.attach(sheet, `${terms.name} ledger ${terms.account}.csv`, {
    mimeType: 'text/csv',
    description: `Ledger export for ${terms.name}`,
    creationDate: DATE,
    modificationDate: DATE,
  });
  addMetadata(pdf, terms);
  return pdf.save({ useObjectStreams: false });
}
