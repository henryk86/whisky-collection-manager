import test from 'node:test';
import assert from 'node:assert/strict';
import {readBlobAsDataUrl} from '../../public/js/features/media-io.js';

test('shared binary reader preserves bytes and reports contextual failures and aborts', async () => {
  const previous = globalThis.FileReader;
  const file = new Blob([Uint8Array.of(0, 255, 17)], {type: 'application/octet-stream'});
  let outcome = 'success';
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      if (outcome === 'error') return this.onerror();
      if (outcome === 'abort') return this.onabort();
      this.result = outcome === 'invalid' ? null : `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
      this.onload();
    }
  };
  try {
    const error = Error('contextual read failure');
    assert.equal(await readBlobAsDataUrl(file, () => error), 'data:application/octet-stream;base64,AP8R');
    for (outcome of ['error', 'abort', 'invalid']) {
      await assert.rejects(readBlobAsDataUrl(file, () => error), actual => actual === error);
    }
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});
