"""Build the January–October 2026 historical, aggregate-only Hormuz snapshot."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import subprocess
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
SERVICE = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services"
PORTWATCH = "https://portwatch.imf.org"
IMO = "https://www.imo.org/en/mediacentre"
EASA = "https://www.easa.europa.eu/en"
BRENT = "https://www.eia.gov/dnav/pet/hist/rbrted.htm"
UKMTO = "https://www.ukmto.org/-/media/ukmto/products/20261030-ukmto_vra_overview_u.pdf"
START, END = "2026-01-01", "2026-10-31"
PORT_IDS = ("port362", "port744", "port988", "port2026")
PORT_ORDER = {value: index for index, value in enumerate(PORT_IDS)}
MONTHS = {name: index for index, name in enumerate(
    ("January", "February", "March", "April", "May", "June", "July", "August",
     "September", "October", "November", "December"), 1)}
CATEGORIES = {"Gulf": "Persian Gulf", "Strait": "Strait of Hormuz",
              "Oman": "Gulf of Oman", "Other": "Waterway unspecified or outside the map"}
COASTAL_REFERENCES = {
    "Strait": re.compile(r"\b(khasab|kumzar|musandam|ash shishah|al.fayarin|limah|lima)\b"),
    "Oman": re.compile(r"\b(fujairah|dibba|khor fakkan|sohar|shinas|muscat|chabahar)\b"),
    "Gulf": re.compile(r"\b(iraq|qatar|kuwait|bahrain|juba(?:i|y)l|kish island|lavan island|port rashid|dubai|jebel ali|ras laffan|ras al.khaimah)\b"),
}

SOURCES = {
    "portwatch": dict(name="IMF PortWatch", type="Traffic observations",
        url=PORTWATCH + "/pages/cb5856222a5b4105adc6ee7e880a1730",
        limit="AIS-derived observations can miss vessels. Chokepoint transit calls and port calls use different denominators.",
        method=PORTWATCH + "/pages/data-and-methodology",
        reuse="International Monetary Fund data, attributed under IMF data terms.",
        terms="https://www.imf.org/en/About/copyright-and-terms"),
    "imo": dict(name="International Maritime Organization", type="Verified reports",
        url=IMO + "/hottopics/pages/middle-east-highlighted-incidents.aspx",
        limit="Highlighted incidents are a selected list. Counts in the map refer to that list, and the source can revise it.",
        reuse="Dates, numerical facts, and short original summaries. Full reports remain at the source."),
    "ukmto": dict(name="UK Maritime Trade Operations", type="Reporting context",
        url=UKMTO,
        limit="Voluntary reports and potential missing observations. Its October report covers three waters through October 28.",
        reuse="Attributed figures and original summaries from an official public release."),
    "easa": dict(name="European Union Aviation Safety Agency", type="Civil aviation",
        url=EASA + "/domains/air-operations/czibs",
        limit="A dated advisory may cover a flight information region. Country fills are contextual.",
        reuse="Bulletin identifiers, dates, and original summaries. Consult the linked official bulletin for its complete content."),
    "eia": dict(name="U.S. Energy Information Administration", type="Energy benchmark",
        url=BRENT,
        limit="USD per barrel, on published observation days. Brent reflects global market conditions.",
        reuse="U.S. government data in the public domain.",
        terms="https://www.eia.gov/about/copyrights_reuse.php"),
}
EVAC = IMO + "/hottopics/pages/faqs-strait-of-hormuz-evacuation-plan.aspx"
EVENTS = [
    ("2026-02-28","Conflict begins","conflict","regional",
     "The United States and Israel began strikes on Iran. This date separates the baseline from the disruption period.",
     "easa",EASA + "/print/pdf/node/143294/275444"),
    ("2026-04-24","IMO reports 29 verified attacks","incident","regional",
     "The IMO reported at least ten seafarer deaths and damage to commercial vessels since the conflict began.",
     "imo",IMO + "/pressbriefings/pages/no-safe-transit-through-hormuz-imo-secretary-general.aspx"),
    ("2026-06-23","Seafarer evacuation begins","response","regional",
     "The IMO began coordinating the departure of stranded vessels and the seafarers aboard them.",
     "imo",EVAC),
    ("2026-06-25","IMO pauses the evacuation","response","gulf-of-oman",
     "The IMO paused the operation after a reported attack on a vessel that had travelled outside the evacuation framework.",
     "imo",IMO + "/pressbriefings/pages/statement-on-the-attack-in-strait-of-hormuz-evacuation-plan-pause.aspx"),
    ("2026-07-08","Regional aviation bulletin expires","aviation","regional",
     "EASA replaced its expiring regional bulletin with an information note and separate bulletins for Iran, Iraq, and Lebanon.",
     "easa",EASA + "/newsroom-and-events/news/revised-conflict-zone-advisories-middle-east"),
    ("2026-07-14","Gulf aviation bulletin issued","aviation","regional",
     "EASA issued a new regional bulletin covering airspace including Bahrain, Kuwait, Qatar, the UAE, and Oman.",
     "easa",EASA + "/domains/air-operations/czibs/czib-2026-07r4"),
    ("2026-08-28","Thousands of seafarers remain stranded","response","regional",
     "The IMO estimated that up to 400 ships carrying around 6,000 seafarers had been unable to leave safely.",
     "imo",IMO + "/pressbriefings/pages/statement-on-the-ongoing-crisis-in-the-strait-of-hormuz.aspx"),
    ("2026-09-16","IMO reports 80 verified attacks","incident","regional",
     "By September 16, the IMO had verified 80 attacks on merchant vessels and at least 22 seafarer deaths.",
     "imo",IMO + "/pressbriefings/pages/stop-attacking-ships-and-seafarers-imo-secretary-general.aspx"),
    ("2026-10-30","UKMTO publishes its October report","incident","regional",
     "UKMTO reported 144 events across the Persian Gulf, Strait of Hormuz, and Gulf of Oman for February 28–October 28. The tally uses a different scope from IMO verification.",
     "ukmto",UKMTO),
]


def get(url):
    return subprocess.run(["curl", "-fsSL", "--retry", "1", "--max-time", "28", url],
                          check=True, capture_output=True).stdout


def feature_query(name, where, fields):
    params = dict(f="json", where=where, outFields=fields, returnGeometry="false",
                  resultRecordCount=1000, orderByFields="date ASC" if "date," in fields else "portid ASC")
    raw = json.loads(get(f"{SERVICE}/{name}/FeatureServer/0/query?" + urlencode(params)))
    if "features" not in raw or raw.get("exceededTransferLimit"):
        raise ValueError(f"Incomplete {name} snapshot: {raw.get('error')}")
    return [item["attributes"] for item in raw["features"]]


def daily_rows(rows, numeric_fields):
    result = {}
    for item in rows:
        day = item["date"]
        if not START <= day <= END or day in result:
            raise ValueError(f"Unexpected or duplicate date: {day}")
        values = [item.get(field) for field in numeric_fields]
        if any(value is not None and (not isinstance(value, (float, int)) or value < 0) for value in values):
            raise ValueError(f"Unexpected numeric value on {day}")
        result[day] = values
    if not result:
        raise ValueError("No observations were returned")
    return result


def traffic():
    rows = feature_query("Daily_Chokepoints_Data",
                         f"portid='chokepoint6' AND date >= '{START}' AND date <= '{END}'",
                         "date,n_total,n_tanker,n_cargo")
    return daily_rows(rows, ("n_total", "n_tanker", "n_cargo"))


def port_metadata():
    quoted = ",".join(f"'{item}'" for item in PORT_IDS)
    rows = feature_query("PortWatch_ports_database", f"portid IN ({quoted})",
                         "portid,portname,country,lat,lon")
    if len(rows) != len(PORT_IDS):
        raise ValueError("Expected four commercial ports in the metadata")
    return sorted(rows, key=lambda row: PORT_ORDER[row["portid"]])


def port_activity(ident):
    rows = feature_query("Daily_Ports_Data",
        f"portid='{ident}' AND date >= '{START}' AND date <= '{END}'",
        "date,portcalls,portcalls_tanker,portcalls_cargo")
    return daily_rows(rows, ("portcalls", "portcalls_tanker", "portcalls_cargo"))


class TableRows(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows, self.row, self.cell = [], None, None

    def handle_starttag(self, tag, _attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("th", "td") and self.row is not None:
            self.cell = []

    def handle_data(self, text):
        if self.cell is not None:
            self.cell.append(text)

    def handle_endtag(self, tag):
        if tag in ("th", "td") and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row, self.cell = None, None


def tables(url):
    parser = TableRows()
    parser.feed(get(url).decode("utf-8", errors="replace"))
    return parser.rows


def brent():
    prices = {}
    abbreviated = {name[:3]: index for name, index in MONTHS.items()}
    for row in tables(BRENT):
        if len(row) != 6:
            continue
        start = re.match(r"(202[56]) ([A-Za-z]{3})-\s*(\d+) to ", row[0])
        if not start:
            continue
        first = date(int(start[1]), abbreviated[start[2]], int(start[3]))
        for offset, price in enumerate(row[1:]):
            day = (first + timedelta(days=offset)).isoformat()
            if START <= day <= END and re.fullmatch(r"\d+(?:\.\d+)?", price):
                prices[day] = float(price)
    if len(prices) < 180:
        raise ValueError(f"Brent snapshot only has {len(prices)} observations")
    return prices


def incident_region(label):
    lower = label.lower()
    if "strait of hormuz" in lower:
        return "Strait"
    if "gulf of oman" in lower:
        return "Oman"
    if "arabian gulf" in lower or "persian gulf" in lower:
        return "Gulf"
    matched = [name for name, pattern in COASTAL_REFERENCES.items() if pattern.search(lower)]
    return matched[0] if len(matched) == 1 else "Other"


def incidents():
    months = {}
    seen = set()
    for row in tables(SOURCES["imo"]["url"]):
        if len(row) < 4:
            continue
        stamp = re.match(r"^(\d{1,2})\s+([A-Za-z]+)(?:\s+2026)?$", row[0])
        if not stamp or stamp[2] not in MONTHS:
            continue
        day = date(2026, MONTHS[stamp[2]], int(stamp[1])).isoformat()
        if not START <= day <= END:
            continue
        key = (day, row[1], row[2])
        if key in seen:
            continue
        seen.add(key)
        month = months.setdefault(day[:7], {key: 0 for key in CATEGORIES})
        month[incident_region(row[2])] += 1
    if len(seen) < 30:
        raise ValueError(f"Only {len(seen)} archived IMO highlights parsed")
    return months


def main():
    with ThreadPoolExecutor(max_workers=5) as pool:
        transits_work = pool.submit(traffic)
        price_work = pool.submit(brent)
        incident_work = pool.submit(incidents)
        meta_work = pool.submit(port_metadata)
        activity_work = {ident: pool.submit(port_activity, ident) for ident in PORT_IDS}
        metadata = meta_work.result()
        prices = price_work.result()
        transits = transits_work.result()
        highlighted = incident_work.result()
        ports = [{"id": p["portid"], "name": p["portname"].replace("Port of ", ""),
                  "country": p["country"], "point": [p["lat"], p["lon"]],
                  "activity": activity_work[p["portid"]].result()} for p in metadata]
    date_count = (date.fromisoformat(END) - date.fromisoformat(START)).days + 1
    snapshot = {
        "start": START, "end": END, "baselineEnd": "2026-02-27", "defaultDay": "2026-03-06",
        "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources": SOURCES, "transits": transits, "brent": prices, "ports": ports,
        "incidents": highlighted, "incidentRegions": CATEGORIES,
        "events": [dict(zip(("day","title","kind","region","summary","source","url"), event)) for event in EVENTS],
        "evacuation": {"start":"2026-06-23", "end":"2026-06-26", "daily": [14,41,51,30],
                       "estimatedPeople": 2900, "url": EVAC},
        "advisory": {"introduced":"2026-07-14", "id":"CZIB-2026-07",
                     "countries":["BHR","KWT","QAT","ARE","OMN"],
                     "url":EASA + "/domains/air-operations/czibs/czib-2026-07r4"},
        "report": {"issued":"2026-10-30", "through":"2026-10-28", "events":144,
                   "vesselDamage":122, "nearMiss":13, "url":UKMTO}
    }
    output = ROOT / "public" / "data" / "snapshot.json"
    output.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{date_count} calendar days; {len(transits)} traffic days; {len(prices)} Brent observations; "
          f"{sum(sum(month.values()) for month in highlighted.values())} IMO highlights; "
          f"{sum(len(p['activity']) for p in ports)} port-day records.")


if __name__ == "__main__":
    main()
