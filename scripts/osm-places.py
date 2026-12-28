# /// script
# requires-python = ">=3.10"
# dependencies = ["osmium==4.4.0", "shapely==2.2.0"]
# ///
"""Prepare one local city file from an OpenStreetMap extract. No network requests."""
import argparse
from collections import defaultdict
from itertools import combinations
import json
from pathlib import Path
import re

import osmium
from shapely.geometry import LineString, Polygon


def labels(tags):
    name = tags.get("name")
    if not name or len(name) < 2:
        return []
    return list(dict.fromkeys([name] + [
        value for key in ("name:zh", "name:en", "short_name", "alt_name")
        for value in tags.get(key, "").split(";") if len(value) >= 2
    ]))


def landmark(tags):
    if tags.get("highway") == "bus_stop" or "railway" in tags:
        return False
    if tags.get("bridge") == "yes" and not re.search(r"(桥|橋|bridge)$", tags["name"], re.I):
        return False
    return any(key in tags for key in (
        "tourism", "historic", "shop", "leisure", "natural", "man_made",
        "building", "landuse", "amenity", "bridge", "area", "office",
    ))


class City(osmium.SimpleHandler):
    def __init__(self, bounds):
        super().__init__()
        self.bounds = bounds
        self.points = []
        self.roads = defaultdict(dict)

    def inside(self, lon, lat):
        west, south, east, north = self.bounds
        return west <= lon <= east and south <= lat <= north

    def add(self, names, xy, source, kind="landmark", number=None):
        lon, lat = xy
        if not self.inside(lon, lat):
            return
        item = {"kind": kind, "name": names[0], "WGS84": {
            "lon": round(lon, 7), "lat": round(lat, 7),
            "url": f"https://www.openstreetmap.org/{source}",
            "attribution": "© OpenStreetMap contributors", "license": "ODbL-1.0",
        }}
        if number and re.fullmatch("[0-9]{1,6}", number):
            item["houseNumber"] = number
        if len(names) > 1:
            item["aliases"] = names[1:]
        self.points.append(item)

    def node(self, node):
        names = labels(node.tags)
        if names and landmark(node.tags):
            self.add(names, (node.location.lon, node.location.lat), f"node/{node.id}",
                     number=node.tags.get("addr:housenumber"))

    def way(self, way):
        names = labels(way.tags)
        if not names or len(way.nodes) < 2 or not all(n.location.valid() for n in way.nodes):
            return
        if way.tags.get("highway") in {
            "primary", "secondary", "tertiary", "residential", "unclassified",
            "living_street", "pedestrian", "trunk",
        }:
            # Only shared nodes imply an intersection. Grade-separated crossings do not.
            for n in way.nodes:
                if self.inside(n.lon, n.lat):
                    self.roads[n.ref][names[0]] = (n.lon, n.lat)
        if not landmark(way.tags):
            return
        xy = [(n.lon, n.lat) for n in way.nodes]
        if len(xy) >= 4 and xy[0] == xy[-1]:
            shape = Polygon(xy)
            if not shape.is_valid or not shape.area:
                return
            point = shape.representative_point()
        else:
            if "bridge" not in way.tags:
                return
            point = LineString(xy).interpolate(0.5, normalized=True)
        self.add(names, (point.x, point.y), f"way/{way.id}",
                 number=way.tags.get("addr:housenumber"))

    def intersections(self):
        for ref, roads in self.roads.items():
            for first, second in combinations(sorted(roads), 2):
                if first not in second and second not in first:
                    self.add([f"{first}与{second}交叉口"], roads[first], f"node/{ref}", "intersection")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--city", required=True)
    cli.add_argument("--region", choices=["mainland", "other"], required=True)
    cli.add_argument("--bounds", type=float, nargs=4, metavar=("WEST", "SOUTH", "EAST", "NORTH"),
                     default=(-180, -90, 180, 90), help="Restrict a regional extract to one city")
    args = cli.parse_args()
    west, south, east, north = args.bounds
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        cli.error("Invalid bounding box")
    if not args.output.name.endswith(".places.json") or len(args.city.strip()) < 2:
        cli.error("Specify a city and an output ending in .places.json")
    city = City(args.bounds)
    city.apply_file(args.source, locations=True)
    city.intersections()
    if not city.points:
        cli.error("No reference points found in this extract and bounding box")
    data = {"city": args.city.strip(), "region": args.region, "points": city.points}
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(data, stream, ensure_ascii=False, separators=(",", ":"))
        stream.write("\n")
    print(f"{len(city.points)} reference points · © OpenStreetMap contributors · ODbL-1.0")


if __name__ == "__main__":
    main()
