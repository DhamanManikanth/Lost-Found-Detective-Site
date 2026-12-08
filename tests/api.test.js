import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/router.js';
import { LostFoundStore } from '../src/db/store.js';

describe('AI Lost & Found Platform End-to-End API', () => {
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

  it('matches semantically similar items like black purse and black wallet and prevents duplicates', async () => {
    const foundPurse = {
      type: 'found',
      title: 'Black Leather Purse',
      description: 'Found a small black leather purse with gold zipper near the student center.',
      category: 'bags',
      color: 'black',
      location: 'Student Center',
      timestamp: new Date().toISOString(),
      contactName: 'Riya Sen',
      contactEmail: 'riya@example.edu',
      secretDetails: 'Silver key inside front pocket'
    };

    const resFound = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(foundPurse)
    });
    assert.equal(resFound.status, 201);

    // Duplicate report should be rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(foundPurse)
    });
    assert.equal(dupRes.status, 409);

    // Lost "black wallet" should match found "black purse"
    const resLost = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'lost',
        title: 'Black Leather Wallet',
        description: 'Lost my black leather wallet with gold zipper around the student center.',
        category: 'wallet',
        color: 'black',
        location: '',
        timestamp: new Date().toISOString(),
        contactName: 'Ananya Rao',
        contactEmail: 'ananya@example.edu'
      })
    });
    assert.equal(resLost.status, 201);
    const lostBody = await resLost.json();
    assert.ok(lostBody.matchesCreated.length >= 1);
  });

  it('requires finder confirmation before handover and supports user + admin dashboards', async () => {
    // 1. Fetch challenge for seeded found wallet (item-found-2)
    const chalRes = await fetch(`${baseUrl}/api/items/item-found-2/challenge`);
    assert.equal(chalRes.status, 200);
    const challenge = await chalRes.json();

    const selectedAnswers = challenge.questions.map((q) => {
      const idx = q.options.findIndex(
        (opt) => opt.toLowerCase().includes('brown') || opt.toLowerCase().includes('transit pass')
      );
      return idx >= 0 ? idx : 0;
    });

    // 2. Submit claim — must NOT be auto-approved by AI alone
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
    assert.equal(claimBody.claim.status, 'pending_finder_confirmation');

    // 3. Premature handover scheduling must fail (409) until finder confirms
    const premSched = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Reception',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      })
    });
    assert.equal(premSched.status, 409);

    // 4. Finder confirms ownership
    const reviewRes = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', notes: 'Details match.' })
    });
    assert.equal(reviewRes.status, 200);
    const reviewed = await reviewRes.json();
    assert.equal(reviewed.claim.status, 'verified');

    // 5. Schedule handover & mark recovered
    const schedRes = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handoffLocation: 'Main Reception Desk',
        scheduledTime: new Date(Date.now() + 7200000).toISOString()
      })
    });
    assert.equal(schedRes.status, 200);
    const schedBody = await schedRes.json();
    assert.match(schedBody.claim.recovery.pickupCode, /^REC-[A-F0-9]{6}$/);

    const recRes = await fetch(`${baseUrl}/api/claims/${claimBody.claim.id}/recover`, { method: 'POST' });
    assert.equal(recRes.status, 200);
    assert.equal((await recRes.json()).claim.status, 'recovered');

    // 6. User Dashboard & Admin Overview
    const dashRes = await fetch(`${baseUrl}/api/dashboard?email=kiran@example.edu`);
    assert.equal(dashRes.status, 200);
    const dashBody = await dashRes.json();
    assert.ok(dashBody.resolvedItems.length >= 1);

    const adminRes = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(adminRes.status, 200);
    const adminBody = await adminRes.json();
    assert.ok(adminBody.items.length >= 3);
    assert.ok(adminBody.users.length >= 2);
  });
});
