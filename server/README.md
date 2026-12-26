# Windsock tracking server

A small Cloudflare Worker that passes on a plane's public live position, because the free tracking services don't answer web apps directly.

- `GET /v2/reg/{registration}` returns the plane's position, or an empty list if no receiver can see it.
- `GET /` checks that the tracking services answer.
- It stores nothing, keeps no request logs and needs no key. Only the Windsock site can read it from a browser.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Acc0untnam3/windsock-play/tree/main/server)

Positions come from [adsb.lol](https://adsb.lol) and [adsb.fi](https://adsb.fi). adsb.fi data is for personal, non-commercial use.
