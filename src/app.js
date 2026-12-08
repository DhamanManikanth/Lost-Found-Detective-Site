import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { defaultStore } from './db/store.js';
import {
  processNewItemWorkflow,
  processRecoveryCompletionWorkflow,
  processRecoveryScheduleWorkflow,
  processVerificationWorkflow
} from './agents/orchestrator.js';
import { suggestHandoffSpots } from './agents/recoveryAgent.js';
import { buildGoogleMapsUrl, isGeminiConfigured } from './services/geminiService.js';
import {
  validateItemInput,
  validateRecoverySchedule,
  validateVerificationAnswers
} from './utils/validation.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self';"
  );
}

function sendJson(res, statusCode, payload) {
  setSecurityHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Redacts private secretDetails and contactEmail from public item views.
 */
function redactItemForPublic(item, revealContact = false) {
  const { secretDetails, contactEmail, ...safe } = item;
  return {
    ...safe,
    hasSecretDetails: Boolean(secretDetails),
    contactEmail: revealContact ? contactEmail : undefined,
    mapsUrl: buildGoogleMapsUrl(item.location, item.latitude, item.longitude)
  };
}

/**
 * Hydrates a match with redacted lost/found items and suggested handoff spots.
 */
function hydrateMatch(store, match) {
  const lostItem = store.getItemById(match.lostItemId);
  const foundItem = store.getItemById(match.foundItemId);
  const isVerifiedOrBeyond = ['verified', 'handoff_scheduled', 'recovered'].includes(match.status);

  return {
    ...match,
    lostItem: lostItem ? redactItemForPublic(lostItem, isVerifiedOrBeyond) : null,
    foundItem: foundItem ? redactItemForPublic(foundItem, isVerifiedOrBeyond) : null,
    suggestedHandoffSpots: foundItem ? suggestHandoffSpots(foundItem) : []
  };
}

function serveStaticFile(res, reqPath) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  setSecurityHeaders(res);
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
}

/**
 * Creates the HTTP server with injected store for clean unit/integration testing.
 */
export function createApp(store = defaultStore) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      // Health & AI status endpoint
      if (method === 'GET' && pathname === '/api/health') {
        const items = store.getItems();
        const matches = store.getMatches();
        return sendJson(res, 200, {
          status: 'ok',
          googleServices: {
            geminiConfigured: isGeminiConfigured(),
            geminiModel: config.geminiModel,
            mapsIntegration: 'enabled'
          },
          stats: {
            totalItems: items.length,
            lostItems: items.filter((i) => i.type === 'lost').length,
            foundItems: items.filter((i) => i.type === 'found').length,
            matches: matches.length,
            recovered: matches.filter((m) => m.status === 'recovered').length
          }
        });
      }

      // List items
      if (method === 'GET' && pathname === '/api/items') {
        const type = url.searchParams.get('type') || undefined;
        const status = url.searchParams.get('status') || undefined;
        const search = url.searchParams.get('search') || undefined;
        const items = store.getItems({ type, status, search }).map((i) => redactItemForPublic(i, false));
        return sendJson(res, 200, { items });
      }

      // Create lost or found item + trigger autonomous agent pipeline
      if (method === 'POST' && pathname === '/api/items') {
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateItemInput(body, config.maxUploadBytes);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }

        const result = await processNewItemWorkflow({ store, input: validation.data });
        return sendJson(res, 201, {
          item: redactItemForPublic(result.item, false),
          matchesCreated: result.matches.map((m) => hydrateMatch(store, m))
        });
      }

      // List matches
      if (method === 'GET' && pathname === '/api/matches') {
        const matches = store.getMatches().map((m) => hydrateMatch(store, m));
        return sendJson(res, 200, { matches });
      }

      // Submit ownership verification answers
      const verifyMatch = /^\/api\/matches\/([^/]+)\/verify$/.exec(pathname);
      if (method === 'POST' && verifyMatch) {
        const matchId = decodeURIComponent(verifyMatch[1]);
        const match = store.getMatchById(matchId);
        if (!match) {
          return sendJson(res, 404, { error: 'Match not found' });
        }
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateVerificationAnswers(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        const updated = await processVerificationWorkflow({
          store,
          match,
          answers: validation.data.answers
        });
        return sendJson(res, 200, { match: hydrateMatch(store, updated) });
      }

      // Schedule recovery handoff
      const scheduleMatch = /^\/api\/matches\/([^/]+)\/schedule$/.exec(pathname);
      if (method === 'POST' && scheduleMatch) {
        const matchId = decodeURIComponent(scheduleMatch[1]);
        const match = store.getMatchById(matchId);
        if (!match) {
          return sendJson(res, 404, { error: 'Match not found' });
        }
        if (match.status !== 'verified' && match.status !== 'handoff_scheduled') {
          return sendJson(res, 409, { error: 'Ownership must be verified before scheduling recovery.' });
        }
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateRecoverySchedule(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        const updated = processRecoveryScheduleWorkflow({
          store,
          match,
          ...validation.data
        });
        return sendJson(res, 200, { match: hydrateMatch(store, updated) });
      }

      // Complete recovery pickup
      const recoverMatch = /^\/api\/matches\/([^/]+)\/recover$/.exec(pathname);
      if (method === 'POST' && recoverMatch) {
        const matchId = decodeURIComponent(recoverMatch[1]);
        const match = store.getMatchById(matchId);
        if (!match) {
          return sendJson(res, 404, { error: 'Match not found' });
        }
        if (match.status !== 'handoff_scheduled' && match.status !== 'verified') {
          return sendJson(res, 409, { error: 'Match must be verified or scheduled before completing recovery.' });
        }
        const updated = processRecoveryCompletionWorkflow({ store, match });
        return sendJson(res, 200, { match: hydrateMatch(store, updated) });
      }

      // Notifications
      if (method === 'GET' && pathname === '/api/notifications') {
        return sendJson(res, 200, { notifications: store.getNotifications() });
      }

      const readNotif = /^\/api\/notifications\/([^/]+)\/read$/.exec(pathname);
      if (method === 'POST' && readNotif) {
        const notifId = decodeURIComponent(readNotif[1]);
        const updated = store.markNotificationRead(notifId);
        if (!updated) return sendJson(res, 404, { error: 'Notification not found' });
        return sendJson(res, 200, { notification: updated });
      }

      // Agent activity logs
      if (method === 'GET' && pathname === '/api/agent-logs') {
        return sendJson(res, 200, { logs: store.getAgentLogs() });
      }

      // Reset demo data (useful for live demos)
      if (method === 'POST' && pathname === '/api/demo/reset') {
        store.reset();
        return sendJson(res, 200, { reset: true });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'API endpoint not found' });
      }

      return serveStaticFile(res, pathname);
    } catch (err) {
      const status = err?.statusCode || 500;
      return sendJson(res, status, { error: err?.message || 'Internal server error' });
    }
  });
}
