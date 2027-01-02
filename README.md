# Michu

A place-to-stay finder for Ethiopia: hotels, apartments, guest houses, motels and hostels.

## Run

```
node server.js
```

Then open http://localhost:5180

## Tests

```
npm test            # unit + API tests (no install needed, about 10 seconds)
npm install && npx playwright install chromium
npm run test:e2e    # a real browser books a demo stay, on a laptop and a phone screen
```

Each test run starts its own Michu server on a free port with an empty, temporary data folder,
so your real users, requests and photos are never touched. Payments are tested in test mode and
against a fake Chapa server, so no money moves and no Chapa key is needed.

- `test/unit/`: the shared helpers (`lib/context.js`) and the private-home filter.
- `test/api/`: every route: search, accounts, bookings, double booking, payments and refunds,
  owner listings, admin review, API v1 and security (private files, headers, bad input, sign-in).
- `test/e2e/`: the guest journey in Chromium.

GitHub runs all of them on every push (`.github/workflows/test.yml`). A red cross means do not deploy.

## Deploying (CI/CD)

1. Push to `main`. GitHub runs the tests.
2. Render deploys only if they pass (`autoDeployTrigger: checksPass` in `render.yaml`, or in the Render
   dashboard: Settings → Auto-Deploy → *After CI Checks Pass*).
3. **Check live site** (`.github/workflows/live-check.yml`) waits until the live site runs that commit
   (`/api/version`), then checks it read-only: pages, search, API, private files. Run it by hand from the
   Actions tab, or locally with `LIVE_URL=https://michu-api.onrender.com npm run test:live`.

Put `[skip render]` in a commit message to push without deploying.

## Data

The listings are real places from **OpenStreetMap** (© OpenStreetMap contributors, ODbL 1.0).
They were downloaded through the free Overpass API on 2026-12-07.

- 2,592 named places, grouped into 118 towns (Addis Ababa 976, Mekelle 130, Adama 88, Hawassa 87, Bahir Dar 75…)
- About 300 have a phone number, 146 a website and 122 an email; 656 have an Amharic name
- There are no prices or reviews. OpenStreetMap does not hold them.
- **Photos:** 9 well-known places (Sheraton, Hilton, Intercontinental, Taitu, Doho Lodge…) have real photos from Wikimedia Commons, with author and licence shown on the page. The rest show a drawn placeholder.

Because the data is ODbL, the footer must keep the "© OpenStreetMap contributors" credit.
If you share the database itself, it has to stay under ODbL too.

### Refresh the data

1. Download fresh copies into `data/raw/`. These are the Overpass queries used:
   - `osm_ethiopia_stays.json`: `[out:json][timeout:150];area["ISO3166-1"="ET"][admin_level=2]->.et;(nwr["tourism"~"^(hotel|guest_house|apartment|hostel|motel|chalet|resort)$"](area.et););out center tags;`
   - `osm_ethiopia_towns.json`: `[out:json][timeout:80];node["place"~"^(city|town)$"](3.3,32.9,15.0,48.0);out body qt;`
2. Rebuild `data/ethiopia.json` with `node data/import-osm.js`.
3. Fetch photos with `node data/fetch-photos.js`. Wikimedia rate-limits heavy use, so this can take up to an hour. `data/filter-photos.js` rejects matches that only share a town name.
4. Restart the server.

## Guests

- **Request to book** on any room page: dates, guests, name and phone. The guest gets a private request link (`#/request/:id?code=…`); only a hash of the code is stored. Open requests are capped at 10 per phone.
- **My trips** (`#/trips`) lists requests made on this browser. A guest can cancel while a request is pending. The property's contact is shown once the host accepts.
- **Reviews:** after an accepted stay has started, the guest can rate it 1 to 5 stars once. Ratings show on cards and room pages and can sort search results.
- **Saved** (`#/saved`): the heart on a card keeps a shortlist on this browser.

## Owners (hosts)

- **List your property** (`#/host`): owners add a new place, or claim an OpenStreetMap listing, with photos, price in birr, facilities and contacts.
- Owners get a **private manage link** (`#/host/manage?key=…`) to edit later and to accept or decline booking requests. Only a hash of the key is stored.
- Nothing goes live until an admin approves it at `#/admin`. The admin key is in `data/admin-key.txt`, or set `MICHU_ADMIN_KEY`. For a claim, call the phone number already on file to check the owner.
- Owner records are in `data/hosts.json`, photos in `data/uploads/`, requests in `data/requests.json` and reviews in `data/reviews.json`. All are kept out of git.

## How the code is laid out

Each feature is its own files, so a feature can be added or removed without editing shared code.

- `server.js` and `lib/context.js` are the core. Every `lib/features/NN-name.js` is loaded in name order and adds routes and hooks (placeHooks, detailHooks, scoreHooks).
- `public/app.js` is the browser core. It loads every `public/modules/NN-name.js` (and its `.css`) listed by `GET /api/modules`. Modules add pages through `Michu.routes` and fill hook points through `Michu.hooks` (nav, cardPhoto, cardBody, roomSections, roomAside, homeSide, afterRender, requestPage).

| Feature | Server | Browser |
|---|---|---|
| Listings, search, map | `10-listings.js` | core |
| Wikimedia photos | `20-photos.js` | core |
| Booking requests, My trips | `30-requests.js` | `10-requests` |
| Host listings and inbox | `40-host.js` | `20-host` |
| Admin review | `50-admin.js` | `30-admin` |
| Saved stays | none | `40-saved` |
| Reviews | `60-reviews.js` | `50-reviews` |

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/meta` | Property types, facilities and towns |
| `GET /api/suggest?q=` | Town and property-name suggestions |
| `GET /api/home` | Top towns with sample stays, and counts |
| `GET /api/search?where=&types=&amenities=&ids=&contact=1&photos=1&priced=1&sort=&page=` | Search, 24 per page. Sort: name, stars, price, rating |
| `GET /api/listings/:id` | One property (the id is the OSM object, e.g. `w157915625`), plus nearby stays and reviews |
| `GET /api/modules` | Browser feature modules to load |
| `POST /api/requests` | Guest sends a booking request; returns the id and private code |
| `GET /api/requests/:id?code=` · `POST /api/requests/:id/cancel?code=` | Guest views or cancels a request |
| `POST /api/reviews` · `GET /api/reviews/:id` | Guest reviews an accepted stay; check whether it is reviewed |
| `GET /api/host/options` | Types and facilities for the host form |
| `POST /api/host/listings` | Owner submits a new or claimed listing with photos; returns the manage key once |
| `GET/PUT /api/host/manage?key=` | Owner views or edits their listing |
| `GET /api/host/requests?key=` · `POST /api/host/requests/:id?key=` | Owner inbox; accept or decline |
| `GET /api/admin/records?key=` · `POST /api/admin/review?key=` | Admin lists and approves or rejects submissions |

## Publishing one feature at a time

`tools/publish-features.ps1` copies the project into a separate folder, one feature per run, and commits each feature as its own commit with the git name and email you give, then pushes. The order and files are in `tools/features.json`. Dates are the real run dates.

Replace `YOURUSER`, the name and the email with your own. Use your GitHub noreply address as the email.

```powershell
# first feature now (creates the publish folder and its remote)
powershell -ExecutionPolicy Bypass -File .\tools\publish-features.ps1 -RemoteUrl https://YOURUSER@github.com/YOURUSER/michu.git -GitName "Your Name" -GitEmail "ID+YOURUSER@users.noreply.github.com"

# the rest: once a day at 10:00 until done (the task removes itself at the end)
powershell -ExecutionPolicy Bypass -File .\tools\publish-features.ps1 -RemoteUrl https://YOURUSER@github.com/YOURUSER/michu.git -GitName "Your Name" -GitEmail "ID+YOURUSER@users.noreply.github.com" -RegisterTask -At 10:00

# progress, or stop the schedule
powershell -ExecutionPolicy Bypass -File .\tools\publish-features.ps1 -Status
powershell -ExecutionPolicy Bypass -File .\tools\publish-features.ps1 -UnregisterTask
```

Run these from the project folder. Putting the user name in the remote URL makes Git Credential Manager sign in as that account. Add `-NoPush` for a local dry run.

## API

A read-only JSON API sits on top of a SQLite database. Build the database once with `node tools/build-db.js`, then start the server. See `docs/api-v1.md` and `docs/architecture.md`.

## Licence

The code is under the MIT licence (`LICENSE`). The place data comes from OpenStreetMap and stays under ODbL 1.0. Photos keep their own Wikimedia Commons licences, shown beside each photo.

## Gaps

- **Prices and availability** come only from hosts. A partner API such as Booking.com Demand needs an approved affiliate contract.
- **More photos:** Mapillary street-level images, or the Google Places free tier (strict storage rules), or host uploads.
- **Do not** scrape Airbnb or Booking.com. Their terms forbid it.
