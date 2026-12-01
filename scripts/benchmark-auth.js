/** @fileoverview Opt-in, isolated scrypt resource measurement using synthetic credentials. */
import {scrypt, randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {SCRYPT_OPTIONS} from '../server/domain/auth-store.js';

/**
 * Derives a throwaway password hash with the production KDF parameters.
 * @return {Promise<void>} Completion of a single synthetic credential check.
 */
function derive() {
  return new Promise((resolve, reject) => {
    scrypt('WCM synthetic benchmark password', randomBytes(16), 64, SCRYPT_OPTIONS, error => {
      if (error) reject(error); else resolve();
    });
  });
}

/**
 * Samples the process RSS while a bounded group of KDF operations runs.
 * Does not touch the live user database or login limits.
 * @param {number} concurrency Number of simultaneously submitted operations.
 * @return {Promise<{concurrency: number, durationMs: number, perOperationMs: number[], baselineMiB: number, peakMiB: number, deltaMiB: number}>} Group latency, individual latencies and sampled native memory use.
 */
async function measure(concurrency) {
  const baseline = process.memoryUsage.rss();
  let peak = baseline;
  const timer = setInterval(() => {peak = Math.max(peak, process.memoryUsage.rss());}, 10);
  const start = performance.now();
  try {
    const perOperationMs = await Promise.all(Array.from({length: concurrency}, async () => {
      const operationStart = performance.now();
      await derive();
      return Math.round(performance.now() - operationStart);
    }));
    return {concurrency, durationMs: Math.round(performance.now() - start), perOperationMs,
      baselineMiB: Math.round(baseline / 1048576), peakMiB: Math.round(peak / 1048576), deltaMiB: Math.round((peak - baseline) / 1048576)};
  } finally {clearInterval(timer);}
}
const concurrency = Number(process.argv[2] || 1);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) {
  console.error('Usage: node scripts/benchmark-auth.js [1|2|3|4]');
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({node: process.version, arch: process.arch, platform: process.platform,
    threadPoolSize: process.env.UV_THREADPOOL_SIZE || 'default (4)', options: SCRYPT_OPTIONS,
    ...await measure(concurrency)}, null, 2));
}
