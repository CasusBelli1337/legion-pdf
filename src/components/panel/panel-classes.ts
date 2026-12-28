// #seam:panel-kit
/**
 * The one look every tool panel and side panel shares: a type scale of six
 * roles, one control height, one style per kind of button, one spacing rule.
 * Panels take their classes from here (or from the primitives in
 * `panel-kit.tsx`, built on these) and never set a font size of their own:
 * `panel-drift.test.ts` fails a panel file that does. Before this file the
 * panels had drifted to 12 px body text in some and 14 px in others.
 *
 * The scale, smallest to largest:
 *   12 px  help, label        – a line under a control, the name over it (`text-xs`)
 *   13 px  body, item, heading, buttons and inputs (`text-ui`, tokens.css)
 *   14 px  title              – the tool's name in the pane header
 *   16 px  display            – the title of a page of text (About, Privacy)
 */

/** The panel type scale. Colour comes with the role, so a role reads the same everywhere. */
export const TYPE = {
  /** The title of a page of prose (About, Privacy). */
  display: 'text-base font-semibold leading-6 text-text-primary',
  /** The tool's name in the pane header. */
  title: 'text-sm font-semibold text-text-primary',
  /** A heading over a group of controls inside a panel. */
  heading: 'text-ui font-semibold leading-5 text-text-primary',
  /** What the panel says to the attorney. */
  body: 'text-ui leading-5 text-text-secondary',
  /** A thing the attorney picks or reads in a list: a checkbox's words, a row, a value. */
  item: 'text-ui leading-5 text-text-primary',
  /** A quieter line under a control or a heading. */
  help: 'text-xs leading-relaxed text-text-muted',
  /** The name over or beside a control. */
  label: 'text-xs font-medium text-text-secondary',
} as const;

/** One height for every text box, menu and button in a panel. */
const CONTROL_HEIGHT = 'h-8';

// min-h, not h: in the one place a label could still outgrow its row (a pane
// narrower than the words), it wraps rather than running out of its button.
// Rows of buttons use FIT_ROW so that never happens at a real pane width.
const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-md py-1 text-center ' +
  'leading-tight font-medium transition-colors duration-150 disabled:cursor-not-allowed';
const BUTTON_SHAPE = `${BUTTON_BASE} min-h-8 px-3 text-ui`;
const BUTTON_SMALL_SHAPE = `${BUTTON_BASE} min-h-7 px-2.5 text-xs`;

const BUTTON_FILL = {
  primary:
    'bg-brand-700 text-text-on-brand hover:bg-brand-600 disabled:bg-armory-interactive disabled:text-text-muted',
  secondary:
    'border border-armory-border-strong bg-armory-elevated text-text-primary hover:bg-armory-interactive disabled:border-armory-border disabled:bg-transparent disabled:text-text-muted disabled:hover:bg-transparent',
} as const;

/**
 * Three kinds of button, one job each. A panel has at most one primary: the
 * thing the panel is for. Danger is only for the step that destroys content.
 */
export const BUTTON = {
  primary: `${BUTTON_SHAPE} ${BUTTON_FILL.primary}`,
  secondary: `${BUTTON_SHAPE} ${BUTTON_FILL.secondary}`,
  danger: `${BUTTON_SHAPE} bg-danger text-text-on-danger hover:brightness-110 disabled:bg-armory-interactive disabled:text-text-muted disabled:hover:brightness-100`,
} as const;

export type ButtonKind = keyof typeof BUTTON;

/** The same two in a tight place: a card in a conversation, a one-line form. */
export const BUTTON_SMALL = {
  primary: `${BUTTON_SMALL_SHAPE} ${BUTTON_FILL.primary}`,
  secondary: `${BUTTON_SMALL_SHAPE} ${BUTTON_FILL.secondary}`,
} as const;

const FIELD_SHAPE =
  'w-full min-w-0 rounded-md border border-armory-border bg-armory-base px-2 text-ui ' +
  'text-text-primary placeholder:text-text-muted outline-none transition-colors duration-150 ' +
  'focus:border-armory-focus disabled:cursor-not-allowed disabled:text-text-muted';

/** A one-line text box, number box or drop-down. */
export const INPUT = `${CONTROL_HEIGHT} ${FIELD_SHAPE}`;

/** A box for more than one line. */
export const TEXTAREA = `${FIELD_SHAPE} py-1.5 leading-5`;

/** Checkboxes and radio buttons: one size, the brand colour when on. */
export const CHECK =
  'mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-brand-600 disabled:cursor-not-allowed';

const CHOICE_SHAPE = 'min-h-8 rounded-md py-1 text-ui leading-tight transition-colors duration-150';

/**
 * A row of choices that work like radio buttons drawn as buttons (corner,
 * alignment, tab). `on` is the chosen one.
 */
export const CHOICE = {
  base: `${CHOICE_SHAPE} min-w-0 px-2`,
  /** In a FIT_ROW, each as wide as its words: for labels too uneven for equal shares. */
  snug: `${CHOICE_SHAPE} min-w-max flex-auto px-1`,
  // A chosen option is outlined in the brand colour, not filled with it: the
  // filled maroon/purple belongs to the panel's one primary button.
  on: 'border border-brand-400 bg-armory-interactive font-medium text-text-primary',
  off: 'border border-armory-border text-text-secondary hover:bg-armory-interactive hover:text-text-primary',
} as const;

/**
 * A run of buttons or choices that never wraps a label onto a second line: two
 * (or three) share a row while each label fits its share, and a label too long
 * for its share takes the whole row, in order. CSS does the measuring – every
 * item starts at its share of the row but may not be narrower than its words –
 * so it holds at any pane width and in any font, and every row is one height.
 */
export const FIT_ROW = 'flex flex-wrap gap-1.5';
export const FIT_ITEM = {
  2: 'min-w-max flex-1 basis-[calc(50%_-_0.1875rem)]',
  3: 'min-w-max flex-1 basis-[calc(33.333%_-_0.25rem)]',
} as const;

/** Tabs inside a panel (Stamps, Request e-signatures). */
export const TAB = {
  base: 'rounded-md px-2 py-1 text-ui transition-colors duration-150',
  on: 'bg-armory-interactive font-medium text-text-primary',
  off: 'text-text-muted hover:bg-armory-interactive hover:text-text-primary',
} as const;

const LINK_TEXT =
  'rounded-sm text-xs font-medium text-brand-400 underline-offset-2 transition-colors ' +
  'duration-150 hover:underline disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline';

/** A small action that reads as a link: "Stamp page 4 instead", "Clear the list". */
export const LINK = `self-start ${LINK_TEXT}`;

/** The same beside other things in a row, placed as the row places them. */
export const LINK_IN_ROW = `shrink-0 ${LINK_TEXT}`;

/** A link inside a sentence: it keeps the sentence's size, and its line says it is one. */
export const LINK_INLINE =
  'rounded-sm break-words text-brand-400 underline underline-offset-2 hover:text-brand-500';

/** A row in a list the attorney picks from (marks, placed signatures, comments). */
export const ROW = {
  base: 'min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-ui transition-colors duration-150',
  on: 'bg-armory-interactive font-medium text-text-primary',
  off: 'text-text-secondary hover:bg-armory-interactive hover:text-text-primary',
} as const;

/** A small square button holding only an icon (remove a row, close). */
export const ICON_BUTTON =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted ' +
  'transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary ' +
  'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

/**
 * Spacing. A panel is padded 16 px with 20 px between its sections; inside a
 * section things sit 8 px apart, and a label sits 4 px over its control.
 */
export const SPACE = {
  panel: 'flex flex-col gap-5 p-4',
  section: 'flex flex-col gap-2',
  field: 'flex flex-col gap-1',
} as const;
