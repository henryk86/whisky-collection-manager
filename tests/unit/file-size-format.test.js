import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeLanguage} from '../../public/js/i18n/index.js';
import {formatFileSize, formatMiB} from '../../public/js/ui/format.js';

test('document sizes and backup progress use the current language and their existing unit conventions', async () => {
  const previous = globalThis.location;
  try {
    for (const [language, decimal] of [['de', '1,5'], ['en', '1.5']]) {
      globalThis.location = {search: `?lang=${language}`};
      await initializeLanguage(async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})}));
      const bytes = 1.5 * 1024 ** 2;
      assert.equal(formatMiB(bytes), decimal);
      assert.equal(formatFileSize(bytes), `${decimal} MB`);
      assert.equal(formatFileSize(0), '1 KB');
      assert.equal(formatFileSize(1025), '2 KB');
      assert.equal(formatFileSize(1024 ** 2), '1 MB');
      assert.equal(formatFileSize(NaN), '');
    }
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
    await initializeLanguage(async () => ({ok: true, json: async () => ({de: 'Deutsch', en: 'English'})}));
  }
});
