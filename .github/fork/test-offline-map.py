#!/usr/bin/env python3

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMMITTED = HERE.parent.parent / "web" / "static" / "fork" / "map"
spec = importlib.util.spec_from_file_location("offline_map", HERE / "offline-map.py")
offline_map = importlib.util.module_from_spec(spec)
spec.loader.exec_module(offline_map)

THEMES = ("light", "dark")


def strings_in(value):
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [text for child in value.values() for text in strings_in(child)]
    if isinstance(value, list):
        return [text for child in value for text in strings_in(child)]
    return []


def place(featurecla, name="Somewhere", adm0cap=0):
    return {
        "geometry": {"type": "Point", "coordinates": [2.35149, 48.85661]},
        "properties": {"featurecla": featurecla, "name": name, "adm0cap": adm0cap, "scalerank": 0, "min_zoom": 1.7},
    }


class OfflineMapTest(unittest.TestCase):
    def test_a_source_file_with_another_checksum_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "ne_50m_lakes.geojson").write_text('{"type":"FeatureCollection","features":[]}')
            with self.assertRaises(SystemExit) as refusal:
                offline_map.read_source(Path(folder), "ne_50m_lakes.geojson")
        self.assertIn("is not the pinned", str(refusal.exception))

    def test_a_ring_is_rounded_and_loses_repeated_points(self):
        ring = [[0.00011, 0], [0.00012, 0], [1, 0], [1, 1.23456], [0.0001, 0]]
        self.assertEqual(offline_map.reduced_ring(ring), [[0.0, 0], [1, 0], [1, 1.235], [0.0, 0]])

    def test_a_ring_that_collapses_is_dropped(self):
        self.assertIsNone(offline_map.reduced_ring([[0, 0], [0.0001, 0], [0.0002, 0], [0, 0]]))

    def test_a_multipolygon_left_with_one_polygon_becomes_a_polygon(self):
        square = [[[0, 0], [1, 0], [1, 1], [0, 0]]]
        speck = [[[5, 5], [5.0001, 5], [5.0002, 5], [5, 5]]]
        geometry = offline_map.reduced_geometry({"type": "MultiPolygon", "coordinates": [square, speck]})
        self.assertEqual(geometry, {"type": "Polygon", "coordinates": square})

    def test_a_label_never_gets_a_negative_minimum_zoom(self):
        self.assertEqual(offline_map.label_minzoom(1.7, 2), 0)
        self.assertEqual(offline_map.label_minzoom(4.5, 2), 2.5)

    def test_research_stations_are_not_cities(self):
        labels = offline_map.city_labels([place("Scientific station"), place("Admin-0 capital", "Paris", 1)])
        self.assertEqual([label["properties"]["name"] for label in labels], ["Paris"])
        self.assertTrue(labels[0]["properties"]["capital"])
        self.assertEqual(labels[0]["geometry"]["coordinates"], [2.351, 48.857])

    def test_no_style_names_another_host(self):
        for theme in THEMES:
            for text in strings_in(offline_map.style(theme)):
                self.assertNotIn("://", text)
                self.assertFalse(text.startswith("//"), text)

    def test_every_source_is_served_next_to_the_style(self):
        for theme in THEMES:
            for source in offline_map.style(theme)["sources"].values():
                self.assertTrue(source["data"].startswith("/fork/map/"), source["data"])

    def test_no_style_asks_for_glyphs_or_sprites(self):
        for theme in THEMES:
            self.assertNotIn("glyphs", offline_map.style(theme))
            self.assertNotIn("sprite", offline_map.style(theme))

    def test_native_apps_are_pointed_at_glyphs_that_are_committed(self):
        for theme in THEMES:
            hints = offline_map.style(theme)["metadata"]["fork:native"]
            self.assertEqual(hints["glyphs"], "/fork/map/glyphs/{fontstack}/{range}.pbf")
            for font in hints["text-font"]:
                self.assertTrue((COMMITTED / "glyphs" / font / "0-255.pbf").is_file(), font)
        self.assertIn("SIL OPEN FONT LICENSE", (COMMITTED / "glyphs" / "OFL.txt").read_text(encoding="utf-8"))

    def test_the_committed_glyphs_cover_every_committed_place_name(self):
        places = json.loads((COMMITTED / "places.json").read_text(encoding="utf-8"))["features"]
        ranges = {ord(letter) // 256 * 256 for place in places for letter in place["properties"]["name"]}
        for font in offline_map.NATIVE_LABEL_FONT:
            for start in sorted(ranges):
                self.assertTrue((COMMITTED / "glyphs" / font / f"{start}-{start + 255}.pbf").is_file(), start)

    def test_the_committed_styles_are_what_the_script_writes(self):
        for theme in THEMES:
            committed = (COMMITTED / f"{theme}.json").read_text(encoding="utf-8")
            self.assertEqual(committed, offline_map.style_text(theme))


if __name__ == "__main__":
    unittest.main()
