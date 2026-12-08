import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { defaultStore } from './db/store.js';
import {
  createItemChallengeWorkflow,
  processClaimRecoverWorkflow,
  processClaimReviewWorkflow,
  processClaimScheduleWorkflow,
  processItemClaimWorkflow,
  processNewItemWorkflow
} from './agents/orchestrator.js';
import { isGeminiConfigured } from './services/geminiService.js';
import {
  sanitizeText,
  validateClaimInput,
  validateClaimReview,
  validateItemInput,
  validateRecoverySchedule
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
  res.setHeader('Cache-Control', 'no-store');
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
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string') {
    try {
      return Promise.resolve(req.body ? JSON.parse(req.body) : {});
    } catch {
      return Promise.reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
    }
  }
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

function redactItemForPublic(item, revealContact = false) {
  const { secretDetails, contactEmail, ...safe } = item;
  return {
    ...safe,
    hasSecretDetails: Boolean(secretDetails),
    contactEmail: revealContact ? contactEmail : undefined
  };
}

function hydrateMatch(store, match) {
  const lostItem = store.getItemById(match.lostItemId);
  const foundItem = store.getItemById(match.foundItemId);
  return {
    ...match,
    lostItem: lostItem ? redactItemForPublic(lostItem, false) : null,
    foundItem: foundItem ? redactItemForPublic(foundItem, false) : null
  };
}

function hydrateClaim(store, claim) {
  const item = store.getItemById(claim.itemId);
  const isVerified = ['verified', 'handoff_scheduled', 'recovered'].includes(claim.status);
  return {
    ...claim,
    item: item ? redactItemForPublic(item, isVerified) : null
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
  const fileBuffer = fs.readFileSync(fullPath);
  setSecurityHeaders(res);
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(fileBuffer);
}

/**
 * Creates the request handler compatible with both Node http.createServer and Vercel serverless functions.
 */
export function createRequestHandler(store = defaultStore) {
  return async (req, res) => {
    const host = req.headers?.host || 'localhost';
    const url = new URL(req.url || '/', `http://${host}`);
    const pathname = url.searchParams.get('__path') || url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/api/health') {
        const items = store.getItems().filter((i) => i.status !== 'removed');
        const matches = store.getMatches();
        const claims = store.getClaims();
        return sendJson(res, 200, {
          status: 'ok',
          googleServices: {
            geminiConfigured: isGeminiConfigured(),
            geminiModel: config.geminiModel
          },
          stats: {
            totalItems: items.length,
            lostItems: items.filter((i) => i.type === 'lost').length,
            foundItems: items.filter((i) => i.type === 'found').length,
            matches: matches.length,
            claims: claims.length,
            recovered: items.filter((i) => i.status === 'recovered').length
          }
        });
      }

      if (method === 'GET' && pathname === '/api/items') {
        const type = url.searchParams.get('type') || undefined;
        const status = url.searchParams.get('status') || undefined;
        const search = url.searchParams.get('search') || undefined;
        const items = store
          .getItems({ type, status, search })
          .filter((i) => i.status !== 'removed')
          .map((i) => redactItemForPublic(i, false));
        return sendJson(res, 200, { items });
      }

      if (method === 'POST' && pathname === '/api/items') {
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateItemInput(body, config.maxUploadBytes);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }

        if (store.isUserSuspended(validation.data.contactEmail)) {
          return sendJson(res, 403, { error: 'This account is currently suspended by an administrator.' });
        }

        const duplicate = store.findDuplicateItem(validation.data);
        if (duplicate) {
          return sendJson(res, 409, {
            error: 'A similar active report with this title and email already exists.'
          });
        }

        const result = await processNewItemWorkflow({ store, input: validation.data });
        return sendJson(res, 201, {
          item: redactItemForPublic(result.item, false),
          matchesCreated: result.matchesCreated.map((m) => hydrateMatch(store, m))
        });
      }

      if (method === 'GET' && pathname === '/api/matches') {
        const matches = store.getMatches().map((m) => hydrateMatch(store, m));
        return sendJson(res, 200, { matches });
      }

      // Generate framed MCQ ownership questions for an item
      const challengeRoute = /^\/api\/items\/([^/]+)\/challenge$/.exec(pathname);
      if (method === 'GET' && challengeRoute) {
        const itemId = decodeURIComponent(challengeRoute[1]);
        const item = store.getItemById(itemId);
        if (!item || item.status === 'removed') {
          return sendJson(res, 404, { error: 'Item not found' });
        }
        const challenge = await createItemChallengeWorkflow({ store, item });
        return sendJson(res, 200, challenge);
      }

      // Submit ownership claim (never auto-approved by AI alone)
      const claimRoute = /^\/api\/items\/([^/]+)\/claim$/.exec(pathname);
      if (method === 'POST' && claimRoute) {
        const itemId = decodeURIComponent(claimRoute[1]);
        const item = store.getItemById(itemId);
        if (!item || ['removed', 'recovered', 'expired'].includes(item.status)) {
          return sendJson(res, 404, { error: 'Item is no longer available for claims.' });
        }
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateClaimInput(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        if (store.isUserSuspended(validation.data.claimantEmail)) {
          return sendJson(res, 403, { error: 'This account is currently suspended.' });
        }
        const challenge = store.getChallengeById(validation.data.challengeId);
        if (!challenge || challenge.itemId !== item.id) {
          return sendJson(res, 400, { error: 'Invalid or expired verification challenge. Please reopen the item.' });
        }
        const claim = await processItemClaimWorkflow({
          store,
          item,
          challenge,
          ...validation.data
        });
        return sendJson(res, 201, { claim: hydrateClaim(store, claim) });
      }

      if (method === 'GET' && pathname === '/api/claims') {
        const claims = store.getClaims().map((c) => hydrateClaim(store, c));
        return sendJson(res, 200, { claims });
      }

      // Finder or Admin confirms, rejects, or flags claim for manual review
      const reviewRoute = /^\/api\/claims\/([^/]+)\/review$/.exec(pathname);
      if (method === 'POST' && reviewRoute) {
        const claimId = decodeURIComponent(reviewRoute[1]);
        const claim = store.getClaimById(claimId);
        if (!claim) return sendJson(res, 404, { error: 'Claim not found' });

        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateClaimReview(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        const updated = processClaimReviewWorkflow({ store, claim, ...validation.data });
        return sendJson(res, 200, { claim: hydrateClaim(store, updated) });
      }

      const scheduleRoute = /^\/api\/claims\/([^/]+)\/schedule$/.exec(pathname);
      if (method === 'POST' && scheduleRoute) {
        const claimId = decodeURIComponent(scheduleRoute[1]);
        const claim = store.getClaimById(claimId);
        if (!claim) return sendJson(res, 404, { error: 'Claim not found' });
        if (claim.status !== 'verified' && claim.status !== 'handoff_scheduled') {
          return sendJson(res, 409, { error: 'Finder or admin must confirm ownership before scheduling handover.' });
        }
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateRecoverySchedule(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        const updated = processClaimScheduleWorkflow({ store, claim, ...validation.data });
        return sendJson(res, 200, { claim: hydrateClaim(store, updated) });
      }

      const recoverRoute = /^\/api\/claims\/([^/]+)\/recover$/.exec(pathname);
      if (method === 'POST' && recoverRoute) {
        const claimId = decodeURIComponent(recoverRoute[1]);
        const claim = store.getClaimById(claimId);
        if (!claim) return sendJson(res, 404, { error: 'Claim not found' });
        if (claim.status !== 'handoff_scheduled' && claim.status !== 'verified') {
          return sendJson(res, 409, { error: 'Claim must be verified before marking returned.' });
        }
        const updated = processClaimRecoverWorkflow({ store, claim });
        return sendJson(res, 200, { claim: hydrateClaim(store, updated) });
      }

      // User Dashboard scoped by optional email
      if (method === 'GET' && pathname === '/api/dashboard') {
        const email = sanitizeText(url.searchParams.get('email') || '', 120).toLowerCase();
        const allItems = store.getItems().filter((i) => i.status !== 'removed');
        const userItems = email
          ? allItems.filter((i) => i.contactEmail.toLowerCase() === email)
          : allItems;
        const userItemIds = new Set(userItems.map((i) => i.id));

        const matches = store
          .getMatches()
          .filter((m) => !email || userItemIds.has(m.lostItemId) || userItemIds.has(m.foundItemId))
          .map((m) => hydrateMatch(store, m));

        const claims = store
          .getClaims()
          .filter((c) => !email || c.claimantEmail.toLowerCase() === email || userItemIds.has(c.itemId))
          .map((c) => hydrateClaim(store, c));

        const notifications = store
          .getNotifications()
          .filter((n) => !email || n.recipientEmail.toLowerCase() === email);

        return sendJson(res, 200, {
          email: email || 'all',
          myLostItems: userItems.filter((i) => i.type === 'lost' && i.status !== 'recovered').map((i) => redactItemForPublic(i, true)),
          myFoundItems: userItems.filter((i) => i.type === 'found' && i.status !== 'recovered').map((i) => redactItemForPublic(i, true)),
          resolvedItems: userItems.filter((i) => i.status === 'recovered').map((i) => redactItemForPublic(i, true)),
          potentialMatches: matches,
          claims,
          notifications
        });
      }

      // Admin Dashboard endpoints
      if (method === 'GET' && pathname === '/api/admin/overview') {
        const items = store.getItems().map((i) => redactItemForPublic(i, true));
        const claims = store.getClaims().map((c) => hydrateClaim(store, c));
        const suspended = new Set(store.getSuspendedUsers());

        const userMap = new Map();
        for (const item of store.getItems()) {
          const email = item.contactEmail.toLowerCase();
          if (!userMap.has(email)) {
            userMap.set(email, {
              email,
              name: item.contactName,
              reportsCount: 0,
              suspended: suspended.has(email)
            });
          }
          userMap.get(email).reportsCount += 1;
        }

        return sendJson(res, 200, {
          items,
          claims,
          suspiciousClaims: claims.filter((c) => c.status === 'manual_review' || !c.evaluation?.verified),
          users: [...userMap.values()]
        });
      }

      const adminItemRoute = /^\/api\/admin\/items\/([^/]+)$/.exec(pathname);
      if (method === 'PATCH' && adminItemRoute) {
        const itemId = decodeURIComponent(adminItemRoute[1]);
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const status = sanitizeText(body.status, 30).toLowerCase();
        if (!['open', 'matched', 'verified', 'recovered', 'expired', 'removed'].includes(status)) {
          return sendJson(res, 400, { error: 'Invalid status value.' });
        }
        const updated = store.updateItem(itemId, { status });
        if (!updated) return sendJson(res, 404, { error: 'Item not found' });
        store.addAgentLog({
          agent: 'Admin Moderation',
          action: `Updated "${updated.title}" status to ${status}`,
          detail: 'Updated via Admin Dashboard.'
        });
        return sendJson(res, 200, { item: redactItemForPublic(updated, true) });
      }

      if (method === 'PATCH' && pathname === '/api/admin/users') {
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const email = sanitizeText(body.email, 120).toLowerCase();
        if (!email) return sendJson(res, 400, { error: 'User email is required.' });
        store.setUserSuspended(email, Boolean(body.suspended));
        return sendJson(res, 200, { email, suspended: Boolean(body.suspended) });
      }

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

      if (method === 'GET' && pathname === '/api/agent-logs') {
        return sendJson(res, 200, { logs: store.getAgentLogs() });
      }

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
  };
}

/**
 * Creates the HTTP server with injected store.
 */
export function createApp(store = defaultStore) {
  return http.createServer(createRequestHandler(store));
}

export default createRequestHandler();
