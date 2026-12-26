# Deploying Michu on Render

1. Render > michu-api > Environment: set `MICHU_ADMIN_KEY` (generated) and `MICHU_CONTACT_EMAIL`.
2. Manual Deploy > Deploy latest commit (after each push if autodeploy is off).
3. Free plan: the site sleeps when idle and **forgets** owner listings, requests, reviews and uploads on restart. Fine for testing the look and flow; for real users use a paid plan with a disk (see `render.yaml`) and set `MICHU_DATA_DIR`.
4. Area photos come from Wikimedia Commons (`data/town-photos.json`). Add a town only after looking at the photo; keep author and licence.
