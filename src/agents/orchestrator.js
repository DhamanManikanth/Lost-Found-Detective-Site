import crypto from 'node:crypto';
import { config } from '../config.js';
import { runIntakeAgent } from './intakeAgent.js';
import { evaluateItemMatch } from './matchingEngine.js';
import {
  evaluateClaimWithMCQ,
  generateItemChallengeMCQ
} from '../services/geminiService.js';

/**
 * Ingests a newly reported item and automatically compares it against open opposite-type reports.
 * Never treats AI match score as proof of ownership.
 */
export async function processNewItemWorkflow({ store, input }) {
  const item = await runIntakeAgent({ store, input });

  const oppositeType = item.type === 'lost' ? 'found' : 'lost';
  const candidates = store
    .getItems({ type: oppositeType })
    .filter((c) => !['recovered', 'expired', 'removed'].includes(c.status));

  const matchesCreated = [];

  for (const candidate of candidates) {
    const lostItem = item.type === 'lost' ? item : candidate;
    const foundItem = item.type === 'found' ? item : candidate;

    if (store.findExistingMatch(lostItem.id, foundItem.id)) continue;

    const evaluation = await evaluateItemMatch(lostItem, foundItem);
    if (evaluation.score >= config.matchThreshold) {
      const match = store.addMatch({
        id: store.generateId('match'),
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        score: evaluation.score,
        breakdown: evaluation.breakdown,
        reasoning: evaluation.reasoning,
        status: 'potential',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      if (lostItem.status === 'open') store.updateItem(lostItem.id, { status: 'matched' });
      if (foundItem.status === 'open') store.updateItem(foundItem.id, { status: 'matched' });

      const pct = Math.round(match.score * 100);
      store.addNotification({
        id: store.generateId('notif'),
        recipientEmail: lostItem.contactEmail,
        type: 'match_found',
        title: `Potential Match Found (${pct}% similarity)`,
        message: `A found "${foundItem.title}" may match your lost "${lostItem.title}". View the match and answer verification questions to claim.`,
        matchId: match.id,
        read: false,
        createdAt: new Date().toISOString()
      });

      store.addNotification({
        id: store.generateId('notif'),
        recipientEmail: foundItem.contactEmail,
        type: 'match_found',
        title: `Possible Owner Match (${pct}% similarity)`,
        message: `A lost report ("${lostItem.title}") resembles the "${foundItem.title}" you found.`,
        matchId: match.id,
        read: false,
        createdAt: new Date().toISOString()
      });

      store.addAgentLog({
        agent: 'AI Matching Engine',
        action: `Found ${pct}% similarity: "${lostItem.title}" ↔ "${foundItem.title}"`,
        detail: evaluation.reasoning
      });

      matchesCreated.push(match);
    }
  }

  return { item, matchesCreated };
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
 * Submits a user claim. AI evaluates answer alignment, but ownership is NEVER
 * auto-approved solely by AI — it requires finder confirmation or manual review.
 */
export async function processItemClaimWorkflow({
  store,
  item,
  challenge,
  itemName,
  selectedAnswers,
  claimantName,
  claimantEmail,
  claimantNote = ''
}) {
  const evaluation = evaluateClaimWithMCQ({
    item,
    itemName,
    challenge,
    selectedAnswers
  });

  // Never auto-approve ownership solely on AI score: always await finder confirmation (or manual review if mismatched)
  const status = evaluation.verified ? 'pending_finder_confirmation' : 'manual_review';

  const formattedQA = challenge.questions.map((q, idx) => ({
    question: q.question,
    selectedOption: q.options[selectedAnswers[idx]] || 'No selection',
    matchedItemDetail: Number(selectedAnswers[idx]) === q.correctIndex
  }));

  const claim = store.addClaim({
    id: store.generateId('claim'),
    itemId: item.id,
    challengeId: challenge.id,
    itemName,
    selectedAnswers,
    formattedQA,
    claimantName,
    claimantEmail,
    claimantNote,
    status,
    evaluation,
    reviewNotes: '',
    recovery: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  store.addNotification({
    id: store.generateId('notif'),
    recipientEmail: item.contactEmail,
    type: 'claim_submitted',
    title: `New Claim on "${item.title}"`,
    message: `${claimantName} answered your verification questions (${evaluation.correctCount}/${evaluation.totalQs} matched). Review and confirm in your Dashboard.`,
    claimId: claim.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  store.addAgentLog({
    agent: 'Ownership Verification',
    action: `Claim submitted by ${claimantName} on "${item.title}"`,
    detail: `Status: ${status.replaceAll('_', ' ')} (${evaluation.correctCount}/${evaluation.totalQs} questions matched). Awaiting finder/admin confirmation.`
  });

  return claim;
}

/**
 * Allows the finder or an admin to confirm, reject, or escalate a claim to manual review.
 */
export function processClaimReviewWorkflow({ store, claim, decision, notes = '' }) {
  const statusMap = {
    approve: 'verified',
    reject: 'rejected',
    manual_review: 'manual_review'
  };

  const nextStatus = statusMap[decision];
  const updated = store.updateClaim(claim.id, {
    status: nextStatus,
    reviewNotes: notes
  });

  const item = store.getItemById(claim.itemId);
  if (nextStatus === 'verified' && item) {
    store.updateItem(item.id, { status: 'verified' });
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: claim.claimantEmail,
      type: 'verified',
      title: `Ownership Confirmed for "${item.title}"`,
      message: 'The finder confirmed your verification answers. You can now coordinate a safe handover.',
      claimId: claim.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  } else if (nextStatus === 'rejected' && item) {
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: claim.claimantEmail,
      type: 'rejected',
      title: `Claim Declined for "${item.title}"`,
      message: notes || 'The finder could not confirm ownership from the submitted answers.',
      claimId: claim.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  store.addAgentLog({
    agent: 'Finder / Admin Review',
    action: `Claim ${claim.id} marked ${nextStatus}`,
    detail: notes || `Decision: ${decision}`
  });

  return updated;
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
      title: `Handover Scheduled (${pickupCode})`,
      message: `Meet at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}. Share code ${pickupCode} at pickup.`,
      claimId: claim.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  store.addAgentLog({
    agent: 'Handover Coordinator',
    action: `Scheduled handover (${pickupCode})`,
    detail: `Meeting at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}.`
  });

  return updated;
}

/**
 * Marks a claim and its item (and any linked match) as recovered.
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

  for (const match of store.getMatches()) {
    if (match.foundItemId === claim.itemId || match.lostItemId === claim.itemId) {
      store.updateMatch(match.id, { status: 'recovered' });
    }
  }

  store.addAgentLog({
    agent: 'Handover Coordinator',
    action: 'Item returned to owner',
    detail: `Claim ${claim.id} completed and closed.`
  });

  return updated;
}
