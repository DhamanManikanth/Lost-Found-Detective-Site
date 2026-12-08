import crypto from 'node:crypto';
import { buildGoogleMapsUrl } from '../services/geminiService.js';

/**
 * Generates safe public handoff suggestions with Google Maps links.
 */
export function suggestHandoffSpots(foundItem) {
  const baseLocation = foundItem?.location || 'Campus Central';
  const mapsUrl = buildGoogleMapsUrl(baseLocation, foundItem?.latitude, foundItem?.longitude);

  return [
    {
      name: `${baseLocation} — Security / Info Desk`,
      safetyNote: 'Staffed public desk with CCTV coverage',
      mapsUrl
    },
    {
      name: 'Central Campus Lost & Found Office',
      safetyNote: 'Official verified handoff counter',
      mapsUrl: buildGoogleMapsUrl('Central Campus Student Union')
    }
  ];
}

/**
 * Notifies users about match discovery.
 */
export function notifyMatchDiscovered({ store, match, lostItem, foundItem }) {
  const pct = Math.round(match.score * 100);
  store.addNotification({
    id: store.generateId('notif'),
    recipientEmail: lostItem.contactEmail,
    type: 'match_found',
    title: `Potential Match Found (${pct}% confidence)`,
    message: `Your lost "${lostItem.title}" matched "${foundItem.title}" near ${foundItem.location}. Answer 3 ownership questions to verify.`,
    matchId: match.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  store.addNotification({
    id: store.generateId('notif'),
    recipientEmail: foundItem.contactEmail,
    type: 'match_found',
    title: `Owner Lead Identified (${pct}% confidence)`,
    message: `A lost report ("${lostItem.title}") matched the item you found. Verification is in progress.`,
    matchId: match.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  store.addAgentLog({
    agent: 'Notification & Recovery Agent',
    action: `Dispatched match notifications for ${match.id}`,
    detail: `Notified ${lostItem.contactEmail} and ${foundItem.contactEmail}`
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
  const mapsUrl = buildGoogleMapsUrl(handoffLocation, foundItem?.latitude, foundItem?.longitude);

  const recovery = {
    pickupCode,
    handoffLocation,
    scheduledTime,
    notes: notes || '',
    mapsUrl,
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
    agent: 'Notification & Recovery Agent',
    action: `Scheduled handoff ${pickupCode} for ${match.id}`,
    detail: `Location="${handoffLocation}", Google Maps link generated.`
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
    agent: 'Notification & Recovery Agent',
    action: `Completed recovery for ${match.id}`,
    detail: `Items ${match.lostItemId} and ${match.foundItemId} marked RECOVERED.`
  });

  return updatedMatch;
}
