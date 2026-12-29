/**
 * Windows paths: case does not distinguish two files, and either slash reaches
 * the same one. Comparing the raw strings would open `C:\Matters\Dep.pdf` a
 * second time because Explorer sent it as `C:/Matters/dep.pdf`.
 */
export function samePath(left: string, right: string): boolean {
  const flatten = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
  return flatten(left) === flatten(right);
}
