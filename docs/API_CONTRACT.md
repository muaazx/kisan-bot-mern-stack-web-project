# AgriSol REST API · v1

[Technical design](TECHNICAL_IMPLEMENTATION.md) · [Phase plan](IMPLEMENTATION_PLAN.md)

The local API starts at `http://localhost:5000/api`. Responses use UTF-8 JSON except for preflight and successful speech audio. The server sends `Cache-Control: no-store` and `X-Request-Id`.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| GET / HEAD | `/api/health` | Public uptime and MongoDB readiness | 200 or 503 |
| POST | `/api/auth/login` | JSON with string `username` and `password` | 200 |
| GET | `/api/auth/me` | Confirm the owner session | 200 or 401 |
| POST | `/api/auth/logout` | Destroy session and clear cookie | 200 |
| GET | `/api/weather` | Text or GPS search with environmental data and farm alerts | 200 |
| GET | `/api/weather/suggest` | Predict Pakistani locations while typing | 200 |
| GET | `/api/rates` | Read saved market rates | 200 |
| POST | `/api/rates/refresh` | Refresh all enabled Punjab market pages | 200 |
| GET / DELETE | `/api/chat/:sessionId` | Read or clear the conversation | 200 |
| POST | `/api/chat/text`, `/api/chat/voice`, `/api/chat/image` | Submit one question | 201 |
| POST | `/api/tts` | Read Urdu text aloud | 200 audio/wav |
| GET | `/api/schemes` | Browse the saved Punjab schemes | 200 |
| POST | `/api/schemes/refresh` | Refresh ongoing schemes | 200 |

## Owner session

Only health and the three auth operations above are public. Every other API operation requires the signed HttpOnly `agrisol.sid` cookie. Missing or expired authentication returns 401 with `authenticated: false` and `error.code: AUTH_REQUIRED`. Browser clients use same-origin `/api` with credentials included. Confirm `GET /api/auth/me` before mounting any tools, including after login.

Login and session confirmation return `{ authenticated: true, username }`. Invalid credentials return the same 401 body with `error.code: INVALID_CREDENTIALS` for unknown usernames and incorrect passwords. Logout returns `{ authenticated: false }`. Authentication log entries contain only method, fixed route label, status and elapsed milliseconds.

## Conventions

- JSON writes use `Content-Type: application/json`. Allow the browser to set multipart boundaries. Query integers use positive decimal strings. Dates are UTC ISO strings.
- Health and weather use a signed anonymous cookie. Chat uses a separate browser-generated session ID. Keep this private, including in access logs.
- CORS preflight `OPTIONS` returns 204 with allowed origin, credentials, methods and headers. Allowed request headers include `Content-Type` and `Authorization`. Expose `X-Request-Id`, `RateLimit`, `RateLimit-Policy` and `Retry-After`.

## Rate limits

Use `express-rate-limit` with independent fixed windows, draft-7 standard headers and legacy headers disabled. Count malformed requests once they enter a limiter. Each window begins on the first counted request. Enforce both IP and cookie limits where listed. Resetting the cookie does not reset IP usage.

| Route | Per IP | Per anonymous session | Additional protection |
| --- | --- | --- | --- |
| GET health | 60 / 60 s | — | No external calls |
| POST auth/login | 5 / 15 min | — | 429 with Retry-After, including for further valid attempts |
| GET weather | 20 / 60 s | 10 / 60 s | Project budget on alert generation only |
| GET weather/suggest | 60 / 60 s | — | Independent of weather searches, no Gemini calls |
| GET rates | — | — | MongoDB reads only |
| POST rates/refresh | 2 / 300 s | — | One active job per process |
| GET schemes and chat, DELETE chat | — | — | MongoDB only |
| POST schemes/refresh | 2 / 300 s | — | Independent schemes lock |
| POST chat | 12 / 60 s | — | All three modes share this limit and one active turn per session |
| POST tts | 12 / 60 s | — | Independent IP limit, two concurrent generations per process, shared Gemini budget on misses |

For multiple windows report the blocking policy or, on success, the policy with the fewest remaining requests. Reset and retry values are seconds from the response, rounded up. The headers describe endpoint capacity. Gemini may throttle earlier.

```http
RateLimit-Policy: 12;w=60
RateLimit: limit=12, remaining=0, reset=18
Retry-After: 18
```

Send `Retry-After` on every 429. A degraded 200 weather response has `alertSource: "fallback"`.

## Health

**GET `/api/health`** takes no parameters. Return 200 only after a successful MongoDB ping. Uptime is measured in seconds since process start.

```json
{"status":"ok","uptime":42,"database":"connected"}
```

A database outage returns 503 with the same fields, `status` set to `degraded` and `database` set to `disconnected`, `connecting` or `disconnecting`. This readiness response is the exception to the common error schema.

## Weather

Both weather routes accept an optional `lang` query parameter (`en` or `ur`, default `en`). This selects the Places prediction language and the language of generated alerts. Local suggestions keep their canonical descriptions for geocoding. The client translates known names for display. Response fields, severity codes and metric units stay the same.

**GET `/api/weather/suggest?q=Mul`** accepts one location fragment of 2–120 characters. Invalid queries return 400. A throttled request returns 429 with `Retry-After`. Suggestions use Google Places restricted to Pakistan, then local matching if unavailable or empty. Up to five results are returned. Google predictions include a string `placeId`. Local matches have a null ID. No matches gives an empty list. The client submits the selected description as `q` to the existing weather endpoint for geocoding.

```json
{"source":"local","suggestions":[{"description":"Multan, Punjab, Pakistan","placeId":null},{"description":"Multan Saddar, Punjab, Pakistan","placeId":null}]}
```

**GET `/api/weather?q=Islamabad`** accepts a place name (2–120 characters) or a pair of decimal coordinates as in `/api/weather?lat=33.68&lng=73.05`. Reject mixed, repeated, unknown or out-of-range parameters. Send cookies for the session limit. Successful responses follow this example.

```json
{
  "locationName": "Islamabad, Pakistan",
  "lat": 33.68,
  "lng": 73.05,
  "cached": false,
  "fetchedAt": "2026-12-17T08:00:00Z",
  "expiresAt": "2026-12-17T08:45:00Z",
  "weather": {
    "temp": 19,
    "feelsLike": 18,
    "relativeHumidity": 48,
    "windSpeed": 12,
    "windGust": 24,
    "uvIndex": 3,
    "precipitation": 5,
    "precipitationMm": 0,
    "conditionText": "Sunny",
    "iconBaseUri": "https://maps.gstatic.com/weather/v1/sunny",
    "observedAt": "2026-12-17T07:58:00Z"
  },
  "airQuality": {"aqi": 64, "category": "Good", "dominantPollutant": "o3"},
  "pollen": {"grass": null, "tree": 1, "weed": 0},
  "alertSource": "gemini",
  "alerts": [
    {"severity": "medium", "title": "Spray drift", "action": "Check gusts before spraying."},
    {"severity": "low", "title": "Soil moisture", "action": "Check root-zone moisture before irrigating."}
  ]
}
```

- Temperature is °C, wind is km/h, humidity and precipitation probability are percentages. Accumulation is in mm over the previous hour. Only temperature and condition text are mandatory observations.
- Universal AQI is 0–100 with higher values indicating cleaner air. Each pollen index is 0–5 or null. Unsupported or unavailable services return null for the whole badge.
- `gemini` denotes 2–4 validated alerts with high, medium or low severity. `fallback` denotes one service notice if generation fails or exceeds quota. Both outcomes are cached to the same deadline.
- A recognized text alias or GPS cell returns the complete record without external requests. A new spelling can require geocoding even if the resulting cell already has cached weather.
- Errors include 400 `INVALID_REQUEST`, 404 `ZERO_RESULTS`, 429 `RATE_LIMITED` or `ALL_GEMINI_KEYS_EXHAUSTED`, 502 `REQUEST_DENIED`, `UPSTREAM_INVALID` or `UPSTREAM_UNAVAILABLE`, 503 `NOT_CONFIGURED` or `DATABASE_UNAVAILABLE` and 504 `UPSTREAM_TIMEOUT`.

## Rates

**GET `/api/rates?category=Spices&search=garlic&limit=20`** reads saved records only. Each query field is optional. Use `Crops`, `Pulses%20%26%20Seeds` or `Spices` for category. Omit it for all categories. Search is a literal case-insensitive substring of crop name, variety or market, up to 120 characters. Limit is 1–1000, default 1000. Unknown or repeated parameters return 400. Results sort by category, crop and market. Total count is measured before applying the limit.

```json
{
  "rates": [{
    "category": "Spices",
    "cropName": "Garlic (Local)",
    "variety": "لہسن دیسی",
    "market": "ArifWala Mandi",
    "province": "Punjab",
    "unitPrimary": "40 KG (1 Maund)",
    "pricePer40Kg": 7600,
    "pricePer100Kg": 19000,
    "minPrice40Kg": 7200,
    "maxPrice40Kg": 8000,
    "changePercent": null,
    "officialDate": "2026-12-16",
    "sourceName": "Kisan Ka Pakistan",
    "sourceUrl": "https://www.kisankapakistan.com.pk/prices/punjab-mandi/spices",
    "scrapedAt": "2026-12-17T13:34:10.000Z"
  }],
  "meta": {
    "lastUpdated": "2026-12-17T13:34:20.918Z",
    "lastSyncStatus": "success",
    "totalCount": 50,
    "source": "Kisan Ka Pakistan",
    "recordsUpdated": 326,
    "lastError": null,
    "nextScheduledRun": "2026-12-18T01:00:00.000Z",
    "isSyncing": false
  }
}
```

The example shows one matching item with `limit=1`. Prices are in PKR. Variety, optional prices, change and official date may be null. The sync timestamp is null before a successful write. Status is `never`, `success`, `partial` or `failed`. The next run is null if scheduling is disabled. An empty query result returns 200 with an empty list.

## Manual refresh

**POST `/api/rates/refresh`** accepts no parameters. Send no body or an empty JSON object. No operator token is required. The request waits for all enabled pages to finish and returns the unfiltered rates response. A partial refresh returns 200 with a warning and prior rows for failed sources. A total scrape failure returns 502 with the same snapshot shape and the prior successful timestamp. Database errors return 503.

A concurrent request returns 409 `SYNC_IN_PROGRESS`. The third attempt per IP within five minutes returns 429 `RATE_LIMITED` with `Retry-After` in seconds. The quota applies to attempted manual refreshes including conflicts. GET remains available during the cooldown.


## Chat history

**GET `/api/chat/:sessionId`** returns `{ "messages": [...] }` in ascending sequence order. Unknown sessions return an empty list. **DELETE** at the same path removes the session and its messages and returns `{ "messages": [] }`. The browser creates a random UUID and stores it locally. The API accepts 16–100 ASCII letters, digits, underscores or hyphens. Possession of the ID grants read and delete access.

## Send a chat turn

Each request includes `sessionId` and may include `weatherContext`, a single line up to 240 characters. Never send roles, chat history or base64. A prompt or caption over 1,000 characters returns 400.

All three chat submissions accept an optional `lang` field in JSON or multipart data. Use `en` for English or `ur` for Urdu script. Omitting it retains automatic language matching. Unsupported language codes return 400. A prefilled text question may include the original `schemeTitle` (up to 160 characters) so the server can retrieve the public scheme even when the displayed question is translated.

| POST path | Type | Additional fields |
| --- | --- | --- |
| `/api/chat/text` | JSON | Nonblank `message` |
| `/api/chat/voice` | Multipart | One `audio` file, `durationSec` greater than zero and at most 15 |
| `/api/chat/image` | Multipart | One `image` file and optional `caption` |

Voice supports `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/mp3`, `audio/wav`, `audio/aac` and `audio/m4a` up to 524,288 bytes. Ignore codec parameters. The server checks actual audio duration too. Image accepts JPEG, PNG or WebP up to 1,048,576 bytes. Invalid duration returns 400, excess bytes 413 and unsupported media 415.

Successful turns return HTTP 201 with `{ user, assistant, reply }`. The string `reply` equals `assistant.text`. Both messages use the same shape as history.

```json
{
  "sequence": 1, "role": "user", "inputType": "voice", "text": "Voice note",
  "mediaMeta": { "mimeType": "audio/webm", "sizeBytes": 65000, "durationSec": 8.1 },
  "tokenUsage": null, "createdAt": "2026-12-17T07:00:00.000Z"
}
```

`role` is `user` or `assistant`. `inputType` is `text`, `voice` or `image`. Image metadata uses `caption` (string or null) in place of duration. Text has null metadata. Assistant usage is null or an object of numeric `promptTokens`, `outputTokens` and `totalTokens`. No media bytes or provider diagnostics are returned.

## Urdu speech

`POST /api/tts` accepts JSON with a required `text` string (1–600 Unicode code points, including at least one letter or number). The only optional field is `lang`, which defaults to `ur` and accepts only that value. Query parameters are rejected.

```json
{ "text": "آم کے صحت مند پودے", "lang": "ur" }
```

Success returns binary `audio/wav` (24 kHz mono, 16-bit PCM). Invalid input returns 400, oversized JSON returns 413 and other media types return 415. Throttled or busy requests return 429 with `Retry-After`. Unusable audio and other synthesis failures return 503. Errors use the standard JSON envelope.

## Government schemes

**GET `/api/schemes`** accepts optional `limit` (1–200, default 200), `category` (Machinery & Subsidy, Irrigation & Water, Crop & Research or Farmer Services), and `search` (up to 120 characters, literal case-insensitive match in titles, targets, scope or benefits). Omit category for All. Results follow source order.

**POST `/api/schemes/refresh`** accepts no parameters. Both paths return `{ schemes, meta }`. An overlapping job returns 409. Total source failure returns 502 with the previous snapshot. A partial refresh returns 200 with a warning.

- Each row includes `schemeKey`, `category`, `simpleTitle`, `scope`, `farmerBenefits` (two or three short strings), nullable `timeline` and `sourceUrl`. Cards and speech use only this display copy.
- The API also carries `srNo`, `title`, nullable `gestationPeriod`, `authority`, numeric `totalCostMillion` and `allocationMillion`, `allocationYear`, `targets` (strings), `summary` and `scrapedAt` for source reference.
- `meta` contains nullable `lastUpdated`, `lastSyncStatus` (never, success, partial or failed), `totalCount` before limit, `sourceUrl`, `recordsUpdated`, nullable `lastError`, nullable `nextScheduledRun` and boolean `isSyncing`.


## Errors

Errors use this envelope except for failed scraper refreshes that return a saved snapshot. `requestId` equals the response header. `retryAfterSeconds` is a positive integer on 429 and otherwise null. Do not automatically resubmit a chat turn.

```json
{
  "error":{
    "code":"ALL_GEMINI_KEYS_EXHAUSTED",
    "message":"KisanBot has reached its usage limit. Please try again in 60 seconds.",
    "requestId":"req-70eb28",
    "retryAfterSeconds":60,
    "details":null
  }
}
```

| Status | Codes | Client behaviour |
| --- | --- | --- |
| 400 | `INVALID_REQUEST`, `INVALID_UPLOAD`, `INVALID_DURATION` | Check fields or recording length |
| 403 | `ORIGIN_DENIED` | Use the configured browser origin |
| 404 | `NOT_FOUND`, `LOCATION_NOT_FOUND` | Check route or place spelling |
| 409 | `TURN_IN_PROGRESS`, `SYNC_IN_PROGRESS` | Wait for the active operation |
| 413 | `PAYLOAD_TOO_LARGE` | Reduce body or file bytes |
| 415 | `UNSUPPORTED_MEDIA` | Choose a supported content type, container or codec |
| 422 | `REFINE_LOCATION` | Refine the location |
| 429 | `RATE_LIMITED`, `ALL_GEMINI_KEYS_EXHAUSTED` | Wait for the indicated endpoint or project reset |
| 500 | `INTERNAL_ERROR` | Retain request ID for investigation |
| 502 | `UPSTREAM_INVALID`, `NO_REPLY` or a failed refresh snapshot | Try again later or use saved data |
| 503 | `NOT_CONFIGURED`, `DATABASE_UNAVAILABLE`, `SERVICE_UNAVAILABLE` | Integration unavailable, database down or storage unavailable |
| 504 | `UPSTREAM_TIMEOUT` | Allow a later manual retry |

Common validation, infrastructure, origin and rate errors apply to relevant endpoints. The weather and rates sections describe their degraded responses.
