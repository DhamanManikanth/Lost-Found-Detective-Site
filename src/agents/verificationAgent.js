import {
  evaluateVerificationWithAI,
  generateVerificationQuestionsWithAI
} from '../services/geminiService.js';

/**
 * Generates ownership verification questions for a newly created match.
 */
export async function prepareVerificationQuestions({ store, match, lostItem, foundItem }) {
  const generated = await generateVerificationQuestionsWithAI({ foundItem, lostItem });
  const updated = store.updateMatch(match.id, {
    questions: generated.questions,
    status: 'verifying'
  });

  store.addAgentLog({
    agent: 'Ownership Check',
    action: `Prepared ${generated.questions.length} verification questions`,
    detail: `Tailored to the found ${foundItem.category} without exposing private details.`
  });

  return updated;
}

/**
 * Evaluates claimant answers against found item evidence and updates match status.
 */
export async function verifyOwnershipAnswers({ store, match, answers }) {
  const foundItem = store.getItemById(match.foundItemId);
  const lostItem = store.getItemById(match.lostItemId);
  if (!foundItem || !lostItem) {
    throw new Error('Associated lost or found item no longer exists.');
  }

  const evaluation = await evaluateVerificationWithAI({
    foundItem,
    questions: match.questions,
    answers
  });

  const nextStatus = evaluation.verified ? 'verified' : 'needs_review';
  const updatedMatch = store.updateMatch(match.id, {
    status: nextStatus,
    verificationResult: {
      ...evaluation,
      answers,
      evaluatedAt: new Date().toISOString()
    }
  });

  store.addAgentLog({
    agent: 'Ownership Check',
    action: evaluation.verified ? 'Ownership confirmed' : 'Additional details requested',
    detail: evaluation.feedback
  });

  return { match: updatedMatch, lostItem, foundItem, evaluation };
}
