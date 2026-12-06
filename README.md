# Millennium Site Viewer

A jobsite viewer for Millennium Reinforcing's Bid Pipeline Map, with seven tabs:

- **3D city**: Google Photorealistic 3D Tiles (Map Tiles API) with the crane reach, the 20 ft power-line clearance, mapped poles and lines, and a measuring tool. Google is only loaded (and billed) when this tab is opened.
- **Satellite**: Azure Maps live satellite imagery with the same reach rings and power features, plus the pole and line cross-check below.
- **Truck route**: Azure Maps truck routing from the San Clemente office or any address, using the truck's weight, length, height, width and hazmat class, with live-traffic drive time and turn-by-turn directions.
- **Traffic**: Azure Maps live traffic flow and incidents around the site.
- **Flyover**: Google 3D Maps fly-in and orbit of the site.
- **Street**: Google Street View at the site, opened facing the site pin, with the photo date and how far the camera is from the pin. Mapillary photos as a second source (needs the `MAPILLARY_TOKEN` secret), plus links to KartaView and Panoramax. Google bills one Dynamic Street View load each time the tab is first opened (5,000 a month are free).
- **Weather**: Azure Maps current conditions, 24-hour forecast with gusts, and severe-weather alerts.
- **Terrain**: ground slope colors or hillshade, contours and a two-click ground profile, plus site conditions at the pin (see below).

Extra live feeds (`extras.js`), all free and without keys:

- **Weather tab**: live rain radar (NWS NEXRAD mosaic served by the Iowa Environmental Mesonet), the National Weather Service 7-day forecast as daily peak gust, wind, rain chance and rain amount (api.weather.gov), and wildfires within 60 miles: active perimeters from the National Interagency Fire Center (WFIGS) and NASA VIIRS heat detections from the last 7 days.
- **Traffic tab**: Caltrans highway cameras within 5 miles (Caltrans GIS CCTV layer), as dots on the map and still pictures in the panel.
- **Satellite tab**: Sentinel-2 before and after. Scenes are found through Element 84's Earth Search catalog and the pixels are read in the browser from the public cloud-optimized GeoTIFFs with geotiff.js (only the block around the site is downloaded). 10 m per pixel, a new pass about every 5 days.

Terrain and site conditions (`terrain.js`), all free and without keys, a screen for the bid review:

- **Ground model**: AWS Terrain Tiles (terrarium PNGs, USGS 3DEP data as compiled around 2017, about 13 ft pixels) load first; the live USGS 3DEP elevation service (`3DEPElevation/ImageServer/exportImage`, 8 ft pixels) replaces them when it answers. The live service is slow (15-20 s) and sometimes times out, so the page waits up to 45 s, retries once and offers a retry link. Do not add `noDataInterpretation` to that request: the service refuses it.
- **Slope, hillshade, contours and profile** are computed in the browser from that grid: slope by Horn's method in five bands (0-5, 5-10, 10-15, 15-25, over 25%), contours by marching squares at 1/2/5/10/20 ft depending on relief, and a profile between two tapped points with the average grade and the steepest 20 ft stretch. The panel gives the grade change and slope share inside the crane-reach ring.
- **LiDAR age**: the USGS 3DEP index (layer 8, Lidar Point Cloud) lists the flights that cover the pin; the newest flight date is shown, because grading since then is not in the ground model.
- **Site conditions at the pin**: FEMA National Flood Hazard Layer (zone and FIRM panel date), California Geological Survey liquefaction, landslide and Alquist-Priolo fault zones (and areas the state has not evaluated), and the NRCS soil survey through Soil Data Access (map unit, shrink-swell from linear extensibility, water table and bedrock depth). The panel turns what it finds into questions for the bid review (retaining walls, deep foundations, expansive-soil slabs, dewatering).

Underground utilities (`utilities.js`), on the Terrain tab, no civil set needed:

- Street photos: Mapillary detections within about 1,000 ft of fire hydrants, manholes, catch basins, water valves and junction / pull boxes (needs `MAPILLARY_TOKEN`).
- LA County: one `identify` call to Public Works `sdn_style1` for storm drains, laterals, catch basins, maintenance holes, County CSMD sewers and Sanitation District trunk sewers, with size, material, owner and as-built drawing number.
- Orange County: OC Public Works storm drains and channels plus Irvine, City of Orange and Newport Beach storm drains, from the Irvine Ranch Water District's public Storm Drain Mapplet feature service (about 2020).
- San Diego County: SANDAG/SanGIS hosted layers for the City of San Diego (storm drains and structures, sewer mains and manholes with rim/invert/depth, water mains, hydrants) and County of San Diego wastewater mains and manholes.
- The panel lists the nearest of each, flags storm drains 48 in. and larger within 300 ft and anything inside the crane reach + 20 ft ring, and says plainly that water, gas, power and telecom pipe maps are not public (811 / the utilities' own maps).

Civil model (`civil.js`), on the Terrain tab:

- A civil model is a small JSON file (`"v":1`) Claude writes after reading a bid's civil set and saves in the bid folder (`Z:\ESTIMATING\<state>\<bid>\Civil Model\`). It holds georeferenced `parcels`, spot `grades` (z in ft NAVD 88, kind FS/TC/TG/FG/TW/BW/FF), `pads`, `walls` (top/bottom), `stairs`, storm drain `structures` (grate, invert) and `utilities` (kind SD/TD/SS/W/FW/G/E/T/OH, proposed or existing, size, inverts), site `logistics` (gates, guard shacks, alleys, building heights, EV spaces), `findings` and its `sources` and georeference notes. Coordinates are [lon, lat].
- It reaches the page only from the person's computer (Open civil model) or inside the link's `#` part as `cv` (deflate-raw, base64url). No bid data is stored in this repo or on the site.
- The page compares every plan grade with the ground model (plan minus ground: green within half a foot, amber fill, blue cut), gives wall lengths and heights and structure depths (from the grate, else the nearest plan grade within 20 ft), and lists the logistics points.

Pole and line cross-check (`poles.js`), for the crane safety review on the Satellite and Truck route tabs:

- The Bid Pipeline Map sends the poles and lines it knows (OpenStreetMap, the OCFA pole list, SCE circuits, its own copy of Mapillary poles). The viewer folds together the same pole reported by two sources (within 8 m) and asks Mapillary live for the utility poles its computer vision has spotted in street photos within about 1,000 ft (`map_features`, needs `MAPILLARY_TOKEN`). A spotted pole either confirms a mapped one or is added as a pole no map has.
- Every pole is drawn with a ring showing where it may really stand: ±10 ft and solid when two independent sources agree, dashed for one source (±15 ft for a mapped pole, ±20 ft for one known from street photos alone, since repeat sightings of the same pole are commonly 10 to 25 ft apart). These are working allowances, not surveyed tolerances.
- The power check counts poles and mapped overhead lines inside the reach + 20 ft clearance (Conflict), and separately what needs a look (Check): poles just outside whose ring crosses the clearance, circuits whose overhead/underground status is unknown, and likely spans.
- Likely spans are inferred, not mapped: a pole no mapped line comes within 6 m of is joined to its nearest pole 10 to 75 m away, and to a second one on its other side. An unconfirmed circuit with two or more poles standing along it is marked likely overhead.
- Tapping a pole gives its sources, when street photos last saw it, and two ways to look at the real thing: Street View standing beside the pole and facing it (the same panorama is moved, so no extra billed load), or the Mapillary photos it was spotted in with the pole's outline drawn on the photo (decoded from Mapillary's detection geometry).
- Service drops to buildings are in no source. A pole can be missing from every source. The review supports the site walk; it does not replace it.

Each feed fails on its own: if one is down, its section says so and the rest of the tab keeps working.

- The page holds no job data. The Bid Pipeline Map passes the site's name, location, reach and nearby power features in the link's `#` part, which browsers never send to the server.
- Hosted on **Azure Static Web Apps** (Free plan) at https://proud-bush-0583bbc1e.5.azurestaticapps.net with **no sign-in**. The page holds no bid data and shows nothing unless it is opened from a Bid Pipeline Map link, which is only reachable by signed-in Millennium staff. Cost is limited by the Google daily quota cap and the Azure Maps CORS setting (only this site can call it from a browser).
- The Bid Pipeline Map links straight to `index.html#...`; `open.html` just forwards for older links.
- `config.js` is written at deploy time from the `GOOGLE_MAPS_KEY` and `AZURE_MAPS_KEY` GitHub secrets, so the key never sits in the repo. Restrict the key in Google Cloud to the **Map Tiles API** and to the site's address (`https://proud-bush-0583bbc1e.5.azurestaticapps.net/*`).
- Deploys run from `.github/workflows/deploy.yml` with the `AZURE_STATIC_WEB_APPS_API_TOKEN` secret.
- Google's logo and data credits must stay on screen (Cesium shows them in the bottom-right corner). Google's terms don't allow saving or re-hosting the 3D tiles.
- Built on [CesiumJS](https://cesium.com/platform/cesiumjs/) 1.121 and the Azure Maps Web SDK v3. Also set the Maps account's CORS allowed origins to the site address.

## Poles and wires measured from LiDAR (lidar.js)

The search area is the county parcel at (or nearest) the pin, plus 500 ft beyond its outermost points (LA County parcel
service; elsewhere 650 ft around the pin). Inside it the viewer downloads the USGS 3DEP point cloud (public Entwine tiles on
AWS, no key; 15 to 50 MB, decoded in the browser with laz-perf, Apache-2.0, in `/vendor`) and measures, poles first:

- **Poles**: a thin vertical string of returns with clear air round the shaft and nothing roof-like at its top, not standing
  in a building face. Each gets its position (about 2 ft), height, and the heights where crossarms or hardware sit.
- **Utility pole or not**: LiDAR alone says "utility pole" only for a straight two-sided crossarm or wire measured coming to
  the pole. A shaft crowded by trees is accepted when it stands on the line through two such poles at about their height
  (poles stand in rows). Palms, street lights and signals fail these tests.
- **Spans**: neighbouring utility poles in a row are joined, one span per crossarm height they share. The wires themselves are
  often too thin for the survey, so spans are drawn pole to pole (dashed) at the measured attachment heights. Wire runs the
  survey did catch are drawn solid at their surveyed height.
- **Reports from photos and maps** (Mapillary, OpenStreetMap, utility lists): a report that matches a measured pole takes its
  position and height. A report LiDAR does not show as a utility pole is kept, drawn small and grey, and listed as something
  to check; it is never silently dropped, and a site reads Clear only when street photos cover it and agree.
- **Street tab**: every measured pole gets a marker at its surveyed position in Street View, labelled with its height, so the
  model can be checked against the photo.

Limits: anything built or removed since the survey date is not reflected; a pole fully inside dense canopy can be missed;
surveys under about 8 points per square metre (San Diego 2015, the 2018 wildfire surveys) are ignored.

Checks added after the three-site review (W 3rd St, Hyperion Ave, N Lake Ave):

- **Hidden lower shaft.** On a busy street the bottom of a pole is often hidden by awnings, trucks and signs. A second pass looks for
  the upper shaft alone (returns at 4+ different metres between 7 and 21 m, everything near it inside crossarm reach, no slab on top).
  These count only when they stand in a row of measured poles.
- **Rows.** Row fill needs all three poles within 8 ft of each other in height, and repeats until no more poles join. A span drawn on
  row evidence needs four poles on one line, or three with crossarms pointing along it; three poles line up by chance too often.
- **Building edges.** Floor edges and ledges (above all on a building under construction during the flight) read as straight lines in
  the air. They stack: six or more levels on one plan line, four or more a storey apart, or a short line above 65 ft. The whole stack
  is dropped, with any "pole" standing on it.
- **Clear needs photos of this frontage.** The panel reads Clear only when at least 8 street photos lie within 280 ft of the pin.
  Pole reports from blocks away say nothing about this frontage, and trees can hide a whole pole from the survey. Otherwise: Not verified.
