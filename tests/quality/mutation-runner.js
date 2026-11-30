import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

// Deliberate, reviewable fault operators covering the most critical contracts.
// This is not a comprehensive mutation engine or a repository-wide score.
const generated = 'tests/unit/generated-consistency.test.js';
const destructive = 'tests/integration/destructive-concurrency.test.js';
const mutants = [
  ['ignore destructive validator', 'server/domain/edit-revision.js', 'expected !== undefined && expected !== deleteRevision(record, context)', 'false', generated],
  ['ignore assignment source', 'server/services/warehouse.js', 'expected[id] !== (data.assignments[id] ?? null)', 'false', destructive],
  ['ignore target occupancy revision', 'server/services/warehouse.js', 'requireDeleteRevision(shelf, input.targetRevision, warehouseDeletionContext(shelf, data));', 'void shelf;', destructive],
  ['omit file flush', 'shared/durable-files.js', 'fs.writeFileSync(fd, content);\n      fs.fsyncSync(fd);', 'fs.writeFileSync(fd, content);', 'tests/unit/durable-files.test.js'],
  ['skip journal replay', 'server/storage/collection-files.js', 'if (!matchesContent(destination, content)) writeDurableFile(destination, content);', 'if (false) writeDurableFile(destination, content);', generated],
  ['ignore warehouse capacity', 'server/services/warehouse.js', 'if (required <= shelf.capacity) return;', 'if (true) return;', destructive],
  ['do not drain active requests before restore', 'server/storage/restore-gate.js', 'await Promise.allSettled([...this.active]);', 'await Promise.resolve();', 'tests/unit/durable-files.test.js'],
  ['allow obsolete route to publish', 'public/js/resources/manager.js', 'const active = () => isAuthorized() && state.auth === session && sequence === generation && resourceRevision() === epoch && routeKey(state) === key;', 'const active = () => true;', 'tests/unit/resource-lifecycle.test.js'],
  ['bypass required login', 'server/services/auth.js', 'if (!store().loginRequired) return;', 'if (true) return;', destructive],
];
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-mutation-'));
const report = [];
const baselines = new Map();
function run(file) {
  const env = {...process.env};
  delete env.BACKUP_CONTROL_DIR;
  delete env.WHISKY_DATA_DIR;
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], {cwd: root, env, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024});
  return {status: result.status, error: result.error?.message, signal: result.signal, output: (result.stdout || '') + (result.stderr || '')};
}
try {
  for (const name of ['server', 'shared', 'public', 'tests', 'scripts', 'seed', 'worker', 'package.json', 'package-lock.json']) fs.cpSync(name, path.join(root, name), {recursive: true});
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'junction');
  for (const [name, file, before, after, tests] of mutants) {
    if (!baselines.has(tests)) baselines.set(tests, run(tests));
    const baseline = baselines.get(tests);
    if (baseline.status !== 0 || !/# pass [1-9]/.test(baseline.output)) {report.push({name, status: 'baseline-failed', baseline}); continue;}
    const target = path.join(root, file);
    const original = fs.readFileSync(target, 'utf8');
    if (original.split(before).length !== 2) {report.push({name, status: 'operator-not-unique'}); continue;}
    let result;
    try {
      fs.writeFileSync(target, original.replace(before, after));
      const syntax = spawnSync(process.execPath, ['--check', target], {encoding: 'utf8'});
      result = syntax.status === 0 ? run(tests) : {status: null, error: 'invalid mutation syntax', output: syntax.stderr};
    } finally {fs.writeFileSync(target, original);}
    // Infrastructure failures and timeouts cannot inflate the killed count.
    const status = result.status === 0 ? 'survived' : !result.error && !result.signal && /not ok \d+/.test(result.output) && /ERR_ASSERTION/.test(result.output) ? 'killed' : 'inconclusive';
    report.push({name, file, tests, status, result});
    console.log(`${status}: ${name}`);
  }
} finally {
  fs.rmSync(root, {recursive: true, force: true});
  fs.mkdirSync('test-artifacts', {recursive: true});
  fs.writeFileSync('test-artifacts/mutations.json', JSON.stringify({mutants: report}, null, 2));
}
if (report.length !== mutants.length || report.some(item => item.status !== 'killed')) process.exitCode = 1;
