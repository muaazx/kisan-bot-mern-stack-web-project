# AgriSol technical implementation specification

[Architecture](ARCHITECTURE.md) · [REST contract](API_CONTRACT.md) · [Scraper](SCRAPER_SPEC.md) · [Budget defaults](../server/.env.example)

The project uses JavaScript ESM. Mongoose models and route validators define the stored and public shapes.

## 1. Mongoose conventions

Support default standalone MongoDB and Atlas. Use atomic single-document updates and validated `bulkWrite` upserts. Each rate is independently durable.

Use explicit collection names, UTC dates and unique indexes for durable identities. Validate parsed schemes before bulk writes.

### WeatherCache · `weather_cache`

The [schema](../server/models/WeatherCache.js) and [response fields](API_CONTRACT.md#weather) specify the implemented model. Persist all response fields except `cached`, which is computed per request. Add a unique two-decimal `key` string and indexed `aliases` array of SHA-256 digests of normalized names. Never expose the internal fields.

Use embedded weather, optional air and pollen summaries, and alerts without subdocument IDs. Require nonempty titles up to 72 characters and actions up to 200. Set `expiresAt` to `fetchedAt` plus `WEATHER_CACHE_TTL_MINUTES`. The absolute TTL index uses `expireAfterSeconds: 0`. Apply timestamp filters on every read because physical deletion is asynchronous.

### CropRate · `crop_rates`

[CropRate](../server/models/CropRate.js) defines market, product, optional Urdu variety, date, source, category, 40 kg rate and bounds, optional 100 kg price and change. The unique SHA-256 `rowKey` combines normalized category, name, variety and market. A compound category, crop and market index supports browsing. The [scraper spec](SCRAPER_SPEC.md#identity-and-publication) explains updates.


### ChatSession · `chat_sessions`

Unique string `sessionId`, optional `locationContext` string (240 characters), numeric `nextSequence` starting at one and Mongoose timestamps `createdAt` and `updatedAt`. The browser stores a random UUID in local storage. Anyone with the ID can access the transcript. Redact the path in access logs. Clearing the chat deletes both records and session state.

### ChatMessage · `chat_messages`

Unique pair `{ sessionId, sequence }`, role (user or assistant), `inputType` (text, voice or image), text, optional `mediaMeta`, optional `tokenUsage` and `createdAt`. See the [contract](API_CONTRACT.md#send-a-chat-turn) for nested fields. Captions and voice labels persist. Upload bytes never enter MongoDB.

Serialize writes and clears for each session in the Express process. Stage two idempotent message upserts, then advance the session counter by two via conditional `findOneAndUpdate`. History reads only sequences below the counter. The next turn can overwrite a partial unpublished pair. Gemini receives the newest six published texts in chronological order and a new question, with optional weather on its first line.

### GovScheme and SchemeMeta

[GovScheme](../server/models/GovScheme.js) stores source fields and four display fields in `gov_schemes`. A normalized title slug is unique. [SchemeMeta](../server/models/SchemeMeta.js) holds the `ongoing` record in `scheme_meta`. The [scraper spec](SCRAPER_SPEC.md#punjab-government-schemes) covers refresh, publication and plain-language summaries.


### Operational state

[ScraperMeta](../server/models/ScraperMeta.js) keeps one `rates` record with last attempt, last successful sync, status, count, warning and next planned run. `quota_state` uses one document per Gemini project with a Pacific calendar day string, daily request count and rolling timestamp and reserved input token pairs. No secrets or prompts in these records.

## 2. Express request lifecycle

The [owner seed](../server/scripts/seedOwner.js) hashes with bcryptjs at cost 12. Unique username and role indexes in `agrisol.users` enforce one owner. Only health runs before [session middleware](../server/middleware/requireAuth.js), apart from headers, logging and preflight. The [auth router](../server/routes/auth.js) regenerates the session ID on login and explicitly saves before responding. All subsequent API routes require the owner session before body parsing.

The [Express session](https://expressjs.com/en/resources/middleware/session/) store uses connect-mongo with the existing Mongoose client and `agrisol.sessions`. The signed `agrisol.sid` cookie has a seven-day lifetime, HttpOnly, SameSite=Lax, root path and Secure in production. The separate anonymous weather cookie cannot grant access. Tests inject an isolated memory store and generated credentials.

1. Validate the active environment settings at startup. Start Express and connect Mongoose with retries. Readiness stays degraded until MongoDB responds to a ping. Check indexes before using feature collections. Bind unconfigured integrations to explicit unavailable responses. Do not start jobs if MongoDB is unavailable.
2. Set request ID, security headers, `Cache-Control: no-store` and redacted access logs. Trust only configured proxy hops. Allow credentialed CORS for the exact client origin, expose rate headers and answer preflight before consuming limits. Reject disallowed browser origins on writes.
3. Apply IP and session limits to weather. Use a signed `agrisol_sid` cookie with `HttpOnly`, `SameSite=Lax`, `Path=/api` and production `Secure`. Manual rates refresh has its own IP-based [limit](API_CONTRACT.md#rate-limits).
4. Limit JSON to 16 KiB. Multer accepts one file and up to three text fields of 4 KiB each in memory. Reject extra or repeated fields. The shared chat POST limiter permits 12 requests per minute per IP.
5. Validate query, body and actual file content before calling services. Build filters from allowed fields only. Controllers return the documented public shapes. Finish with a 404 handler and one error mapper.
6. Allow 15 seconds per Gemini attempt. Keep credentials, session identifiers, raw provider errors, prompts, files and base64 out of logs.

## 3. Weather and alert pipeline

[Weather service](../server/services/weatherService.js) checks aliases and coordinates before invoking the [Google adapters](../server/services/googleEnvironment.js). A cache miss resolves the place, then runs [metric current conditions](https://developers.google.com/maps/documentation/weather/current-conditions), [Universal AQI](https://developers.google.com/maps/documentation/air-quality/current-conditions) and [one-day pollen](https://developers.google.com/maps/documentation/pollen/forecast) in parallel. Weather is required. The optional calls have independent five-second deadlines.

Send one compact prompt with the available summaries, excluding identifiers, coordinates and icon URLs. Request 2–4 structured alerts. Save the data and the model response or service notice via one atomic upsert. No secondary call to count tokens or recover truncated output. The [data-use note](../README.md#live-integration-checks) is informational.

## 4. Gemini and free-tier protection

[Gemini client](../server/services/geminiClient.js) uses the native Developer API. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Primary and optional fallback credentials share one local quota guard across weather and chat. The guard reserves one logical request in MongoDB, checking rolling RPM and estimated input TPM and Pacific-calendar RPD. A local refusal stops both slots. Estimates use UTF-8 length and a margin for media or text. They are not provider token measurements.

The ordered default for `GEMINI_FALLBACK_MODELS` is `gemini-3.1-flash-lite,gemini-3-flash-preview`. Each model tries the primary and then the backup credential. Skip duplicate models and keys. Use the SDK default version for the two stable models. The preview uses `v1beta` with minimal thinking, verified with structured weather alerts. Each pair gets one SDK attempt within a 22-second total generation window.

On 400, 403, 404, quota, server outages or timeout, cool that pair for `GEMINI_KEY_COOLDOWN_SECONDS` (default 60) and continue. A 401 or invalid key cools all models on that credential. Never log provider exceptions. Chat exhaustion returns a typed 429 and retry hint. Weather distinguishes local limits, provider quota and availability in its cached notices. A fresh key cannot reset local budgets or change an existing weather cache entry.

Weather uses a JSON schema and 250 output tokens. Chat uses plain text and `GEMINI_CHAT_MAX_OUTPUT_TOKENS` up to 400. The optional language setting selects plain English or simple Pakistani Urdu. Older clients retain automatic language matching for chat. The assistant introduces itself as **AgriSol** in English and Roman Urdu and **ایگری سول** in Urdu script. Photo guidance includes a pesticide dosage reminder.

The client stores `agrisol_lang` in local storage. Language changes preserve drafts and chat history. Weather keeps the original English cache keys and prefixes Urdu keys and aliases with `ur-PK:`. A second language can reuse fresh measurements and their original observation deadline, generating only the missing language's advice. Both languages share the same Gemini budget.

## 5. Media validation before Gemini

- Browser recording chooses WebM, Ogg or MP4, with a live 15-second timer, automatic stop, preview and cancel. The server checks the stated duration, a 512 KiB ceiling and a single audio track. Mediabunny reads the container timestamps from memory to reject overlong clips independently of the form value.
- The browser scales images to at most 1024 pixels wide, encodes JPEG at quality 0.7 and reduces dimensions further if needed. The server checks JPEG, PNG or WebP signatures and the 1 MiB ceiling.
- Encode the validated file inline once with the matching MIME type. Only the active browser page holds upload previews. Scheme display text is generated deterministically.

### Listen on scheme cards and assistant replies

The shared player waits up to 550 ms for browser voices. English uses browser speech. Urdu prefers Pakistani, Indian, then other Urdu voices. Missing, failed or stalled Urdu voices trigger `POST /api/tts` on demand. Long replies are split into requests of at most 600 characters. Stop, switching tabs, changing language or starting another item cancels the current player. If the browser blocks autoplay, a second tap plays the prepared audio.

The server uses `gemini-3.1-flash-tts-preview` with both existing key slots and the shared quota guard. It wraps validated mono PCM in WAV. Concurrent requests for the same normalized text share one generation. Each process reuses audio by SHA-256 digest for 30 minutes with a 64-entry, 16 MiB limit. Text and audio are omitted from HTTP logs and MongoDB. Only quota counters are persisted for playback.


## 6. Failure policy

Map local validation to 400/413/415/422, overlaps to 409 and throttles to 429 with `Retry-After`. Use 502 for malformed upstream output, 503 for unavailable dependencies, 504 for timeout and 500 for unexpected faults. Weather with usable measurements returns 200 even if AI failed. Rates with a valid older snapshot stay readable. Chat failures write no half-turn. Never treat MongoDB failure as a reason to bypass quota checks. See the [error envelope](API_CONTRACT.md#errors).
