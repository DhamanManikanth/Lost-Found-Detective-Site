import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAttributeScore,
  computeSpatialScore,
  computeTemporalScore,
  evaluatePair
} from '../src/agents/matcherAgent.js';

describe('Matcher Agent Scoring', () => {
  it('handles optional/blank location gracefully and rewards matching locations', () => {
    const neutral = computeSpatialScore({ location: '' }, { location: 'Library' });
    assert.equal(neutral, 0.5);

    const exact = computeSpatialScore(
      { location: 'Central Library 2nd Floor' },
      { location: 'Central Library' }
    );
    const disjoint = computeSpatialScore(
      { location: 'Central Library' },
      { location: 'Athletic Stadium' }
    );
    assert.ok(exact >= 0.5);
    assert.ok(disjoint < 0.2);
  });

  it('rewards found timestamps occurring shortly after lost timestamps', () => {
    const t0 = new Date('2026-12-08T10:00:00Z').toISOString();
    const t1 = new Date('2026-12-08T12:00:00Z').toISOString();
    const tOld = new Date('2026-12-01T10:00:00Z').toISOString();

    assert.ok(computeTemporalScore({ timestamp: t0 }, { timestamp: t1 }) > 0.9);
    assert.ok(computeTemporalScore({ timestamp: t0 }, { timestamp: tOld }) <= 0.1);
  });

  it('scores matching lost and found items above threshold even without location', async () => {
    const lost = {
      id: 'l1',
      type: 'lost',
      title: 'Black Sony WH-1000XM5 Headphones',
      description: 'Lost black Sony wireless headphones in hard shell case',
      category: 'electronics',
      color: 'black',
      location: '',
      timestamp: '2026-12-08T09:00:00Z',
      aiAnalysis: { keywords: ['sony', 'headphones', 'black', 'case'] }
    };
    const found = {
      id: 'f1',
      type: 'found',
      title: 'Sony Wireless Headphones in Black Case',
      description: 'Found black Sony noise cancelling headphones in hard shell case',
      category: 'electronics',
      color: 'black',
      location: 'Student Union',
      timestamp: '2026-12-08T10:30:00Z',
      aiAnalysis: { keywords: ['sony', 'headphones', 'black', 'case'] }
    };

    assert.equal(computeAttributeScore(lost, found), 1);
    const result = await evaluatePair(lost, found);
    assert.ok(result.score >= 0.75, `Expected >= 0.75, got ${result.score}`);
  });
});
