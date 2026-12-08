import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAttributeScore,
  computeSpatialScore,
  computeTemporalScore,
  evaluatePair,
  haversineKm
} from '../src/agents/matcherAgent.js';

describe('Matcher Agent Scoring', () => {
  it('computes accurate Haversine distance and spatial decay', () => {
    const km = haversineKm(37.4275, -122.1697, 37.4277, -122.1695);
    assert.ok(km < 0.05);

    const closeScore = computeSpatialScore(
      { latitude: 37.4275, longitude: -122.1697, location: 'Library' },
      { latitude: 37.4277, longitude: -122.1695, location: 'Library' }
    );
    const farScore = computeSpatialScore(
      { latitude: 37.4275, longitude: -122.1697, location: 'Library' },
      { latitude: 37.8, longitude: -122.4, location: 'Downtown' }
    );
    assert.ok(closeScore > 0.95);
    assert.ok(farScore < 0.1);
  });

  it('rewards found timestamps occurring shortly after lost timestamps', () => {
    const t0 = new Date('2026-12-08T10:00:00Z').toISOString();
    const t1 = new Date('2026-12-08T12:00:00Z').toISOString();
    const tOld = new Date('2026-12-01T10:00:00Z').toISOString();

    assert.ok(computeTemporalScore({ timestamp: t0 }, { timestamp: t1 }) > 0.9);
    assert.ok(computeTemporalScore({ timestamp: t0 }, { timestamp: tOld }) <= 0.1);
  });

  it('scores matching lost and found items above threshold', async () => {
    const lost = {
      id: 'l1',
      type: 'lost',
      title: 'Black Sony WH-1000XM5 Headphones',
      description: 'Lost black Sony wireless headphones in hard shell case at Student Union',
      category: 'electronics',
      color: 'black',
      location: 'Student Union Cafeteria',
      latitude: 37.424,
      longitude: -122.17,
      timestamp: '2026-12-08T09:00:00Z',
      aiAnalysis: { keywords: ['sony', 'headphones', 'black', 'case', 'union'] }
    };
    const found = {
      id: 'f1',
      type: 'found',
      title: 'Sony Wireless Headphones in Black Case',
      description: 'Found black Sony noise cancelling headphones near Student Union tables',
      category: 'electronics',
      color: 'black',
      location: 'Student Union',
      latitude: 37.4242,
      longitude: -122.1701,
      timestamp: '2026-12-08T10:30:00Z',
      aiAnalysis: { keywords: ['sony', 'headphones', 'black', 'case', 'union'] }
    };

    assert.equal(computeAttributeScore(lost, found), 1);
    const result = await evaluatePair(lost, found);
    assert.ok(result.score >= 0.75, `Expected >= 0.75, got ${result.score}`);
  });
});
