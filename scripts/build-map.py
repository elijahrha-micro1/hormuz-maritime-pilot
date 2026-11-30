"""Clip Natural Earth's public-domain country geometry to the Gulf region."""
import json
from pathlib import Path
import subprocess

from shapely import make_valid
from shapely.geometry import box, mapping, shape

BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
FILE = "ne_10m_admin_0_countries.geojson"
OUT = Path(__file__).resolve().parents[1] / "public" / "data" / "gulf.geojson"
EXTENT = box(30.0, 10.0, 77.0, 42.0)


def compact(coords):
    return [compact(item) for item in coords] if isinstance(coords, (tuple, list)) else round(coords, 5)


def main():
    source = subprocess.run(["curl", "-fsSL", "--max-time", "40", BASE + FILE],
                            check=True, capture_output=True)
    features = []
    for item in json.loads(source.stdout)["features"]:
        meta = item["properties"]
        if not item["geometry"]:
            continue
        geometry = shape(item["geometry"])
        if not box(*geometry.bounds).intersects(EXTENT):
            continue
        clipped = make_valid(geometry).intersection(EXTENT).simplify(.002, preserve_topology=True)
        if clipped.is_empty or clipped.geom_type not in {"Polygon", "MultiPolygon"}:
            continue
        encoded = mapping(clipped)
        features.append({"type":"Feature","properties":{"id":meta["ADM0_A3"],"name":meta["NAME_EN"]},
                         "geometry":{"type":encoded["type"],"coordinates":compact(encoded["coordinates"])}})
    if len(features) < 8:
        raise ValueError("The map is missing countries")
    OUT.write_text(json.dumps({"type":"FeatureCollection","features":features}, separators=(",", ":")) + "\n")
    print(f"{len(features)} clipped countries, {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
