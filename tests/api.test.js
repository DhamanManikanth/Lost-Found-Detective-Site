import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { LostFoundStore } from '../src/db/store.js';

describe('Finder Platform End-to-End API', () => {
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

  it('supports typo-tolerant search in GET /api/items', async () => {
    const res = await fetch(`${baseUrl}/api/items?type=found&search=walet`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.items.length >= 1);
    assert.ok(body.items[0].title.toLowerCase().includes('wallet'));
    assert.equal('secretDetails' in body.items[0], false);
  });

  it('does not create automatic matches on POST /api/items', async () => {
    const createRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'lost',
        title: 'Brown Leather Bifold Wallet',
        description: 'Lost a brown leather wallet with student ID inside.',
        category: 'wallet',
        color: 'brown',
        location: '',
        timestamp: new Date().toISOString(),
        contactName: 'Maya Patel',
        contactEmail: 'maya@example.edu'
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal('matchesCreated' in created, false);
  });

  it('handles click-to-claim with MCQ questions and typo-tolerant item name -> schedule -> recover', async () => {
    // 1. Fetch framed MCQ challenge for seeded found wallet (item-found-2)
    const chalRes = await fetch(`${baseUrl}/api/items/item-found-2/challenge`);
    assert.equal(chalRes.status, 200);
    const challenge = await chalRes.json();
    assert.ok(challenge.challengeId);
    assert.ok(challenge.questions.length >= 2);
    // Ensure correctIndex is never leaked to client
    assert.equal('correctIndex' in challenge.questions[0], false);

    // Determine correct indices from known seeded item-found-2 attributes (Brown, Student ID card and blue transit pass inside)
    const selectedAnswers = challenge.questions.map((q) => {
      const idx = q.options.findIndex(
        (opt) => opt.toLowerCase().includes('brown') || opt.toLowerCase().includes('transit pass')
      );
      return idx >= 0 ? idx : 0;
    });

    const claimRes = await fetch(`${baseUrl}/api/items/item-found-2/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: challenge.challengeId,
        itemName: 'brown lether walet',
        selectedAnswers,
        claimantName: 'Maya Patel',
        claimantEmail: 'maya@example.edu'
      })
    });
    assert.equal(claimRes.status, 201);
    const claimBody = await claimRes.json();
    assert.equal(claimBody.claim.status, 'verified');

    const schedRes = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Main Reception Desk',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      })
    });
    assert.equal(schedRes.status, 200);
    const schedBody = await schedRes.json();
    assert.equal(schedBody.claim.status, 'handoff_scheduled');
    assert.match(schedBody.claim.recovery.pickupCode, /^REC-[A-F0-9]{6}$/);

    const recRes = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/recover`, {
      method: 'POST'
    });
    assert.equal(recRes.status, 200);
    const recBody = await recRes.json();
    assert.equal(recBody.claim.status, 'recovered');
  });
});
