#!/usr/bin/env python3
"""Tests for download-stats.py against saved page snippets and a fake GitHub.

Usage: python3 -I .github/fork/test-download-stats.py [-v]
"""

from __future__ import annotations

import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTDATA = HERE / "testdata" / "download-stats"
spec = importlib.util.spec_from_file_location("download_stats", HERE / "download-stats.py")
stats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stats)

DIGEST = "sha256:" + "0123456789abcdef" * 4
OLD_DIGEST = "sha256:" + "fedcba9876543210" * 4
NEW_DIGEST = "sha256:" + "00112233445566778899aabbccddeeff" * 2


def fixture(name: str) -> str:
    return (TESTDATA / name).read_text()


def version_page(total: int, last_30_days: int, last_week: int, digest: str = DIGEST) -> str:
    page = fixture("version-page.html").replace("sha256:" + "0123456789abcdef" * 4, digest)
    for label, value in (("Total downloads", total), ("Last 30 days", last_30_days), ("Last week", last_week)):
        page = re.sub(
            r'(>' + label + r'</span>\s*<span class="flex-auto text-right text-bold">)[^<]*',
            lambda match, value=value: match.group(1) + f"{value:,}",
            page,
        )
    return page


def package_page(total: int) -> str:
    return fixture("package-page.html").replace('title="4321"', f'title="{total}"')


class FakeSource:
    def __init__(self):
        self.versions_result: object = []
        self.listing: object = []
        self.pages: dict[str, object] = {}
        self.package: object = package_page(500)
        self.runs_result: dict[str, object] = {}
        self.page_reads: list[str] = []

    @staticmethod
    def _give(value):
        if isinstance(value, Exception):
            raise value
        return value

    def versions(self):
        return self._give(self.versions_result)

    def versions_from_listing(self):
        return self._give(self.listing)

    def version_page(self, version_id):
        self.page_reads.append(version_id)
        return self._give(self.pages[version_id])

    def package_page(self):
        return self._give(self.package)

    def runs(self, workflow, since):
        runs = self._give(self.runs_result.get(workflow, []))
        return [run for run in runs if stats.utc(run.get("created") or run["start"]) >= since]


def api_version(version_id: str, created: str, tags: list[str], digest: str) -> dict:
    return {"id": version_id, "created": created, "tags": tags, "digest": digest}


class Run:
    def __init__(self, test: unittest.TestCase):
        self.dir = Path(tempfile.mkdtemp())
        self.previous = self.dir / "previous.json"
        self.own_pulls = self.dir / "own-pulls.json"
        self.own_pulls.write_text("[]")
        test.addCleanup(lambda: __import__("shutil").rmtree(self.dir))

    def __call__(self, source: FakeSource, now: str, *extra: str) -> tuple[int, dict, Path]:
        out = self.dir / now.replace(":", "")
        args = ["--out", str(out), "--previous", str(self.previous), "--own-pulls", str(self.own_pulls),
                "--now", now, "--repository", "example/repo", "--owner", "example", "--package", "example-image",
                "--summary", str(self.dir / "summary.md"), *extra]
        code = stats.run(stats.parse_args(args), source)
        if code != 1:
            history = json.loads((out / "stats" / "history.json").read_text())
            self.previous.write_text(json.dumps(history))
        else:
            history = {}
        return code, history, out


def badge(out: Path, name: str) -> dict:
    return json.loads((out / "badges" / name).read_text())


class ParseTests(unittest.TestCase):
    def test_version_page(self):
        self.assertEqual(
            stats.parse_version_page(fixture("version-page.html"), DIGEST),
            {"total": 1240, "last_30_days": 40, "last_week": 12},
        )

    def test_version_page_rejects_abbreviated_numbers(self):
        with self.assertRaisesRegex(stats.ParseError, "not a plain number"):
            stats.parse_version_page(fixture("version-page-abbreviated.html"), DIGEST)

    def test_version_page_must_name_the_digest(self):
        with self.assertRaisesRegex(stats.ParseError, "does not mention"):
            stats.parse_version_page(fixture("version-page.html"), OLD_DIGEST)

    def test_version_page_without_section(self):
        with self.assertRaisesRegex(stats.ParseError, "Download activity"):
            stats.parse_version_page("<html>Sign in</html>", None)

    def test_version_page_inconsistent_counts(self):
        with self.assertRaisesRegex(stats.ParseError, "inconsistent"):
            stats.parse_version_page(version_page(5, 9, 1), DIGEST)

    def test_package_page_uses_exact_title(self):
        self.assertEqual(stats.parse_package_page(fixture("package-page.html")), 4321)

    def test_package_page_missing(self):
        with self.assertRaises(stats.ParseError):
            stats.parse_package_page("<h3>nothing</h3>")

    def test_versions_listing(self):
        self.assertEqual(
            stats.parse_versions_listing(fixture("versions-page.html"), "example-image"),
            {"200": ["v1.2.3-fork.1", "latest"], "201": ["sha256-0123456789abcdef"], "190": ["abc1234"]},
        )

    def test_humanize(self):
        self.assertEqual([stats.humanize(n) for n in (0, 999, 1000, 1250, 12500, 2_000_000)],
                         ["0", "999", "1k", "1.2k", "12k", "2M"])

    def test_humanize_moves_to_the_next_unit_when_rounding_reaches_1000(self):
        self.assertEqual([stats.humanize(n) for n in (999_499, 999_500, 999_999, 9_999_999, 999_999_999_999)],
                         ["999k", "1M", "1M", "10M", "1000G"])

    def test_release_order(self):
        tags = ["v3.4.2-fork.1", "v3.4.10-fork.1", "v3.4.2-fork.2", "v3.5.0-rc.0-fork.1", "main"]
        releases = sorted((tag for tag in tags if stats.release_key(tag)), key=stats.release_key)
        self.assertEqual(releases, ["v3.4.2-fork.1", "v3.4.2-fork.2", "v3.4.10-fork.1", "v3.5.0-rc.0-fork.1"])


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.run = Run(self)
        self.source = FakeSource()
        self.source.versions_result = [
            api_version("100", "2026-11-01T00:00:00Z", ["v1.2.3-fork.1", "abc1234", "latest"], DIGEST),
            api_version("101", "2026-11-01T00:00:05Z", ["sha256-" + DIGEST[7:]], "sha256:" + "1" * 64),
            api_version("90", "2026-10-01T00:00:00Z", ["def5678", "main", "edge"], OLD_DIGEST),
            api_version("91", "2026-10-01T00:00:01Z", [], "sha256:" + "2" * 64),
        ]
        self.source.pages = {"100": version_page(30, 30, 10), "90": version_page(20, 5, 1, OLD_DIGEST)}

    def test_first_run_records_a_baseline(self):
        code, history, out = self.run(self.source, "2026-12-01T00:00:00Z")
        self.assertEqual(code, 0)
        self.assertEqual(history["tracking_started"], "2026-12-01T00:00:00Z")
        self.assertEqual(sorted(history["versions"]), ["100", "90"])
        self.assertEqual(history["versions"]["100"]["baseline"]["total"], 30)
        self.assertEqual(badge(out, "downloads.json"), {
            "schemaVersion": 1, "label": "image downloads (users)", "message": "~0 since 2026-12-01", "color": "blue",
        })
        self.assertEqual(badge(out, "latest-release.json")["message"], "v1.2.3-fork.1")
        self.assertEqual(badge(out, "upstream-base.json")["message"], "v1.2.3")
        self.assertEqual(history["package_total"]["value"], 500)
        page = (out / "stats" / "index.html").read_text()
        self.assertIn('<td data-label="Tags">abc1234, latest, v1.2.3-fork.1</td>', page)
        self.assertIn("prefers-color-scheme: dark", page)
        self.assertNotIn("<script", page)

    def test_later_growth_is_external(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.pages["100"] = version_page(1037, 1037, 1017)
        code, history, out = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(code, 0)
        self.assertEqual(history["versions"]["100"]["external"], 1007)
        self.assertEqual(badge(out, "downloads.json")["message"], "~1k since 2026-12-01")
        self.assertEqual(badge(out, "releases-downloads.json")["message"], "~1k since 2026-12-01")
        summary = (self.run.dir / "summary.md").read_text()
        self.assertIn("| abc1234, latest, v1.2.3-fork.1 | 2026-11-01 | 1,037 | 30 | 0 | 1,007 | 1,017 |", summary)

    def test_new_version_inside_publish_window_is_ours_then_external(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.versions_result.append(
            api_version("110", "2026-12-01T05:00:00Z", ["v1.2.4-fork.1", "fff0000", "latest"], NEW_DIGEST))
        self.source.versions_result[0]["tags"] = ["v1.2.3-fork.1", "abc1234"]
        self.source.pages["110"] = version_page(6, 6, 6, NEW_DIGEST)
        code, history, out = self.run(self.source, "2026-12-01T06:00:00Z")
        version = history["versions"]["110"]
        self.assertEqual((version["ours"], version["external"]), (6, 0))
        self.assertEqual(version["intervals"][0]["reason"], "publish window")
        self.assertEqual(badge(out, "latest-release.json")["message"], "v1.2.4-fork.1")
        self.source.pages["110"] = version_page(10, 10, 10, NEW_DIGEST)
        _, history, _ = self.run(self.source, "2026-12-01T12:00:00Z")
        version = history["versions"]["110"]
        self.assertEqual((version["ours"], version["external"]), (10, 0))
        self.source.pages["110"] = version_page(14, 14, 14, NEW_DIGEST)
        code, history, _ = self.run(self.source, "2026-12-01T18:00:00Z")
        version = history["versions"]["110"]
        self.assertEqual((version["ours"], version["external"]), (10, 4))
        self.assertEqual(code, 0)

    def test_window_hours_is_configurable(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.versions_result.append(
            api_version("110", "2026-12-01T00:30:00Z", ["fff0000"], NEW_DIGEST))
        self.source.pages["110"] = version_page(6, 6, 6, NEW_DIGEST)
        self.run(self.source, "2026-12-01T01:00:00Z", "--window-hours", "0.25")
        self.source.pages["110"] = version_page(9, 9, 9, NEW_DIGEST)
        _, history, _ = self.run(self.source, "2026-12-01T02:00:00Z", "--window-hours", "0.25")
        self.assertEqual((history["versions"]["110"]["ours"], history["versions"]["110"]["external"]), (6, 3))

    def test_build_run_counts_its_channel_tag_checks_as_ours(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 7, "workflow": "fork-build-image.yml", "start": "2026-12-01T02:00:00Z",
            "end": "2026-12-01T02:20:00Z", "head_sha": "9999999aaaa", "head_branch": "main", "url": "",
        }]
        self.source.pages["90"] = version_page(23, 8, 4, OLD_DIGEST)
        self.source.pages["100"] = version_page(32, 32, 12)
        _, history, _ = self.run(self.source, "2026-12-01T03:00:00Z")
        self.assertEqual((history["versions"]["90"]["ours"], history["versions"]["90"]["external"]), (3, 0))
        self.assertEqual(history["versions"]["90"]["intervals"][-1]["reason"], "run 7")
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (2, 0))
        self.source.pages["90"] = version_page(25, 10, 6, OLD_DIGEST)
        _, history, _ = self.run(self.source, "2026-12-01T09:00:00Z")
        self.assertEqual((history["versions"]["90"]["ours"], history["versions"]["90"]["external"]), (3, 2))

    def test_run_of_an_unrelated_commit_is_not_ours(self):
        self.source.versions_result[0]["tags"] = ["v1.2.3-fork.1", "abc1234"]
        self.source.versions_result[2]["tags"] = ["def5678"]
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 8, "workflow": "fork-build-image.yml", "start": "2026-12-01T02:00:00Z",
            "end": "2026-12-01T02:20:00Z", "head_sha": "9999999aaaa", "head_branch": "feature", "url": "",
        }]
        self.source.pages["90"] = version_page(23, 8, 4, OLD_DIGEST)
        _, history, _ = self.run(self.source, "2026-12-01T03:00:00Z")
        self.assertEqual((history["versions"]["90"]["ours"], history["versions"]["90"]["external"]), (0, 3))

    def test_rerun_of_an_older_build_counts_as_ours(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 9, "workflow": "fork-build-image.yml", "created": "2026-11-27T00:00:00Z",
            "start": "2026-12-01T02:00:00Z", "end": "2026-12-01T02:20:00Z", "head_sha": "abc1234ffff",
            "head_branch": "v1.2.3-fork.1", "url": "",
        }]
        self.source.pages["100"] = version_page(32, 32, 12)
        _, history, _ = self.run(self.source, "2026-12-01T03:00:00Z")
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (2, 0))
        self.assertEqual(history["versions"]["100"]["intervals"][-1]["reason"], "run 9")

    def test_build_during_a_long_runs_outage_is_found_after_recovery(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = stats.FetchError("HTTP 500")
        self.source.pages["100"] = version_page(32, 32, 12)
        for day in ("2026-12-20", "2027-01-10"):
            code, history, _ = self.run(self.source, f"{day}T00:00:00Z")
            self.assertIn(code, (2, 3))
        self.assertEqual(history["runs_checked"], "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 10, "workflow": "fork-build-image.yml", "created": "2026-12-05T00:00:00Z",
            "start": "2026-12-05T00:00:00Z", "end": "2026-12-05T00:20:00Z", "head_sha": "abc1234ffff",
            "head_branch": "v1.2.3-fork.1", "url": "",
        }]
        code, history, _ = self.run(self.source, "2027-01-10T06:00:00Z")
        self.assertEqual(code, 0)
        self.assertEqual(history["runs_checked"], "2027-01-10T06:00:00Z")
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (2, 0))

    def test_rebuild_of_an_older_release_counts_its_tag_checks_as_ours(self):
        self.source.versions_result[0]["tags"] = ["v1.2.3-fork.1", "abc1234"]
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 11, "workflow": "fork-build-image.yml", "start": "2026-12-01T02:00:00Z",
            "end": "2026-12-01T02:20:00Z", "head_sha": "abc1234ffff", "head_branch": "v1.2.3-fork.1", "url": "",
        }]
        self.source.versions_result[0]["tags"] = []
        self.source.versions_result.append(
            api_version("120", "2026-12-01T02:15:00Z", ["v1.2.3-fork.1", "abc1234"], NEW_DIGEST))
        self.source.pages["120"] = version_page(1, 1, 1, NEW_DIGEST)
        self.source.pages["100"] = version_page(32, 32, 12)
        _, history, _ = self.run(self.source, "2026-12-01T03:00:00Z")
        self.assertEqual(history["versions"]["100"]["tags"], [])
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (2, 0))
        self.assertEqual(history["versions"]["100"]["intervals"][-1]["reason"], "run 11")

    def test_dispatched_build_of_another_ref_counts_as_ours(self):
        self.source.versions_result[0]["tags"] = ["v1.2.3-fork.1", "abc1234"]
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = [{
            "id": 12, "workflow": "fork-build-image.yml", "start": "2026-12-01T02:00:00Z",
            "end": "2026-12-01T02:20:00Z", "head_sha": "9999999aaaa", "head_branch": "main",
            "event": "workflow_dispatch", "title": "Fork Build Image of v1.2.3-fork.1", "url": "",
        }]
        self.source.pages["100"] = version_page(32, 32, 12)
        _, history, _ = self.run(self.source, "2026-12-01T03:00:00Z")
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (2, 0))

    def test_run_names_cover_branches_tags_and_commits(self):
        self.assertEqual(stats.run_names({"head_sha": "abcdef0123", "head_branch": "fork/identity", "title": ""}),
                         {"abcdef0", "fork/identity", "fork-identity"})
        self.assertEqual(
            stats.run_names({"head_sha": "abcdef0123", "head_branch": "main",
                             "title": "Fork Build Image of 0123456789abcdef0123456789abcdef01234567"}),
            {"abcdef0", "main", "0123456789abcdef0123456789abcdef01234567", "0123456"},
        )

    def test_version_keeps_its_release_after_a_rebuild_moves_the_tag(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.pages["100"] = version_page(1037, 1037, 1017)
        _, _, out = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(badge(out, "releases-downloads.json")["message"], "~1k since 2026-12-01")
        self.source.versions_result[0]["tags"] = []
        self.source.versions_result.append(
            api_version("120", "2026-12-01T08:00:00Z", ["v1.2.3-fork.1", "abc1234", "latest"], NEW_DIGEST))
        self.source.pages["120"] = version_page(1, 1, 1, NEW_DIGEST)
        _, history, out = self.run(self.source, "2026-12-01T12:00:00Z")
        self.assertEqual(history["versions"]["100"]["tags"], [])
        self.assertEqual(badge(out, "releases-downloads.json")["message"], "~1k since 2026-12-01")
        self.assertEqual(badge(out, "latest-release.json")["message"], "v1.2.3-fork.1")
        summary = stats.summarize(history)
        self.assertEqual(summary["release_external"], 1007)
        self.assertEqual([row["release"] for row in summary["rows"] if row["id"] == "100"], ["v1.2.3-fork.1"])

    def test_listed_own_pulls_are_subtracted(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.run.own_pulls.write_text(json.dumps([{"version_id": "100", "count": 3, "at": "2026-12-01T04:00:00Z"}]))
        self.source.pages["100"] = version_page(38, 38, 18)
        _, history, _ = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual((history["versions"]["100"]["ours"], history["versions"]["100"]["external"]), (3, 5))

    def test_unreadable_page_keeps_the_previous_value(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.pages["100"] = fixture("version-page-abbreviated.html")
        self.source.pages["90"] = version_page(22, 7, 3, OLD_DIGEST)
        code, history, out = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(history["versions"]["100"]["last"]["total"], 30)
        self.assertEqual(history["versions"]["90"]["external"], 2)
        self.assertEqual(history["consecutive_failures"], 1)
        self.assertIn("not a plain number", history["errors"][0])
        self.assertEqual(badge(out, "downloads.json")["color"], "lightgrey")
        self.assertIn("Problems in the last run", (out / "stats" / "index.html").read_text())
        code, history, _ = self.run(self.source, "2026-12-01T12:00:00Z")
        self.assertEqual(code, 3)
        self.source.pages["100"] = version_page(31, 31, 11)
        code, history, out = self.run(self.source, "2026-12-01T18:00:00Z")
        self.assertEqual(code, 0)
        self.assertEqual(history["consecutive_failures"], 0)
        self.assertEqual(history["versions"]["100"]["external"], 1)
        self.assertEqual(badge(out, "downloads.json")["color"], "blue")

    def test_counts_never_go_down(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.pages["100"] = version_page(25, 25, 5)
        self.source.package = package_page(400)
        code, history, _ = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(history["versions"]["100"]["last"]["total"], 30)
        self.assertEqual(history["package_total"]["value"], 500)
        self.assertEqual(len(history["errors"]), 2)

    def test_version_limit_is_a_note_not_a_failure(self):
        code, history, out = self.run(self.source, "2026-12-01T00:00:00Z", "--max-versions", "1")
        self.assertEqual(code, 0)
        self.assertEqual(history["errors"], [])
        self.assertEqual(history["consecutive_failures"], 0)
        self.assertEqual(history["notes"], ["1 older version was not read (--max-versions 1); its last counts are kept"])
        self.assertEqual(badge(out, "downloads.json")["color"], "blue")
        self.assertIn("1 older version was not read", (self.run.dir / "summary.md").read_text())
        self.assertIn("<li>1 older version was not read", (out / "stats" / "index.html").read_text())

    def test_version_limit_bounds_the_versions_read_including_tracked_ones(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.versions_result.append(
            api_version("110", "2026-12-01T05:00:00Z", ["fff0000"], NEW_DIGEST))
        self.source.pages["110"] = version_page(6, 6, 6, NEW_DIGEST)
        self.source.page_reads.clear()
        code, history, _ = self.run(self.source, "2026-12-01T06:00:00Z", "--max-versions", "2")
        self.assertEqual(code, 0)
        self.assertEqual(sorted(self.source.page_reads), ["100", "90"])
        self.assertEqual(history["notes"], ["1 older version was not read (--max-versions 2); its last counts are kept"])
        self.source.page_reads.clear()
        self.source.versions_result[0]["tags"] = ["abc1234"]
        self.source.versions_result[2]["tags"] = ["def5678"]
        self.source.versions_result[4]["tags"] = ["fff0000", "latest", "v1.2.4-fork.1"]
        self.run(self.source, "2026-12-01T12:00:00Z", "--max-versions", "2")
        self.assertEqual(sorted(self.source.page_reads), ["100", "110"])

    def test_api_failure_falls_back_to_the_versions_page(self):
        self.source.versions_result = stats.FetchError("HTTP 403")
        self.source.listing = [{"id": "100", "digest": None, "created": None, "tags": ["v1.2.3-fork.1"]}]
        code, history, out = self.run(self.source, "2026-12-01T00:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(history["versions"]["100"]["baseline"]["total"], 30)
        self.assertEqual(badge(out, "latest-release.json")["message"], "v1.2.3-fork.1")

    def test_runs_failure_does_not_advance_any_version(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.runs_result["fork-build-image.yml"] = stats.FetchError("HTTP 500")
        self.source.pages["100"] = version_page(40, 40, 20)
        code, history, _ = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(history["versions"]["100"]["last"]["total"], 30)
        del self.source.runs_result["fork-build-image.yml"]
        _, history, _ = self.run(self.source, "2026-12-01T12:00:00Z")
        self.assertEqual(history["versions"]["100"]["external"], 10)

    def test_everything_down_writes_no_zeros(self):
        self.run(self.source, "2026-12-01T00:00:00Z")
        self.source.versions_result = stats.FetchError("timeout")
        self.source.listing = stats.FetchError("timeout")
        self.source.pages = {key: stats.FetchError("timeout") for key in self.source.pages}
        self.source.package = stats.FetchError("timeout")
        code, history, out = self.run(self.source, "2026-12-01T06:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(history["versions"]["100"]["last"]["total"], 30)
        self.assertEqual(history["package_total"]["value"], 500)
        self.assertEqual(badge(out, "latest-release.json")["message"], "v1.2.3-fork.1")

    def test_no_data_at_all(self):
        self.source.versions_result = stats.FetchError("timeout")
        self.source.listing = stats.FetchError("timeout")
        code, _, out = self.run(self.source, "2026-12-01T00:00:00Z")
        self.assertEqual(code, 2)
        self.assertEqual(badge(out, "downloads.json")["message"], "no data yet")

    def test_unreadable_previous_history_is_fatal(self):
        self.run.previous.write_text(json.dumps({"schema": 99}))
        code, _, out = self.run(self.source, "2026-12-01T00:00:00Z")
        self.assertEqual(code, 1)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
