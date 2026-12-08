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
  if (location.length < 2) {
    errors.push('Location must be at least 2 characters.');
  }

  let latitude = null;
  let longitude = null;
  if (body.latitude !== undefined && body.latitude !== null && body.latitude !== '') {
    const lat = Number(body.latitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      errors.push('Latitude must be a number between -90 and 90.');
    } else {
      latitude = Number(lat.toFixed(6));
    }
  }
  if (body.longitude !== undefined && body.longitude !== null && body.longitude !== '') {
    const lng = Number(body.longitude);
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      errors.push('Longitude must be a number between -180 and 180.');
    } else {
      longitude = Number(lng.toFixed(6));
    }
  }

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
      latitude,
      longitude,
      timestamp,
      contactName,
      contactEmail,
      secretDetails,
      imageDataUrl: imageCheck.value || ''
    }
  };
}

/**
 * Validates verification answers submission.
 * @param {Record<string, unknown>} body
 */
export function validateVerificationAnswers(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || !Array.isArray(body.answers)) {
    return { valid: false, errors: ['Answers must be provided as an array.'] };
  }
  if (body.answers.length === 0 || body.answers.length > 5) {
    errors.push('Between 1 and 5 answers are required.');
  }
  const answers = body.answers.map((ans) => sanitizeText(ans, 400));
  if (answers.some((ans) => ans.length < 1)) {
    errors.push('Each verification answer must be non-empty.');
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, errors: [], data: { answers } };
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
