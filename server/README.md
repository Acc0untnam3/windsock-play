# Windsock tracking server

A small Cloudflare Worker that passes on a plane's public live position, because the free tracking services don't answer web apps directly.

- `GET /v2/reg/{registration}?hex={transponder code}` returns the plane's position, or an empty list if no receiver can see it.
- `GET /` checks that the tracking services answer.
- It stores nothing, keeps no request logs and works without a key. Only the Windsock site can read it from a browser.

Cloudflare deploys it from `wrangler.jsonc` in the top folder each time `main` changes.

Positions come from [adsb.lol](https://adsb.lol) (ODbL) and the [OpenSky Network](https://opensky-network.org) (research and non-commercial use). To use an OpenSky account's own allowance, add its API client as the secrets `OPENSKY_ID` and `OPENSKY_SECRET` in Cloudflare.
