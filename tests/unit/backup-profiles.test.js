import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProfile, validateRelativePath} from '../../server/services/backups.js';
import {dueSlot, repositoryFor} from '../../worker/backup-worker.js';
import {isBackupTargetPath, isBackupRemoteName} from '../../shared/backup-targets.js';

const valid = {
  name: 'Dropbox täglich',
  provider: 'dropbox',
  remote: 'my_dropbox',
  targetPath: 'whisky/backups',
  enabled: true,
  schedule: {frequency: 'daily', hour: 2, minute: 30, weekday: 0},
  retention: {daily: 7, weekly: 4, monthly: 12},
};

test(
  'backup profile: typed and bounded provider, schedule, retention, target',
  () => {
    assert.deepEqual(validateProfile(valid).schedule, valid.schedule);
    assert.equal(validateProfile(valid).format, 'zip');
    assert.throws(() => validateProfile({...valid, format: 'restic'}), /Format/);
    assert.throws(() => validateProfile({...valid, format: 'unknown'}), /Format/);
    assert.equal(validateProfile({...valid, provider: 'local', remote: 'ignored'}).remote, '');
    for (const targetPath of [
      '../etc',
      '/root',
      'usb/../secret',
      'usb//foo',
      '.',
      'x\\y',
      '.hidden',
      'usb/foo:',
      'foo/',
    ]) {
      assert.throws(() => validateRelativePath(targetPath), targetPath);
    }
    assert.throws(() => validateProfile({...valid, remote: 'my:other'}), /Rclone/);
    assert.throws(() => validateProfile({...valid, provider: 'unknown'}), /Anbieter/);
    assert.throws(
      () => validateProfile({
        ...valid, schedule: {
          ...valid.schedule,
          minute: 61,
        },
      }),
      /Minute/
    );
    assert.throws(
      () => validateProfile({
        ...valid, retention: {
          daily: 0, weekly: 0,
          monthly: 0,
        },
      }),
      /Aufbewahrung/
    );
  }
);

test(
  'backup scheduler is deterministic and respects weekly/hourly/daily slots in Berlin time',
  () => {
    const at0210 = new Date('2026-11-07T01:10:00.000Z'); // Saturday, Berlin 02:10
    const sat = {
      enabled: true,
      format: 'zip',
      schedule: {frequency: 'daily', hour: 2, minute: 0, weekday: 6},
    };
    assert.equal(dueSlot(sat, at0210), '2026-11-07');
    assert.equal(dueSlot({...sat, schedule: {...sat.schedule, hour: 3}}, at0210), null);
    assert.equal(
      dueSlot({...sat, schedule: {...sat.schedule, frequency: 'weekly', weekday: 6}}, at0210),
      '2026-11-07'
    );
    assert.equal(dueSlot({...sat, schedule: {...sat.schedule, frequency: 'weekly', weekday: 1}}, at0210), null);
    assert.equal(
      dueSlot({...sat, schedule: {...sat.schedule, frequency: 'hourly', minute: 10}}, at0210),
      '2026-11-07T02'
    );
    assert.equal(dueSlot({...sat, schedule: {...sat.schedule, frequency: 'hourly', minute: 11}}, at0210), null);
    assert.equal(dueSlot({...sat, enabled: false}, at0210), null);
    assert.equal(dueSlot({...sat, format: undefined}, at0210), null, 'legacy Restic schedule disabled');
  }
);

test(
  'Rclone repositories are isolated; local targets require mounted-drive marker',
  () => {
    assert.equal(repositoryFor(valid), 'rclone:my_dropbox:whisky/backups');
    // Marker guard: absent marker must fail rather than silently backing up to
    // host SD card.
    assert.throws(
      () => repositoryFor({...valid, provider: 'local', remote: ''}),
      error => error.backupJobCode === 'backup.errors.mountMarkerMissing'
    );
  }
);


test('server and worker independently reject unsafe backup targets with their existing error contracts', () => {
  const invalid = [null, 123, [], {}, '', '../etc', '/root', 'usb/../secret',
    'usb//foo', '.', 'x\\y', '.hidden', 'usb/.hidden', 'usb/foo:', 'foo/',
    'foo\nbar', 'usb/ä', 'a'.repeat(181)];
  for (const targetPath of invalid) {
    assert.equal(isBackupTargetPath(targetPath), false);
    assert.throws(() => validateRelativePath(targetPath), error => error.status === 400);
    for (const provider of ['local', 'dropbox']) {
      assert.throws(() => repositoryFor({...valid, provider, targetPath}),
        error => error.backupJobCode === 'backup.errors.invalidTargetPath');
    }
  }
  for (const targetPath of ['whisky', 'USB 1/whisky-backups_2026', 'a'.repeat(180), 'whisky/backups/2026']) {
    assert.equal(isBackupTargetPath(targetPath), true);
    assert.equal(validateRelativePath(targetPath), targetPath);
    assert.equal(repositoryFor({...valid, targetPath}), `rclone:${valid.remote}:${targetPath}`);
  }
  assert.equal(validateRelativePath('  whisky/backups  '), 'whisky/backups');
  assert.equal(repositoryFor({...valid, targetPath: '  whisky/backups  '}), 'rclone:my_dropbox:  whisky/backups  ');
  assert.throws(() => validateProfile({...valid, provider: 'local', targetPath: 'usb'}),
    error => error.code === 'api.errors.localBackupDestinationMustIncludeADriveAndFolderEGUsbWhiskyBackups');
  assert.throws(() => validateProfile({...valid, provider: 'local', targetPath: 'usb/backups/2026'}),
    error => error.code === 'api.errors.localBackupDestinationMustIncludeADriveAndFolderEGUsbWhiskyBackups');
});

test('server and worker share Rclone connection syntax without changing normalization or local profiles', () => {
  for (const remote of [null, 123, [], {}, '', '_remote', '-remote', 'remote:name', 'remote/name', 'remote name', 'remote\nname', 'a'.repeat(51)]) {
    assert.equal(isBackupRemoteName(remote), false);
    assert.throws(() => validateProfile({...valid, remote}), error => error.status === 400);
    assert.throws(() => repositoryFor({...valid, remote}), error => error.backupJobCode === 'backup.errors.invalidRcloneRemote');
  }
  for (const remote of ['A', 'my_backup-2026', 'A'.repeat(50)]) {
    assert.equal(isBackupRemoteName(remote), true);
    assert.equal(validateProfile({...valid, remote}).remote, remote);
    assert.equal(repositoryFor({...valid, remote}), `rclone:${remote}:${valid.targetPath}`);
  }
  assert.equal(validateProfile({...valid, remote: '  my_dropbox  '}).remote, 'my_dropbox');
  assert.throws(() => repositoryFor({...valid, remote: '  my_dropbox  '}),
    error => error.backupJobCode === 'backup.errors.invalidRcloneRemote');
  assert.equal(validateProfile({...valid, provider: 'local', remote: 'not:a:remote'}).remote, '');
});
