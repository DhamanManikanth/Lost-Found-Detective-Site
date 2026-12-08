/**
 * Normalizes text for forgiving, spelling-insensitive comparison.
 * @param {string} text
 * @returns {string}
 */
export function normalizeForMatch(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes Levenshtein edit distance between two strings.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Computes similarity (0..1) between two single words, forgiving typos.
 * @param {string} w1
 * @param {string} w2
 * @returns {number}
 */
export function wordSimilarity(w1, w2) {
  if (!w1 || !w2) return 0;
  if (w1 === w2) return 1;
  if (w1.length >= 3 && w2.length >= 3 && (w1.includes(w2) || w2.includes(w1))) {
    return 0.9;
  }
  const maxLen = Math.max(w1.length, w2.length);
  const dist = levenshteinDistance(w1, w2);
  return Math.max(0, 1 - dist / maxLen);
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'near',
  'left', 'found', 'lost', 'item', 'inside', 'around', 'about', 'very', 'some', 'was'
]);

/**
 * Extracts meaningful tokens from text.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  return normalizeForMatch(text)
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

/**
 * Checks whether a search query matches a target text, tolerating spelling mistakes.
 * @param {string} query
 * @param {string} targetText
 * @returns {boolean}
 */
export function fuzzySearchMatch(query, targetText) {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return true;
  const tTokens = tokenize(targetText);
  if (tTokens.length === 0) return false;

  const normTarget = normalizeForMatch(targetText);
  const normQuery = normalizeForMatch(query);
  if (normTarget.includes(normQuery)) return true;

  let matchedCount = 0;
  for (const qt of qTokens) {
    const best = tTokens.reduce((max, tt) => Math.max(max, wordSimilarity(qt, tt)), 0);
    if (best >= 0.65) {
      matchedCount += 1;
    }
  }
  return matchedCount / qTokens.length >= 0.6;
}

/**
 * Computes how well claimant text matches reference text, ignoring spelling mistakes.
 * @param {string} claimantText
 * @param {string} referenceText
 * @returns {number} 0..1
 */
export function fuzzyTextOverlap(claimantText, referenceText) {
  const cTokens = tokenize(claimantText);
  const rTokens = tokenize(referenceText);
  if (cTokens.length === 0 || rTokens.length === 0) return 0;

  let totalScore = 0;
  for (const ct of cTokens) {
    const best = rTokens.reduce((max, rt) => Math.max(max, wordSimilarity(ct, rt)), 0);
    if (best >= 0.65) {
      totalScore += best;
    }
  }

  const denominator = Math.min(Math.max(cTokens.length, 2), Math.max(rTokens.length, 2));
  return Number(Math.min(1, totalScore / denominator).toFixed(2));
}
