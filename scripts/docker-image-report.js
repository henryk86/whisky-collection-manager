/** Read-only registry diagnostics; compressed layer sizes, not local disk use. */
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const digestPattern = /^sha256:[a-f0-9]{64}$/;
const architectures = ['amd64', 'arm64'];

/**
 * Reads a JSON response from Docker Buildx without a shell or downloading layers.
 * @param {string} reference GHCR tag or immutable digest.
 * @param {string} format Buildx Go template or raw manifest selector.
 * @return {*} Registry response.
 */
function inspect(reference, format) {
  const args = format === 'raw' ? ['--raw'] : ['--format', `{{json ${format}}}`];
  return JSON.parse(execFileSync('docker', ['buildx', 'imagetools', 'inspect', ...args, reference], {
    encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

/**
 * Validates a GHCR reference before passing it to Docker.
 * @param {string} reference Tag or digest reference.
 * @return {string} Repository without the tag or digest.
 */
function repository(reference) {
  const match = /^(ghcr\.io\/[a-z0-9._/-]+)(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})$/.exec(reference);
  if (!match) throw new Error('Expected a GHCR image tag or SHA-256 reference');
  return match[1];
}

/**
 * Validates a registry descriptor before using its size or digest.
 * @param {*} descriptor OCI descriptor.
 * @return {{digest: string, size: number}} Validated fields.
 */
function descriptorFields(descriptor) {
  if (!digestPattern.test(descriptor?.digest) || !Number.isSafeInteger(descriptor?.size) || descriptor.size < 0)
    throw new Error('Invalid registry descriptor');
  return {digest: descriptor.digest, size: descriptor.size};
}

/**
 * Extracts only Node base-image digests from BuildKit provenance, never build parameters.
 * @param {*} provenance Buildx provenance response (single or multi-platform).
 * @return {string[]} Unique recorded base-image references and digests.
 */
export function nodeBaseMaterials(provenance) {
  const result = new Set();
  /**
   * Traverses nested platform/predicate objects for Node image materials.
   * @param {*} value A provenance object or list.
   */
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (typeof value.uri === 'string' && /^pkg:docker\/(?:docker\.io\/)?(?:library\/)?node@[a-zA-Z0-9_.%?=&/-]+$/.test(value.uri) && digestPattern.test(`sha256:${value.digest?.sha256}`))
      result.add(`${value.uri} @sha256:${value.digest.sha256}`);
    Object.values(value).forEach(visit);
  }
  visit(provenance);
  return [...result].sort();
}

/**
 * Collects exact registry layer sizes and optional image-history metadata.
 * @param {string} reference GHCR release tag or immutable index digest.
 * @param {Function=} read Docker inspection adapter for offline tests.
 * @return {!Object} Architecture reports and separate attestation statistics.
 */
export function readImageReport(reference, read = inspect) {
  const repo = repository(reference);
  const index = read(reference, '.Manifest');
  if (!Array.isArray(index?.manifests)) throw new Error('Expected a multi-platform image index');
  const indexDescriptor = descriptorFields(index);
  if (reference.includes('@') && reference !== `${repo}@${indexDescriptor.digest}`)
    throw new Error('Registry index digest differs from the requested digest');
  const pinned = `${repo}@${indexDescriptor.digest}`;
  const images = {};
  const notices = [];
  for (const architecture of architectures) {
    const matching = index.manifests.filter(item => item.platform?.os === 'linux' && item.platform?.architecture === architecture && item.annotations?.['vnd.docker.reference.type'] !== 'attestation-manifest');
    if (matching.length !== 1) throw new Error(`Expected exactly one linux/${architecture} image manifest`);
    const child = descriptorFields(matching[0]);
    const childRef = `${repo}@${child.digest}`;
    const manifest = read(childRef, 'raw');
    if (!Array.isArray(manifest?.layers) || !manifest.layers.length) throw new Error(`No image layers for linux/${architecture}`);
    const layers = manifest.layers.map(item => ({...descriptorFields(item), command: 'unknown'}));
    let nodeVersion = 'unknown';
    try {
      const config = read(childRef, '.Image');
      const nodeEnv = config?.config?.Env?.find(item => /^NODE_VERSION=\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(item));
      if (nodeEnv) nodeVersion = nodeEnv.slice('NODE_VERSION='.length);
      const history = config?.history?.filter(item => item.empty_layer !== true);
      if (history?.length === layers.length)
        layers.forEach((layer, i) => {layer.command = String(history[i].created_by || 'unknown');});
      else notices.push(`Image history cannot be aligned with layers for linux/${architecture}.`);
    } catch {notices.push(`Image configuration unavailable for linux/${architecture}.`);}
    images[architecture] = {
      digest: child.digest,
      nodeVersion,
      layerBytes: layers.reduce((sum, layer) => sum + layer.size, 0),
      manifestBytes: child.size,
      configBytes: descriptorFields(manifest.config).size,
      layers,
    };
  }
  const attestations = index.manifests.filter(item => item.annotations?.['vnd.docker.reference.type'] === 'attestation-manifest');
  let attestationBytes = 0;
  let attestationComplete = true;
  for (const item of attestations) {
    try {
      const descriptor = descriptorFields(item);
      const manifest = read(`${repo}@${descriptor.digest}`, 'raw');
      if (!Array.isArray(manifest?.layers)) throw new Error('Invalid attestation');
      attestationBytes += descriptor.size + descriptorFields(manifest.config).size + manifest.layers.map(descriptorFields).reduce((sum, layer) => sum + layer.size, 0);
    } catch {attestationComplete = false;}
  }
  let bases = [];
  if (attestations.length) {
    try {bases = nodeBaseMaterials(read(pinned, '.Provenance'));}
    catch {notices.push('Base-image provenance unavailable.');}
  }
  return {reference, digest: indexDescriptor.digest, indexBytes: indexDescriptor.size, images,
    attestationCount: attestations.length, attestationBytes: attestationComplete ? attestationBytes : null,
    otherManifestCount: index.manifests.length - architectures.length - attestations.length, bases, notices};
}

/**
 * Formats bytes consistently as decimal MB and retains the exact byte count.
 * @param {number} bytes Byte count (may be signed for differences).
 * @return {string} Human-readable size.
 */
const size = bytes => `${(bytes / 1000000).toFixed(2)} MB (${bytes} B)`;

/**
 * Escapes untrusted image history for Markdown tables and prevents workflow-command injection.
 * @param {string} value Image metadata.
 * @return {string} Safe single-line Markdown text.
 */
const cell = value => String(value).replace(/[\x00-\x1f\x7f]/g, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '&#124;').replaceAll('`', '&#96;').slice(0, 500);

/**
 * Compares equal architectures, using compressed layer bytes exclusively for deltas.
 * @param {!Object} current Current registry report.
 * @param {!Object=} previous Previous published release, when available.
 * @return {string} Markdown diagnostics for CI and local use.
 */
export function renderImageReport(current, previous) {
  const lines = ['## Docker image sizes (registry, compressed layers)', '',
    `Current: ${current.reference} (${current.digest})`,
    `Previous: ${previous ? `${previous.reference} (${previous.digest})` : 'unavailable; no comparison'}`, '',
    '| Platform | Current | Previous | Delta | New layer bytes | Node (current / previous) |', '| --- | ---: | ---: | ---: | ---: | --- |'];
  for (const arch of architectures) {
    const now = current.images[arch];
    const before = previous?.images[arch];
    const delta = before ? now.layerBytes - before.layerBytes : null;
    const percent = before?.layerBytes ? delta / before.layerBytes * 100 : null;
    const oldDigests = new Set(before?.layers.map(layer => layer.digest) || []);
    const newLayers = new Map(now.layers.filter(layer => !oldDigests.has(layer.digest)).map(layer => [layer.digest, layer.size]));
    const newBytes = [...newLayers.values()].reduce((sum, bytes) => sum + bytes, 0);
    lines.push(`| linux/${arch} | ${size(now.layerBytes)} | ${before ? size(before.layerBytes) : 'n/a'} | ${delta === null ? 'n/a' : `${delta > 0 ? '+' : ''}${size(delta)}${percent === null ? '' : ` (${percent.toFixed(1)}%)`}`} | ${before ? size(newBytes) : 'n/a'} | ${now.nodeVersion} / ${before?.nodeVersion || 'n/a'} |`);
  }
  lines.push('');
  for (const arch of architectures) {
    const before = previous?.images[arch];
    const delta = before ? current.images[arch].layerBytes - before.layerBytes : 0;
    if (Math.abs(delta) >= 10000000 || (before?.layerBytes && Math.abs(delta) / before.layerBytes >= 0.1))
      lines.push(`**Warning:** linux/${arch} ${delta > 0 ? 'grew' : 'shrank'} by ${size(Math.abs(delta))}. Inspect changed layers; informational only.`);
  }
  for (const report of [current, previous].filter(Boolean)) {
    lines.push('', `### ${report.reference}`, '', `Index: ${size(report.indexBytes)}; attestation manifests: ${report.attestationCount}; attestation descriptor/blob sum: ${report.attestationBytes === null ? 'unknown' : size(report.attestationBytes)}; other manifests: ${report.otherManifestCount}.`, '',
      `Node base materials: ${report.bases.length ? report.bases.map(cell).join('; ') : 'not recorded / unavailable'}.`);
    for (const note of report.notices) lines.push(cell(note));
    for (const arch of architectures) {
      const image = report.images[arch];
      const oldDigests = new Set(report === current ? previous?.images[arch].layers.map(layer => layer.digest) || [] : []);
      lines.push('', `#### linux/${arch}: ${image.digest}`, '', `Manifest: ${size(image.manifestBytes)}; config: ${size(image.configBytes)}.`, '',
        '| Layer | Compressed bytes | Digest | In previous | Build instruction |', '| ---: | ---: | --- | --- | --- |');
      image.layers.forEach((layer, i) => lines.push(`| ${i + 1} | ${layer.size} | ${layer.digest} | ${report === current && previous ? (oldDigests.has(layer.digest) ? 'yes' : 'no') : 'n/a'} | ${cell(layer.command || 'unknown')} |`));
    }
  }
  lines.push('', 'New layer bytes count each distinct compressed layer digest absent from the previous release of the same architecture once. This estimates update transfer if all blobs from the previous release are available; it is not measured network traffic. Other cached blobs may reduce it, missing old blobs may increase it. Layer sizes exclude manifests/configuration/attestations. Docker inspect sizes and offline TAR.GZ sizes are separate measurements.', '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const current = readImageReport(process.argv[2] || '');
    let previous;
    if (process.argv[3]) {
      try {previous = readImageReport(process.argv[3]);}
      catch {console.warn('Previous release manifest could not be inspected; comparison unavailable.');}
    }
    process.stdout.write(renderImageReport(current, previous));
  } catch (error) {
    console.error('Docker image report unavailable:', error.message);
    process.exitCode = 1;
  }
}
