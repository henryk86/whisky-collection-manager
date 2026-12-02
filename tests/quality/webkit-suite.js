import {spawnSync} from 'node:child_process';

// Real WebKit; never silently substitute Chromium or the local HTTP bridge.
const files = ['multi-device', 'resource-consistency', 'bottling-subtitle', 'bottling-completion', 'settings-help', 'photo-automation', 'photo-viewer-zoom', 'photos', 'warehouse', 'tastings', 'tasting-rating-comment'];
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...files.map(name => `tests/browser/${name}.test.js`)], {stdio: 'inherit', env: {...process.env, WHISKY_BROWSER_ENGINE: 'webkit', WHISKY_BROWSER_DOM_ONLY: 'false'}});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
