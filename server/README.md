# Airsock server

A small Cloudflare Worker. Cloudflare deploys it from `wrangler.jsonc` in the top folder each time `main` changes. A failed Cloudflare build on the `testflight` branch is harmless: that branch is only for the iPhone app. It keeps no request logs, and web pages other than Airsock can't read it.

**Live positions.** `GET /v2/reg/{registration}` passes on a plane's public position, because the free tracking services don't answer web apps directly. Data: [FlyItalyADSB](https://flyitalyadsb.com) (CC BY-SA 4.0), with [adsb.lol](https://adsb.lol) (ODbL) as a backup. Secret: `TRACKING_KEY`.

**Weather.** `GET /wx/{lat},{lon}` passes on a forecast from [MET Norway](https://api.met.no) (CC BY 4.0), reused until it expires. `GET /winds/{time}` passes on winds at about 34,000 ft from NOAA's GFS (public domain, read from its open data on AWS). Neither needs a key. Both only answer Airsock, which asks for seven points along a route.

**Flight details.** `GET /fd/...` asks AeroDataBox using the owner's key, so the key isn't needed on the phone. Secret: `FLIGHT_KEY`.

- The owner's devices were connected first. Anyone else who opens Airsock is connected as a guest automatically, with nothing to enter.
- Guests share at most 150 units a month, and each can use up to 100, so the owner always has the rest. There can be 40 guest devices at once. The owner can pause guests in Settings.
- To add another of the owner's devices, enter the recovery code from Backup and sync on it.
- To make someone else the owner, such as yourself on a new phone, add a variable called `OWNER_ID` holding the account ID from their Settings, under Flight data. The two change places, and nobody loses anything.
- It stops at 390 units a month, just under the free allowance.
- An airport's departure or arrival board, used to find another flight, costs 2 units for 12 hours. It is only fetched when someone taps for it, and is shared for 20 minutes.
- The list of places an airport flies to, used by Explore, costs 6 units and is kept for 6 days for everyone.
- Answers are kept for a short while, longer when the flight is far off, so two phones or a repeat look don't use units twice.
- To disconnect every device, add or change a variable called `DEVICES_RESET`. The next device to connect becomes the owner's, so open Airsock on it straight away.

**Alerts.** Sends notifications while the app is closed. It checks positions for free, and spends units at set moments from 12 hours before departure, and just after landing: at most 16 checks a flight, usually about 10, fewer when the month is running low, with some always held back for take-off and landing. Once the plane is known, each check lists everything it flies that day, so a late incoming flight shows up early.

They go to the web version by standard web push, and to the iPhone app through Apple. The app's need a key from Apple's developer site. Secrets: `APNS_KEY` (all the text in the .p8 file), `APNS_KEY_ID` and `APNS_TEAM_ID`.

**One answer for everything.** Once a flight's plane is known, asking about that plane (2 units) returns its whole day, including your flight. The server uses that one answer for the alerts, for the app's own check and for where the plane is coming from, so none of them pays twice.

**Gates.** From about two hours before departure, if there is no gate yet and the month has plenty of units left, it looks every 12 minutes until there is one: at most nine extra checks a flight. It learns from each flight how far ahead that airport names its gates, and stops looking where it never does.

**Lock Screen.** `POST /live` takes the addresses Apple gives the app: one to start a Live Activity, and one for each that is showing. `src/live.js` decides when it starts (about three hours before departure), what it says and when it ends. It uses what is already known, so it costs no units. The one line that matters comes from `now.js`, which the page uses too. iOS ends a Live Activity after eight hours, so a longer flight gets a new one before landing.

**Shared flights.** `GET /s/{code}` answers anyone who has the link, with that one flight's number, places, times, gates, belt and position. It stops three hours after landing, or when sharing is turned off. Someone who follows the link in their own Airsock can get alerts about it. They hear about delays, gates, take-off, landing and bags, never connections or when the traveller leaves home, and it uses no extra units.

**Airports' own times and gates.** Where airports publish them officially, they are used first, and cost no units: gates, new times, cancellations, landing and belts. Paid checks then only find out which plane it is and where it has been, and take over again by themselves if a feed stops. See `src/airports.js`.

- Norway, 42 airports including Oslo and Bergen: [Avinor](https://www.avinor.no). Open to everyone, no key. Asked at most once every 3 minutes per airport. It must be credited as "Flight data from Avinor", with a link, beside the data.
- Tel Aviv: the Israel Airports Authority's open data on data.gov.il. No key, commercial use allowed with a credit. Times, terminals and cancellations, but no gates or belts, so paid checks still look for those.
- Sweden, 10 airports including Stockholm Arlanda: Swedavia. Secret: `SWEDAVIA_KEY`, from a free FlightInfo subscription at apideveloper.swedavia.se (10,000 requests a month; it stops at 9,500). Read its terms before a public release. Not yet tried with a real key.
- Finland, 19 airports including Helsinki: Finavia. Secret: `FINAVIA_KEY`, from a free Public Flights subscription at apiportal.finavia.fi. Read its terms before a public release. Not yet tried with a real key.
- Left out on purpose: Amsterdam, which needs its approval for commercial use, and Hong Kong, whose open data only covers the day before.

- Also left out: Phoenix, which only publishes past months.

**US airport delays.** The FAA's public status feed says which US airports have ground stops, delays or closures. No key. It is read from 6 hours before a flight to or from the US, shown on the card, and told once if it is serious. It is about an airport, not a flight. Most of its "closures" only shut out private or military planes, and those are ignored. See `src/us.js`.

**Arrival estimate.** Once a plane is in the air, its position says when it will land. The sum (`toGo`) was fitted to half of 5,100 real flights in adsb.lol's open archive (3 November 2026, ODbL) and checked on the other half.

**Backup and sync.** Keeps one copy of each person's flights, encrypted on the phone with a recovery code that the server never sees. A device that proves it has the code is connected as that person. A guest's unused backup is deleted after about six months.

## What it stores

- A fingerprint of each device and when it last connected, whether it is the owner's or a guest's, and the month's unit count.
- With alerts on: each upcoming flight's number, date, airports, aircraft registration, connections and leave-for-the-airport minutes, plus the address Apple or Google gives for sending notifications. Never booking references, seats or notes.
- For a shared flight: the same flight details and which devices follow it, until the link ends.
- Each person's encrypted backup.
- Answers from the flight data service, for up to 3 days, or 6 for aircraft details, usual delays and routes. The data service allows 7 at most, so old ones are cleared twice a day.

`GET /` shows whether both are working.
