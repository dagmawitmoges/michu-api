# Deploying Michu on Render

1. Render > michu-api > Environment: set `MICHU_ADMIN_EMAIL`, `MICHU_ADMIN_PASSWORD` (10+ characters, your own) and `MICHU_CONTACT_EMAIL`. Then sign in at `/#/signin` with the admin email and password; there is no admin key any more.
2. Manual Deploy > Deploy latest commit (after each push if autodeploy is off).
3. Free plan: the site sleeps when idle and **forgets** owner listings, requests, reviews and uploads on restart. Fine for testing the look and flow; for real users use a paid plan with a disk (see `render.yaml`) and set `MICHU_DATA_DIR`.
4. Area photos come from Wikimedia Commons (`data/town-photos.json`). Add a town only after looking at the photo; keep author and licence.

## Password reset emails

"Forgot password?" sends a one-time link that works for 30 minutes. To send real emails, add these on Render:

- `RESEND_API_KEY`: an API key from resend.com (free plan is enough to start)
- `MICHU_MAIL_FROM`: the sender, for example `Michu <hello@your-domain>` (the domain must be verified in Resend)
- `MICHU_PUBLIC_URL`: the site address, for example `https://michu-api.onrender.com` (Render's own address is used if this is missing)

Without them, the email is written to `outbox.json` in the data folder and to the server log, so the link can still be opened from there while testing.
