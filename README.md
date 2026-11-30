# Strait of Hormuz Maritime Replay

An interactive archive of commercial disruption from January 1 through October 31, 2026. The replay begins on March 6. Press Play, drag the date slider, or select a key date. Choose a port on the map or in the inspector to chart its traffic. The **Compare ports** option indexes each port to its own baseline. Select **90-second archive** to play the full 304 days.

[Open the deployed replay](https://hormuz-maritime-pilot.onrender.com/)

## What the archive shows

- IMF PortWatch observed **68.0 transits per day** on average from January 1 through February 27. The seven-day average was **12.9** on March 6, recovered to **29.0** on June 26, and fell to **4.6** by October 31. [IMF PortWatch Hormuz series](https://portwatch.imf.org/pages/cb5856222a5b4105adc6ee7e880a1730)
- IMO coordinated the departure of **136 vessels** carrying about **2,900 seafarers** from June 23 through June 26. The replay displays the published vessel tally as it accumulates by date. [IMO evacuation record](https://www.imo.org/en/mediacentre/hottopics/pages/faqs-strait-of-hormuz-evacuation-plan.aspx)
- Navigation interference and voluntary reporting complicate interpretation of commercial tracking and incident counts. The October UKMTO report records **144 reported events** across three waterways through October 28. Its scope differs from the IMO verification and highlight series. [UKMTO October 30 report](https://www.ukmto.org/-/media/ukmto/products/20261030-ukmto_vra_overview_u.pdf)

## Sources and methods

| Source | Data in the replay | Interpretation |
| --- | --- | --- |
| [IMF PortWatch](https://portwatch.imf.org/pages/cb5856222a5b4105adc6ee7e880a1730) | Daily commercial and tanker transits. Calls at Fujairah, Jebel Ali, Sohar and Hamad Port. | AIS-based observations. KPIs use seven complete UTC days. The comparison is the arithmetic mean of 58 baseline days through February 27. |
| [International Maritime Organization](https://www.imo.org/en/mediacentre/hottopics/pages/middle-east-highlighted-incidents.aspx) | 126 selected highlights grouped by calendar month and broad waterway. Dated figures and statements about seafarers. | Whole-month totals reflect hindsight. Markers are regional labels. Coastal place names help assign a waterway when one is absent. Ambiguous or out-of-area records stay in the sidebar. |
| [UKMTO](https://www.ukmto.org/-/media/ukmto/products/20261030-ukmto_vra_overview_u.pdf) | October 30 monthly reporting context for three waterways. | The report is cumulative from February 28 through October 28, and only appears from its publication date. |
| [EASA](https://www.easa.europa.eu/en/domains/air-operations/czibs/czib-2026-07r4) | July 14 advisory context for civilian aviation. | Five Gulf countries are shaded as geographical context. Actual advisory limits are described in the archived bulletin. |
| [U.S. Energy Information Administration](https://www.eia.gov/dnav/pet/hist/rbrted.htm) | 211 published daily Brent spot prices in dollars per barrel. | Dates without observations remain gaps. Brent reflects global market conditions. |

The zoomable map uses generalized country boundaries from [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/). The map and chart use local assets with a snapshot recorded in `public/data/snapshot.json`.

## Run the pilot

Open the generated `replay.html` in a browser for the offline edition. Rebuild it with `node scripts/build-portable.mjs`. The regular web edition uses Node 22 or newer and starts with `node server.mjs` at [localhost:4231](http://127.0.0.1:4231).

The pilot retains timeline playback, dated layer selection, Leaflet map controls, the side inspector, and cached archive delivery from the Boise app. The maritime snapshot builder and chart views are specific to this pilot. [Boise Fire Archive at revision `1c0d408`](https://github.com/elijahrha-micro1/boise-fire-archive/tree/1c0d408)

To rebuild the fixed historical snapshot, run `python3 scripts/build-snapshot.py`. To rebuild the map, install Shapely in a Python environment and run `python3 scripts/build-map.py`.

## Hosting and storage

Render serves `public/` as a Static Site from the GitHub `main` branch. The map and snapshot are versioned with the source, and deployment serves the committed files. Visitors load the archive in their browsers. The replay stores no visitor data and runs no background ingestion.

If a future version adds persistent ingestion state or user data, use a dedicated Neon Postgres project on the Free plan in Oregon with an app-scoped Render secret.
