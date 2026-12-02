import test from 'node:test';
import assert from 'node:assert/strict';
import {nodeBaseMaterials, readImageReport, renderImageReport} from '../../scripts/docker-image-report.js';

const repo = 'ghcr.io/example/wcm';
const digest = value => `sha256:${value.repeat(64)}`;

const blob = (value, size) => ({digest: digest(value), size});

const image = (value, architecture) => ({...blob(value, 500), platform: {os: 'linux', architecture}});
const attestation = {...blob('e', 400), platform: {os: 'unknown', architecture: 'unknown'}, annotations: {'vnd.docker.reference.type': 'attestation-manifest'}};
const index = {...blob('a', 1000), manifests: [image('b', 'amd64'), image('c', 'arm64'), attestation]};
const changedIndex = {...blob('f', 1000), manifests: [image('7', 'amd64'), image('8', 'arm64'), attestation]};

/**
 * Supplies deterministic registry descriptors and history without Docker or network access.
 * @param {Object=} options Fixture modifications.
 * @return {Function} Registry inspection adapter.
 */
function fixture(options = {}) {
  const selectedIndex = options.index || (options.growth ? changedIndex : index);
  return (ref, format) => {
    if (format === '.Manifest') return selectedIndex;
    if (format === '.Provenance') {
      assert.equal(ref, `${repo}@${selectedIndex.digest}`);
      if (options.missingProvenance) throw new Error('not available');
      return {'linux/amd64': {SLSA: {materials: [{uri: 'pkg:docker/node@26-bookworm-slim?platform=linux%2Famd64', digest: {sha256: 'd'.repeat(64)}}]}}};
    }
    if (ref === `${repo}@${attestation.digest}`) {
      if (options.missingAttestation) throw new Error('not available');
      assert.equal(format, 'raw');
      return {config: blob('1', 50), layers: [blob('2', 75)]};
    }
    const arch = ref === `${repo}@${selectedIndex.manifests[0].digest}` ? 'amd64' : ref === `${repo}@${selectedIndex.manifests[1].digest}` ? 'arm64' : null;
    assert.ok(arch, ref);
    if (format === 'raw') return {config: blob('3', 250), layers: [blob('4', 20000000), blob(options.growth ? (arch === 'amd64' ? '9' : '0') : (arch === 'amd64' ? '5' : '6'), (arch === 'amd64' ? 10000000 : 8000000) + (options.growth || 0))]};
    assert.equal(format, '.Image');
    if (options.missingConfig) throw new Error('not available');
    return {config: {Env: ['NODE_VERSION=26.1.0', 'TOKEN=private']}, history: options.badHistory ? [{created_by: 'not aligned'}] : [{created_by: 'ADD base'}, {created_by: 'ENV NODE_ENV=production', empty_layer: true}, {created_by: 'RUN npm ci | <tag>\n::error::not a command'}]};
  };
}

test('registry sizes are per architecture; index/config/provenance are not included in layer sums', () => {
  const report = readImageReport(`${repo}:v1.2.3`, fixture());
  assert.equal(report.images.amd64.layerBytes, 30000000);
  assert.equal(report.images.arm64.layerBytes, 28000000);
  assert.equal(report.images.amd64.configBytes, 250);
  assert.equal(report.indexBytes, 1000);
  assert.equal(report.attestationCount, 1);
  assert.equal(report.attestationBytes, 525);
  assert.equal(report.images.amd64.nodeVersion, '26.1.0');
  assert.equal(report.images.amd64.layers[1].command.startsWith('RUN npm ci'), true);
  assert.equal(report.bases.length, 1);
  const markdown = renderImageReport(report);
  assert.match(markdown, /30\.00 MB \(30000000 B\)/);
  assert.match(markdown, /28\.00 MB \(28000000 B\)/);
  assert.match(markdown, /Previous: unavailable/);
  assert.match(markdown, /npm ci &#124; &lt;tag&gt;/);
  assert.doesNotMatch(markdown, /TOKEN=private|\n::error::/);
});

test('comparison uses equal architectures, reports signed deltas and warns on growth', () => {
  const previous = readImageReport(`${repo}:v1.2.2`, fixture());
  const current = readImageReport(`${repo}@${changedIndex.digest}`, fixture({growth: 5000000}));
  const markdown = renderImageReport(current, previous);
  assert.match(markdown, /linux\/amd64 \| 35\.00 MB .*30\.00 MB .*\+5\.00 MB .*16\.7%/);
  assert.match(markdown, /linux\/arm64 \| 33\.00 MB .*28\.00 MB .*\+5\.00 MB .*17\.9%/);
  assert.match(markdown, /Warning:.*linux\/amd64 grew/);
  assert.match(renderImageReport(previous, current), /-5\.00 MB/);
  assert.match(renderImageReport(previous, current), /Warning:.*linux\/amd64 shrank/);
  assert.doesNotMatch(renderImageReport(previous, previous), /\*\*Warning:/);
  assert.match(markdown, /linux\/amd64 .*\| 15\.00 MB \(15000000 B\) \|/);
  assert.match(markdown, /linux\/arm64 .*\| 13\.00 MB \(13000000 B\) \|/);
  assert.match(markdown, new RegExp(`${digest('9')} \\| no`));
  assert.match(markdown, new RegExp(`${digest('4')} \\| yes`));
});

test('missing optional metadata never becomes a fake zero or breaks valid layer measurements', () => {
  const report = readImageReport(`${repo}:v1.2.3`, fixture({missingConfig: true, missingAttestation: true, missingProvenance: true}));
  assert.equal(report.attestationBytes, null);
  assert.equal(report.images.arm64.nodeVersion, 'unknown');
  assert.equal(report.images.arm64.layerBytes, 28000000);
  assert.equal(report.bases.length, 0);
  assert.match(renderImageReport(report), /attestation descriptor\/blob sum: unknown/);
  const bad = readImageReport(`${repo}:v1.2.3`, fixture({badHistory: true}));
  assert.equal(bad.images.amd64.layers[0].command, 'unknown');
  assert.ok(bad.notices.some(note => note.includes('cannot be aligned')));
});

test('invalid references, digest mismatches, missing or ambiguous platforms are rejected', () => {
  assert.throws(() => readImageReport('--help', fixture()), /GHCR image/);
  assert.throws(() => readImageReport(`${repo}@${digest('f')}`, fixture()), /index digest differs/);
  assert.throws(() => readImageReport(`${repo}:latest`, fixture({index: {...index, manifests: [image('b', 'amd64'), attestation]}})), /exactly one linux\/arm64/);
  assert.throws(() => readImageReport(`${repo}:latest`, fixture({index: {...index, manifests: [...index.manifests, image('d', 'amd64')]}})), /exactly one linux\/amd64/);
  assert.throws(() => readImageReport(`${repo}:latest`, fixture({index: {...index, size: -1}})), /Invalid registry descriptor/);
});

test('only well-formed Node provenance materials are retained across platforms', () => {
  const material = {uri: 'pkg:docker/docker.io/library/node@26-bookworm-slim?platform=linux%2Farm64', digest: {sha256: 'f'.repeat(64)}};
  const result = nodeBaseMaterials({one: {SLSA: {materials: [material, material, {uri: 'pkg:docker/alpine@latest', digest: material.digest}, {...material, digest: {sha256: 'bad'}}, {...material, uri: 'pkg:docker/node@26\n::error::'}]}}});
  assert.deepEqual(result, [`${material.uri} @${digest('f')}`]);
});

test('unchanged image size can still require a full update transfer; new digests are counted once', () => {
  const previous = readImageReport(`${repo}:v1.2.2`, fixture());
  const current = readImageReport(`${repo}:v1.2.3`, fixture());
  for (const arch of ['amd64', 'arm64']) {
    current.images[arch].layers[0].digest = digest('1');
    current.images[arch].layers[1].digest = digest('2');
  }
  const markdown = renderImageReport(current, previous);
  assert.match(markdown, /linux\/amd64 .*\| 0\.00 MB \(0 B\) \(0\.0%\) \| 30\.00 MB \(30000000 B\) \|/);
  assert.match(markdown, /linux\/arm64 .*\| 0\.00 MB \(0 B\) \(0\.0%\) \| 28\.00 MB \(28000000 B\) \|/);
  assert.doesNotMatch(markdown, /\*\*Warning:/);
  const image = current.images.amd64;
  image.layers.push({...image.layers[0]});
  image.layerBytes += image.layers[0].size;
  assert.match(renderImageReport(current, previous), /linux\/amd64 .*\| 30\.00 MB \(30000000 B\) \|/);
  assert.match(renderImageReport(previous, previous), /linux\/amd64 .*\| 0\.00 MB \(0 B\) \|/);
});
