import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';

test('browser: shared photo loader validates local image dimensions and rejects broken images in both decoding modes', async () => {
  await session(async ({page, open}) => {
    await open();
    const result = await page.evaluate(async () => {
      const {loadPhotoImage} = await import(new URL('/js/features/media-io.js', document.baseURI).href);
      const {loadSourceImageUrl} = await import(new URL('/js/features/photo-editor/image-io.js', document.baseURI).href);
      const canvas = document.createElement('canvas');
      canvas.width = 3;
      canvas.height = 5;
      const data = canvas.toDataURL();
      const objectUrl = URL.createObjectURL(await new Promise(resolve => canvas.toBlob(resolve)));
      const proto = HTMLImageElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'decode');
      const cases = [];
      try {
        for (const fallback of [false, true]) {
          if (fallback) Object.defineProperty(proto, 'decode', {value: undefined, configurable: true});
          for (const url of [data, objectUrl]) {
            const image = await loadPhotoImage(url);
            const editor = await loadSourceImageUrl(url);
            cases.push([image.naturalWidth, image.naturalHeight, editor.naturalWidth, editor.naturalHeight]);
          }
          try {
            await loadPhotoImage('data:image/png;base64,invalid');
            cases.push('unexpected success');
          } catch {cases.push('rejected');}
        }
      } finally {
        if (descriptor) Object.defineProperty(proto, 'decode', descriptor);
        else delete proto.decode;
        URL.revokeObjectURL(objectUrl);
      }
      return cases;
    });
    assert.deepEqual(result, [[3, 5, 3, 5], [3, 5, 3, 5], 'rejected', [3, 5, 3, 5], [3, 5, 3, 5], 'rejected']);
  });
});


test('browser: the shared binary reader produces the same data URLs for files and photo-editor blobs', async () => {
  await session(async ({page, open}) => {
    await open();
    const result = await page.evaluate(async () => {
      const {readBlobAsDataUrl} = await import(new URL('/js/features/media-io.js', document.baseURI).href);
      const {readPhotoData} = await import(new URL('/js/features/photos.js', document.baseURI).href);
      const {blobAsDataUrl} = await import(new URL('/js/features/photo-editor/image-io.js', document.baseURI).href);
      const blob = new Blob([Uint8Array.of(0, 255, 17)], {type: 'image/png'});
      return Promise.all([readBlobAsDataUrl(blob, () => Error('read failed')), readPhotoData(blob), blobAsDataUrl(blob)]);
    });
    assert.deepEqual(result, Array(3).fill('data:image/png;base64,AP8R'));
  });
});
