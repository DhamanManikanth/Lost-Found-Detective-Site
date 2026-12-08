import { config } from '../config.js';
import { scoreSemanticMatchWithAI } from '../services/geminiService.js';
import { fuzzyTextOverlap, tokenize } from '../utils/fuzzy.js';

const SYNONYM_GROUPS = [
  ['wallet', 'purse', 'billfold', 'cardholder', 'clutch'],
  ['laptop', 'macbook', 'notebook', 'computer', 'chromebook'],
  ['phone', 'iphone', 'smartphone', 'mobile', 'android', 'pixel', 'galaxy'],
  ['headphones', 'earbuds', 'airpods', 'earphones', 'headset'],
  ['bag', 'backpack', 'rucksack', 'tote', 'satchel', 'sleeve', 'case'],
  ['keys', 'keychain', 'fob', 'lanyard'],
  ['glasses', 'sunglasses', 'spectacles', 'eyewear'],
  ['id', 'passport', 'license', 'badge', 'card']
];

const RELATED_CATEGORIES = {
  wallet: ['bags', 'accessories'],
  bags: ['wallet', 'accessories'],
  accessories: ['wallet', 'bags', 'electronics'],
  electronics: ['accessories']
};

/**
 * Expands tokens with domain synonyms so "black purse" matches "black wallet".
 * @param {string} text
 * @returns {string}
 */
function expandWithSynonyms(text) {
  const tokens = tokenize(text);
  const expanded = new Set(tokens);
  for (const token of tokens) {
    for (const group of SYNONYM_GROUPS) {
      if (group.some((word) => word === token || word.includes(token) || token.includes(word))) {
        for (const syn of group) expanded.add(syn);
      }
    }
  }
  return [...expanded].join(' ');
}

/**
 * Computes image & visual attribute similarity (0..1) from AI visual analysis.
 */
export function computeImageSimilarity(lostItem, foundItem) {
  const a = lostItem.aiAnalysis || {};
  const b = foundItem.aiAnalysis || {};

  const summaryA = `${a.visualSummary || ''} ${(a.colors || []).join(' ')} ${a.brandOrModel || ''} ${(a.distinctiveFeatures || []).join(' ')}`;
  const summaryB = `${b.visualSummary || ''} ${(b.colors || []).join(' ')} ${b.brandOrModel || ''} ${(b.distinctiveFeatures || []).join(' ')}`;

  const colorA = new Set((a.colors || []).concat(lostItem.color ? [lostItem.color] : []).map((c) => c.toLowerCase()));
  const colorB = new Set((b.colors || []).concat(foundItem.color ? [foundItem.color] : []).map((c) => c.toLowerCase()));

  let colorOverlap = 0;
  for (const c of colorA) {
    if (colorB.has(c)) colorOverlap += 1;
  }
  const colorScore = colorA.size > 0 && colorB.size > 0 ? Math.min(1, colorOverlap / Math.min(colorA.size, colorB.size)) : 0.4;
  const visualOverlap = fuzzyTextOverlap(expandWithSynonyms(summaryA), expandWithSynonyms(summaryB));

  return Number((colorScore * 0.45 + visualOverlap * 0.55).toFixed(2));
}

/**
 * Computes semantic description similarity (0..1) with synonym expansion.
 */
export function computeDescriptionSimilarity(lostItem, foundItem) {
  const textA = expandWithSynonyms(`${lostItem.title} ${lostItem.description} ${lostItem.color || ''}`);
  const textB = expandWithSynonyms(`${foundItem.title} ${foundItem.description} ${foundItem.color || ''}`);
  return fuzzyTextOverlap(textA, textB);
}

/**
 * Computes category similarity (0..1), allowing related categories like wallet <-> bags.
 */
export function computeCategorySimilarity(lostItem, foundItem) {
  if (lostItem.category === foundItem.category) return 1;
  const related = RELATED_CATEGORIES[lostItem.category] || [];
  if (related.includes(foundItem.category)) return 0.65;
  return 0.1;
}

/**
 * Computes location proximity (0..1). Returns neutral 0.55 if location is omitted.
 */
export function computeLocationSimilarity(lostItem, foundItem) {
  const locA = (lostItem.location || '').trim();
  const locB = (foundItem.location || '').trim();
  if (!locA || !locB) return 0.55;
  return fuzzyTextOverlap(locA, locB);
}

/**
 * Computes date/time proximity (0..1).
 */
export function computeTimeSimilarity(lostItem, foundItem) {
  const lostMs = Date.parse(lostItem.timestamp);
  const foundMs = Date.parse(foundItem.timestamp);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 0.5;

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  if (diffHours < -24) return 0.1;
  if (diffHours < 0) return 0.65;
  return Number(Math.max(0.2, Math.exp(-diffHours / 168)).toFixed(2));
}

/**
 * Evaluates a lost/found pair using configurable weighted factors + Gemini AI when available.
 */
export async function evaluateItemMatch(lostItem, foundItem, weights = config.matchWeights) {
  const image = computeImageSimilarity(lostItem, foundItem);
  let description = computeDescriptionSimilarity(lostItem, foundItem);
  const category = computeCategorySimilarity(lostItem, foundItem);
  const location = computeLocationSimilarity(lostItem, foundItem);
  const time = computeTimeSimilarity(lostItem, foundItem);

  let reasoning = `Matched across category (${Math.round(category * 100)}%), description (${Math.round(description * 100)}%), visual traits (${Math.round(image * 100)}%), and timeline.`;

  // Call Gemini AI semantic comparison when basic signals show plausibility
  if (category >= 0.5 || description >= 0.25 || image >= 0.4) {
    const aiResult = await scoreSemanticMatchWithAI({ lostItem, foundItem });
    if (aiResult) {
      description = Number((aiResult.score * 0.75 + description * 0.25).toFixed(2));
      reasoning = aiResult.reasoning;
    }
  }

  const total = Number(
    (
      image * weights.image +
      description * weights.description +
      category * weights.category +
      location * weights.location +
      time * weights.time
    ).toFixed(2)
  );

  return {
    score: total,
    breakdown: { image, description, category, location, time },
    reasoning
  };
}
