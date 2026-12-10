# Michu architecture

Michu is a stay finder for Ethiopia. This page describes how its data is collected, stored and served.

```mermaid
flowchart LR
  subgraph Sources
    OSM[OpenStreetMap]
    COM[Wikimedia Commons]
    WEB[Hotel own websites]
    HOST[Host submissions and claims]
  end
  OSM --> COL[Collectors]
  COM --> COL
  WEB --> COL
  COL --> CLEAN[Clean and match]
  CLEAN --> DB[(SQLite database)]
  HOST --> HL[Host layer]
  HL --> DB
  DB --> API[Michu API v1]
  API --> APP[Michu web app]
  API --> DEV[Other developers]
```

## Parts

| Part | What it does | Where |
|---|---|---|
| Collectors | One small script per source. Respects robots.txt, runs slowly, records the source link and date. | `data/*.js` |
| Clean and match | Removes duplicates by name and map position, writes phones as +251, scores completeness (0 to 100). | `tools/build-db.js` |
| Database | SQLite file `data/michu.db`, generated from the JSON files. Every contact and photo keeps its source. | `tools/build-db.js` |
| Host layer | Hosts claim a page and add prices, photos and availability. Their data overrides other sources and is marked verified. | `lib/features/40-host.js` |
| API v1 | Read-only JSON API, rate limited, optional API keys. | `lib/features/70-api-v1.js` |
| Web app | Search, map, room pages, requests, reviews. | `public/` |

## Data model

- `sources` where data came from, with its licence and fetch date.
- `places` one row per stay: name, type, town, position, stars, rooms, address, completeness.
- `contacts` phones, emails and websites, one row each, with their source.
- `amenities` and `photos` (each photo with author, licence and page link) belong to a place.
- `towns` the 118 towns with place counts.

## Rules for data

- Allowed: OpenStreetMap, Wikimedia Commons, facts a business publishes on its own site, and what hosts submit.
- Not allowed: photos, text, reviews or prices copied from Booking, Agoda, Google or similar sites.
- Every record shows its source. Attribution is returned with every API answer.

## Limits and safety

- API v1 is read-only. Without a key: 60 requests a minute per address. With a key: 600.
- Keys are stored as hashes in `data/api-keys.json` (not committed). Create them with `node tools/api-key.js`.
- All database queries use bound parameters.

## Next

1. Week 2: collector for the 146 hotel websites.
2. Weeks 3 to 6: host outreach so hosts claim pages and add prices and photos.
3. Later: move bookings, reviews and host data from JSON files into the database; availability calendars.
