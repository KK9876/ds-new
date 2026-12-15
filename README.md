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

## Profile sign-in

The **Profile** page offers **Sign up** and **Continue with Google**. Signup saves first name, last name, email, and an optional phone number in D1 and starts a browser session immediately. Signup treats email as contact information. Entering an address again creates a separate profile. Google uses the verified Gmail address and name from the account and can restore access to that Google profile after logout or on another device. Anonymous gift sharing remains available. A gift link generated while signed in is saved to that account’s history. History retains the title and original link after the gift and its photos expire, and labels the link as expired.

- **Google:** Create a Google OAuth web client. Register `https://dilsecanvas-prod.dilsecanvas.workers.dev/api/auth/google/callback` as an authorized redirect URI. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with `npx wrangler secret put NAME`.
- **Local testing with Google:** Set the same variables in a local, untracked `.dev.vars` file and register your exact local callback URL in the OAuth client. The Google responses are simulated in `node --test tests/gifts.mjs`.

Apply the D1 migrations before deploying this version. Google sign-in becomes available when its credentials are configured. Sessions expire after 30 days.

## Admin dashboard

The private admin dashboard is available at `/admin`. It shows project totals and lets the configured administrator page through gifts and profiles, edit gift content and profile details, and permanently delete gifts or profiles after confirmation. Gift deletion also removes uploaded photo rows; profile deletion removes login sessions and saved-gift history while shared gifts remain anonymous until expiry. Access requires a Google sign-in that matches the `ADMIN_EMAIL` Worker secret (`postnpaid01@gmail.com` for NicheSouls); configure it with `npx wrangler secret put ADMIN_EMAIL`. Direct signup addresses cannot grant admin access. No custom domain or paid Cloudflare service is required.

## Online games

Select **With a friend** on Memory Match, Tic-Tac-Toe, Snakes & Ladders, or Four in a Row and copy the room link. A friend opens it and selects **Join game**. The room holds two players, updates both boards as they take turns, and expires after 24 hours. Players can reload the same tab to reconnect. Apply the D1 migrations before deploying a build with online games.
