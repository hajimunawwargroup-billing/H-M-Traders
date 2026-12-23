import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getAiOfflineMessage, resolveConnectivityStatus } from './networkStatus';

describe('PWA Connectivity Status & Offline AI Helpers', () => {
  it('shows green Online · Synced when online and synced or local-ready', () => {
    const cloudSynced = resolveConnectivityStatus({
      isOnline: true,
      cloudSignedIn: true,
      cloudSyncState: 'synced',
    });
    assert.equal(cloudSynced.tone, 'green');
    assert.equal(cloudSynced.label, 'Online · Synced');
    assert.equal(cloudSynced.isOffline, false);

    const localReady = resolveConnectivityStatus({
      isOnline: true,
      cloudSignedIn: false,
      cloudSyncState: 'offline',
    });
    assert.equal(localReady.tone, 'green');
    assert.equal(localReady.label, 'Online · Synced');
  });

  it('shows amber Offline · Saved Locally whenever browser is offline', () => {
    const offlineSignedIn = resolveConnectivityStatus({
      isOnline: false,
      cloudSignedIn: true,
      cloudSyncState: 'syncing',
      hasPendingOfflineWrites: true,
    });
    assert.equal(offlineSignedIn.tone, 'amber');
    assert.equal(offlineSignedIn.label, 'Offline · Saved Locally');
    assert.equal(offlineSignedIn.isOffline, true);

    const offlineLocal = resolveConnectivityStatus({
      isOnline: false,
      cloudSignedIn: false,
      cloudSyncState: 'offline',
    });
    assert.equal(offlineLocal.tone, 'amber');
    assert.equal(offlineLocal.label, 'Offline · Saved Locally');
  });

  it('shows blue Syncing... when online with active sync or pending offline writes', () => {
    const syncing = resolveConnectivityStatus({
      isOnline: true,
      cloudSignedIn: true,
      cloudSyncState: 'syncing',
    });
    assert.equal(syncing.tone, 'blue');
    assert.equal(syncing.label, 'Syncing...');

    const flushing = resolveConnectivityStatus({
      isOnline: true,
      cloudSignedIn: true,
      cloudSyncState: 'synced',
      hasPendingOfflineWrites: true,
    });
    assert.equal(flushing.tone, 'blue');
    assert.equal(flushing.label, 'Syncing...');
  });

  it('provides consistent Internet required for AI notices for scanner, assistant, and autofill', () => {
    for (const kind of ['scanner', 'assistant', 'autofill'] as const) {
      const msg = getAiOfflineMessage(kind);
      assert.equal(msg.badge, 'Internet required for AI');
      assert.ok(msg.description.toLowerCase().includes('offline'));
    }
  });

  it('has all required golden-logo PWA PNG icons present in public/', () => {
    const required = [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
    ];
    for (const rel of required) {
      const fullPath = path.resolve(process.cwd(), rel);
      assert.ok(fs.existsSync(fullPath), `Missing icon file: ${rel}`);
      const buf = fs.readFileSync(fullPath);
      // Verify PNG magic signature
      assert.deepEqual(Array.from(buf.subarray(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
    }
  });
});
