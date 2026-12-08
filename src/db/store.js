import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../config.js';
import { fuzzySearchMatch } from '../utils/fuzzy.js';

/**
 * Creates a clean SVG data URL thumbnail for seeded demo items so zero binary assets are needed.
 * @param {string} label
 * @param {string} bg
 * @param {string} accent
 * @returns {string}
 */
function makeSeedSvg(label, bg, accent) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" rx="16" fill="${bg}"/><circle cx="160" cy="82" r="38" fill="${accent}" opacity="0.22"/><text x="160" y="92" font-family="system-ui,sans-serif" font-size="28" font-weight="700" fill="${accent}" text-anchor="middle">${label}</text><text x="160" y="152" font-family="system-ui,sans-serif" font-size="13" fill="#cbd5e1" text-anchor="middle">Sample Item Preview</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function createInitialSeed() {
  const now = Date.now();
  const h = (hoursAgo) => new Date(now - hoursAgo * 3600 * 1000).toISOString();

  const items = [
    {
      id: 'item-lost-1',
      type: 'lost',
      title: 'Space Gray MacBook Pro 14" in Navy Sleeve',
      description: 'Left my Space Gray MacBook Pro 14-inch inside a navy padded Tomtoc sleeve near the Central Library 2nd floor study pods. Has a small Gemini sticker on the corner.',
      category: 'electronics',
      color: 'gray',
      location: 'Central Library, 2nd Floor Study Pods',
      latitude: 37.4275,
      longitude: -122.1697,
      timestamp: h(6),
      contactName: 'Aarav Sharma',
      contactEmail: 'aarav@example.edu',
      secretDetails: '',
      imageDataUrl: makeSeedSvg('LAPTOP', '#1e293b', '#38bdf8'),
      status: 'open',
      aiAnalysis: {
        provider: 'heuristic-fallback',
        model: 'local-nlp-v1',
        detectedCategory: 'electronics',
        colors: ['gray', 'navy'],
        brandOrModel: 'Apple MacBook Pro 14"',
        distinctiveFeatures: ['navy sleeve', 'gemini sticker', 'study pods'],
        keywords: ['macbook', 'pro', 'navy', 'sleeve', 'library', 'sticker'],
        condition: 'good',
        visualSummary: 'Space Gray MacBook Pro 14" in navy padded sleeve with corner sticker'
      },
      createdAt: h(5.5)
    },
    {
      id: 'item-found-1',
      type: 'found',
      title: 'Apple Laptop in Dark Blue Padded Case',
      description: 'Found an Apple laptop inside a dark blue zippered sleeve left on a desk at Central Library Level 2. Handed to front desk security.',
      category: 'electronics',
      color: 'blue',
      location: 'Central Library Level 2',
      latitude: 37.4277,
      longitude: -122.1695,
      timestamp: h(4),
      contactName: 'Campus Security Desk',
      contactEmail: 'security@example.edu',
      secretDetails: 'Gemini AI sticker on bottom-right corner, navy Tomtoc sleeve, silver USB-C dongle in front pocket',
      imageDataUrl: makeSeedSvg('FOUND', '#0f172a', '#34d399'),
      status: 'open',
      aiAnalysis: {
        provider: 'heuristic-fallback',
        model: 'local-nlp-v1',
        detectedCategory: 'electronics',
        colors: ['blue', 'gray'],
        brandOrModel: 'Apple Laptop',
        distinctiveFeatures: ['blue zippered sleeve', 'central library'],
        keywords: ['apple', 'laptop', 'blue', 'sleeve', 'library', 'desk'],
        condition: 'good',
        visualSummary: 'Apple laptop in dark blue padded zippered sleeve found at Central Library'
      },
      createdAt: h(3.8)
    },
    {
      id: 'item-found-2',
      type: 'found',
      title: 'Brown Leather Bifold Wallet',
      description: 'Found a worn brown leather bifold wallet near the Engineering Quad coffee kiosk around noon.',
      category: 'wallet',
      color: 'brown',
      location: 'Engineering Quad Coffee Kiosk',
      timestamp: h(5),
      contactName: 'Kiran Verma',
      contactEmail: 'kiran@example.edu',
      secretDetails: 'Student ID card and blue transit pass inside',
      imageDataUrl: makeSeedSvg('WALLET', '#271a14', '#f59e0b'),
      status: 'open',
      aiAnalysis: {
        provider: 'heuristic-fallback',
        model: 'local-nlp-v1',
        detectedCategory: 'wallet',
        colors: ['brown'],
        brandOrModel: '',
        distinctiveFeatures: ['bifold', 'leather'],
        keywords: ['brown', 'leather', 'bifold', 'wallet', 'engineering', 'quad'],
        condition: 'worn',
        visualSummary: 'Worn brown leather bifold wallet found near Engineering Quad'
      },
      createdAt: h(4.8)
    }
  ];

  const matches = [
    {
      id: 'match-seed-1',
      lostItemId: 'item-lost-1',
      foundItemId: 'item-found-1',
      score: 0.87,
      breakdown: {
        image: 0.84,
        description: 0.9,
        category: 1.0,
        location: 0.72,
        time: 0.95
      },
      reasoning: 'High semantic & visual similarity (Apple laptop / MacBook Pro in blue/navy sleeve) and matching Central Library timeline.',
      status: 'potential',
      createdAt: h(3.7),
      updatedAt: h(3.7)
    }
  ];
  const claims = [];
  const challenges = [];
  const suspendedUsers = [];

  const notifications = [
    {
      id: 'notif-seed-1',
      recipientEmail: 'aarav@example.edu',
      type: 'match_found',
      title: 'Potential Match Found (87% similarity)',
      message: 'A found Apple laptop in a dark blue case may match your lost MacBook Pro. View the match and answer verification questions to claim.',
      matchId: 'match-seed-1',
      read: false,
      createdAt: h(3.7)
    }
  ];

  const agentLogs = [
    {
      id: 'log-seed-1',
      agent: 'Visual Review',
      action: 'Analyzed found report: "Apple Laptop in Dark Blue Padded Case"',
      detail: 'Identified as electronics (blue, gray).',
      timestamp: h(3.8)
    },
    {
      id: 'log-seed-2',
      agent: 'AI Matching Engine',
      action: 'Detected 87% similarity between lost MacBook and found Apple Laptop',
      detail: 'Awaiting owner claim and finder confirmation.',
      timestamp: h(3.7)
    }
  ];

  return { items, matches, claims, challenges, suspendedUsers, notifications, agentLogs };
}

/**
 * Store managing items, matches, notifications, and agent activity logs.
 * Persists optionally to a runtime JSON file when persistPath is provided.
 */
export class LostFoundStore {
  constructor({ persistPath = null } = {}) {
    this.persistPath = persistPath;
    this.data = createInitialSeed();
    if (this.persistPath && fs.existsSync(this.persistPath)) {
      try {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.items) && Array.isArray(parsed.claims)) {
          this.data = parsed;
        }
      } catch {
        // Ignore corrupt runtime file and use fresh seed
      }
    }
  }

  save() {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.persistPath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {
      // Fall back gracefully to in-memory if filesystem is read-only
    }
  }

  reset() {
    this.data = createInitialSeed();
    this.save();
  }

  generateId(prefix) {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }

  getItems({ type, status, search } = {}) {
    return this.data.items.filter((item) => {
      if (type && item.type !== type) return false;
      if (status && item.status !== status) return false;
      if (search) {
        const hay = `${item.title} ${item.description} ${item.location || ''} ${item.category} ${item.color || ''}`;
        if (!fuzzySearchMatch(search, hay)) return false;
      }
      return true;
    });
  }

  getItemById(id) {
    return this.data.items.find((item) => item.id === id) || null;
  }

  addItem(item) {
    this.data.items.unshift(item);
    this.save();
    return item;
  }

  findDuplicateItem({ type, title, contactEmail }) {
    const normTitle = (title || '').trim().toLowerCase();
    const normEmail = (contactEmail || '').trim().toLowerCase();
    return this.data.items.find(
      (i) =>
        i.type === type &&
        i.contactEmail.toLowerCase() === normEmail &&
        i.title.trim().toLowerCase() === normTitle &&
        !['recovered', 'expired', 'removed'].includes(i.status)
    ) || null;
  }

  getMatches() {
    if (!Array.isArray(this.data.matches)) this.data.matches = [];
    return this.data.matches;
  }

  getMatchById(id) {
    return this.getMatches().find((m) => m.id === id) || null;
  }

  findExistingMatch(lostItemId, foundItemId) {
    return this.getMatches().find(
      (m) => m.lostItemId === lostItemId && m.foundItemId === foundItemId
    ) || null;
  }

  addMatch(match) {
    if (!Array.isArray(this.data.matches)) this.data.matches = [];
    this.data.matches.unshift(match);
    this.save();
    return match;
  }

  updateMatch(id, patch) {
    const matches = this.getMatches();
    const idx = matches.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    matches[idx] = { ...matches[idx], ...patch, updatedAt: new Date().toISOString() };
    this.save();
    return matches[idx];
  }

  isUserSuspended(email) {
    if (!Array.isArray(this.data.suspendedUsers)) return false;
    return this.data.suspendedUsers.includes((email || '').toLowerCase());
  }

  setUserSuspended(email, suspended) {
    if (!Array.isArray(this.data.suspendedUsers)) this.data.suspendedUsers = [];
    const norm = (email || '').trim().toLowerCase();
    if (!norm) return;
    if (suspended && !this.data.suspendedUsers.includes(norm)) {
      this.data.suspendedUsers.push(norm);
    } else if (!suspended) {
      this.data.suspendedUsers = this.data.suspendedUsers.filter((e) => e !== norm);
    }
    this.save();
  }

  getSuspendedUsers() {
    return Array.isArray(this.data.suspendedUsers) ? this.data.suspendedUsers : [];
  }

  updateItem(id, patch) {
    const idx = this.data.items.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    this.data.items[idx] = { ...this.data.items[idx], ...patch };
    this.save();
    return this.data.items[idx];
  }

  addChallenge(challenge) {
    if (!Array.isArray(this.data.challenges)) this.data.challenges = [];
    this.data.challenges.unshift(challenge);
    this.save();
    return challenge;
  }

  getChallengeById(id) {
    if (!Array.isArray(this.data.challenges)) return null;
    return this.data.challenges.find((c) => c.id === id) || null;
  }

  getClaims() {
    return this.data.claims;
  }

  getClaimById(id) {
    return this.data.claims.find((c) => c.id === id) || null;
  }

  addClaim(claim) {
    this.data.claims.unshift(claim);
    this.save();
    return claim;
  }

  updateClaim(id, patch) {
    const idx = this.data.claims.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    this.data.claims[idx] = {
      ...this.data.claims[idx],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    this.save();
    return this.data.claims[idx];
  }

  getNotifications() {
    return this.data.notifications;
  }

  addNotification(notification) {
    this.data.notifications.unshift(notification);
    this.save();
    return notification;
  }

  markNotificationRead(id) {
    const idx = this.data.notifications.findIndex((n) => n.id === id);
    if (idx === -1) return null;
    this.data.notifications[idx].read = true;
    this.save();
    return this.data.notifications[idx];
  }

  getAgentLogs() {
    return this.data.agentLogs;
  }

  addAgentLog({ agent, action, detail }) {
    const entry = {
      id: this.generateId('log'),
      agent,
      action,
      detail,
      timestamp: new Date().toISOString()
    };
    this.data.agentLogs.unshift(entry);
    if (this.data.agentLogs.length > 100) {
      this.data.agentLogs.length = 100;
    }
    this.save();
    return entry;
  }
}

const defaultPersistPath = process.env.VERCEL
  ? path.join(os.tmpdir(), 'finder-runtime-db.json')
  : path.join(ROOT_DIR, 'data', 'runtime-db.json');

export const defaultStore = new LostFoundStore({
  persistPath: defaultPersistPath
});
