export const ALLOWED_CATEGORIES = [
  'electronics',
  'bags',
  'keys',
  'wallet',
  'documents',
  'accessories',
  'clothing',
  'other'
];

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif'
]);

/**
 * Strips control characters and trims text to a safe maximum length.
 * @param {unknown} value
 * @param {number} maxLength
 * @returns {string}
 */
export function sanitizeText(value, maxLength = 500) {
  if (typeof value !== 'string') return '';
  // Remove ASCII control characters except newline and tab
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return cleaned.slice(0, maxLength);
}

/**
 * Validates an optional base64 data URL image.
 * @param {unknown} dataUrl
 * @param {number} maxBytes
 * @returns {{ valid: boolean, value?: string, error?: string }}
 */
export function validateImageDataUrl(dataUrl, maxBytes = 2 * 1024 * 1024) {
  if (dataUrl === undefined || dataUrl === null || dataUrl === '') {
    return { valid: true, value: '' };
  }
  if (typeof dataUrl !== 'string') {
    return { valid: false, error: 'Image must be a valid base64 data URL string.' };
  }
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    return { valid: false, error: 'Unsupported image format. Use PNG, JPEG, WEBP, or GIF.' };
  }
  const mime = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    return { valid: false, error: `MIME type ${mime} is not allowed.` };
  }
  const base64Len = match[2].length;
  const approxBytes = Math.floor((base64Len * 3) / 4);
  if (approxBytes > maxBytes) {
    return { valid: false, error: `Image exceeds maximum size of ${Math.round(maxBytes / 1024)} KB.` };
  }
  return { valid: true, value: dataUrl.trim() };
}

/**
 * Validates an email address format.
 * @param {string} email
 * @returns {boolean}
 */
export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Validates payload for creating a lost or found item report.
 * @param {Record<string, unknown>} body
 * @param {number} maxImageBytes
 * @returns {{ valid: boolean, errors: string[], data?: object }}
 */
export function validateItemInput(body, maxImageBytes = 2 * 1024 * 1024) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }

  const type = sanitizeText(body.type, 10).toLowerCase();
  if (type !== 'lost' && type !== 'found') {
    errors.push('Item type must be "lost" or "found".');
  }

  const title = sanitizeText(body.title, 120);
  if (title.length < 3) {
    errors.push('Title must be at least 3 characters.');
  }

  const description = sanitizeText(body.description, 2000);
  if (description.length < 10) {
    errors.push('Description must be at least 10 characters.');
  }

  const category = sanitizeText(body.category, 30).toLowerCase() || 'other';
  if (!ALLOWED_CATEGORIES.includes(category)) {
    errors.push(`Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}.`);
  }

  const color = sanitizeText(body.color, 50);
  const location = sanitizeText(body.location, 200);

  let timestamp = sanitizeText(body.timestamp, 40);
  if (!timestamp) {
    timestamp = new Date().toISOString();
  } else {
    const parsed = Date.parse(timestamp);
    if (Number.isNaN(parsed)) {
      errors.push('Timestamp must be a valid ISO date/time.');
    } else {
      timestamp = new Date(parsed).toISOString();
    }
  }

  const contactName = sanitizeText(body.contactName, 80);
  if (contactName.length < 2) {
    errors.push('Contact name must be at least 2 characters.');
  }

  const contactEmail = sanitizeText(body.contactEmail, 120).toLowerCase();
  if (!isValidEmail(contactEmail)) {
    errors.push('A valid contact email is required.');
  }

  const secretDetails = sanitizeText(body.secretDetails, 500);
  const imageCheck = validateImageDataUrl(body.imageDataUrl, maxImageBytes);
  if (!imageCheck.valid) {
    errors.push(imageCheck.error);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    data: {
      type,
      title,
      description,
      category,
      color,
      location,
      timestamp,
      contactName,
      contactEmail,
      secretDetails,
      imageDataUrl: imageCheck.value || ''
    }
  };
}

/**
 * Validates a user-initiated claim on a reported item.
 * @param {Record<string, unknown>} body
 */
export function validateClaimInput(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }

  const challengeId = sanitizeText(body.challengeId, 60);
  if (!challengeId) {
    errors.push('Challenge ID is required.');
  }

  const itemName = sanitizeText(body.itemName, 120);
  if (itemName.length < 2) {
    errors.push('Please enter the item name.');
  }

  if (!Array.isArray(body.selectedAnswers) || body.selectedAnswers.length === 0) {
    errors.push('Please answer all verification questions.');
  }

  const selectedAnswers = Array.isArray(body.selectedAnswers)
    ? body.selectedAnswers.map((a) => Number(a))
    : [];

  if (selectedAnswers.some((n) => !Number.isInteger(n) || n < 0 || n > 3)) {
    errors.push('Each selected answer must be a valid option.');
  }

  const claimantName = sanitizeText(body.claimantName, 80) || 'Owner';
  const claimantEmail = sanitizeText(body.claimantEmail, 120).toLowerCase();
  if (claimantEmail && !isValidEmail(claimantEmail)) {
    errors.push('Please provide a valid email address.');
  }
  const claimantNote = sanitizeText(body.claimantNote, 400);

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    data: {
      challengeId,
      itemName,
      selectedAnswers,
      claimantName,
      claimantEmail: claimantEmail || 'owner@example.edu',
      claimantNote
    }
  };
}

/**
 * Validates finder/admin review decision on a claim.
 */
export function validateClaimReview(body) {
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }
  const decision = sanitizeText(body.decision, 30).toLowerCase();
  if (!['approve', 'reject', 'manual_review'].includes(decision)) {
    return { valid: false, errors: ['Decision must be approve, reject, or manual_review.'] };
  }
  const notes = sanitizeText(body.notes, 300);
  return { valid: true, errors: [], data: { decision, notes } };
}

/**
 * Validates recovery handoff schedule payload.
 * @param {Record<string, unknown>} body
 */
export function validateRecoverySchedule(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }
  const handoffLocation = sanitizeText(body.handoffLocation, 200);
  if (handoffLocation.length < 3) {
    errors.push('Handoff location must be at least 3 characters.');
  }
  const scheduledTime = sanitizeText(body.scheduledTime, 60);
  if (!scheduledTime || Number.isNaN(Date.parse(scheduledTime))) {
    errors.push('A valid scheduled date/time is required.');
  }
  const notes = sanitizeText(body.notes, 300);

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    errors: [],
    data: {
      handoffLocation,
      scheduledTime: new Date(Date.parse(scheduledTime)).toISOString(),
      notes
    }
  };
}
