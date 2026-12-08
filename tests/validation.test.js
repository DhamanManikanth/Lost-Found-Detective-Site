import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeText,
  validateClaimInput,
  validateImageDataUrl,
  validateItemInput,
  validateRecoverySchedule
} from '../src/utils/validation.js';

describe('Validation & Security Helpers', () => {
  it('strips ASCII control characters and enforces max length', () => {
    const dirty = '  Hello\u0000World\u0007!  ';
    assert.equal(sanitizeText(dirty, 20), 'HelloWorld!');
    assert.equal(sanitizeText('abcdefghij', 5), 'abcde');
  });

  it('allows optional location and validates required fields', () => {
    const bad = validateItemInput({ type: 'invalid', title: 'ab' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 3);

    const withoutLocation = validateItemInput({
      type: 'lost',
      title: 'Blue Hydroflask Bottle',
      description: 'Lost my dented blue Hydroflask somewhere today.',
      category: 'accessories',
      color: 'blue',
      location: '',
      contactName: 'Sam Lee',
      contactEmail: 'sam@example.edu'
    });
    assert.equal(withoutLocation.valid, true);
    assert.equal(withoutLocation.data.location, '');
  });

  it('rejects disallowed image MIME types and oversized images', () => {
    const badMime = validateImageDataUrl('data:text/html;base64,PGh0bWw+');
    assert.equal(badMime.valid, false);

    const tinyPng = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal(validateImageDataUrl(tinyPng, 1024).valid, true);
    assert.equal(validateImageDataUrl(tinyPng, 2).valid, false);
  });

  it('validates user claim input and recovery schedule', () => {
    assert.equal(validateClaimInput({ itemName: '', selectedAnswers: [] }).valid, false);
    assert.equal(
      validateClaimInput({
        challengeId: 'chal-1234',
        itemName: 'MacBook',
        selectedAnswers: [1, 2],
        claimantName: 'Aarav',
        claimantEmail: 'aarav@example.edu'
      }).valid,
      true
    );

    assert.equal(validateRecoverySchedule({ handoffLocation: 'a', scheduledTime: 'bad' }).valid, false);
    assert.equal(
      validateRecoverySchedule({
        handoffLocation: 'Main Reception Desk',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      }).valid,
      true
    );
  });
});
