/**
 * Identifies the no-symbol error emitted by the pinned html5-qrcode decoder.
 * Do not retry unrelated image, camera or infrastructure failures.
 * @param {unknown} error Rejected decoder error.
 * @return {boolean} Whether a different scan orientation may help.
 */
function isNoCodeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return /^(?:[\w]+: )?No MultiFormat Readers were able to detect the code\.$/.test(message);
}

/**
 * Produces a lossless, opaque image at a different right-angle orientation.
 * Small QR images retain their original pixels; large photographs are bounded
 * to avoid allocating another full-resolution image for each fallback.
 * @param {HTMLImageElement} image Decoded source image.
 * @param {number} turns Number of clockwise quarter turns (1, 2 or 3).
 * @return {Promise<File>} Rotated PNG for a new decoder attempt.
 */
function rotatedFile(image, turns) {
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = turns === 2 ? width : height;
  canvas.height = turns === 2 ? height : width;
  const context = canvas.getContext('2d', {alpha: false});
  if (!context) throw Error('QR fallback canvas unavailable');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (turns === 1) context.setTransform(0, 1, -1, 0, height, 0);
  else if (turns === 2) context.setTransform(-1, 0, 0, -1, width, height);
  else context.setTransform(0, -1, 1, 0, 0, width);
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(new File([blob], 'pairing-rotated.png', {type: 'image/png'}));
      else reject(Error('QR fallback image encoding failed'));
    }, 'image/png');
  });
}

/**
 * Decodes an actual pairing image. If the detector cannot locate a symbol,
 * tries the other three right-angle orientations of the same pixels rather
 * than substituting a pairing code or repeating an identical decoder call.
 * @param {Pick<WcmScannerEngine, 'scanFile'>} engine QR image decoder.
 * @param {File} file Original uploaded image.
 * @param {boolean} showImage Whether to display the image in the reader.
 * @param {function(): boolean=} isCurrent Whether this scan is still active.
 * @return {Promise<string|undefined>} Actual decoded text, or undefined if superseded.
 */
export async function scanPairingImage(engine, file, showImage, isCurrent = () => true) {
  if (!isCurrent()) return undefined;
  let lastError;
  try {
    const value = await engine.scanFile(file, showImage);
    return isCurrent() ? value : undefined;
  }
  catch (error) {
    if (!isCurrent()) return undefined;
    if (!isNoCodeError(error)) throw error;
    lastError = error;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    for (const turns of [1, 2, 3]) {
      if (!isCurrent()) return undefined;
      const rotated = await rotatedFile(image, turns);
      if (!isCurrent()) return undefined;
      try {
        const value = await engine.scanFile(rotated, showImage);
        return isCurrent() ? value : undefined;
      }
      catch (error) {
        if (!isCurrent()) return undefined;
        if (!isNoCodeError(error)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }
  catch (error) {
    if (!isCurrent()) return undefined;
    throw error;
  }
  finally {
    URL.revokeObjectURL(url);
  }
}
