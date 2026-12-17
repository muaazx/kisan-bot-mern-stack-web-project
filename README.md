# AgriSol MVP · KisanBot

A mobile-first agricultural assistant for checking local conditions, comparing seed and crop prices, and asking short farming questions in English, Urdu or Roman Urdu.

**Phase 5** translates the five Stitch layouts into React and plain CSS. The local HTML references in `docs/ui-reference/stitch/` and ZIP files are ignored. The app uses Plus Jakarta Sans and Lucide icons. Open [AgriSol locally](http://localhost:5173) after starting both servers.

## What a farmer can do

| View | MVP behaviour |
| --- | --- |
| Home | Switch between weather, mandi rates and crop care. See three commodity averages and two live Punjab scheme summaries. |
| Weather | Check local conditions and alerts with the existing 45-minute cache. |
| Rates | Compare Punjab prices per maund and per 100 kg, search English or Urdu labels, and check source dates before comparing markets. |
| Govt Schemes | Search Punjab programmes, listen to short benefits and prepare a Roman Urdu question for KisanBot. |
| KisanBot | Send text, a voice note up to 15 seconds, or a compressed crop photo. Listen to the reply or clear chat history. |

One owner signs in to access all five tools. There is no registration. NDVI scores, satellite imagery, vegetation charts, polygon drawing and complex dashboards remain excluded. AI advice is labelled separately from official information.

## Repository map

```text
.
├── README.md
├── docs/                       design and delivery contracts
├── server/                     Node.js + Express, JavaScript ESM
│   ├── .env.example
│   ├── config/                 configuration and source registry
│   ├── routes/                 HTTP endpoints
│   ├── controllers/            request and response mapping
│   ├── middleware/             validation, sessions, limits and errors
│   ├── models/                 MongoDB via Mongoose
│   ├── services/               Google clients, quota, scraper and scheduler
│   ├── scrapers/adapters/      source-specific HTML extraction
│   └── tests/                  offline tests and synthetic inputs
└── client/                     React + Vite, plain CSS
    ├── .env.example
    ├── src/
    │   ├── components/
    │   ├── features/           auth/, home/, weather/, rates/, chat/, schemes/
    │   ├── lib/                HTTP and browser media helpers
    │   └── styles/
    └── tests/
```

All scraping, scheduling, rate limiting and model calls will stay in Express. MongoDB is the only persistent store.

## Project documentation

- [Architecture](docs/ARCHITECTURE.md) traces the four user journeys and failure paths.
- [Technical implementation](docs/TECHNICAL_IMPLEMENTATION.md) defines schemas, indexes, media checks and quota accounting.
- [REST contract](docs/API_CONTRACT.md) specifies requests, responses, limits and errors.
- [Scraper specification](docs/SCRAPER_SPEC.md) lists market and scheme source pages and update rules.
- [Six-phase plan](docs/IMPLEMENTATION_PLAN.md) lists acceptance tests and verification commands.

## Environment templates

Use [server/.env.example](server/.env.example) for backend settings and [client/.env.example](client/.env.example) for browser overrides. Local `.env` files are ignored by Git.

| Server variables | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `CLIENT_URL` | Development server on port 5000. Comma-separated exact browser origins, with older `CLIENT_ORIGIN` supported when `CLIENT_URL` is unset. |
| `MONGODB_URI`, `SESSION_SECRET` | Standalone MongoDB and Atlas support the single-document updates and bulk upserts. Set a random secret of at least 32 bytes for production cookies. Development generates a temporary secret if omitted. |
| `OWNER_USERNAME`, `OWNER_PASSWORD` | Local seed inputs only. Remove both after setup. |
| `MONGODB_ATLAS_SRV_ONLY` | Default false. Set true for Atlas when TXT lookups time out but SRV discovery works. Uses dynamic Atlas seeds, TLS and the admin authentication database. Standalone connections are unaffected. |
| `GOOGLE_MAPS_API_KEY`, `WEATHER_CACHE_TTL_MINUTES` | Enable Geocoding and Weather and optionally Air Quality and Pollen. Restrict the key to enabled services. Cache for 30–60 minutes, default 45. |
| `GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `GEMINI_KEY_COOLDOWN_SECONDS` | Native Gemini with an optional backup key, ordered model IDs and a default 60-second cooldown per model and key pair. |
| `GEMINI_RPM`, `GEMINI_TPM`, `GEMINI_RPD` | Operator ceilings for requests per minute, input tokens per minute and requests per day. Example values are local budgets. Check [active limits](https://ai.google.dev/gemini-api/docs/rate-limits) before enabling live calls. |
| `GEMINI_CHAT_MAX_OUTPUT_TOKENS` | Maximum 400 chat tokens with six preceding messages. Weather alerts use at most 250 tokens. |
| `MAX_AUDIO_BYTES`, `MAX_IMAGE_BYTES` | Up to 512 KiB for 15 seconds of audio and 1 MiB per photo. The browser scales photos to at most 1024 px wide. |
| `SCHEMES_CRON` | Punjab schemes refresh at 07:00 Asia/Karachi, independently of rates. Test mode suppresses automatic jobs. |
| `SCRAPER_ENABLED`, `SCRAPER_CRON`, `SCRAPER_TIMEZONE` | When enabled, seed an empty database on startup and refresh daily at 06:00 Asia/Karachi. Set false to disable automatic requests. Test mode always suppresses them. |

Leave `VITE_API_BASE_URL` empty locally to proxy `/api` to Express on port 5000. Production always uses same-origin requests. Health updates every 30 seconds after login. Set `VITE_ENABLE_SPEECH_SYNTHESIS=false` to hide Listen. Microphone access needs localhost or HTTPS. Signing out removes the local chat identifier and preserves language and theme. Use Clear Chat before signing out to delete the stored conversation too.

Listen uses browser speech first. If Urdu speech is missing or fails, the selected scheme text or assistant reply goes through Express to Gemini for audio. This uses the existing Gemini keys and quota, with no additional environment variables. Repeat requests can reuse server audio for 30 minutes. If the browser blocks playback, tap Play audio once more.

## Local runbook

1. Install Node.js 24 LTS with npm. Start a normal local MongoDB instance at `mongodb://127.0.0.1:27017/agrisol` or use a MongoDB Atlas connection string. No special database configuration is needed.
2. Run these commands from the repository root in PowerShell. Skip the copy steps for existing environment files.

```powershell
if (!(Test-Path server/.env)) { Copy-Item -LiteralPath server/.env.example -Destination server/.env }
if (!(Test-Path client/.env)) { Copy-Item -LiteralPath client/.env.example -Destination client/.env }
npm --prefix server ci
npm --prefix client ci
```

3. Check `server/.env`. Choose the intended `MONGODB_URI` with database `agrisol` and set the server API keys and model. Before first use, follow the owner setup below. Never copy server keys to Vite.
4. Run `npm --prefix server run dev` and `npm --prefix client run dev` in separate terminals. Open <http://localhost:5173> and check `Invoke-RestMethod http://localhost:5000/api/health`. A connected database returns 200 with uptime in seconds. An unavailable database returns 503 while Express keeps retrying. Use `localhost` consistently for cookies.
5. Run `npm --prefix server test`, `npm --prefix client test` and `npm --prefix client run build`. The automated foundation tests do not require a database or provider credentials. Vite uses the WebAssembly builds of Rollup and esbuild for compatibility with Windows Application Control.

## One-time owner setup

Use the same database as the API. For Atlas, allow your current IP temporarily and verify the connection selects `agrisol`. In the ignored `server/.env`, set `OWNER_USERNAME` (3–80 characters without spaces) and `OWNER_PASSWORD` (use a password manager, at least 14 characters with letters and digits or symbols, at most 72 UTF-8 bytes). Quote values containing a hash sign. From the repository root run

```powershell
node server/scripts/seedOwner.js
```

Remove the two seed inputs after success. Keep the password in your password manager. Running this command again replaces the one owner's credentials and revokes existing owner sessions. Never run it as a build or start command.

## Live integration checks

- **Maps and Gemini have separate usage terms and costs.** Enable Geocoding and Weather with [Maps billing and quotas](https://developers.google.com/maps/documentation/weather/usage-and-billing). Use a separate free-tier Gemini project. Verify [model pricing and modalities](https://ai.google.dev/gemini-api/docs/pricing) and avoid any automatic paid fallback.
- **Data-use note.** [Maps terms](https://cloud.google.com/maps-platform/terms) restrict use of Maps content for model improvement. [Unpaid Gemini terms](https://ai.google.dev/gemini-api/terms) describe possible product improvement and human review. Review applicable terms and keep sensitive data out of prompts. This note adds no runtime switch or approval gate. Phase 2 sends current conditions directly to Gemini on a cache miss.
- **Market data.** [Kisan Ka Pakistan](https://www.kisankapakistan.com.pk/prices/punjab-mandi/wheat) supplies Punjab prices. Home and Crop Rates show arithmetic means of the available 40 kg observations, rounded to the nearest rupee. Each market observation has its own official date.

## Deployment Guide

Use Node.js 24 and one always-running API instance so scheduled jobs run on time. Keep all credentials in server settings. The release steps below are manual.

### 1. MongoDB Atlas

Create an application database user with read/write access to `agrisol`. Use the connection string with `/agrisol` before the query string. In [Atlas Network Access](https://www.mongodb.com/docs/atlas/security/ip-access-list/), allow the API host’s outbound addresses. If temporary testing requires `0.0.0.0/0`, this permits connections from every IPv4 address. Use a time-limited entry, require strong credentials and TLS, and replace it with the host's outbound addresses promptly.

### 2. Render Web Service

Connect the repository to a [Node web service](https://render.com/docs/web-services). Use `server` as the root, `npm ci` to build, `npm start` to run, and `/api/health` as the health path. Let Render supply `PORT`. Express trusts one proxy hop, so keep the service behind a proxy that sets the forwarded client address.

- Set `NODE_ENV=production`, `MONGODB_URI` and a random `SESSION_SECRET` of at least 32 bytes.
- Set `CLIENT_URL` to the exact Vercel origin. To also permit local development use `http://localhost:5173,https://your-app.vercel.app`. Exclude wildcards and paths.
- Configure `GOOGLE_MAPS_API_KEY`, `GEMINI_API_KEY` and optional `GEMINI_API_KEY_2`. For predictive weather search, enable [Places API (New)](https://developers.google.com/maps/documentation/places/web-service/place-autocomplete) and allow it in the server key's API restrictions. Without access, suggestions use the bundled Pakistan list. Search and GPS still use Geocoding.
- The tested defaults are `GEMINI_MODEL=gemini-3.5-flash-lite` and `GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite,gemini-3-flash-preview`. Existing Render overrides take precedence. Confirm model availability and billing for your project before changing the order. Run `node server/verification/geminiModels.js` from the repository root for a live check. It consumes one generation attempt per candidate per distinct configured key, outside the app budget. It prints only slots, model IDs and outcomes.
- Review quota, cooldown, weather cache and upload ceilings in [server/.env.example](server/.env.example). Keep `SCRAPER_ENABLED=true`, `SCRAPER_CRON=0 6 * * *`, `SCRAPER_TIMEZONE=Asia/Karachi` and `SCHEMES_CRON=0 7 * * *` for daily updates. A sleeping instance misses scheduled work.
- Confirm the HTTPS health URL returns 200 and `database` is `connected`. Avoid logging chat session URLs.

### 3. Vercel client

Import the same repository, choose `client` as root, select [Vite](https://vercel.com/docs/frameworks/frontend/vite), build with `npm run build` and publish `dist`. Remove `VITE_API_BASE_URL` and redeploy. The [API rewrite](client/vercel.json) proxies `/api` to Render before the SPA fallback so the browser uses first-party cookies. Update the rewrite if the Render host changes. Never put owner credentials or session secrets on Vercel.

Confirm the actual client domain is allowed in Render. Check that `/api/health` is public, `/api/rates` returns 401 before login, and sign-in survives a reload. After signing out, check the browser Back button and confirm rates again return 401.

### Photography

The three local JPEGs in `client/public/images/` use the [Unsplash License](https://unsplash.com/license). The first shows [wheat at sunset by @lukassto](https://unsplash.com/photos/Z3oQsFl1kV8), the second [rice on woven fabric by Adrian Gomez](https://unsplash.com/photos/-ViJiQk0vBg) and the third [leaves with water droplets by @thesollers](https://unsplash.com/photos/CGSzrn5C2aU). The slider makes no third-party image requests.
