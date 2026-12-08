import crypto from 'node:crypto';
import { runIntakeAgent } from './intakeAgent.js';
import {
  evaluateClaimWithMCQ,
  generateItemChallengeMCQ
} from '../services/geminiService.js';

/**
 * Ingests a newly reported item without automatic matching.
 */
export async function processNewItemWorkflow({ store, input }) {
  const item = await runIntakeAgent({ store, input });
  return { item };
}

/**
 * Generates framed MCQ verification questions for an item and stores answers server-side.
 */
export async function createItemChallengeWorkflow({ store, item }) {
  const generated = await generateItemChallengeMCQ({ item });
  const challenge = store.addChallenge({
    id: store.generateId('chal'),
    itemId: item.id,
    provider: generated.provider,
    questions: generated.questions,
    createdAt: new Date().toISOString()
  });

  // Never expose correctIndex to client
  return {
    challengeId: challenge.id,
    questions: challenge.questions.map((q) => ({
      id: q.id,
      question: q.question,
      options: q.options
    }))
  };
}

/**
 * Evaluates a user-initiated claim (Item Name + MCQ answers) against a reported item.
 */
export async function processItemClaimWorkflow({
  store,
  item,
  challenge,
  itemName,
  selectedAnswers,
  claimantName,
  claimantEmail
}) {
  const evaluation = evaluateClaimWithMCQ({
    item,
    itemName,
    challenge,
    selectedAnswers
  });
  const status = evaluation.verified ? 'verified' : 'needs_review';

  const claim = store.addClaim({
    id: store.generateId('claim'),
    itemId: item.id,
    challengeId: challenge.id,
    itemName,
    selectedAnswers,
    claimantName,
    claimantEmail,
    status,
    evaluation,
    recovery: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  if (evaluation.verified) {
    store.updateItem(item.id, { status: 'verified' });
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: claimantEmail,
      type: 'verified',
      title: `Ownership Confirmed for "${item.title}"`,
      message: 'Your item name and verification details matched. You can now schedule a safe pickup.',
      claimId: claim.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  store.addAgentLog({
    agent: 'Ownership Check',
    action: evaluation.verified
      ? `Confirmed claim on "${item.title}"`
      : `Claim on "${item.title}" needs more detail`,
    detail: evaluation.feedback
  });

  return claim;
}

/**
 * Schedules a safe handoff and issues a pickup code for a verified claim.
 */
export function processClaimScheduleWorkflow({ store, claim, handoffLocation, scheduledTime, notes }) {
  const pickupCode = `REC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const recovery = {
    pickupCode,
    handoffLocation,
    scheduledTime,
    notes: notes || '',
    scheduledAt: new Date().toISOString(),
    completedAt: null
  };

  const updated = store.updateClaim(claim.id, {
    status: 'handoff_scheduled',
    recovery
  });

  const item = store.getItemById(claim.itemId);
  if (item) {
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: claim.claimantEmail,
      type: 'handoff_scheduled',
      title: `Pickup Scheduled (${pickupCode})`,
      message: `Meet at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}. Share code ${pickupCode} at handoff.`,
      claimId: claim.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  store.addAgentLog({
    agent: 'Case Coordinator',
    action: `Scheduled handoff (${pickupCode})`,
    detail: `Meeting at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}.`
  });

  return updated;
}

/**
 * Marks a claim and its item as returned.
 */
export function processClaimRecoverWorkflow({ store, claim }) {
  const updated = store.updateClaim(claim.id, {
    status: 'recovered',
    recovery: {
      ...(claim.recovery || {}),
      completedAt: new Date().toISOString()
    }
  });

  store.updateItem(claim.itemId, { status: 'recovered' });
  store.addAgentLog({
    agent: 'Case Coordinator',
    action: 'Item returned to owner',
    detail: `Claim ${claim.id} completed and closed.`
  });

  return updated;
}
