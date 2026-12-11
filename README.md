# DilSeCanvas

A gift editor and player on a Cloudflare Worker with static assets and a D1 database. The backend stores gift snapshots and uploaded photos in D1, so photo sharing does not require R2 or a custom domain.

Pressing **Share gift** snapshots the finished gift. Photos are resized and re-encoded as JPEG in the browser, with a hard limit of 50,000 bytes per photo. The Worker validates the limit before storing each JPEG as a D1 BLOB. Anyone with the link can open the gift for 10 days. Sharing edits creates a new link.

## Run locally

Use Node.js 22 or newer.

```sh
node tests/gifts.mjs
npx wrangler d1 migrations apply dilsecanvas-prod --local
npx wrangler dev
```

## Deploy to Cloudflare Free

Use a Cloudflare account with a Workers subdomain configured. This setup uses Workers Free and D1 Free. No R2 subscription or custom domain is required. Free limits apply. If a free usage limit is reached, Cloudflare can reject further requests until it resets.

```sh
npx wrangler login
npx wrangler d1 migrations apply dilsecanvas-prod --remote
npx wrangler deploy
```

Open the URL Wrangler prints. Create a Photo Puzzle gift, add a photo, and share it. Open the link in a private browser window or on another device, then verify the gift and photo load. Share an edited version to confirm the original URL keeps its original snapshot.

Gifts and their photos expire after 10 days. The hourly cleanup task removes expired rows. The Worker also rejects access as soon as a link expires.
