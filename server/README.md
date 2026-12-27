# Windsock server

A small Cloudflare Worker. Cloudflare deploys it from `wrangler.jsonc` in the top folder each time `main` changes. It keeps no request logs, and web pages other than Windsock can't read it.

**Live positions.** `GET /v2/reg/{registration}` passes on a plane's public position, because the free tracking services don't answer web apps directly. Data: [FlyItalyADSB](https://flyitalyadsb.com) (CC BY-SA 4.0), with [adsb.lol](https://adsb.lol) (ODbL) as a backup. Secret: `TRACKING_KEY`.

**Flight details.** `GET /fd/...` asks AeroDataBox using the owner's key, so the key isn't needed on the phone. Secret: `FLIGHT_KEY`.

- Up to three devices can connect in the first 48 hours after the key is added. After that, a connected device has to allow each new one.
- It stops at 390 units a month, just under the free allowance.
- Answers are kept for a short while, longer when the flight is far off, so two phones or a repeat look don't use units twice.
- To disconnect every device, change `FLIGHT_KEY`, or add or change a variable called `DEVICES_RESET`.

**Alerts.** Sends notifications while the app is closed. It checks positions for free, and spends units mostly in the last hours before departure and just after landing: at most 12 checks a flight, fewer when the month is running low, with some always held back for landing.

**Shared flights.** `GET /s/{code}` answers anyone who has the link, with that one flight's number, places, times, gates, belt and position. It stops three hours after landing, or when sharing is turned off.

**Backup and sync.** Keeps one copy of the flights, encrypted on the phone with a recovery code that the server never sees. A device that proves it has the code is connected again.

## What it stores

- A fingerprint of each device, and the month's unit count.
- With alerts on: each upcoming flight's number, date, airports, aircraft registration, connections and leave-for-the-airport minutes, plus the address Apple or Google gives for sending notifications. Never booking references, seats or notes.
- For a shared flight: the same flight details, until the link ends.
- The encrypted backup.
- Answers from the flight data service, for up to 3 days (60 for aircraft details and usual delays).

`GET /` shows whether both are working.
