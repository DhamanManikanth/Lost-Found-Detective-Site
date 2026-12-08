import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeText,
  validateImageDataUrl,
  validateItemInput,
  validateRecoverySchedule,
  validateVerificationAnswers
} from '../src/utils/validation.js';

describe('Validation & Security Helpers', () => {
  it('strips ASCII control characters and enforces max length', () => {
    const dirty = '  Hello\u0000World\u0007!  ';
    assert.equal(sanitizeText(dirty, 20), 'HelloWorld!');
    assert.equal(sanitizeText('abcdefghij', 5), 'abcde');
  });

  it('rejects invalid item payloads and accepts valid ones', () => {
    const bad = validateItemInput({ type: 'invalid', title: 'ab' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 3);

    const good = validateItemInput({
      type: 'found',
      title: 'Blue Hydroflask Bottle',
      description: 'Found a dented blue Hydroflask near the gym entrance.',
      category: 'accessories',
      color: 'blue',
      location: 'Campus Recreation Center',
      latitude: 37.428,
      longitude: -122.17,
      contactName: 'Sam Lee',
      contactEmail: 'sam@example.edu',
      secretDetails: 'National park sticker on bottom'
    });
    assert.equal(good.valid, true);
    assert.equal(good.data.type, 'found');
    assert.equal(good.data.latitude, 37.428);
  });

  it('rejects disallowed image MIME types and oversized images', () => {
    const badMime = validateImageDataUrl('data:text/html;base64,PGh0bWw+');
    assert.equal(badMime.valid, false);

    const tinyPng = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal(validateImageDataUrl(tinyPng, 1024).valid, true);
    assert.equal(validateImageDataUrl(tinyPng, 2).valid, false);
  });

  it('validates verification answers and recovery schedule', () => {
    assert.equal(validateVerificationAnswers({ answers: [] }).valid, false);
    assert.equal(validateVerificationAnswers({ answers: ['sticker', 'blue'] }).valid, true);

    assert.equal(validateRecoverySchedule({ handoffLocation: 'a', scheduledTime: 'bad' }).valid, false);
    assert.equal(
      validateRecoverySchedule({
        handoffLocation: 'Central Library Desk',
        scheduledTime: new Date(Date.now() + 3600000).toISOString()
      }).valid,
      true
    );
  });
});
