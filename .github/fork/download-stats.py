#!/usr/bin/env python3

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

SCHEMA = 2
PACKAGES = "allamiro-photos-server,immich-server-allamiro"
PRODUCT = "Allamiro Photos"
LOGO = Path(__file__).with_name("logo.svg")
CHANNEL_TAGS = ("latest", "main", "edge")
BUILD_WORKFLOW = "fork-build-image.yml"
RELEASE_TAG = re.compile(r"^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+?))?-fork\.(\d+)$")
DISPATCH_TITLE = re.compile(r"^Fork Build Image of (\S+)$")
COMMIT = re.compile(r"^[0-9a-f]{7,40}$")
NUMBER = re.compile(r"^\d{1,3}(?:,\d{3})*$|^\d+$")
MAX_INTERVALS = 400
MAX_RUNS = 500
RERUN_DAYS = 30


class FetchError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class ParseError(Exception):
    pass


def utc(value: str | None) -> dt.datetime | None:
    if not value:
        return None
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def iso(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_number(text: str, what: str) -> int:
    text = text.strip()
    if not NUMBER.match(text):
        raise ParseError(f"{what}: '{text[:40]}' is not a plain number")
    return int(text.replace(",", ""))


def parse_version_page(page: str, digest: str | None) -> dict[str, int]:
    if digest and digest not in page:
        raise ParseError(f"page does not mention {digest}")
    start = page.find(">Download activity<")
    if start < 0:
        raise ParseError("no 'Download activity' section")
    section = page[start : start + 6000]
    values = {}
    for key, label in (("total", "Total downloads"), ("last_30_days", "Last 30 days"), ("last_week", "Last week")):
        found = re.findall(
            r'<span class="[^"]*color-fg-muted[^"]*"\s*>\s*' + re.escape(label) + r'\s*</span\s*>\s*'
            r'<span class="[^"]*text-bold[^"]*"\s*>([^<]*)</span',
            section,
        )
        if len(found) != 1:
            raise ParseError(f"'{label}' found {len(found)} times")
        values[key] = parse_number(found[0], label)
    if not values["total"] >= values["last_30_days"] >= values["last_week"]:
        raise ParseError(f"inconsistent counts {values}")
    return values


def parse_package_page(page: str) -> int:
    found = re.findall(r'>\s*Total downloads\s*</span\s*>\s*<h3 title="([^"]*)"\s*>', page)
    if len(found) != 1:
        raise ParseError(f"package 'Total downloads' found {len(found)} times")
    return parse_number(found[0], "package total")


def parse_versions_listing(page: str, package: str) -> dict[str, list[str]]:
    versions: dict[str, list[str]] = {}
    for version_id, tag in re.findall(re.escape(package) + r'/(\d+)\?tag=([^"&\s]+)', page):
        tag = urllib.parse.unquote(tag)
        tags = versions.setdefault(version_id, [])
        if tag not in tags:
            tags.append(tag)
    return versions


def release_key(tag: str) -> tuple | None:
    match = RELEASE_TAG.match(tag)
    if not match:
        return None
    major, minor, patch, pre, fork = match.groups()
    return (int(major), int(minor), int(patch), 0 if pre else 1, prerelease_key(pre), int(fork))


def prerelease_key(pre: str | None) -> tuple:
    return tuple((0, int(part), "") if part.isdigit() else (1, 0, part) for part in (pre or "").split(".") if part)


def is_tracked_tag(tag: str) -> bool:
    return not tag.startswith("sha256-")


def is_published_channel(tags: list[str]) -> bool:
    return any(tag in CHANNEL_TAGS or release_key(tag) for tag in tags)


def humanize(value: int) -> str:
    if value < 1000:
        return str(value)
    units = ((1_000, "k"), (1_000_000, "M"), (1_000_000_000, "G"))
    for divisor, suffix in units:
        scaled = value / divisor
        text = f"{scaled:.1f}" if scaled < 10 else f"{scaled:.0f}"
        if float(text) < 1000 or suffix == units[-1][1]:
            return text.removesuffix(".0") + suffix
    return str(value)


class Http:
    def __init__(self, user_agent: str, token: str | None, delay: float, timeout: float, attempts: int,
                 sleep: Callable[[float], None] = time.sleep):
        self.user_agent = user_agent
        self.token = token
        self.delay = delay
        self.timeout = timeout
        self.attempts = attempts
        self.sleep = sleep
        self.requests = 0

    def get(self, url: str, api: bool = False) -> tuple[str, dict[str, str]]:
        headers = {"User-Agent": self.user_agent}
        if api:
            headers["Accept"] = "application/vnd.github+json"
            headers["X-GitHub-Api-Version"] = "2022-11-28"
            if self.token:
                headers["Authorization"] = f"Bearer {self.token}"
        else:
            headers["Accept"] = "text/html"
        last_error = ""
        for attempt in range(1, self.attempts + 1):
            if self.requests:
                self.sleep(self.delay)
            self.requests += 1
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=self.timeout) as response:
                    body = response.read(8 * 1024 * 1024).decode("utf-8", "replace")
                    return body, {k.lower(): v for k, v in response.headers.items()}
            except urllib.error.HTTPError as error:
                last_error = f"HTTP {error.code}"
                if error.code not in (429, 500, 502, 503, 504):
                    raise FetchError(f"{url}: {last_error}", error.code) from None
                retry_after = error.headers.get("Retry-After", "")
                wait = int(retry_after) if retry_after.isdigit() else 2 ** attempt
            except (urllib.error.URLError, TimeoutError, OSError) as error:
                last_error = str(getattr(error, "reason", error))
                wait = 2 ** attempt
            if attempt < self.attempts:
                self.sleep(min(wait, 60))
        raise FetchError(f"{url}: {last_error} after {self.attempts} attempts")


class Source:
    def __init__(self, http: Http, owner: str, repository: str, max_api_pages: int):
        self.http = http
        self.owner = owner
        self.repository = repository
        self.max_api_pages = max_api_pages

    def package_url(self, package: str) -> str:
        return f"https://github.com/{self.repository}/pkgs/container/{package}"

    def versions(self, package: str) -> list[dict[str, Any]]:
        quoted = urllib.parse.quote(package, safe="")
        result = []
        for page in range(1, self.max_api_pages + 1):
            body, _ = self.http.get(
                f"https://api.github.com/users/{self.owner}/packages/container/{quoted}/versions?per_page=100&page={page}",
                api=True,
            )
            items = json.loads(body)
            if not isinstance(items, list):
                raise FetchError("versions API did not return a list")
            for item in items:
                result.append({
                    "id": str(item["id"]),
                    "digest": item.get("name"),
                    "created": item.get("created_at"),
                    "tags": list(item.get("metadata", {}).get("container", {}).get("tags", [])),
                })
            if len(items) < 100:
                return result
        raise FetchError(f"more than {self.max_api_pages} pages of versions")

    def versions_from_listing(self, package: str) -> list[dict[str, Any]]:
        found: dict[str, list[str]] = {}
        for page in range(1, self.max_api_pages + 1):
            body, _ = self.http.get(f"{self.package_url(package)}/versions?filters%5Bversion_type%5D=tagged&page={page}")
            listed = parse_versions_listing(body, package)
            new = {k: v for k, v in listed.items() if k not in found}
            if not new:
                break
            found.update(new)
        return [{"id": k, "digest": None, "created": None, "tags": v} for k, v in found.items()]

    def version_page(self, package: str, version_id: str) -> str:
        return self.http.get(f"{self.package_url(package)}/{version_id}")[0]

    def package_page(self, package: str) -> str:
        return self.http.get(self.package_url(package))[0]

    def runs(self, workflow: str, since: dt.datetime) -> list[dict[str, Any]]:
        result = []
        created = urllib.parse.quote(f">={since.strftime('%Y-%m-%dT%H:%M:%SZ')}")
        for page in range(1, self.max_api_pages + 1):
            body, _ = self.http.get(
                f"https://api.github.com/repos/{self.repository}/actions/workflows/{workflow}/runs"
                f"?per_page=100&page={page}&created={created}",
                api=True,
            )
            runs = json.loads(body).get("workflow_runs", [])
            for run in runs:
                result.append({
                    "id": run["id"],
                    "workflow": workflow,
                    "created": run.get("created_at"),
                    "attempt": run.get("run_attempt", 1),
                    "start": run.get("run_started_at") or run.get("created_at"),
                    "end": run.get("updated_at") if run.get("status") == "completed" else None,
                    "head_sha": run.get("head_sha", ""),
                    "head_branch": run.get("head_branch") or "",
                    "event": run.get("event", ""),
                    "title": run.get("display_title") or "",
                    "url": run.get("html_url", ""),
                })
            if len(runs) < 100:
                return result
        raise FetchError(f"more than {self.max_api_pages} pages of {workflow} runs")


def tags_at(version: dict[str, Any], when: dt.datetime) -> list[str]:
    history = version.get("tag_history") or [{"at": None, "tags": version.get("tags", [])}]
    current = history[0]["tags"]
    for entry in history:
        at = utc(entry["at"])
        if at is None or at <= when:
            current = entry["tags"]
    return current


def tags_during(version: dict[str, Any], start: dt.datetime, end: dt.datetime) -> set[str]:
    held = set(tags_at(version, start)) | set(version.get("tags", []))
    for entry in version.get("tag_history") or []:
        at = utc(entry["at"])
        if at is not None and start < at <= end:
            held.update(entry["tags"])
    return held


def sanitize_tag(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "-", name).lstrip(".-")[:128]


def run_names(run: dict[str, Any]) -> set[str]:
    names = set()
    if run.get("head_sha"):
        names.add(run["head_sha"][:7])
    refs = [run.get("head_branch") or ""]
    dispatched = DISPATCH_TITLE.match(run.get("title") or "")
    if dispatched:
        refs.append(dispatched.group(1))
    for ref in refs:
        ref = ref.removeprefix("refs/heads/").removeprefix("refs/tags/")
        if not ref:
            continue
        names.update({ref, sanitize_tag(ref)})
        if COMMIT.match(ref):
            names.add(ref[:7])
    return names


def own_windows(version: dict[str, Any], runs: list[dict[str, Any]], config: argparse.Namespace,
                now: dt.datetime) -> list[tuple[dt.datetime, dt.datetime, str]]:
    windows = []
    created = utc(version.get("created"))
    if created:
        windows.append((created, created + dt.timedelta(hours=config.window_hours), "publish window"))
    for run in runs:
        start = utc(run["start"])
        if start is None:
            continue
        end = utc(run["end"]) or now
        targets = bool(run_names(run) & tags_during(version, start, end))
        if not targets and run["workflow"] == BUILD_WORKFLOW:
            targets = any(tag in CHANNEL_TAGS for tag in tags_at(version, start))
        if targets:
            windows.append((
                start + dt.timedelta(minutes=config.run_lead_minutes),
                end + dt.timedelta(minutes=config.run_slack_minutes),
                f"run {run['id']}",
            ))
    return windows


def attribute(version_id: str, version: dict[str, Any], start: dt.datetime, end: dt.datetime, delta: int,
              runs: list[dict[str, Any]], own_pulls: list[dict[str, Any]], config: argparse.Namespace,
              now: dt.datetime) -> dict[str, Any]:
    interval = {"from": iso(start), "to": iso(end), "delta": delta, "ours": 0, "external": 0, "reason": ""}
    if delta <= 0:
        return interval
    for window_start, window_end, reason in own_windows(version, runs, config, now):
        if window_start <= end and window_end > start:
            interval.update(ours=delta, reason=reason)
            return interval
    listed = sum(
        int(pull["count"]) for pull in own_pulls
        if str(pull["version_id"]) == version_id and start < utc(pull["at"]) <= end
    )
    ours = min(listed, delta)
    interval.update(ours=ours, external=delta - ours, reason="listed own pulls" if ours else "")
    return interval


def empty_history(now: dt.datetime, config: argparse.Namespace) -> dict[str, Any]:
    return {
        "schema": SCHEMA,
        "repository": config.repository,
        "packages": {},
        "tracking_started": iso(now),
        "updated": None,
        "consecutive_failures": 0,
        "errors": [],
        "runs": [],
        "runs_checked": None,
    }


def empty_package() -> dict[str, Any]:
    return {"package_total": None, "versions": {}}


def upgrade(history: dict[str, Any]) -> dict[str, Any]:
    if history.get("schema") == 1 and isinstance(history.get("package"), str):
        package = history.pop("package")
        history["packages"] = {
            package: {"package_total": history.pop("package_total", None), "versions": history.pop("versions", {})},
        }
        history["schema"] = SCHEMA
    if history.get("schema") != SCHEMA or not isinstance(history.get("packages"), dict):
        raise ValueError("previous history has an unknown schema")
    return history


def is_unpublished(state: dict[str, Any], error: Exception) -> bool:
    return isinstance(error, FetchError) and error.status == 404 and not state.get("package_total") and not any(
        version.get("last") for version in state["versions"].values())


def read_runs(history: dict[str, Any], source: Source, now: dt.datetime, config: argparse.Namespace,
              errors: list[str]) -> list[dict[str, Any]] | None:
    runs_checked = utc(history.get("runs_checked")) or utc(history["updated"]) or now
    since = runs_checked - dt.timedelta(days=RERUN_DAYS + 1)
    runs: list[dict[str, Any]] = []
    for workflow in config.own_workflows:
        try:
            runs.extend(source.runs(workflow, since))
        except (FetchError, ValueError, KeyError) as error:
            errors.append(f"runs of {workflow}: {error}")
            return None
    known = {run["id"]: run for run in history.get("runs", [])}
    known.update({run["id"]: run for run in runs})
    history["runs"] = sorted(known.values(), key=lambda run: run["start"] or "")[-MAX_RUNS:]
    history["runs_checked"] = iso(now)
    return history["runs"]


def update(history: dict[str, Any], source: Source, now: dt.datetime, config: argparse.Namespace,
           own_pulls: list[dict[str, Any]]) -> list[str]:
    errors: list[str] = []
    notes: list[str] = []
    runs = read_runs(history, source, now, config, errors)
    history["packages"] = {package: history["packages"].get(package) or empty_package() for package in config.packages}
    for package in config.packages:
        state = history["packages"][package]
        package_errors: list[str] = []
        unpublished = update_package(package, state, history, source, now, config, own_pulls, runs,
                                     package_errors, notes)
        if unpublished:
            notes.append(f"{package} is not published or not public yet; its downloads are counted once it can be read")
        else:
            errors.extend(f"{package}: {error}" for error in package_errors)

    history["updated"] = iso(now)
    history["errors"] = errors
    history["notes"] = notes
    history["consecutive_failures"] = history.get("consecutive_failures", 0) + 1 if errors else 0
    history["config"] = {
        "window_hours": config.window_hours,
        "run_lead_minutes": config.run_lead_minutes,
        "run_slack_minutes": config.run_slack_minutes,
        "own_workflows": config.own_workflows,
    }
    return errors


def update_package(package: str, state: dict[str, Any], history: dict[str, Any], source: Source, now: dt.datetime,
                   config: argparse.Namespace, own_pulls: list[dict[str, Any]], runs: list[dict[str, Any]] | None,
                   errors: list[str], notes: list[str]) -> bool:
    versions: dict[str, Any] = state["versions"]
    tracking_started = utc(history["tracking_started"])

    package_html: str | None = None
    package_error: Exception | None = None
    try:
        package_html = source.package_page(package)
    except FetchError as error:
        if is_unpublished(state, error):
            return True
        package_error = error

    try:
        listed = source.versions(package)
    except (FetchError, ValueError, KeyError) as error:
        errors.append(f"versions API: {error}")
        try:
            listed = source.versions_from_listing(package)
            if not listed:
                raise ParseError("no tagged versions on the versions page")
        except (FetchError, ParseError) as fallback_error:
            errors.append(f"versions page: {fallback_error}")
            listed = []

    by_id = {item["id"]: item for item in listed}
    candidates = {item["id"]: item["tags"] for item in listed if any(is_tracked_tag(tag) for tag in item["tags"])}
    for version_id, version in versions.items():
        if version_id not in candidates and (not listed or version_id in by_id):
            candidates[version_id] = by_id[version_id]["tags"] if version_id in by_id else version.get("tags", [])
    ordered = sorted(candidates, key=lambda version_id: (is_published_channel(candidates[version_id]), int(version_id)),
                     reverse=True)
    wanted_ids = ordered[: config.max_versions]
    skipped = len(ordered) - len(wanted_ids)
    if skipped:
        notes.append(
            f"{package}: {skipped} older version{'s were' if skipped > 1 else ' was'} not read (--max-versions {config.max_versions}); "
            f"{'their' if skipped > 1 else 'its'} last counts are kept"
        )

    for version_id in wanted_ids:
        item = by_id.get(version_id)
        version = versions.get(version_id)
        if item:
            if version is None:
                version = {"created": item["created"], "digest": item["digest"], "tags": [], "tag_history": []}
            version["created"] = item["created"] or version.get("created")
            version["digest"] = item["digest"] or version.get("digest")
            if sorted(item["tags"]) != sorted(version.get("tags", [])):
                version["tags"] = sorted(item["tags"])
                version.setdefault("tag_history", []).append({"at": iso(now), "tags": version["tags"]})
        if version is None:
            continue
        if runs is None:
            continue
        try:
            counts = parse_version_page(source.version_page(package, version_id), version.get("digest"))
        except (FetchError, ParseError) as error:
            errors.append(f"version {version_id} ({', '.join(version.get('tags', [])) or 'untagged'}): {error}")
            versions.setdefault(version_id, version)
            continue
        last = version.get("last")
        if last and counts["total"] < last["total"]:
            errors.append(f"version {version_id}: total went down from {last['total']} to {counts['total']}; kept {last['total']}")
            versions.setdefault(version_id, version)
            continue
        observation = {**counts, "at": iso(now)}
        if last is None:
            created = utc(version.get("created"))
            if created is not None and created >= tracking_started:
                version["baseline"] = {"total": 0, "at": iso(created)}
                last = {"total": 0, "at": iso(created)}
            else:
                version["baseline"] = {"total": counts["total"], "at": iso(now)}
                version.update(ours=0, external=0, intervals=[], last=observation)
                versions[version_id] = version
                continue
            version.update(ours=0, external=0, intervals=[])
        interval = attribute(version_id, version, utc(last["at"]), now, counts["total"] - last["total"],
                             runs, own_pulls, config, now)
        if interval["delta"] > 0:
            version["intervals"] = (version.get("intervals", []) + [interval])[-MAX_INTERVALS:]
            version["ours"] = version.get("ours", 0) + interval["ours"]
            version["external"] = version.get("external", 0) + interval["external"]
        version["last"] = observation
        versions[version_id] = version

    try:
        if package_html is None:
            raise package_error or FetchError("package page not read")
        total = parse_package_page(package_html)
        previous = state.get("package_total")
        if previous and total < previous["value"]:
            errors.append(f"package total went down from {previous['value']} to {total}; kept {previous['value']}")
        else:
            state["package_total"] = {"value": total, "at": iso(now)}
    except (FetchError, ParseError) as error:
        errors.append(f"package page: {error}")
    return False


def summarize(history: dict[str, Any]) -> dict[str, Any]:
    rows = []
    packages = {}
    for package, state in history["packages"].items():
        package_rows = package_summary(package, state)
        rows += package_rows
        packages[package] = {
            "external": sum(row["external"] for row in package_rows),
            "ours": sum(row["ours"] for row in package_rows),
            "before_tracking": sum(row["before_tracking"] for row in package_rows),
            "total": (state.get("package_total") or {}).get("value"),
            "rows": package_rows,
        }
    releases = [row for row in rows if row["release"]]
    stable = [row["release"] for row in releases if release_key(row["release"])[3]]
    newest = max(stable or [row["release"] for row in releases], key=release_key, default=None)
    totals = [package["total"] for package in packages.values() if package["total"] is not None]
    if any(package["total"] is None and package["rows"] for package in packages.values()):
        totals = []
    return {
        "rows": rows,
        "packages": packages,
        "external": sum(row["external"] for row in rows),
        "ours": sum(row["ours"] for row in rows),
        "before_tracking": sum(row["before_tracking"] for row in rows),
        "release_external": sum(row["external"] for row in releases),
        "newest_release": newest,
        "package_total": sum(totals) if totals else None,
    }


def package_summary(package: str, state: dict[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for version_id, version in state["versions"].items():
        if not version.get("last"):
            continue
        tags = [tag for tag in version.get("tags", []) if is_tracked_tag(tag)]
        held = set(tags).union(*(entry["tags"] for entry in version.get("tag_history") or []))
        releases = sorted((tag for tag in held if release_key(tag)), key=release_key)
        rows.append({
            "package": package,
            "id": version_id,
            "tags": tags,
            "release": releases[-1] if releases else None,
            "created": version.get("created"),
            "total": version["last"]["total"],
            "before_tracking": version.get("baseline", {}).get("total", 0),
            "ours": version.get("ours", 0),
            "external": version.get("external", 0),
            "last_week": version["last"].get("last_week"),
            "at": version["last"]["at"],
        })
    rows.sort(key=lambda row: (row["created"] or "", int(row["id"])), reverse=True)
    return rows


def badge(label: str, message: str, color: str) -> dict[str, Any]:
    return {"schemaVersion": 1, "label": label, "message": message, "color": color}


def write_outputs(history: dict[str, Any], out: Path, config: argparse.Namespace) -> dict[str, Any]:
    summary = summarize(history)
    since = history["tracking_started"][:10]
    stale = bool(history.get("errors"))
    badges = out / "badges"
    stats = out / "stats"
    badges.mkdir(parents=True, exist_ok=True)
    stats.mkdir(parents=True, exist_ok=True)

    def count_badge(label: str, value: int) -> dict[str, Any]:
        if not summary["rows"]:
            return badge(label, "no data yet", "lightgrey")
        return badge(label, f"~{humanize(value)} since {since}", "lightgrey" if stale else "blue")

    newest = summary["newest_release"]
    upstream = None
    if newest:
        major, minor, patch, pre, _ = RELEASE_TAG.match(newest).groups()
        upstream = f"v{major}.{minor}.{patch}" + (f"-{pre}" if pre else "")
    files = {
        badges / "downloads.json": count_badge("image downloads (users)", summary["external"]),
        badges / "releases-downloads.json": count_badge("release downloads (users)", summary["release_external"]),
        badges / "latest-release.json": badge("release", newest or "none", "blue" if newest else "lightgrey"),
        badges / "upstream-base.json": badge("upstream base", upstream or "unknown", "informational" if upstream else "lightgrey"),
        stats / "history.json": history,
    }
    for path, content in files.items():
        path.write_text(json.dumps(content, indent=1 if path.name == "history.json" else None, sort_keys=True) + "\n")
    (stats / "logo.svg").write_bytes(LOGO.read_bytes())
    (stats / "index.html").write_text(render_html(history, summary, config))
    (out / "index.html").write_text(
        f'<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>{PRODUCT} image downloads</title>'
        '<link rel="icon" type="image/svg+xml" href="stats/logo.svg">'
        '<meta http-equiv="refresh" content="0; url=stats/"></head>'
        f'<body><a href="stats/">{PRODUCT} image download stats</a></body></html>\n'
    )
    return summary


def fmt(value: int | None) -> str:
    return "" if value is None else f"{value:,}"


def render_rows(package_rows: list[dict[str, Any]]) -> list[list[str]]:
    rows = []
    for row in package_rows:
        rows.append([
            ", ".join(row["tags"]) or f"(untagged, id {row['id']})",
            (row["created"] or "")[:10],
            fmt(row["total"]),
            fmt(row["before_tracking"]),
            fmt(row["ours"]),
            fmt(row["external"]),
            fmt(row["last_week"]),
        ])
    return rows


HEADERS = ["Tags", "Published", "Total", "Before tracking", "Ours", "External", "Last 7 days"]


def image_name(config: argparse.Namespace, package: str) -> str:
    return f"ghcr.io/{config.owner.lower()}/{package}"


def render_markdown(history: dict[str, Any], summary: dict[str, Any], config: argparse.Namespace) -> str:
    since = history["tracking_started"][:16].replace("T", " ")
    lines = [
        f"### {PRODUCT} image downloads",
        "",
        (
            f"External (estimate) since {since} UTC: **{summary['external']:,}**; ours: {summary['ours']:,}; "
            f"before tracking: {summary['before_tracking']:,}; all-time total of every package: "
            f"{fmt(summary['package_total']) or 'unknown'}."
        ),
    ]
    for package, numbers in summary["packages"].items():
        lines += [
            "",
            f"#### {image_name(config, package)}",
            "",
            (
                f"External: {numbers['external']:,}; ours: {numbers['ours']:,}; before tracking: "
                f"{numbers['before_tracking']:,}; package all-time total: {fmt(numbers['total']) or 'unknown'}."
            ),
            "",
            "| " + " | ".join(HEADERS) + " |",
            "|" + "|".join(["---"] + ["---"] + ["---:"] * 5) + "|",
        ]
        lines += ["| " + " | ".join(cell.replace("|", "\\|") for cell in row) + " |" for row in render_rows(numbers["rows"])]
    if history.get("errors"):
        lines += ["", "Problems in this run (previous values kept):", ""]
        lines += [f"- {error}" for error in history["errors"]]
    if history.get("notes"):
        lines += ["", "Notes:", ""]
        lines += [f"- {note}" for note in history["notes"]]
    return "\n".join(lines) + "\n"


def render_html(history: dict[str, Any], summary: dict[str, Any], config: argparse.Namespace) -> str:
    e = html.escape
    since = history["tracking_started"][:16].replace("T", " ")
    updated = (history.get("updated") or "")[:16].replace("T", " ")
    package_total = summary["package_total"]
    repo_url = f"https://github.com/{config.repository}"
    head = "".join(f'<th{" class=num" if index >= 2 else ""} scope="col">{e(header)}</th>' for index, header in enumerate(HEADERS))
    sections = []
    for package, numbers in summary["packages"].items():
        body_rows = "\n".join(
            "<tr>" + "".join(
                f'<td{" class=num" if index >= 2 else ""} data-label="{e(HEADERS[index])}">{e(cell)}</td>'
                for index, cell in enumerate(row)
            ) + "</tr>"
            for row in render_rows(numbers["rows"])
        ) or f'<tr><td colspan="{len(HEADERS)}">No versions read yet.</td></tr>'
        sections.append(
            f'<h2><code>{e(image_name(config, package))}</code></h2>\n'
            f'<p class="muted">External ~{numbers["external"]:,} · ours {numbers["ours"]:,} · '
            f'before tracking {numbers["before_tracking"]:,} · all-time total {fmt(numbers["total"]) or "unknown"}</p>\n'
            f'<div class="table">\n<table>\n<thead><tr>{head}</tr></thead>\n<tbody>\n{body_rows}\n</tbody>\n</table>\n</div>'
        )
    sections_html = "\n".join(sections)
    several = len(summary["packages"]) > 1
    sum_note = " The numbers below add up every name." if several else ""
    names_note = (
        "<li>The image is published under more than one name with the same content. Each name has its own counter, "
        "and a pull counts only under the name it used, so the sums above count each pull once.</li>\n"
    ) if several else ""
    names = " and ".join(f"<code>{e(image_name(config, package))}</code>" for package in summary["packages"])
    problems = ""
    if history.get("errors"):
        items = "".join(f"<li>{e(error)}</li>" for error in history["errors"])
        problems = f'<section class="problems"><h2>Problems in the last run</h2><p>Previous values were kept.</p><ul>{items}</ul></section>'
    if history.get("notes"):
        items = "".join(f"<li>{e(note)}</li>" for note in history["notes"])
        problems += f'<section><h2>Notes</h2><ul>{items}</ul></section>'
    window = config.window_hours
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{PRODUCT} image downloads</title>
<link rel="icon" type="image/svg+xml" href="logo.svg">
<style>
:root {{ color-scheme: light dark; --bg: #ffffff; --fg: #1f2328; --muted: #59636e; --line: #d1d9e0; --card: #f6f8fa; --accent: #0969da; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg: #0d1117; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --card: #151b23; --accent: #4493f8; }} }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }}
main {{ max-width: 960px; margin: 0 auto; padding: 32px 16px 48px; }}
h1 {{ display: flex; align-items: flex-start; gap: 8px; font-size: 24px; line-height: 1.25; margin: 0 0 4px; }}
h1 img {{ flex: none; margin-block: calc((1lh - 32px) / 2); }}
h2 {{ font-size: 18px; margin: 32px 0 8px; }}
p {{ margin: 0 0 12px; }}
a {{ color: var(--accent); }}
.muted {{ color: var(--muted); }}
.cards {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin: 24px 0; }}
.card {{ background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 16px; }}
.card .value {{ font-size: 28px; font-weight: 600; font-variant-numeric: tabular-nums; }}
.card .label {{ color: var(--muted); font-size: 14px; }}
.table {{ overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; }}
table {{ border-collapse: collapse; width: 100%; font-size: 14px; }}
th, td {{ padding: 8px 12px; border-bottom: 1px solid var(--line); text-align: left; white-space: nowrap; }}
tr:last-child td {{ border-bottom: 0; }}
th {{ background: var(--card); font-weight: 600; }}
.num {{ text-align: right; font-variant-numeric: tabular-nums; }}
.problems {{ border: 1px solid #d1242f; border-radius: 8px; padding: 0 16px 8px; margin-top: 24px; }}
ul {{ margin: 0 0 12px; padding-left: 24px; }}
@media (max-width: 640px) {{
  thead {{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }}
  table, tbody, tr, td {{ display: block; }}
  tr {{ padding: 8px 0; border-bottom: 1px solid var(--line); }}
  tr:last-child {{ border-bottom: 0; }}
  td {{ display: flex; justify-content: space-between; gap: 16px; padding: 4px 12px; border: 0; white-space: normal; text-align: right; }}
  td:first-child {{ font-weight: 600; text-align: left; }}
  td[data-label]::before {{ content: attr(data-label); color: var(--muted); font-weight: 400; text-align: left; }}
  td:first-child::before {{ content: none; }}
}}
</style>
</head>
<body>
<main>
<h1><img src="logo.svg" alt="" width="32" height="32">{PRODUCT} image downloads</h1>
<p class="muted">{names}: the server image of {PRODUCT}, an unofficial fork of Immich built from <a href="{e(repo_url)}">{e(config.repository)}</a>.{sum_note} Updated {e(updated)} UTC.</p>
<div class="cards">
<div class="card"><div class="value">~{summary['external']:,}</div><div class="label">by other people since {e(since)} UTC (estimate)</div></div>
<div class="card"><div class="value">{summary['ours']:,}</div><div class="label">by the fork's own workflows and checks since then</div></div>
<div class="card"><div class="value">{fmt(package_total) or "unknown"}</div><div class="label">all-time total of every version, everyone included</div></div>
</div>
{sections_html}
{problems}
<h2>How this is counted</h2>
<ul>
<li>GitHub counts every manifest request for a version as a download. The numbers come from the package's public pages, read every 6 hours and after each image build.</li>
<li>Ours: growth seen within {window:g} hours after a version was published, during an image build that checked it, or a pull the owner listed. External: all other growth since tracking started.</li>
<li>A reading that overlaps a build is counted as ours, so external can be low; unlisted manual pulls by the owner make it high.</li>
<li>Before tracking: the count at the first reading, not split.</li>
<li>Last 7 days and the all-time total include everyone. The all-time total also counts the per-platform images and attestations.</li>
{names_note}</ul>
<p class="muted"><a href="history.json">history.json</a> · <a href="{e(repo_url)}">Repository</a> · <a href="{e(repo_url)}/releases">Releases</a></p>
<p class="muted">{PRODUCT} is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team.</p>
</main>
</body>
</html>
"""


def load_own_pulls(path: Path | None) -> list[dict[str, Any]]:
    if not path or not path.exists():
        return []
    entries = json.loads(path.read_text())
    for entry in entries:
        if not str(entry["version_id"]).isdigit() or int(entry["count"]) < 0 or utc(entry["at"]) is None:
            raise ValueError(f"bad own pull entry {entry}")
    return entries


def parse_args(argv: list[str]) -> argparse.Namespace:
    env = os.environ.get
    parser = argparse.ArgumentParser(description="Download statistics for the fork's container image.")
    parser.add_argument("--owner", default=env("STATS_OWNER", "allamiro"))
    parser.add_argument("--package", dest="packages", action="append",
                        help="container package to read; repeat for several (default: STATS_PACKAGES)")
    parser.add_argument("--repository", default=env("GITHUB_REPOSITORY", "allamiro/immich"))
    parser.add_argument("--previous", type=Path, help="history.json of the last run; missing file starts tracking")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--own-pulls", type=Path, default=Path(__file__).with_name("download-stats-own-pulls.json"))
    parser.add_argument("--window-hours", type=float, default=float(env("STATS_WINDOW_HOURS", "3")))
    parser.add_argument("--run-lead-minutes", type=float, default=float(env("STATS_RUN_LEAD_MINUTES", "5")))
    parser.add_argument("--run-slack-minutes", type=float, default=float(env("STATS_RUN_SLACK_MINUTES", "10")))
    parser.add_argument("--own-workflows", default=env("STATS_OWN_WORKFLOWS", BUILD_WORKFLOW))
    parser.add_argument("--failure-threshold", type=int, default=int(env("STATS_FAILURE_THRESHOLD", "2")))
    parser.add_argument("--max-versions", type=int, default=100)
    parser.add_argument("--max-api-pages", type=int, default=10)
    parser.add_argument("--delay", type=float, default=1.0, help="seconds between requests")
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--attempts", type=int, default=4)
    parser.add_argument("--now", help="ISO time to use instead of the clock (tests)")
    parser.add_argument("--summary", type=Path, default=Path(env("GITHUB_STEP_SUMMARY")) if env("GITHUB_STEP_SUMMARY") else None)
    args = parser.parse_args(argv)
    args.own_workflows = [name.strip() for name in args.own_workflows.split(",") if name.strip()]
    if not args.packages:
        args.packages = [name.strip() for name in env("STATS_PACKAGES", PACKAGES).split(",") if name.strip()]
    return args


def run(config: argparse.Namespace, source: Source | None = None) -> int:
    now = utc(config.now) if config.now else dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    try:
        own_pulls = load_own_pulls(config.own_pulls)
        if config.previous and config.previous.exists():
            history = upgrade(json.loads(config.previous.read_text()))
            dropped = sorted(set(history["packages"]) - set(config.packages))
            if dropped:
                raise ValueError(f"previous history has packages that are no longer read: {', '.join(dropped)}")
        else:
            history = empty_history(now, config)
    except (ValueError, KeyError, OSError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    if source is None:
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
        http = Http(f"{config.repository} download-stats (+https://github.com/{config.repository})", token,
                    config.delay, config.timeout, config.attempts)
        source = Source(http, config.owner, config.repository, config.max_api_pages)
    errors = update(history, source, now, config, own_pulls)
    summary = write_outputs(history, config.out, config)
    markdown = render_markdown(history, summary, config)
    if config.summary:
        with config.summary.open("a") as handle:
            handle.write(markdown)
    else:
        print(markdown)
    for note in history.get("notes", []):
        print(f"::notice::{note}", file=sys.stderr)
    for error in errors:
        print(f"::warning::{error}", file=sys.stderr)
    if not errors:
        return 0
    if history["consecutive_failures"] >= config.failure_threshold:
        print(f"::error::numbers could not be read in {history['consecutive_failures']} runs in a row", file=sys.stderr)
        return 3
    return 2


if __name__ == "__main__":
    sys.exit(run(parse_args(sys.argv[1:])))
