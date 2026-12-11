# QM install counter

A tiny Cloudflare Worker that counts how many cars run the Queensland Motorsport app. The app (qm_checkin.js) sends,
once a car a day, only: its version, iDrive 7 or 8, and whether it is that install's first report ever / this month.
No id, no location, nothing from the car. The worker keeps only totals; it never stores a report or an IP address.
Owners can switch it off in QM's Settings ("Share an anonymous install count").

## Put it online (free Cloudflare account, about 10 minutes, on a computer)

1. Make a free account at https://dash.cloudflare.com and install Node.js.
2. In this folder: `npx wrangler login`
3. `npx wrangler kv namespace create STATS` and paste the id it prints into `wrangler.toml`.
4. Optional, to keep the page private: `npx wrangler secret put VIEW_KEY` (any password).
5. `npx wrangler deploy` - it prints the address, like `https://qm-stats.<you>.workers.dev`.
6. Send that address to whoever builds QM: it goes into `STATS_URL` in `apps/qm_motorsport/qm_checkin.js`
   (with `/report` at the end). Cars start counting with the next QM update.

The totals: open the address (add `?key=<VIEW_KEY>` if you set one). `/stats.json` gives the same as JSON.
