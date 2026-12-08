import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzySearchMatch, fuzzyTextOverlap } from '../src/utils/fuzzy.js';

describe('Typo-Tolerant Fuzzy Matching', () => {
  it('finds items even with spelling mistakes in search queries', () => {
    const target = 'Apple Laptop in Dark Blue Padded Case Central Library';
    assert.equal(fuzzySearchMatch('aple lptop bule', target), true);
    assert.equal(fuzzySearchMatch('librry', target), true);
    assert.equal(fuzzySearchMatch('red bicycle', target), false);
  });

  it('matches claimant private details despite typos', () => {
    const reference = 'Gemini AI sticker on bottom-right corner, navy Tomtoc sleeve, silver USB-C dongle';
    const score = fuzzyTextOverlap('gemni stiker on corner navy tomtoc sleev', reference);
    assert.ok(score >= 0.5, `Expected >= 0.5, got ${score}`);
  });
});
