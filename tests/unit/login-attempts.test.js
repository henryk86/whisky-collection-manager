import test from 'node:test';
import assert from 'node:assert/strict';
import {LoginAttemptLimiter} from '../../server/domain/login-attempts.js';

function reserveAttempt(limiter, address, username) {
  return limiter.reserve(address, username).finish ?? null;
}

test('parallel login reservations cannot lose failures or overbook the account budget', () => {
  let now = 1000;
  const limiter = new LoginAttemptLimiter(() => now);
  const address = '192.0.2.10';
  const reserve = () => reserveAttempt(limiter, address, 'admin');
  const first = Array.from({length: 4}, reserve);
  assert.ok(first.every(Boolean));
  assert.equal(reserve(), null, 'process-wide verification limit');
  // Finish in a different order from admission. All failures must be counted.
  first.reverse().forEach(finish => finish('failed'));
  const fifth = reserve();
  assert.ok(fifth);
  assert.equal(reserve(), null, 'the last available account slot is already reserved');
  fifth('failed');
  assert.equal(reserve(), null, 'five failed attempts lock the account/address pair');
  now += 59_999;
  assert.equal(reserve(), null);
  now++;
  const retry = reserve();
  assert.ok(retry);
  assert.equal(reserve(), null, 'only one retry after cooldown');
  retry('failed');
  assert.equal(reserve(), null);
  now += 5 * 60_000;
  assert.ok(reserve(), 'idle failure history eventually expires');
});

test('address budget includes failures against different and unknown usernames', () => {
  let now = 1000;
  const limiter = new LoginAttemptLimiter(() => now);
  const address = '192.0.2.11';
  for (let i = 0; i < 19; i++) {
    const finish = reserveAttempt(limiter, address, `account-${i}`);
    assert.ok(finish);
    finish('failed');
  }
  const last = reserveAttempt(limiter, address, 'other-account');
  assert.ok(last);
  assert.equal(reserveAttempt(limiter, address, 'yet-another-account'), null);
  last('failed');
  assert.equal(reserveAttempt(limiter, address, 'admin'), null);
  const otherAddress = reserveAttempt(limiter, '192.0.2.12', 'admin');
  assert.ok(otherAddress, 'unrelated direct peer is not locked out');
  otherAddress('accepted');
  now += 60_000;
  const retry = reserveAttempt(limiter, address, 'admin');
  assert.ok(retry);
  retry('accepted');
  // A success clears the account history, but not the address history.
  const probe = reserveAttempt(limiter, address, 'admin');
  assert.ok(probe);
  assert.equal(reserveAttempt(limiter, address, 'another'), null);
  probe('failed');
  assert.equal(reserveAttempt(limiter, address, 'another'), null);
});

test('successful and aborted verifications release reservations without discarding parallel failures', () => {
  const limiter = new LoginAttemptLimiter(() => 1000);
  const reserve = () => reserveAttempt(limiter, '192.0.2.13', 'admin');
  const success = reserve();
  const failed = reserve();
  const aborted = reserve();
  assert.ok(success && failed && aborted);
  failed('failed');
  success('accepted');
  aborted('aborted');
  aborted('failed'); // Completion is idempotent.
  for (let i = 0; i < 4; i++) {
    const next = reserve();
    assert.ok(next);
    next('failed');
  }
  const last = reserve();
  assert.ok(last, 'success reset the earlier account failure');
  assert.equal(reserve(), null);
  last('aborted');
  assert.ok(reserve(), 'an aborted KDF did not consume a failure');
});

test('in-flight reservations survive expiry and bound the total verification work', () => {
  let now = 1000;
  const limiter = new LoginAttemptLimiter(() => now);
  const reservations = Array.from({length: 4}, (_, i) => reserveAttempt(limiter, `192.0.2.${i}`, 'admin'));
  assert.ok(reservations.every(Boolean));
  now += 10 * 60_000;
  assert.equal(reserveAttempt(limiter, '192.0.2.100', 'other'), null);
  reservations[0]('aborted');
  const next = reserveAttempt(limiter, '192.0.2.100', 'other');
  assert.ok(next);
  next('accepted');
  reservations.slice(1).forEach(finish => finish('failed'));
});


test('failure bucket capacity is bounded and recovers after expiry', () => {
  let now = 1000;
  const limiter = new LoginAttemptLimiter(() => now);
  // Distinct addresses and account names create two buckets per failed login.
  for (let i = 0; i < 2048; i++) {
    const finish = reserveAttempt(limiter, `address-${i}`, 'admin');
    assert.ok(finish);
    finish('failed');
  }
  assert.equal(reserveAttempt(limiter, 'new-address', 'admin'), null);
  now += 5 * 60_000;
  const next = reserveAttempt(limiter, 'new-address', 'admin');
  assert.ok(next);
  next('accepted');
});


test('login retry advice distinguishes locks, pending work and bucket expiry', () => {
  let now = 1000;
  const limiter = new LoginAttemptLimiter(() => now);
  const address = '192.0.2.21';
  const attempts = Array.from({length: 4}, () => limiter.reserve(address, 'admin').finish);
  assert.ok(attempts.every(finish => typeof finish === 'function'));
  assert.deepEqual(limiter.reserve('192.0.2.22', 'admin'), {retryAfter: 1});
  attempts.forEach(finish => finish('failed'));
  const fifth = limiter.reserve(address, 'admin').finish;
  assert.ok(fifth);
  assert.deepEqual(limiter.reserve(address, 'admin'), {retryAfter: 1});
  fifth('failed');
  assert.deepEqual(limiter.reserve(address, 'admin'), {retryAfter: 60});
  now += 11_001;
  assert.deepEqual(limiter.reserve(address, 'admin'), {retryAfter: 49});
  now += 48_999;
  assert.ok(limiter.reserve(address, 'admin').finish);

  const full = new LoginAttemptLimiter(() => now);
  for (let i = 0; i < 2048; i++) full.reserve(`peer-${i}`, 'admin').finish('failed');
  assert.deepEqual(full.reserve('new-peer', 'admin'), {retryAfter: 300});
  now += 299_500;
  assert.deepEqual(full.reserve('new-peer', 'admin'), {retryAfter: 1});
  now += 500;
  assert.ok(full.reserve('new-peer', 'admin').finish);
});
