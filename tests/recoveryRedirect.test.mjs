import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRecoveryRedirect } from '../src/lib/recoveryRedirect.js';
test('hosted recovery returns to current HTTPS application', () => {
  assert.equal(resolveRecoveryRedirect('https://reflink-yobe.vercel.app'), 'https://reflink-yobe.vercel.app/');
});
test('local preview requires explicit HTTPS recovery destination', () => {
  assert.equal(resolveRecoveryRedirect('http://localhost:5173'), null);
  assert.equal(resolveRecoveryRedirect('http://localhost:5173', 'https://reflink-yobe.vercel.app'), 'https://reflink-yobe.vercel.app/');
});
test('invalid or unsafe configuration fails closed', () => {
  for (const value of ['invalid', 'http://example.com', 'https://localhost', 'https://127.0.0.1', 'https://user@example.com', 'https://example.com/#token', 'https://example.com/?next=x']) assert.equal(resolveRecoveryRedirect('https://example.com', value), null);
});
