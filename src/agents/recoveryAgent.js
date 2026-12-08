import crypto from 'node:crypto';

/**
 * Generates safe public handoff suggestions.
 */
export function suggestHandoffSpots(foundItem) {
  const baseLocation = foundItem?.location;
  const spots = [];
  if (baseLocation) {
    spots.push({
      name: `${baseLocation} — Security or Reception Desk`,
      safetyNote: 'Staffed public desk'
    });
  }
  spots.push({
    name: 'Main Reception / Lost & Found Desk',
    safetyNote: 'Official verified handoff counter'
  });
  return spots;
}

/**
 * Notifies users about match discovery.
 */
export function notifyMatchDiscovered({ store, match, lostItem, foundItem }) {
  const pct = Math.round(match.score * 100);
  const whereText = foundItem.location ? ` near ${foundItem.location}` : '';
  store.addNotification({
    id: store.generateId('notif'),
    recipientEmail: lostItem.contactEmail,
    type: 'match_found',
    title: `Potential Match Found (${pct}% match)`,
    message: `Good news — your lost "${lostItem.title}" closely matches a found "${foundItem.title}"${whereText}. Answer 3 quick questions to confirm ownership.`,
    matchId: match.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  store.addNotification({
    id: store.generateId('notif'),
    recipientEmail: foundItem.contactEmail,
    type: 'match_found',
    title: `Possible Owner Found (${pct}% match)`,
    message: `Someone reported a lost "${lostItem.title}" matching the item you found. We have sent them a quick ownership check.`,
    matchId: match.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  store.addAgentLog({
    agent: 'Case Coordinator',
    action: `Notified owner and finder about a ${pct}% match`,
    detail: `Sent alerts to ${lostItem.contactName} and ${foundItem.contactName}.`
  });
}

/**
 * Notifies users after ownership verification evaluation.
 */
export function notifyVerificationOutcome({ store, match, lostItem, foundItem, evaluation }) {
  if (evaluation.verified) {
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: lostItem.contactEmail,
      type: 'verified',
      title: 'Ownership Verified — Schedule Recovery',
      message: `Your ownership of "${foundItem.title}" is verified (${Math.round(evaluation.confidence * 100)}%). Choose a safe handoff spot to get your pickup code.`,
      matchId: match.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  } else {
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: lostItem.contactEmail,
      type: 'needs_review',
      title: 'Additional Verification Needed',
      message: `Your answers for "${foundItem.title}" need closer review (${Math.round(evaluation.confidence * 100)}%). You may retry with more specific details.`,
      matchId: match.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }
}

/**
 * Schedules a safe recovery handoff and issues a 6-character pickup code.
 */
export function scheduleRecoveryHandoff({ store, match, handoffLocation, scheduledTime, notes }) {
  const foundItem = store.getItemById(match.foundItemId);
  const lostItem = store.getItemById(match.lostItemId);
  const pickupCode = `REC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const recovery = {
    pickupCode,
    handoffLocation,
    scheduledTime,
    notes: notes || '',
    suggestedSpots: suggestHandoffSpots(foundItem),
    scheduledAt: new Date().toISOString(),
    completedAt: null
  };

  const updatedMatch = store.updateMatch(match.id, {
    status: 'handoff_scheduled',
    recovery
  });

  if (lostItem && foundItem) {
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: lostItem.contactEmail,
      type: 'handoff_scheduled',
      title: `Recovery Scheduled (${pickupCode})`,
      message: `Meet at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}. Share pickup code ${pickupCode} at handoff.`,
      matchId: match.id,
      read: false,
      createdAt: new Date().toISOString()
    });
    store.addNotification({
      id: store.generateId('notif'),
      recipientEmail: foundItem.contactEmail,
      type: 'handoff_scheduled',
      title: `Handoff Confirmed (${pickupCode})`,
      message: `Verified owner scheduled pickup at "${handoffLocation}". Confirm code ${pickupCode} when handing over "${foundItem.title}".`,
      matchId: match.id,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  store.addAgentLog({
    agent: 'Case Coordinator',
    action: `Scheduled handoff (${pickupCode})`,
    detail: `Meeting at "${handoffLocation}" on ${new Date(scheduledTime).toLocaleString()}.`
  });

  return updatedMatch;
}

/**
 * Completes the recovery lifecycle and marks both items as recovered.
 */
export function completeRecovery({ store, match }) {
  const updatedMatch = store.updateMatch(match.id, {
    status: 'recovered',
    recovery: {
      ...(match.recovery || {}),
      completedAt: new Date().toISOString()
    }
  });

  store.updateItem(match.lostItemId, { status: 'recovered' });
  store.updateItem(match.foundItemId, { status: 'recovered' });

  store.addAgentLog({
    agent: 'Case Coordinator',
    action: 'Item successfully returned to owner',
    detail: 'Both reports have been closed as recovered.'
  });

  return updatedMatch;
}
