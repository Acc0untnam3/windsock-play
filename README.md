# Airsock

A free flight tracker and logbook. On an iPhone, open the site in Safari, tap Share, then Add to Home Screen, and open it from there.

Your flights live on your device. Flight details, alerts, shared flights and backup go through the owner's own small server, and [server/README.md](server/README.md) lists exactly what it stores. Nothing private is in this repository.

## Map and weather

Satellite imagery is Sentinel-2 cloudless 2020 by EOX (CC BY-NC-SA 4.0, so personal use only: a commercial release needs a licence or another map), over NASA Blue Marble. Rain radar comes from [LibreWXR](https://librewxr.net) (CC BY 4.0, Italian radar CC BY-SA 4.0), forecasts from MET Norway (CC BY 4.0) and winds at height from NOAA's GFS. The radar, forecasts and winds are free and allow commercial use. LibreWXR's public server makes no promise to stay up, so the rain layer simply disappears if it doesn't answer.

## Explore

Ideas for where to go, from a list of about 400 places in `explore.json`. Matching happens on the phone. The descriptions, costs and sea temperatures are Airsock's own guide. Monthly temperature and rain are 1991 to 2020 averages from the World Meteorological Organization's climate normals (via NOAA NCEI), with gaps filled from the [Climate Travel Dataset](https://github.com/Wefixit-Belgium/climate-travel-dataset) by waarishetwarm.be (Open-Meteo ERA5, CC BY 4.0, daytime highs raised by 1.3 degrees to match nearby stations) or typical figures entered by hand. Photos come from Wikipedia when a place is opened. Prices open in Skyscanner, which only learns the route, dates and number of people when the link is tapped.

## iPhone app

`ios/` holds the app: Apple Maps at the back, this page in front of it, a widget for the current or next flight, the flight on the Lock Screen and in the Dynamic Island (`Shared/Trip.swift`, `App/Live.swift`), and Airsock in the share sheet (`Share`, `Reader`), which reads bookings on the phone. `ios/web.sh` copies the page in, [XcodeGen](https://github.com/yonaskolb/XcodeGen) makes the Xcode project from `ios/project.yml`, and `.github/workflows/iphone.yml` builds it on GitHub's Macs and keeps pictures of it for a week. Pushing the `testflight` branch sends a build to TestFlight once `APPLE_TEAM_ID`, `ASC_ISSUER_ID`, `ASC_KEY_ID` and `ASC_KEY_P8` are saved as repository secrets.
