# Michu QA report (26 Dec 2026)

Scope: the whole app as built on `main` (API, host flow, guest flow, admin, mobile, accessibility, security basics).
Method: 130 automated API checks, 67 scripted browser checks (desktop 1440 and phone 390), axe accessibility scans on five pages, and manual review of screenshots. Tested on a copy, so no real data was touched.

Result: the engine is solid (123 of 130 API checks passed before fixes; accessibility scans are clean). The risks are product gaps that would mislead real testers, listed first.

## A. Fix before sharing with testers (needs your decision)

1. **Booking requests to unclaimed hotels go nowhere.** About 2,500 of 2,592 listings come from OpenStreetMap and have no owner on Michu. A guest can still press "Send request", is told "The property will reply soon", and nobody ever sees it. Recommended: show the request form only on owner-managed listings; on all others show "Call this property" plus "Is this yours? Claim it".
2. **86% of listings have no way to contact them** (2,219 of 2,592). Only 302 have a phone number, 146 a website, 9 have photos, and none has a price. For a tester, most results are dead ends. Recommended: a default "Has contact details" filter, ranking listings with contact first, and run the website collector on the popular towns.
3. **Residential places appear as stays.** About 240 listings look like private homes ("My home", "Condominium", "Aunt home"), and 681 are typed "Apartment" with 630 of them having no contact. Recommended: hide listings that have no contact and a generic name until claimed.
4. **A host can change an approved listing with no re-review.** In the test, a host renamed an approved listing to "FREE MONEY CLICK HERE" and added an outside link; it went live instantly. Recommended: edits to name, description, website and photos go back to "pending" (price and phone may stay instant).
5. **Claim squatting.** Anyone can claim any hotel, and a pending claim blocks the real owner. Recommended: admin verifies by calling the listed phone, and a rejected or expired claim frees the listing.
6. **Admin key on Render.** The key is made on first start and stored on a disk that resets, so you cannot read it. Set `MICHU_ADMIN_KEY` in Render, or you cannot approve hosts.
7. **Render free plan forgets data.** Requests, host listings, reviews and uploaded photos are wiped on every restart or redeploy. Testers will lose their work. Needs a persistent disk or a database before real testing.
8. **Double booking.** A host can accept two overlapping requests for the same dates. Decide whether Michu should block this.
9. **The date and guest fields do nothing.** Searching with dates returns the same 81 results as without. Either say so ("dates are sent to the property") or hide them.
10. **Missing pages for real users:** no Privacy, Terms, Contact or Help links. You collect names and phone numbers, so a privacy note is needed.

## B. Fixed in this pass (pushed to main)

- A request body of `null` or `[]` caused a server error (500) on booking and host submit. Now a clear 400.
- Uploads that were too large dropped the connection (the guest saw a network error). Now a clear message. The host body limit also did not match "8 photos of 3 MB"; fixed.
- Footer showed the developer colour switcher to everyone. Hidden (use `?themes` to show it).
- A damaged saved-stays or trips value in the browser blanked the page. Now ignored safely.
- Unknown addresses silently showed the home page. Now "Page not found".
- Search bar allowed past check-in dates. Now starts from today.
- Listing page without photos stretched a cropped drawing across the whole width. Now a normal-sized placeholder.
- Added security headers (clickjacking, referrer), caching for images, and compression for text (home page 175 KB, mostly uncompressed text, now smaller).
- API rate limit is now per visitor (it used the proxy address, so on Render all visitors shared one 60 per minute limit).

## C. Smaller findings (not fixed)

- Phone: the booking form sits below the "More stays" cards, so it is a very long scroll to reach the main action. The header takes about 31% of the screen height. Several tap targets are under 32 px.
- The results "map" is a drawn grid of numbered pins with no streets or labels. Consider a real map (OpenStreetMap tiles).
- Booking status page shows the reference but never says there is also a private code; it lives only in the page address. A guest on another device cannot get back in. Show and explain the code.
- Dates show US format (mm/dd/yyyy).
- Wrong HTTP method returns 404 (should be 405). No robots.txt, sitemap or page descriptions (search engines see one page). Admin key and manage key travel in the web address. No limit on how far ahead or how long a stay can be (year 2099 accepted). Booking is spam-able by changing the phone number; no captcha.
- A review can be written on check-in day, before the stay.
- Reference codes must be typed in capitals.
- Hero photo: keep the written permission from Kuriftu on file.

## D. What passed

Search, filters, sorting, paging and back button; typeahead (English and Amharic); room pages; booking, status, cancel; saved stays; host submit with photo, manage page, admin approve, inbox accept, guest sees phone, review; input validation on all forms; script injection is shown as text, not run; fake images and `javascript:` links are rejected; private files and path tricks are not served; API v1 limits and errors; axe accessibility: 0 violations on home, search, room, host form and trips.

Screenshots from the run: `docs/qa/` is not stored in the repo; they were sent in chat.


## Update 2026-12-26: status after the fix pass
Fixed and tested: 500 on null body, 413 on big uploads, corrupted localStorage, unknown routes, dev theme switcher, past check-in dates, double booking (guest and host side), owner edits after approval (held for admin review, with Approve/Discard buttons), claim squatting, 405 on wrong method, rate limits, guests over the limit, bookings on non-owner listings, hidden private homes, private request code + find-my-request form.
Added: Help/Privacy/Terms, share, directions, offline app, town photos (2 towns so far), owner invite list (tools/owner-invites.js).
Still open: Render free plan loses data on restart; maps (Leaflet); most places have no photo (owners must add theirs); full automated suite not re-run against the new rules.
