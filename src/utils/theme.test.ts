import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveInitialTheme } from './theme';

test('resolveInitialTheme honors explicit saved light or dark preference over system setting', () => {
  assert.equal(resolveInitialTheme('dark', false), 'dark');
  assert.equal(resolveInitialTheme('light', true), 'light');
});

test('resolveInitialTheme falls back to system preference when no valid value is stored', () => {
  assert.equal(resolveInitialTheme(null, true), 'dark');
  assert.equal(resolveInitialTheme(null, false), 'light');
  assert.equal(resolveInitialTheme('invalid', true), 'dark');
});
