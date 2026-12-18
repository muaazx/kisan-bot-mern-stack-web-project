# Punjab market rates and agricultural schemes

[API contract](API_CONTRACT.md#rates) · [Registry](../server/config/scraperSources.js) · [Parser](../server/scrapers/adapters/kisanKaPakistan.js)

## Public sources

Kisan Ka Pakistan publishes Punjab market observations under [`/prices/punjab-mandi/`](https://www.kisankapakistan.com.pk/prices/punjab-mandi/wheat). The registry fixes the host, slug, expected family, allowed commodity names and enabled flag. All thirteen pages returned HTTP 200 during verification on 17 December 2026.

| Category | Verified slugs |
| --- | --- |
| Crops | [wheat](https://www.kisankapakistan.com.pk/prices/punjab-mandi/wheat), [rice](https://www.kisankapakistan.com.pk/prices/punjab-mandi/rice), [paddy-basmati](https://www.kisankapakistan.com.pk/prices/punjab-mandi/paddy-basmati), [cotton](https://www.kisankapakistan.com.pk/prices/punjab-mandi/cotton), [maize](https://www.kisankapakistan.com.pk/prices/punjab-mandi/maize), [sugarcane](https://www.kisankapakistan.com.pk/prices/punjab-mandi/sugarcane) |
| Pulses & Seeds | [pulses](https://www.kisankapakistan.com.pk/prices/punjab-mandi/pulses), [moong](https://www.kisankapakistan.com.pk/prices/punjab-mandi/moong), [masoor-pulse-local](https://www.kisankapakistan.com.pk/prices/punjab-mandi/masoor-pulse-local) |
| Spices | [spices](https://www.kisankapakistan.com.pk/prices/punjab-mandi/spices), [ginger-china](https://www.kisankapakistan.com.pk/prices/punjab-mandi/ginger-china), [green-chilli](https://www.kisankapakistan.com.pk/prices/punjab-mandi/green-chilli), [red-chilli-whole](https://www.kisankapakistan.com.pk/prices/punjab-mandi/red-chilli-whole) |

Generic pages can carry only the default variety. Add a specific URL only after verifying the family and observation names. Exclude unrelated commodities, by-products, user submissions and regions outside Punjab. Disable a page by setting its registry entry to `enabled: false`. No API caller can choose a URL.

## Retrieval and normalization

1. Axios fetches one page at a time with an identifying user agent, a 500 ms pause between pages, a 15-second timeout and a 16-second cancellation deadline. Reject redirects, non-HTML responses and bodies above 2 MiB.
2. The visible table can contain placeholders and even show the same wheat rows on other pages. Cheerio selects inline scripts and decodes the string chunks from `self.__next_f.push` using `JSON.parse`. No page script executes. Check `initialCropFamilyId` and isolate the `initialGovPrices` array with bracket and quote tracking.
3. Read the commodity name, Urdu label, market, province, source date, unit and prices. Skip invalid quality flags. A malformed eligible amount, date, market, range, unknown unit, missing payload or empty result rejects that page before writing.
4. Use `priceAverage` or `priceValue` in PKR. For a 100 kg observation, multiply each price and range bound by 0.4 and round to the nearest rupee. Preserve native 40 kg amounts and leave the 100 kg amount null if absent. Never infer a zero change from a missing value.
5. Keep `officialDate` as a calendar date. Market dates can be much older than the time of collection. The UI shows the sync time separately and links each product back to the source.

## Identity and publication

Normalize category, crop name, variety and market with Unicode NFKC, whitespace normalization and lowercase. SHA-256 of that ordered JSON array is the unique `rowKey`. Within a page retain the newest official observation for each key. Skip regressions against saved dates. Validate all records before `CropRate.bulkWrite` with one `updateOne` upsert per key.

MongoDB writes are atomic per document. There is no cross-row rollback. A partial database write can update some rows, but failed requests, absent markets and disabled pages never cause deletion. Continue with other pages and record failed slugs in `ScraperMeta`. Check individual source dates when comparing rates. See [service](../server/services/scraperService.js).

## Scheduling and recovery

- `SCRAPER_ENABLED=true` registers `SCRAPER_CRON="0 6 * * *"` in `SCRAPER_TIMEZONE=Asia/Karachi`. The server must be running. On first connection an empty collection triggers an asynchronous initial sync. A nonempty store waits for the next scheduled or manual refresh. Test mode suppresses both automatic paths.
- The [scheduler](../server/services/scraperScheduler.js) and `POST /api/rates/refresh` share one in-memory lock per Express process. Deploy one scheduler instance. The refresh endpoint accepts two requests per IP per five minutes. A busy attempt counts toward the limit.
- `lastSyncedAt` advances on success or partial success. A total failure preserves it. The frontend receives this as `meta.lastUpdated`. `recordsUpdated` counts matched and inserted identities. The scheduled time and last completed status are persisted separately from the active lock.
- Run `npm --prefix server run test:scraper`, `npm --prefix server run test:rates` and `npm --prefix client run test:rates` for offline checks.

## Punjab government schemes

[Scheme sources](../server/config/schemeSources.js) lists the [Punjab Agriculture Department ongoing schemes page](https://agripunjab.gov.pk/agri-adp-ongoingschemes). This job is separate from market prices. The server schedules `SCHEMES_CRON="0 7 * * *"` in Asia/Karachi, seeds an empty collection on first connection and skips both automatic paths under `NODE_ENV=test`.

1. Fetch the configured page via Axios with verified TLS, a 15-second timeout and a 2 MB response limit. Cheerio selects `table.Table` and verifies the serial number, scheme name, cost, annual allocation and targets columns. Read the fiscal year from the header.
2. Extract the original order, amounts in millions of rupees, title, trailing fiscal period and targets split at list items, paragraphs and breaks. Normalize whitespace. Reject an empty table, malformed rows or duplicate title slugs before writing the page.
3. [Display rules](../server/scrapers/adapters/schemeDisplay.js) match project subjects independent of row order. Each reviewed topic has a plain title, category, one scope sentence of at most 18 words and two or three benefits under 12 words each. Read subsidy percentages from the target text. A period ending in 2027-28 ends in 2028 on the card. New topics use shortened source text with budget and internal purchasing details filtered out. Review these rules when the department changes programme targets. A listed project does not guarantee individual eligibility.
4. All four display fields are saved alongside the source fields. The card and speech use the short version only. Scraping, reading and listening consume zero Gemini tokens. **Ask AgriSol** prepares a question in the selected language and waits for Send.
5. Validate with Mongoose and bulk upsert on `schemeKey`. Save published keys by source, status, count, warning and last successful time in `SchemeMeta`. Failed pages retain prior records. No multi-document rollback is assumed. Automatic and manual jobs share a process lock. Manual refreshes allow two attempts per IP every five minutes.

Run `node --test server/tests/schemes.test.js` offline. The optional `node server/verification/phase4.js` refreshes real schemes in the configured `agrisol` database and creates and clears a temporary conversation with simulated model replies.
