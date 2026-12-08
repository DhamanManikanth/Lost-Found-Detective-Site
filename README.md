# FINDER. — AI Lost & Found Platform

An AI-powered Lost & Found platform that connects people who lost belongings with those who found them:

**Report Lost → AI Finds Potential Match → Verify Ownership → Finder Confirms → Coordinate Handover → Return Item**

## Key Features

1. **Homepage & Search** (`public/index.html`, `public/client.js`, `public/styles.css`) — Prominent **Report Lost Item** and **Report Found Item** actions, typo-tolerant search bar, potential AI match cards, and public listings with sensitive details redacted.
2. **Configurable AI Matching Engine** (`src/agents/matchingEngine.js`, `src/config.js`) — Weighted comparison across image/visual analysis, semantic descriptions (e.g., `"black purse"` ↔ `"black wallet"`), category, optional location, and date/time proximity using **Google Gemini** (`src/services/geminiService.js`) with a typo-tolerant local fallback.
3. **Ownership Verification & Handover** (`src/agents/orchestrator.js`) — Private verification questions (`GET /api/items/:id/challenge`) that **never auto-approve ownership** solely from AI scores; requires finder confirmation or manual admin review before issuing a `REC-XXXXXX` handover code.
4. **User & Admin Dashboards** (`src/router.js`, `src/db/store.js`) — Track lost/found items, matches, claims, notifications, resolved items, dispute resolution, report moderation, and user suspension.

## Quick Start

```bash
# 1. Optional: configure Google Gemini API key for live multimodal AI
cp .env.example .env

# 2. Run unit & integration tests (Node 20+ built-in test runner, zero external deps)
npm test

# 3. Start the local server (src/local.js)
npm start
# Open http://127.0.0.1:3000
```

## Vercel Deployment

- Static frontend served from `public/` (`outputDirectory: "public"` in `vercel.json`).
- Serverless API entrypoint at `api/index.js` handling `/api/*` with `/tmp` persistence fallback on Vercel.

## Security & Accessibility

- **Security**: Private verification details and contact emails are redacted until ownership is confirmed; duplicate report prevention (`409`), MIME/size upload checks (2 MB max), input sanitization, CSP & security headers, and `.gitignore` excluding `.env` and runtime data.
- **Accessibility**: Semantic HTML5 landmarks, skip-to-content link, ARIA `tablist`/`tabpanel` and `aria-live` status regions, high-contrast editorial theme, and `prefers-reduced-motion` support.
