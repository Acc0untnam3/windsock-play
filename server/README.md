# Windsock server

A small Cloudflare Worker with two jobs. Cloudflare deploys it from `wrangler.jsonc` in the top folder each time `main` changes. It keeps no request logs, and web pages other than Windsock can't read it.

**Live positions.** `GET /v2/reg/{registration}` passes on a plane's public position, because the free tracking services don't answer web apps directly. Data: [FlyItalyADSB](https://flyitalyadsb.com) (CC BY-SA 4.0), with [adsb.lol](https://adsb.lol) (ODbL) as a backup. Secret: `TRACKING_KEY`.

**Flight details.** `GET /fd/...` asks AeroDataBox using the owner's key, so the key isn't needed on the phone. Secret: `FLIGHT_KEY`.

- Up to three devices can connect in the first 48 hours after the key is added. After that, a connected device has to allow each new one.
- It stops at 390 units a month, just under the free allowance.
- It stores a fingerprint of each device and the month's count, nothing about flights.
- To disconnect every device, change `FLIGHT_KEY`, or add or change a variable called `DEVICES_RESET`.

`GET /` shows whether both are working.
