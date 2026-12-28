/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * The two bridge calls every Save, Close and export makes first
 * (`./document-work.ts`), answered for a main process that is changing nothing.
 */
export const AT_REST = {
  underway: (): Promise<string | null> => Promise.resolve(null),
  settled: (): Promise<void> => Promise.resolve(),
};
