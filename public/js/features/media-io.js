import {t} from '../i18n/index.js';

/**
 * Decodes a trusted raster URL for pixel processing. Callers own object URL
 * lifetimes and choose the localized error for invalid image dimensions.
 * @param {string} url Local object URL, raster data URL or stored photo URL.
 * @param {string=} errorKey Locale key used if loading yields no valid dimensions.
 * @return {Promise<HTMLImageElement>} Decoded image with nonzero intrinsic dimensions.
 */
export async function loadPhotoImage(url, errorKey = 'errors.images.openFailed') {
  const image = new Image();
  image.decoding = 'async';
  image.crossOrigin = 'anonymous';
  if (typeof image.decode === 'function') {
    image.src = url;
    await image.decode();
  } else {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error(t(errorKey)));
      image.src = url;
    });
  }
  if (!image.naturalWidth || !image.naturalHeight) throw Error(t(errorKey));
  return image;
}

/**
 * Encodes a binary file for a JSON upload. The caller supplies its contextual
 * read error; all photo and document callers use the same FileReader path.
 * @param {Blob} blob Source binary data.
 * @param {() => Error} readError Error factory for a failed or aborted read.
 * @return {Promise<string>} Data URL containing the original bytes.
 */
export function readBlobAsDataUrl(blob, readError) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(readError());
    };
    reader.onerror = reader.onabort = () => reject(readError());
    reader.readAsDataURL(blob);
  });
}
