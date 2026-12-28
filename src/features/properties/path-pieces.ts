/**
 * A path cut into the pieces a line may end after: each folder name keeps the
 * separator that follows it ("C:\", "Matters\", "Ashford"), so joining the
 * pieces gives the path back exactly.
 */
export function pathPieces(path: string): string[] {
  return path.match(/[^/\\]*[/\\]+|[^/\\]+$/g) ?? [path];
}
