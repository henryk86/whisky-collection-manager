/**
 * Resolves a root-relative static resource within the current immutable build.
 * Unversioned module URLs remain supported for component fixtures and legacy
 * direct resource consumers. API and private image paths must never use this.
 * @param {string} pathname Root-relative public or vendor asset path.
 * @return {string} URL path in the current build namespace, or original path.
 */
export function resourceUrl(pathname) {
  const match = new URL(import.meta.url).pathname.match(/^(\/build\/[a-f0-9]{64}\/)public\//);
  if (!match) return pathname;
  return match[1] + (pathname.startsWith('/vendor/') ? pathname.slice(1) : `public${pathname}`);
}
