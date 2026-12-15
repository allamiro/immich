#!/usr/bin/env python3

import argparse
import hashlib
import json
import sys
from pathlib import Path

NATURAL_EARTH_RELEASE = "v5.1.2"
NATURAL_EARTH_BASE_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/" + NATURAL_EARTH_RELEASE + "/geojson/"
)
SOURCE_SHA256 = {
    "ne_50m_admin_0_countries.geojson": "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb",
    "ne_50m_lakes.geojson": "d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52",
    "ne_50m_populated_places_simple.geojson": "8e70756b39fae9bcdc1e332bfc510c024c5edd3a13203ffd20092ee37b61d978",
}

SERVED_FROM = "/fork/map/"
COORDINATE_DECIMALS = 3
LARGEST_LAKE_SCALERANK = 1
COUNTRY_LABEL_ZOOM_SHIFT = 2
CITY_LABEL_ZOOM_SHIFT = 1.5
SKIPPED_PLACE_CLASSES = {"Scientific station", "Historic place"}
LABEL_FONT = ["GoogleSans", "sans-serif"]
NATIVE_LABEL_FONT = ["Noto Sans Regular"]
NATIVE_GLYPHS = SERVED_FROM + "glyphs/{fontstack}/{range}.pbf"

PALETTES = {
    "light": {
        "water": "#d3dcef",
        "land": "#f6f7fb",
        "border": "#a9b0cc",
        "country-label": "#3c4263",
        "city-label": "#4d5372",
        "city-dot": "#6b7191",
    },
    "dark": {
        "water": "#0d1017",
        "land": "#1e2230",
        "border": "#454b63",
        "country-label": "#c5cbe3",
        "city-label": "#a4abc6",
        "city-dot": "#8389a6",
    },
}


def read_source(source_dir, name):
    data = (source_dir / name).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SOURCE_SHA256[name]:
        raise SystemExit(f"{name}: sha256 {digest} is not the pinned {SOURCE_SHA256[name]}")
    return json.loads(data)


def rounded(position):
    return [round(position[0], COORDINATE_DECIMALS), round(position[1], COORDINATE_DECIMALS)]


def reduced_ring(ring):
    points = []
    for position in ring:
        point = rounded(position)
        if not points or points[-1] != point:
            points.append(point)
    return points if len(points) >= 4 else None


def reduced_polygon(polygon):
    exterior = reduced_ring(polygon[0])
    if exterior is None:
        return None
    holes = [ring for ring in map(reduced_ring, polygon[1:]) if ring is not None]
    return [exterior, *holes]


def reduced_geometry(geometry):
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    kept = [polygon for polygon in map(reduced_polygon, polygons) if polygon is not None]
    if len(kept) == 1:
        return {"type": "Polygon", "coordinates": kept[0]}
    return {"type": "MultiPolygon", "coordinates": kept}


def feature(geometry, properties):
    return {"type": "Feature", "properties": properties, "geometry": geometry}


def point(longitude, latitude):
    return {"type": "Point", "coordinates": rounded([longitude, latitude])}


def label_minzoom(natural_earth_zoom, shift):
    return round(max(natural_earth_zoom - shift, 0), 1)


def country_polygons(countries):
    return [feature(reduced_geometry(item["geometry"]), {"name": item["properties"]["NAME"]}) for item in countries]


def lake_polygons(lakes):
    return [
        feature(reduced_geometry(item["geometry"]), {})
        for item in lakes
        if item["properties"]["featurecla"] == "Lake" and item["properties"]["scalerank"] <= LARGEST_LAKE_SCALERANK
    ]


def country_labels(countries):
    return [
        feature(
            point(item["properties"]["LABEL_X"], item["properties"]["LABEL_Y"]),
            {
                "kind": "country",
                "name": item["properties"]["NAME"],
                "rank": item["properties"]["LABELRANK"],
                "minzoom": label_minzoom(item["properties"]["MIN_LABEL"], COUNTRY_LABEL_ZOOM_SHIFT),
            },
        )
        for item in countries
    ]


def city_labels(places):
    return [
        feature(
            point(*item["geometry"]["coordinates"]),
            {
                "kind": "city",
                "name": item["properties"]["name"],
                "capital": item["properties"]["adm0cap"] == 1,
                "rank": item["properties"]["scalerank"],
                "minzoom": label_minzoom(item["properties"]["min_zoom"], CITY_LABEL_ZOOM_SHIFT),
            },
        )
        for item in places
        if item["properties"]["featurecla"] not in SKIPPED_PLACE_CLASSES
    ]


def collection_text(features):
    lines = ",\n".join(json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in features)
    return '{"type":"FeatureCollection","features":[\n' + lines + "\n]}\n"


def visible_from_its_minzoom():
    return ["<=", ["get", "minzoom"], ["zoom"]]


def of_kind(kind):
    return ["==", ["get", "kind"], kind]


def style(theme):
    palette = PALETTES[theme]
    return {
        "version": 8,
        "name": f"Built-in world map ({theme})",
        "metadata": {"fork:native": {"glyphs": NATIVE_GLYPHS, "text-font": NATIVE_LABEL_FONT}},
        "sources": {
            "builtin-countries": {
                "type": "geojson",
                "data": SERVED_FROM + "countries.json",
                "attribution": "Made with Natural Earth",
                "tolerance": 0.25,
            },
            "builtin-lakes": {"type": "geojson", "data": SERVED_FROM + "lakes.json", "tolerance": 0.25},
            "builtin-places": {"type": "geojson", "data": SERVED_FROM + "places.json"},
        },
        "layers": [
            {"id": "water", "type": "background", "paint": {"background-color": palette["water"]}},
            {
                "id": "land",
                "type": "fill",
                "source": "builtin-countries",
                "paint": {"fill-color": palette["land"], "fill-antialias": False},
            },
            {
                "id": "lakes",
                "type": "fill",
                "source": "builtin-lakes",
                "paint": {"fill-color": palette["water"], "fill-antialias": False},
            },
            {
                "id": "country-borders",
                "type": "line",
                "source": "builtin-countries",
                "layout": {"line-join": "round", "line-cap": "round"},
                "paint": {
                    "line-color": palette["border"],
                    "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.4, 4, 0.9, 8, 1.6],
                },
            },
            {
                "id": "city-dots",
                "type": "circle",
                "source": "builtin-places",
                "filter": ["all", of_kind("city"), visible_from_its_minzoom()],
                "paint": {
                    "circle-radius": ["case", ["get", "capital"], 3, 2.25],
                    "circle-color": palette["city-dot"],
                    "circle-stroke-color": palette["land"],
                    "circle-stroke-width": 1,
                },
            },
            {
                "id": "city-labels",
                "type": "symbol",
                "source": "builtin-places",
                "filter": ["all", of_kind("city"), visible_from_its_minzoom()],
                "layout": {
                    "text-field": ["get", "name"],
                    "text-font": LABEL_FONT,
                    "text-size": ["interpolate", ["linear"], ["zoom"], 2, 11, 8, 14],
                    "text-variable-anchor": ["left", "right", "top", "bottom"],
                    "text-radial-offset": 0.5,
                    "text-max-width": 8,
                    "symbol-sort-key": ["get", "rank"],
                },
                "paint": {
                    "text-color": palette["city-label"],
                    "text-halo-color": palette["land"],
                    "text-halo-width": 1.25,
                },
            },
            {
                "id": "country-labels",
                "type": "symbol",
                "source": "builtin-places",
                "filter": ["all", of_kind("country"), visible_from_its_minzoom()],
                "layout": {
                    "text-field": ["get", "name"],
                    "text-font": LABEL_FONT,
                    "text-size": ["interpolate", ["linear"], ["zoom"], 1, 11, 6, 17],
                    "text-max-width": 7,
                    "text-letter-spacing": 0.04,
                    "symbol-sort-key": ["get", "rank"],
                },
                "paint": {
                    "text-color": palette["country-label"],
                    "text-halo-color": palette["land"],
                    "text-halo-width": 1.5,
                },
            },
        ],
    }


def style_text(theme):
    return json.dumps(style(theme), ensure_ascii=False, indent=2) + "\n"


def build(source_dir, out_dir):
    countries = read_source(source_dir, "ne_50m_admin_0_countries.geojson")["features"]
    lakes = read_source(source_dir, "ne_50m_lakes.geojson")["features"]
    places = read_source(source_dir, "ne_50m_populated_places_simple.geojson")["features"]

    files = {
        "countries.json": collection_text(country_polygons(countries)),
        "lakes.json": collection_text(lake_polygons(lakes)),
        "places.json": collection_text(country_labels(countries) + city_labels(places)),
        "light.json": style_text("light"),
        "dark.json": style_text("dark"),
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        (out_dir / name).write_text(text, encoding="utf-8")
        print(f"{name}\t{len(text.encode('utf-8'))} bytes")


def main(argv):
    parser = argparse.ArgumentParser(
        description="Builds the built-in offline world map from Natural Earth "
        + NATURAL_EARTH_RELEASE
        + " GeoJSON files downloaded from "
        + NATURAL_EARTH_BASE_URL
    )
    parser.add_argument("--source", type=Path, required=True, help="folder holding " + ", ".join(SOURCE_SHA256))
    parser.add_argument("--out", type=Path, required=True, help="normally web/static/fork/map")
    arguments = parser.parse_args(argv)
    build(arguments.source, arguments.out)


if __name__ == "__main__":
    main(sys.argv[1:])
