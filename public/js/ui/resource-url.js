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

/**
 * Checks whether a failed module/template load belongs to a replaced build.
 * The check is only performed on failure, never during the normal startup path.
 * @param {() => Promise<Response>=} getCurrent Injectable build identity probe.
 * @param {string=} moduleUrl Current module URL, injectable for unit tests.
 * @return {Promise<boolean>} True only when the server confirms a different build.
 */
export async function isOutdatedBuild(getCurrent = () => fetch('/build/current', {cache: 'no-store'}), moduleUrl = import.meta.url) {
  const prefix = new URL(moduleUrl).pathname.match(/^(\/build\/[a-f0-9]{64}\/)/)?.[1];
  if (!prefix) return false;
  try {
    const response = await getCurrent();
    if (!response.ok) return false;
    const current = await response.text();
    return /^\/build\/[a-f0-9]{64}\/$/.test(current) && current !== prefix;
  } catch {return false;}
}

/**
 * Classifies a failed lazy asset load without changing ordinary errors or reloading a live form.
 * @param {Error} error Original module or model loading failure.
 * @return {Promise<Error & {code?: string}>} Original error or confirmed replaced-build error.
 */
export async function classifyBuildLoadError(error) {
  if (error.name !== 'AbortError' && await isOutdatedBuild()) return Object.assign(new Error('Application build expired', {cause: error}), {code: 'WCM_BUILD_EXPIRED'});
  return error;
}
