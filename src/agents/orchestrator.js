import { runIntakeAgent } from './intakeAgent.js';
import { runMatcherAgent } from './matcherAgent.js';
import {
  prepareVerificationQuestions,
  verifyOwnershipAnswers
} from './verificationAgent.js';
import {
  completeRecovery,
  notifyMatchDiscovered,
  notifyVerificationOutcome,
  scheduleRecoveryHandoff
} from './recoveryAgent.js';

/**
 * Orchestrates the full autonomous Lost & Found Detective pipeline when a new item is reported:
 * 1. Vision & Intake Agent -> 2. Matcher Agent -> 3. Verification Agent -> 4. Notification Agent.
 */
export async function processNewItemWorkflow({ store, input }) {
  const item = await runIntakeAgent({ store, input });
  const rawMatches = await runMatcherAgent({ store, newItem: item });

  const preparedMatches = [];
  for (const { match, lostItem, foundItem } of rawMatches) {
    const withQuestions = await prepareVerificationQuestions({
      store,
      match,
      lostItem,
      foundItem
    });
    notifyMatchDiscovered({ store, match: withQuestions, lostItem, foundItem });
    preparedMatches.push(withQuestions);
  }

  return { item, matches: preparedMatches };
}

/**
 * Orchestrates verification answer evaluation and notification dispatch.
 */
export async function processVerificationWorkflow({ store, match, answers }) {
  const { match: updatedMatch, lostItem, foundItem, evaluation } =
    await verifyOwnershipAnswers({ store, match, answers });

  notifyVerificationOutcome({
    store,
    match: updatedMatch,
    lostItem,
    foundItem,
    evaluation
  });

  return updatedMatch;
}

/**
 * Orchestrates recovery scheduling.
 */
export function processRecoveryScheduleWorkflow({ store, match, handoffLocation, scheduledTime, notes }) {
  return scheduleRecoveryHandoff({
    store,
    match,
    handoffLocation,
    scheduledTime,
    notes
  });
}

/**
 * Orchestrates final recovery confirmation.
 */
export function processRecoveryCompletionWorkflow({ store, match }) {
  return completeRecovery({ store, match });
}
