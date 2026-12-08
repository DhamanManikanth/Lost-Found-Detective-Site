import { config } from '../config.js';
import { extractKeywords, scoreSemanticMatchWithAI } from '../services/geminiService.js';

/**
 * Computes spatial similarity (0..1) using optional location text overlap.
 * Returns neutral 0.5 when either item has no location specified.
 */
export function computeSpatialScore(lostItem, foundItem) {
  const locA = new Set(extractKeywords(lostItem.location || ''));
  const locB = new Set(extractKeywords(foundItem.location || ''));
  if (locA.size === 0 || locB.size === 0) return 0.5;

  let overlap = 0;
  for (const token of locA) {
    if (locB.has(token)) overlap += 1;
  }
  const union = new Set([...locA, ...locB]).size;
  return Number((overlap / union).toFixed(2));
}

/**
 * Computes temporal plausibility (0..1). Found time after lost time is ideal.
 */
export function computeTemporalScore(lostItem, foundItem) {
  const lostMs = Date.parse(lostItem.timestamp);
  const foundMs = Date.parse(foundItem.timestamp);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 0.5;

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found slightly before reported lost (clock skew up to 2h) still plausible
  if (diffHours < -12) return 0.1;
  if (diffHours < 0) return 0.65;
  // Within 72 hours after loss is strong
  const decay = Math.exp(-diffHours / 168);
  return Number(Math.max(0.2, decay).toFixed(2));
}

/**
 * Computes deterministic semantic + keyword overlap (0..1).
 */
export function computeHeuristicSemanticScore(lostItem, foundItem) {
  const tokensA = new Set([
    ...extractKeywords(`${lostItem.title} ${lostItem.description}`),
    ...(lostItem.aiAnalysis?.keywords || [])
  ]);
  const tokensB = new Set([
    ...extractKeywords(`${foundItem.title} ${foundItem.description}`),
    ...(foundItem.aiAnalysis?.keywords || [])
  ]);

  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  // Boost slightly since natural descriptions use synonyms
  const jaccard = overlap / union;
  return Number(Math.min(1, jaccard * 1.9).toFixed(2));
}

/**
 * Computes category and color alignment (0..1).
 */
export function computeAttributeScore(lostItem, foundItem) {
  let score = 0;
  if (lostItem.category === foundItem.category) {
    score += 0.65;
  } else if (
    lostItem.aiAnalysis?.detectedCategory &&
    lostItem.aiAnalysis.detectedCategory === foundItem.aiAnalysis?.detectedCategory
  ) {
    score += 0.45;
  }

  const colorsA = new Set([
    ...(lostItem.color ? [lostItem.color.toLowerCase()] : []),
    ...(lostItem.aiAnalysis?.colors || []).map((c) => c.toLowerCase())
  ]);
  const colorsB = new Set([
    ...(foundItem.color ? [foundItem.color.toLowerCase()] : []),
    ...(foundItem.aiAnalysis?.colors || []).map((c) => c.toLowerCase())
  ]);

  let colorMatch = false;
  for (const c of colorsA) {
    if (colorsB.has(c)) colorMatch = true;
  }
  if (colorMatch) score += 0.35;

  return Number(Math.min(1, score).toFixed(2));
}

/**
 * Scores a pair of lost and found items using Gemini AI + multi-factor spatial/temporal signals.
 */
export async function evaluatePair(lostItem, foundItem) {
  const spatial = computeSpatialScore(lostItem, foundItem);
  const temporal = computeTemporalScore(lostItem, foundItem);
  const attribute = computeAttributeScore(lostItem, foundItem);
  const heuristicSemantic = computeHeuristicSemanticScore(lostItem, foundItem);

  let semantic = heuristicSemantic;
  const hasLocation = Boolean(lostItem.location && foundItem.location);
  let reasoning = hasLocation
    ? `Strong match across item description, ${lostItem.category} category, and ${foundItem.location}.`
    : `Strong match across item description, ${lostItem.category} category, and timeline.`;

  // Only invoke Gemini API if basic signals show non-zero plausibility (efficiency!)
  if (attribute >= 0.3 || heuristicSemantic >= 0.2 || spatial >= 0.5) {
    const aiMatch = await scoreSemanticMatchWithAI({ lostItem, foundItem });
    if (aiMatch) {
      semantic = Number(((aiMatch.score * 0.75) + (heuristicSemantic * 0.25)).toFixed(2));
      reasoning = aiMatch.reasoning;
    }
  }

  // If location is omitted on either report, rely more on description/visuals and timing
  const totalScore = hasLocation
    ? Number((semantic * 0.5 + spatial * 0.25 + temporal * 0.15 + attribute * 0.1).toFixed(2))
    : Number((semantic * 0.65 + temporal * 0.2 + attribute * 0.15).toFixed(2));

  return {
    score: totalScore,
    breakdown: { semantic, spatial, temporal, attribute },
    reasoning
  };
}

/**
 * Matcher Agent: autonomously scans opposite-type items for potential matches.
 */
export async function runMatcherAgent({ store, newItem }) {
  const oppositeType = newItem.type === 'lost' ? 'found' : 'lost';
  const candidates = store.getItems({ type: oppositeType }).filter(
    (item) => item.status !== 'recovered'
  );

  const createdMatches = [];

  for (const candidate of candidates) {
    const lostItem = newItem.type === 'lost' ? newItem : candidate;
    const foundItem = newItem.type === 'found' ? newItem : candidate;

    if (store.findExistingMatch(lostItem.id, foundItem.id)) {
      continue;
    }

    const evaluation = await evaluatePair(lostItem, foundItem);
    if (evaluation.score >= config.matchThreshold) {
      const match = store.addMatch({
        id: store.generateId('match'),
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        score: evaluation.score,
        breakdown: evaluation.breakdown,
        reasoning: evaluation.reasoning,
        status: 'verifying',
        questions: [],
        verificationResult: null,
        recovery: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      store.updateItem(lostItem.id, { status: 'matched' });
      store.updateItem(foundItem.id, { status: 'matched' });

      store.addAgentLog({
        agent: 'Smart Matcher',
        action: `Found a ${Math.round(match.score * 100)}% match for "${newItem.title}"`,
        detail: evaluation.reasoning
      });

      createdMatches.push({ match, lostItem, foundItem });
    }
  }

  if (createdMatches.length === 0) {
    store.addAgentLog({
      agent: 'Smart Matcher',
      action: `Checked ${candidates.length} ${oppositeType} report(s) for "${newItem.title}"`,
      detail: 'No close match yet — we will alert you automatically if a match is reported.'
    });
  }

  return createdMatches;
}
