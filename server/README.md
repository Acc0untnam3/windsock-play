# Windsock tracking server

A small Cloudflare Worker that passes on a plane's public live position, because the free tracking services don't answer web apps directly.

- `GET /v2/reg/{registration}` returns the plane's position, or an empty list if no receiver can see it.
- `GET /` checks that the tracking services answer.
- It stores nothing, keeps no request logs. Only the Windsock site can read it from a browser.

Cloudflare deploys it from `wrangler.jsonc` in the top folder each time `main` changes.

Positions come from [FlyItalyADSB](https://flyitalyadsb.com) (CC BY-SA 4.0), with [adsb.lol](https://adsb.lol) (ODbL) as a backup. The free FlyItalyADSB key is kept in Cloudflare as the secret `TRACKING_KEY` and never goes in this repository.
