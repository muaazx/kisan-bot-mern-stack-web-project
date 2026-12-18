# AgriSol architecture

**Design for review** · [Overview](../README.md) · [Data model](TECHNICAL_IMPLEMENTATION.md) · [HTTP contract](API_CONTRACT.md)

## Deployment boundary

One React application and one Node.js process serve four small views. The process runs Express, the daily scheduler and all upstream clients. Mongoose connects to standalone MongoDB or Atlas. A single process lets concurrent requests share work without a separate queue or cache service.

```mermaid
flowchart LR
    U["Farmer on mobile"] --> R["React + Vite · plain CSS"]
    R -->|"JSON or multipart"| E["Express /api"]
    E --> W["Location and weather"]
    E --> T["Rates and schemes readers"]
    E --> C["Chat and media checks"]
    E -->|"Rate-limited refresh"| S["Scraper coordinator"]
    J["node-cron"] --> S
    S -->|"axios + cheerio"| H["Approved HTML tables"]
    W --> G["Google Geocoding"]
    W --> P["Google Weather"]
    W --> Q["Shared quota guard"]
    C --> Q
    Q --> A["@google/genai · one free model"]
    W <--> M[("MongoDB")]
    T --> M
    S --> M
    C <--> M
    Q <--> M
```

API keys stay on the server. Health and weather use an anonymous signed cookie. Chat uses a browser-generated random UUID in local storage. Only the server source registries select scraper URLs.

## A. Location → weather and critical alerts

```mermaid
sequenceDiagram
    participant UI as React
    participant API as Express
    participant Geo as Geocoding
    participant DB as MongoDB
    participant WX as Weather API
    participant AI as Gemini
    UI->>API: GET /api/weather with q or lat and lng
    API->>DB: Look up normalized alias or rounded cell
    alt Fresh record
        DB-->>API: Conditions and alerts
    else Miss
        API->>Geo: Geocode name or reverse geocode coordinates
        API->>DB: Recheck resolved cell for a new name
        opt No fresh cell
            API->>WX: Weather, Air Quality and Pollen in parallel
            WX-->>API: Required weather and optional summaries
            API->>AI: One structured request
            AI-->>API: Farm and health alerts or service failure
            API->>DB: Atomic upsert with alerts or fallback notice
        end
    end
    API-->>UI: One response with freshness and attribution data
```

1. Hash normalized place names and round GPS to two decimals before looking in MongoDB. A fresh hit requires **zero external calls**.
2. Use [Geocoding](https://developers.google.com/maps/documentation/geocoding/requests-geocoding) only on a miss. Preserve the requested GPS cell during reverse geocoding. New aliases can reuse an existing cell without changing expiry.
3. Coalesce concurrent work by alias and coordinate key in the single Express process.
4. Use `Promise.allSettled` for metric current conditions and the two optional environmental services. Missing optional summaries remain null.
5. Reserve one logical generation, try the ordered Gemini models and cache the validated alerts or a labelled fallback with the same deadline as the measurements. See the [response contract](API_CONTRACT.md#weather).
6. Render the observed time, units and [Google Maps attribution](https://developers.google.com/maps/documentation/weather/policies) beside conditions. Mark advice as AI-generated. Never imply an official alert or predict future hazards from a current observation alone.

The MVP uses current conditions only. Optional daily summaries (`forecast/days:lookup`) and official alerts (`publicAlerts:lookup`) would need separate availability, caching, attribution and response fields.

## B. Source tables → published rates → mobile table

```mermaid
flowchart TD
    A["Daily 06:00 Asia/Karachi"] --> L["Single sync lock"]
    B["POST /api/rates/refresh"] --> L
    C["Empty store at startup"] --> L
    L --> F["Fetch enabled pages sequentially"]
    F --> N["Read embedded official observations and normalize prices"]
    N --> V{"Valid Punjab rows?"}
    V -->|Yes| P["Upsert by crop, variety, market and category"]
    V -->|No| K["Keep previous rows and record a warning"]
    P --> D[("MongoDB · CropRate")]
    K --> D
    D --> E["GET /api/rates"]
    E --> R["Filterable table with unit, market, age and source"]
```

A page view reads MongoDB without contacting the source. Manual and automatic refreshes share one lock. The service validates each page before upserting its newest observations. Missing or failed pages never trigger deletions. The [scraper spec](SCRAPER_SPEC.md) covers failure handling.

## C. AgriSol Assistant

```mermaid
flowchart LR
    T["Short text"] --> E["POST /api/chat/text, /voice or /image"]
    V["MediaRecorder · 15 s countdown"] --> E
    I["Camera or file · JPEG ≤ 1 MB"] --> E
    E --> M["Check session, mode, bytes and decoded media"]
    M --> H["Read up to six previous messages"]
    H --> Q["Reserve quota"]
    Q --> G["Gemini · inline media and text"]
    G --> P["Save user and assistant messages together"]
    P --> R["Plain text reply"]
    R --> S["Listen with browser speech"]
    S -->|Urdu voice absent or fails| T["POST /api/tts → cached or Gemini-generated WAV"]
```

- **Text** uses JSON. **Voice** uses WebM, Ogg or MP4 and stops automatically. **Photo** uses a resized JPEG and an optional caption. Three routes share one Gemini helper and budget with cooldowns per model and key pair.
- The server rejects invalid files before a model request. It converts validated media to inline base64 in memory. Audio needs no transcription service. The user can type if recording or playback is unavailable.
- A random session ID scopes the transcript. Store complete turns, labels and metadata. Discard media bytes after each request. Only the active browser page retains local playback.
- Return English, Urdu or Roman Urdu according to the selected language or question. Render Urdu right-to-left. Listen uses a compatible browser voice first. Urdu playback can send the selected text to Gemini through Express.

## D. Punjab schemes

Daily at 07:00 Karachi time, or on manual refresh, Axios fetches the official table. Cheerio parses each row and deterministic topic rules generate short titles, scopes, benefits and timelines. MongoDB serves these fields for the cards and shared Listen player. **Ask AgriSol** prepares a draft. Chat generation starts only after Send.

## Operating assumptions

- The four views remain independent. A Gemini outage leaves weather measurements and rate browsing usable. A failed scraper leaves chat usable.
- Keep the first deployment to one Express instance. Process-local request coalescing, scheduler ownership and session rate counters depend on it. Coordinate those through MongoDB before introducing more processes.
- Automated tests use synthetic provider fixtures. The live Phase 2 flow calls Gemini on a weather cache miss. See the informational [data-use note](../README.md#live-integration-checks).
