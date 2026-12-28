/**
 * What the product is called, as an attorney sees it. One constant so a rename
 * is one edit rather than a hunt through error messages.
 *
 * The places that CANNOT import this — package.json, electron-builder.yml, and
 * the <title> in src/index.html — carry the same string by hand. Change them
 * with this one.
 */
export const PRODUCT_NAME = 'Legion PDF';

/**
 * The public source code. The AGPL asks that the offer of the source be easy
 * to find, so About links here (and the releases page hangs off it).
 */
export const SOURCE_CODE_URL = 'https://github.com/CasusBelli1337/legion-pdf';

/**
 * The licenses of everything bundled (scripts/third-party-notices.mjs), as
 * electron-builder.yml installs it beside LICENSE.txt and the repo keeps it.
 */
export const NOTICES_FILE_NAME = 'THIRD-PARTY-NOTICES.txt';

/** The id this product's feedback is filed under (docs/references/feedback.md). */
export const FEEDBACK_PRODUCT_ID = 'legion-pdf';

/**
 * The monthly price, in US dollars, that Request e-signatures asks about while
 * this version cannot send documents out ("Would $12 a month be fair?"). The
 * one place it is written: the question and the recorded answer both read it.
 */
export const ESIGN_ASKED_PRICE_USD = 12;

/**
 * Where "Send feedback" posts a piece. Empty until the endpoint is live: a
 * piece then waits on the PC and the panel says so. Changing it later strands
 * nothing – a waiting piece goes to whatever address the running copy has.
 */
export const FEEDBACK_ENDPOINT = '';
