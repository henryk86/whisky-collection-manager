/** Resolves the official browser image from the exact npm dependency lock. */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const declared = pkg.devDependencies['playwright-core'];
const version = lock.packages['node_modules/playwright-core'].version;
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(lock.packages[''].devDependencies['playwright-core'], declared);
assert.equal(version, declared);
process.stdout.write(`mcr.microsoft.com/playwright:v${version}-noble\n`);
