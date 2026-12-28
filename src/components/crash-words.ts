/** What the attorney reads, by how much of the window was lost. */
export const CRASH_WORDS = {
  tool: 'This tool stopped working. Your documents are still open and nothing in them was changed. Open the tool again, or carry on without it.',
  window:
    'Legion PDF could not draw its window. Your documents are still open, and unsaved work is still here. Press Try again to bring the window back, then save.',
} as const;

export type CrashScope = keyof typeof CRASH_WORDS;
