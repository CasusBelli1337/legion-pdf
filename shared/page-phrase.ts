/** Turns [2, 3, 7] into "pages 2, 3 and 7". A leaf module: the write path uses it. */
export function pagesPhrase(pages: readonly number[]): string {
  if (pages.length === 1) return `page ${pages[0] ?? ''}`;
  return `pages ${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1] ?? ''}`;
}
