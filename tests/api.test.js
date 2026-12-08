import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { LostFoundStore } from '../src/db/store.js';

describe('Lost & Found Detective End-to-End API', () => {
  let server;
  let baseUrl;
  let store;

  before(async () => {
    store = new LostFoundStore({ persistPath: null });
    server = createApp(store);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves health check with Google Services metadata', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.googleServices.mapsIntegration, 'enabled');
  });

  it('redacts secretDetails from public GET /api/items', async () => {
    const res = await fetch(`${baseUrl}/api/items`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.items.length >= 3);
    for (const item of body.items) {
      assert.equal('secretDetails' in item, false);
      assert.equal(item.contactEmail, undefined);
    }
  });

  it('runs autonomous match -> verify -> schedule -> recover workflow', async () => {
    // 1. Report a found wallet matching seeded lost wallet (item-lost-2)
    const createRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'found',
        title: 'Brown Leather Wallet Found Near Engineering Quad',
        description: 'Found a worn brown leather bifold wallet by the Engineering Quad coffee kiosk.',
        category: 'wallet',
        color: 'brown',
        location: 'Engineering Quad Coffee Kiosk',
        latitude: 37.4293,
        longitude: -122.173,
        timestamp: new Date().toISOString(),
        contactName: 'Kiran Verma',
        contactEmail: 'kiran@example.edu',
        secretDetails: 'Student ID card and blue transit pass inside'
      })
    });

    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.ok(created.matchesCreated.length >= 1);

    const match = created.matchesCreated[0];
    assert.equal(match.status, 'verifying');
    assert.equal(match.questions.length, 3);

    // 2. Scheduling before verification must be rejected (409)
    const prematureSchedule = await fetch(`${baseUrl}/api/matches/${match.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Engineering Desk',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      })
    });
    assert.equal(prematureSchedule.status, 409);

    // 3. Submit accurate ownership verification answers
    const verifyRes = await fetch(`${baseUrl}/api/matches/${match.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: [
          'Student ID card and blue transit pass inside',
          'Worn brown leather bifold wallet',
          'Engineering Quad coffee kiosk'
        ]
      })
    });
    assert.equal(verifyRes.status, 200);
    const verifiedBody = await verifyRes.json();
    assert.equal(verifiedBody.match.status, 'verified');

    // 4. Schedule recovery handoff
    const schedRes = await fetch(`${baseUrl}/api/matches/${match.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Central Campus Lost & Found Office',
        scheduledTime: new Date(Date.now() + 7200000).toISOString()
      })
    });
    assert.equal(schedRes.status, 200);
    const schedBody = await schedRes.json();
    assert.equal(schedBody.match.status, 'handoff_scheduled');
    assert.match(schedBody.match.recovery.pickupCode, /^REC-[A-F0-9]{6}$/);
    assert.ok(schedBody.match.recovery.mapsUrl.includes('google.com/maps'));

    // 5. Complete recovery
    const recRes = await fetch(`${baseUrl}/api/matches/${match.id}/recover`, { method: 'POST' });
    assert.equal(recRes.status, 200);
    const recBody = await recRes.json();
    assert.equal(recBody.match.status, 'recovered');
  });
});
