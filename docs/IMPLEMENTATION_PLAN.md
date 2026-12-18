# AgriSol implementation plan

**Current checkpoint** — Phase 5 implemented locally. Publishing awaits review.

Run these PowerShell checks from the repository root. The default suites use Node’s built-in test runner with synthetic fixtures. Live checks are separate and can write to the database or use provider quotas.

## Phase 1 — Open the app and verify backend readiness

- [x] Add ignore rules for local credentials, dependencies, builds, test output and cookie jars. Keep both example files tracked.
- [x] Initialize separate `server` and `client` npm packages, lockfiles and scripts. Use JavaScript ESM, Express, Mongoose, React, Vite and plain CSS.
- [x] Validate Phase 1 settings, including port, allowed origin, session secret and connection string. Support startup without provider keys.
- [x] Implement the standalone MongoDB helper, readiness probe, connection retries and graceful shutdown.
- [x] Verify HTTP 200 and a live MongoDB ping using Atlas with the `agrisol` database.
- [x] Implement request IDs, redacted logs, CORS, signed anonymous cookies, rate headers, body limits and the common [error format](API_CONTRACT.md#errors).
- [x] Render keyboard-accessible Weather & Alerts, Seed Rates and AI Assistant tabs with empty states and a live status indicator.
- [ ] Confirm the rendered layout in a 360 px browser viewport.
- [x] Add health, origin, configuration and shell tests. Establish `dev`, `test`, `test:foundation` and client `build` commands.

**Acceptance.** A fresh install starts both packages with MongoDB and no provider credentials. At 360 px the three destinations are keyboard reachable without horizontal page scrolling. Readiness returns 200 when connected and 503 when the database drops. No server credentials appear in browser assets.

**Verify** after completing the [local runbook](../README.md#local-runbook). Keep both dev servers running for the health check.

```powershell
npm --prefix server run test:foundation
npm --prefix client run test:foundation
npm --prefix client run build
Invoke-RestMethod http://localhost:5000/api/health
```

## Phase 2 — Search a location and read weather with farm alerts

- [x] Implement `WeatherCache` validators, unique and TTL indexes, hashed aliases and an expiry filter.
- [x] Add Geocoding, Weather, Air Quality and Pollen with bounded timeouts and safe errors.
- [x] Use the configured model with `@google/genai`, conservative token estimates, MongoDB quota reservations and a 429 cooldown.
- [x] Implement a single structured request with a 250-token ceiling. Coalesce concurrent requests by rounded cell and store the result with the weather.
- [x] Serve [GET weather](API_CONTRACT.md#weather). Display search, GPS, observation time, units, attribution, optional badges, severity, empty and retry states.
- [x] Test cache hits, expiry, parallel searches, denied requests, invalid model JSON and quota failures. Verify live and cached Islamabad responses.

**Acceptance.** The first synthetic location search returns all measurements and alerts together. Ten simultaneous misses for the same cell produce one Weather request and one generation. A repeat hit makes zero SDK calls, including token counting. Failed AI leaves measurements visible. Fallback notices share the weather expiry. Expired weather is never served.

```powershell
npm --prefix server run test:weather
npm --prefix server run test:quota
npm --prefix client run test:weather
```

## Phase 3 — Browse crop, pulse and spice rates

- [x] Verify the public Punjab market pages and configure the [source registry](SCRAPER_SPEC.md).
- [x] Parse embedded official observations, scope products, normalize units and test failures with synthetic inputs.
- [x] Upsert by deterministic identity and preserve saved rows on page failures.
- [x] Register daily and startup sync with one shared lock and limit manual refreshes.
- [x] Serve [rates](API_CONTRACT.md#rates) and provide filtering, local pagination, mobile labels and source dates.
- [x] Verify the initial Atlas sync, manual refresh, duplicate prevention, 409 overlap and 429 cooldown.

**Acceptance.** The first two verified runs on 17 December 2026 each processed 326 distinct market records. Filtering by Spices and garlic with a limit of two returned two of 50 matches.

```powershell
npm --prefix server run test:scraper
npm --prefix server run test:rates
npm --prefix client run test:rates
```

## Phase 4 — AgriSol Assistant and Punjab schemes

- [x] Store full transcripts and send at most six previous messages. Validate text, 15-second voice notes and compressed photos.
- [x] Share Gemini failover and cooldown between weather and chat. Exercise exhaustion with simulated slots.
- [x] Parse Punjab schemes without Gemini. Store short titles, scopes, benefits and timelines and check duplicate-free publication.
- [x] Add scheme cards, browser speech, the Roman Urdu handoff, chat history and attachment previews.

**Acceptance.** Verify all three modes, real storage, refresh limits, offline regression tests and the client build. The last command writes live scheme data and cleans up its own test chat.

```powershell
npm --prefix server test
npm --prefix client test
npm --prefix client run build
node server/verification/phase4.js
```

## Phase 5 — Stitch redesign and deployment readiness

- [x] Build Home, a three-photo carousel, four feature tabs and responsive navigation with React, plain CSS and Lucide.
- [x] Unify API routing, configure exact CORS origins and one trusted proxy hop, and document the [deployment steps](../README.md#deployment-guide).
- [ ] Review the app locally in Chrome before pushing or deploying.

Verify with `npm --prefix server test`, `npm --prefix client test` and `npm --prefix client run build`.


## Phase 6 — Verify the complete mobile MVP and release conditions

- [ ] Run all three journeys together with provider fixtures. Simulate quota exhaustion, server restart, database loss, changed HTML, timeouts and offline recovery.
- [ ] Verify concurrent voice and weather requests share project budgets and that daily counters survive restart. Inspect cache purge timing, indexes and log redaction.
- [ ] Test keyboard access, touch targets, screen-reader feedback, Urdu text and browser permissions at 320, 360 and 768 px. Confirm unsupported media paths leave text available.
- [ ] Check the final bundle and repository for exposed credentials, raw uploads, unapproved dependencies or excluded features.
- [ ] Verify source permissions, Maps attribution and deletion, applicability of unpaid Gemini terms, audience and data use, project limits and transcript retention.
- [ ] Reconcile examples and run commands with the implemented API. Document fixture results and any outstanding live checks separately.

**Acceptance.** A clean install passes the complete automated suite and production build. A farmer can complete all three journeys with fixtures and understand degraded states. Live readiness requires confirmed sources and permitted provider use. No paid fallback, satellite features, dashboard or account workflow is introduced.

```powershell
npm --prefix server ci
npm --prefix client ci
npm --prefix server test
npm --prefix client test
npm --prefix client run build
git diff --check
git status --short
```
