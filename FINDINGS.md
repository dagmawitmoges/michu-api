# How a large stay-booking site is built, and what Michu takes from it

Observed passively on 2026-12-07 in a browser, logged out: the public homepage and one search page of a large stay-booking site.
Nothing was scraped, and no bookings or logins were made. Only the architecture and features were studied.
The name, colours, text and images in Michu are all new.

## Observed

| Area | What the page showed |
|---|---|
| Front end | React with server-side rendering. The page carries its first state in JSON `<script>` blocks (`data-deferred-state-0`, `data-injector-instances`, `data-initializer-bootstrap`), so the search results arrive in the HTML and are not fetched by a separate API call. |
| Styling | Linaria, which compiles CSS-in-JS to static CSS (`data-linaria-css`). |
| Feature flags | Experiments are delivered with the page (`data-flagger_cdn_experiments`), plus `/api/v2/client_configs`. |
| API style | GraphQL **persisted queries**: `GET /api/v3/<OperationName>/<sha256>`. Seen: `AutoSuggestionsQuery`, `Header`, `NaviServerAnnouncementsQuery`, `PromotionsByPlacementsQuery`, `GetConsentFlagsQuery`, `PlaceListingPolygonQuery`, `LocationContextPlacesQuery`. Older REST endpoints still exist under `/api/v2/` (`user_markets`, `client_configs`, `marketing_event_tracking`). |
| Images | About 200 requests to a separate image CDN host. |
| Map | Google Maps JS API on the search page, with a polygon query for the searched place. |
| Tracking | Around 10 third-party ad and analytics hosts (Google, Meta, Pinterest, Snap, The Trade Desk). |
| Homepage | A tab bar (All / Homes / Hotels / Experiences / Services), a three-part search (Where / When / Who), and carousels picked for the visitor's location ("Destinations for you", "Popular homes in Mombasa", "Available next month in Nairobi"). |
| Search page | A compact search bar, amenity filter chips (Kitchen, Pool, Wifi, Pets, Instant Book, Self check-in…), a "Filters" dialog, 18 cards per page, a map beside the list, and prices shown as totals ("Prices include all fees", "$875 for 5 nights"). |
| Listing card | A photo carousel, a "Guest favourite" badge, the type and area, the rating and review count, title, bedrooms/beds/baths, dates and the total price. Links to `/rooms/<id>` with the search state in the query string. |

## Inferred (not verified)

- The search state is kept in the URL (`check_in`, `check_out`, `adults`, `place_id`…). That is what makes searches shareable and lets the server render them.
- Persisted queries keep the GraphQL documents off the wire and make GET responses cacheable at the CDN.

## Design choices for Michu (my own)

- A small Node server with no dependencies, a REST JSON API and in-memory seed data. It is easy to run and swap for a database later.
- The search state lives in the URL hash (`#/s?where=…&in=…&out=…&guests=…&amenities=…`), following the shareable-URL pattern.
- Totals include the fees (nightly × nights + cleaning + a 12% service fee), shown on both the cards and the listing page.
- A simple pin map drawn from coordinates. No Google Maps key is needed; it can be replaced with Leaflet or Mapbox later.
- Listings come from OpenStreetMap, with photo placeholders drawn as SVG.

## Next steps if this becomes real

1. Postgres with PostGIS for listings, availability and bookings.
2. Accounts and authentication, plus host-side listing management.
3. Real photos through an image CDN, and a real map tile provider.
4. Payments through a provider's hosted checkout (never collect card data yourself).
5. Server-side rendering (Next.js or Remix) if search-engine indexing matters.
