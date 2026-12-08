import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.js';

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
      status: 'matched',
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
      status: 'matched',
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
      id: 'item-lost-2',
      type: 'lost',
      title: 'Brown Leather Bifold Wallet',
      description: 'Lost a worn brown leather bifold wallet near the Engineering Quad coffee kiosk around noon. Contains student ID and transit pass.',
      category: 'wallet',
      color: 'brown',
      location: 'Engineering Quad Coffee Kiosk',
      latitude: 37.4292,
      longitude: -122.1731,
      timestamp: h(14),
      contactName: 'Maya Patel',
      contactEmail: 'maya@example.edu',
      secretDetails: '',
      imageDataUrl: makeSeedSvg('WALLET', '#271a14', '#f59e0b'),
      status: 'open',
      aiAnalysis: {
        provider: 'heuristic-fallback',
        model: 'local-nlp-v1',
        detectedCategory: 'wallet',
        colors: ['brown'],
        brandOrModel: '',
        distinctiveFeatures: ['bifold', 'leather', 'student id'],
        keywords: ['brown', 'leather', 'bifold', 'wallet', 'engineering', 'quad'],
        condition: 'worn',
        visualSummary: 'Worn brown leather bifold wallet lost near Engineering Quad'
      },
      createdAt: h(13)
    }
  ];

  const matches = [
    {
      id: 'match-seed-1',
      lostItemId: 'item-lost-1',
      foundItemId: 'item-found-1',
      score: 0.89,
      breakdown: {
        semantic: 0.88,
        spatial: 0.99,
        temporal: 0.96,
        attribute: 0.75
      },
      reasoning: 'High visual & semantic overlap (Apple MacBook/laptop in navy/blue sleeve), 25m spatial proximity at Central Library, and found 2 hours after reported loss.',
      status: 'verifying',
      questions: [
        { id: 'q1', question: 'What sticker or marking is on the laptop or sleeve?', hint: 'Location and design' },
        { id: 'q2', question: 'What brand is the protective sleeve and what accessory is in the front pocket?', hint: 'Sleeve brand + pocket item' },
        { id: 'q3', question: 'Which floor and area of Central Library was it left at?', hint: 'Floor and zone' }
      ],
      verificationResult: null,
      recovery: null,
      createdAt: h(3.7),
      updatedAt: h(3.7)
    }
  ];

  const notifications = [
    {
      id: 'notif-seed-1',
      recipientEmail: 'aarav@example.edu',
      type: 'match_found',
      title: 'Potential Match Found (89% confidence)',
      message: 'Your lost "Space Gray MacBook Pro 14"" matched with a found item at Central Library Level 2. Complete ownership verification to unlock recovery.',
      matchId: 'match-seed-1',
      read: false,
      createdAt: h(3.7)
    }
  ];

  const agentLogs = [
    {
      id: 'log-seed-1',
      agent: 'Vision & Intake Agent',
      action: 'Analyzed found item "Apple Laptop in Dark Blue Padded Case"',
      detail: 'Extracted category=electronics, colors=[blue, gray], location=Central Library Level 2',
      timestamp: h(3.8)
    },
    {
      id: 'log-seed-2',
      agent: 'Matcher Agent',
      action: 'Matched item-lost-1 <-> item-found-1 (89%)',
      detail: 'Spatial distance 25m, temporal delta +2.0h, semantic overlap high',
      timestamp: h(3.7)
    },
    {
      id: 'log-seed-3',
      agent: 'Verification & Notification Agent',
      action: 'Generated 3 ownership questions & notified aarav@example.edu',
      detail: 'Awaiting claimant answers for match-seed-1',
      timestamp: h(3.7)
    }
  ];

  return { items, matches, notifications, agentLogs };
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
        if (Array.isArray(parsed.items) && Array.isArray(parsed.matches)) {
          this.data = parsed;
        }
      } catch {
        // Ignore corrupt runtime file and use fresh seed
      }
    }
  }

  save() {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.persistPath, JSON.stringify(this.data, null, 2), 'utf8');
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
        const q = search.toLowerCase();
        const hay = `${item.title} ${item.description} ${item.location} ${item.category} ${item.color}`.toLowerCase();
        if (!hay.includes(q)) return false;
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

  updateItem(id, patch) {
    const idx = this.data.items.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    this.data.items[idx] = { ...this.data.items[idx], ...patch };
    this.save();
    return this.data.items[idx];
  }

  getMatches() {
    return this.data.matches;
  }

  getMatchById(id) {
    return this.data.matches.find((m) => m.id === id) || null;
  }

  findExistingMatch(lostItemId, foundItemId) {
    return this.data.matches.find(
      (m) => m.lostItemId === lostItemId && m.foundItemId === foundItemId
    ) || null;
  }

  addMatch(match) {
    this.data.matches.unshift(match);
    this.save();
    return match;
  }

  updateMatch(id, patch) {
    const idx = this.data.matches.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    this.data.matches[idx] = {
      ...this.data.matches[idx],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    this.save();
    return this.data.matches[idx];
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

export const defaultStore = new LostFoundStore({
  persistPath: path.join(ROOT_DIR, 'data', 'runtime-db.json')
});
