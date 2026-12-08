import { config } from '../config.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Returns true if a Google Gemini API key is configured.
 * @returns {boolean}
 */
export function isGeminiConfigured() {
  return Boolean(config.geminiApiKey);
}

/**
 * Builds a Google Maps search URL for a location or coordinate pair.
 * @param {string} location
 * @param {number|null} [latitude]
 * @param {number|null} [longitude]
 * @returns {string}
 */
export function buildGoogleMapsUrl(location, latitude = null, longitude = null) {
  if (typeof latitude === 'number' && typeof longitude === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location || 'Lost and Found')}`;
}

/**
 * Calls Google Gemini generateContent endpoint with optional image inlineData.
 * @param {object} params
 * @param {string} params.prompt
 * @param {string} [params.imageDataUrl]
 * @param {boolean} [params.expectJson]
 * @returns {Promise<string|object|null>}
 */
async function callGemini({ prompt, imageDataUrl = '', expectJson = true }) {
  if (!config.geminiApiKey) return null;

  const parts = [{ text: prompt }];
  if (imageDataUrl) {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(imageDataUrl);
    if (match) {
      parts.push({
        inlineData: {
          mimeType: match[1],
          data: match[2]
        }
      });
    }
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.2,
      ...(expectJson ? { responseMimeType: 'application/json' } : {})
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(
      `${GEMINI_BASE}/${encodeURIComponent(config.geminiModel)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': config.geminiApiKey
        },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    if (!expectJson) return text;
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const KNOWN_COLORS = [
  'black', 'white', 'silver', 'gray', 'grey', 'blue', 'navy', 'red',
  'green', 'yellow', 'gold', 'rose', 'pink', 'purple', 'orange', 'brown', 'tan'
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'near',
  'left', 'found', 'lost', 'item', 'inside', 'around', 'about', 'very', 'some'
]);

/**
 * Extracts normalized keywords from text for fallback NLP.
 * @param {string} text
 * @returns {string[]}
 */
export function extractKeywords(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 20);
}

/**
 * Analyzes an item's image and text using Google Gemini Vision (with heuristic fallback).
 */
export async function analyzeItemWithAI({ imageDataUrl, title, description, category, color }) {
  const prompt = [
    'You are the Vision & Intake Agent for a Lost & Found Detective platform.',
    'Analyze the item photo (if provided) and text details. Return strict JSON with keys:',
    '{ "detectedCategory": string, "colors": string[], "brandOrModel": string, "distinctiveFeatures": string[], "keywords": string[], "condition": string, "visualSummary": string }.',
    `Title: ${title}`,
    `Description: ${description}`,
    `User Category: ${category}`,
    `User Color: ${color || 'unspecified'}`
  ].join('\n');

  const geminiResult = await callGemini({ prompt, imageDataUrl, expectJson: true });
  if (geminiResult && typeof geminiResult === 'object') {
    return {
      provider: 'gemini-api',
      model: config.geminiModel,
      detectedCategory: String(geminiResult.detectedCategory || category),
      colors: Array.isArray(geminiResult.colors) ? geminiResult.colors.slice(0, 5) : [],
      brandOrModel: String(geminiResult.brandOrModel || ''),
      distinctiveFeatures: Array.isArray(geminiResult.distinctiveFeatures)
        ? geminiResult.distinctiveFeatures.slice(0, 6)
        : [],
      keywords: Array.isArray(geminiResult.keywords) ? geminiResult.keywords.slice(0, 15) : [],
      condition: String(geminiResult.condition || 'good'),
      visualSummary: String(geminiResult.visualSummary || description.slice(0, 180))
    };
  }

  // Deterministic fallback when GEMINI_API_KEY is not configured
  const combined = `${title} ${description} ${color || ''}`.toLowerCase();
  const detectedColors = KNOWN_COLORS.filter((c) => combined.includes(c));
  if (color && !detectedColors.includes(color.toLowerCase())) {
    detectedColors.unshift(color.toLowerCase());
  }
  const keywords = extractKeywords(`${title} ${description}`);

  return {
    provider: 'heuristic-fallback',
    model: 'local-nlp-v1',
    detectedCategory: category,
    colors: detectedColors.slice(0, 4),
    brandOrModel: '',
    distinctiveFeatures: keywords.slice(0, 4),
    keywords,
    condition: 'unspecified',
    visualSummary: `${color ? `${color} ` : ''}${title}: ${description.slice(0, 140)}`
  };
}

/**
 * Computes semantic match score and reasoning between a lost and found item via Gemini.
 */
export async function scoreSemanticMatchWithAI({ lostItem, foundItem }) {
  const prompt = [
    'You are the Matcher Agent for a Lost & Found Detective platform.',
    'Compare this LOST item and FOUND item. Evaluate whether they could be the same physical object.',
    'Return strict JSON: { "score": number (0 to 1), "reasoning": string, "sharedSignals": string[] }.',
    `LOST: title="${lostItem.title}", category="${lostItem.category}", color="${lostItem.color}", location="${lostItem.location}", time="${lostItem.timestamp}", description="${lostItem.description}", aiSummary="${lostItem.aiAnalysis?.visualSummary || ''}"`,
    `FOUND: title="${foundItem.title}", category="${foundItem.category}", color="${foundItem.color}", location="${foundItem.location}", time="${foundItem.timestamp}", description="${foundItem.description}", aiSummary="${foundItem.aiAnalysis?.visualSummary || ''}"`
  ].join('\n');

  const geminiResult = await callGemini({ prompt, expectJson: true });
  if (geminiResult && typeof geminiResult.score === 'number') {
    return {
      provider: 'gemini-api',
      score: Math.max(0, Math.min(1, geminiResult.score)),
      reasoning: String(geminiResult.reasoning || 'Evaluated by Gemini AI.'),
      sharedSignals: Array.isArray(geminiResult.sharedSignals) ? geminiResult.sharedSignals : []
    };
  }

  return null;
}

/**
 * Generates 3 ownership verification questions from the found item without leaking secret details.
 */
export async function generateVerificationQuestionsWithAI({ foundItem, lostItem }) {
  const prompt = [
    'You are the Verification Agent for a Lost & Found platform.',
    'Generate exactly 3 short, specific ownership verification questions to ask the person claiming the lost item.',
    'Base questions on the FOUND item details and secretDetails WITHOUT revealing the answers in the questions.',
    'Return strict JSON: { "questions": [ { "id": "q1", "question": string, "hint": string } ] }.',
    `FOUND ITEM: title="${foundItem.title}", category="${foundItem.category}", description="${foundItem.description}", secretDetails="${foundItem.secretDetails || 'none provided'}", features=${JSON.stringify(foundItem.aiAnalysis?.distinctiveFeatures || [])}`,
    `LOST CLAIM: title="${lostItem.title}", description="${lostItem.description}"`
  ].join('\n');

  const geminiResult = await callGemini({ prompt, expectJson: true });
  if (geminiResult && Array.isArray(geminiResult.questions) && geminiResult.questions.length >= 2) {
    return {
      provider: 'gemini-api',
      questions: geminiResult.questions.slice(0, 3).map((q, idx) => ({
        id: q.id || `q${idx + 1}`,
        question: String(q.question || ''),
        hint: String(q.hint || '')
      }))
    };
  }

  // Tailored deterministic fallback questions
  const categoryQuestions = {
    electronics: [
      { id: 'q1', question: 'What is on the lockscreen/wallpaper or protective case?', hint: 'Describe colors, stickers, or pattern' },
      { id: 'q2', question: 'Are there any scratches, stickers, or engravings on the device?', hint: 'Mention placement if any' },
      { id: 'q3', question: 'What exact brand/model or storage capacity is it?', hint: 'e.g. brand and model name' }
    ],
    wallet: [
      { id: 'q1', question: 'What cards, IDs, or items were inside the wallet?', hint: 'Name 1-2 non-sensitive items or bank names' },
      { id: 'q2', question: 'What material, brand, or distinctive wear marks does it have?', hint: 'e.g. leather, zipper, scuff' },
      { id: 'q3', question: 'Approximately how much cash or what currency was inside?', hint: 'Approximate amount or none' }
    ],
    bags: [
      { id: 'q1', question: 'Name at least two items that were inside the bag.', hint: 'Contents inside main or side pockets' },
      { id: 'q2', question: 'Are there any keychains, tags, pins, or patches attached?', hint: 'Describe any exterior markings' },
      { id: 'q3', question: 'What brand or compartment layout does the bag have?', hint: 'Brand name or pocket details' }
    ],
    keys: [
      { id: 'q1', question: 'How many keys are on the ring and what types are they?', hint: 'e.g. car fob, house keys' },
      { id: 'q2', question: 'Describe the keychain, fob, or lanyard attached.', hint: 'Color, logo, or material' },
      { id: 'q3', question: 'Where specifically do you think you dropped it?', hint: 'Exact spot or nearby landmark' }
    ]
  };

  const questions = categoryQuestions[foundItem.category] || [
    { id: 'q1', question: 'Describe a unique mark, sticker, engraving, or wear pattern on the item.', hint: 'Something not obvious from a distance' },
    { id: 'q2', question: 'What brand, model, or exact material is the item made of?', hint: 'Specific maker or material' },
    { id: 'q3', question: 'What was inside or attached to the item when you lost it?', hint: 'Any accompanying accessory or detail' }
  ];

  return {
    provider: 'heuristic-fallback',
    questions
  };
}

/**
 * Evaluates claimant's verification answers against found item details.
 */
export async function evaluateVerificationWithAI({ foundItem, questions, answers }) {
  const qaPairs = questions.map((q, i) => ({
    question: q.question,
    answer: answers[i] || ''
  }));

  const prompt = [
    'You are the Verification Agent for a Lost & Found Detective platform.',
    'Evaluate whether the claimant answers convincingly match the FOUND item description and secretDetails.',
    'Return strict JSON: { "verified": boolean, "confidence": number (0 to 1), "feedback": string }.',
    `FOUND ITEM: title="${foundItem.title}", color="${foundItem.color}", description="${foundItem.description}", secretDetails="${foundItem.secretDetails || 'none'}"`,
    `CLAIMANT Q&A: ${JSON.stringify(qaPairs)}`
  ].join('\n');

  const geminiResult = await callGemini({ prompt, expectJson: true });
  if (geminiResult && typeof geminiResult.verified === 'boolean') {
    const confidence = typeof geminiResult.confidence === 'number'
      ? Math.max(0, Math.min(1, geminiResult.confidence))
      : geminiResult.verified ? 0.85 : 0.3;
    return {
      provider: 'gemini-api',
      verified: geminiResult.verified,
      confidence,
      feedback: String(geminiResult.feedback || 'Evaluated by Gemini Verification Agent.')
    };
  }

  // Deterministic fallback evaluation: check overlap against secretDetails + description + color
  const referenceText = `${foundItem.secretDetails || ''} ${foundItem.description} ${foundItem.color} ${foundItem.title}`.toLowerCase();
  const refTokens = new Set(extractKeywords(referenceText));
  const answerText = answers.join(' ').toLowerCase();
  const ansTokens = extractKeywords(answerText);

  let hits = 0;
  for (const token of ansTokens) {
    if (refTokens.has(token) || referenceText.includes(token)) {
      hits += 1;
    }
  }

  // Reward detailed answers when no secretDetails were provided
  const avgLen = answers.reduce((sum, a) => sum + a.trim().length, 0) / Math.max(1, answers.length);
  const rawScore = foundItem.secretDetails
    ? Math.min(1, (hits / Math.max(2, Math.min(refTokens.size, 6))) * 0.85 + (avgLen >= 8 ? 0.15 : 0))
    : Math.min(1, (hits * 0.22) + (avgLen >= 10 ? 0.35 : 0.1));

  const confidence = Number(rawScore.toFixed(2));
  const verified = confidence >= 0.45;

  return {
    provider: 'heuristic-fallback',
    verified,
    confidence,
    feedback: verified
      ? `Ownership verified (${Math.round(confidence * 100)}% confidence): specific details align with the found item.`
      : `Verification inconclusive (${Math.round(confidence * 100)}% confidence): answers did not sufficiently match hidden item details.`
  };
}
