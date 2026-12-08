import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { defaultStore } from './db/store.js';
import {
  createItemChallengeWorkflow,
  processClaimRecoverWorkflow,
  processClaimScheduleWorkflow,
  processItemClaimWorkflow,
  processNewItemWorkflow
} from './agents/orchestrator.js';
import { isGeminiConfigured } from './services/geminiService.js';
import {
  validateClaimInput,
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
  setSecurityHeaders(res);
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
}

/**
 * Creates the HTTP server with injected store.
 */
export function createApp(store = defaultStore) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/api/health') {
        const items = store.getItems();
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
            claims: claims.length,
            recovered: claims.filter((c) => c.status === 'recovered').length
          }
        });
      }

      if (method === 'GET' && pathname === '/api/items') {
        const type = url.searchParams.get('type') || undefined;
        const status = url.searchParams.get('status') || undefined;
        const search = url.searchParams.get('search') || undefined;
        const items = store.getItems({ type, status, search }).map((i) => redactItemForPublic(i, false));
        return sendJson(res, 200, { items });
      }

      if (method === 'POST' && pathname === '/api/items') {
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateItemInput(body, config.maxUploadBytes);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
        }
        const result = await processNewItemWorkflow({ store, input: validation.data });
        return sendJson(res, 201, { item: redactItemForPublic(result.item, false) });
      }

      // Generate framed MCQ ownership questions for an item
      const challengeRoute = /^\/api\/items\/([^/]+)\/challenge$/.exec(pathname);
      if (method === 'GET' && challengeRoute) {
        const itemId = decodeURIComponent(challengeRoute[1]);
        const item = store.getItemById(itemId);
        if (!item) {
          return sendJson(res, 404, { error: 'Item not found' });
        }
        const challenge = await createItemChallengeWorkflow({ store, item });
        return sendJson(res, 200, challenge);
      }

      // User-initiated claim: itemName + MCQ answers
      const claimRoute = /^\/api\/items\/([^/]+)\/claim$/.exec(pathname);
      if (method === 'POST' && claimRoute) {
        const itemId = decodeURIComponent(claimRoute[1]);
        const item = store.getItemById(itemId);
        if (!item) {
          return sendJson(res, 404, { error: 'Item not found' });
        }
        const body = await readJsonBody(req, config.maxJsonBodyBytes);
        const validation = validateClaimInput(body);
        if (!validation.valid) {
          return sendJson(res, 400, { error: 'Validation failed', details: validation.errors });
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

      const scheduleRoute = /^\/api\/claims\/([^/]+)\/schedule$/.exec(pathname);
      if (method === 'POST' && scheduleRoute) {
        const claimId = decodeURIComponent(scheduleRoute[1]);
        const claim = store.getClaimById(claimId);
        if (!claim) {
          return sendJson(res, 404, { error: 'Claim not found' });
        }
        if (claim.status !== 'verified' && claim.status !== 'handoff_scheduled') {
          return sendJson(res, 409, { error: 'Ownership must be verified before scheduling pickup.' });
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
        if (!claim) {
          return sendJson(res, 404, { error: 'Claim not found' });
        }
        if (claim.status !== 'handoff_scheduled' && claim.status !== 'verified') {
          return sendJson(res, 409, { error: 'Claim must be verified before marking returned.' });
        }
        const updated = processClaimRecoverWorkflow({ store, claim });
        return sendJson(res, 200, { claim: hydrateClaim(store, updated) });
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
  });
}
