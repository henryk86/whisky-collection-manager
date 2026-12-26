#!/usr/bin/env node
/**
 * Operator-only password recovery; requires write access to the persistent data
 * directory.
 */
import {resetAdminPassword} from '../server/services/auth.js';
try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--user' || !/^[a-z0-9._-]{3,32}$/.test(args[1]))) {
    throw Error('Usage: npm run auth:reset-admin -- --user <username>');
  }
  const result = await resetAdminPassword(args[1]);
  console.log(`New initial password for ${result.username}: ${result.password}`);
  console.log('This password must be changed at the next sign-in.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
