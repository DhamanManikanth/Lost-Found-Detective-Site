import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { LostFoundStore } from '../src/db/store.js';

describe('Lost & Found Platform End-to-End API', () => {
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

  it('serves health check with Google Gemini metadata', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok('geminiConfigured' in body.googleServices);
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

  it('runs autonomous match -> verify -> schedule -> recover workflow with optional location', async () => {
    const createRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'found',
        title: 'Brown Leather Bifold Wallet',
        description: 'Found a worn brown leather bifold wallet with student ID and transit pass.',
        category: 'wallet',
        color: 'brown',
        location: '',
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

    const prematureSchedule = await fetch(`${baseUrl}/api/matches/${match.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Main Reception',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      })
    });
    assert.equal(prematureSchedule.status, 409);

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

    const schedRes = await fetch(`${baseUrl}/api/matches/${match.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Main Reception / Lost & Found Desk',
        scheduledTime: new Date(Date.now() + 7200000).toISOString()
      })
    });
    assert.equal(schedRes.status, 200);
    const schedBody = await schedRes.json();
    assert.equal(schedBody.match.status, 'handoff_scheduled');
    assert.match(schedBody.match.recovery.pickupCode, /^REC-[A-F0-9]{6}$/);

    const recRes = await fetch(`${baseUrl}/api/matches/${match.id}/recover`, { method: 'POST' });
    assert.equal(recRes.status, 200);
    const recBody = await recRes.json();
    assert.equal(recBody.match.status, 'recovered');
  });
});
