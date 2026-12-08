# Lost & Found Detective

An AI-powered Lost & Found platform that autonomously matches lost and found items using multimodal images, descriptions, timestamps, and locations, verifies ownership through targeted AI questions, notifies users, and coordinates safe item recovery through a 4-agent workflow.

## Architecture & Agentic Workflow

1. **Vision & Intake Agent** (`src/agents/intakeAgent.js`) — Uses **Google Gemini 2.5 Flash** multimodal vision (`inlineData`) to extract category, colors, brand/model, and distinctive features from uploaded photos and descriptions.
2. **Matcher Agent** (`src/agents/matcherAgent.js`) — Autonomously scans opposite-type items using multi-factor scoring:
   - Semantic & visual similarity (50%, powered by Gemini AI + keyword overlap)
   - Spatial proximity via Haversine distance / location overlap (25%)
   - Temporal plausibility (15%)
   - Category & color alignment (10%)
3. **Verification Agent** (`src/agents/verificationAgent.js`) — Generates 3 non-obvious ownership verification questions from private found-item details (without leaking secrets) and grades claimant answers.
4. **Notification & Recovery Agent** (`src/agents/recoveryAgent.js`) — Dispatches real-time alerts, suggests staffed public handoff locations with **Google Maps** links, issues a `REC-XXXXXX` pickup code, and tracks recovery completion.

## Quick Start

```bash
# 1. Optional: configure Google Gemini API key for live multimodal AI
cp .env.example .env

# 2. Run unit & integration tests (Node 20+ built-in test runner, zero external deps)
npm test

# 3. Start the server
npm start
# Open http://127.0.0.1:3000
```

## Security & Accessibility

- **Security**: Secret details & contact emails are redacted from public endpoints until ownership is verified; strict MIME/size upload checks (2 MB max), input sanitization, CSP & security headers, and `.gitignore` excluding `.env` and runtime data.
- **Accessibility**: Semantic HTML5 landmarks (`header`, `nav`, `main`, `section`, `footer`), skip-to-content link, ARIA tablist/tabpanel & `aria-live` status regions, high-contrast dark theme, and `prefers-reduced-motion` support.
