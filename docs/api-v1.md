# Michu API v1

Read-only JSON. Every answer carries an `attribution` field: keep it when you show the data.

Setup: `node tools/build-db.js` once, then start the server (`node server.js`). Base URL: `http://localhost:5180/api/v1`.

Limits: 60 requests a minute without a key, 600 with one (`X-API-Key: <key>`). Create keys with `node tools/api-key.js create "label"`. Over the limit you get `429` and a `Retry-After` header.

| Endpoint | Returns |
|---|---|
| `GET /api/v1/meta` | counts, place types, sources and their licences |
| `GET /api/v1/towns` | the 118 towns with place counts and map centres |
| `GET /api/v1/places` | a page of places |
| `GET /api/v1/places/{id}` | one place with contacts, amenities and photos |

## `GET /api/v1/places` parameters

| Parameter | Meaning |
|---|---|
| `q` | text in the name (English or Amharic) |
| `town` | exact town name, for example `Bahir Dar` |
| `type` | one or more types, comma separated, for example `Hotel,Guest house` |
| `has` | any of `phone`, `email`, `website`, `photos`, comma separated |
| `min_stars` | minimum star rating |
| `sort` | `completeness` (default) or `name` |
| `page`, `per_page` | paging; `per_page` up to 100 (default 24) |

Example: `/api/v1/places?town=Bahir%20Dar&has=phone&per_page=10`

Errors are `{ "error": "..." }` with status 400, 401, 404 or 429.
