import hashlib
import json
import os
import re
import sys
from typing import Any
from urllib.parse import urljoin
import getpass

import feedparser
import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from ftfy import fix_text

load_dotenv()

KEYWORDS = (
    "physiotherap",
    "physio",
    "mpt",
    "bpt",
    "occupational therap",
    "rehabilitation",
    "फिजियोथेरेपी",
    "फिजियो",
    "एमपीटी",
    "बीपीटी",
    "व्यावसायिक चिकित्सा",
    "पुनर्वास",
    "भौतिक चिकित्स",
)


def clean_text(text: str) -> str:
    """Repair mojibake and normalize Unicode while preserving Devanagari."""
    repaired = fix_text(text or "", normalization="NFC")
    repaired = re.sub(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f]", "", repaired)
    return re.sub(r"\s+", " ", repaired).strip()


DEFAULT_SOURCES = [
    # Replace/expand with verified RSS feeds or official recruitment pages
    {
        "name": "Example RSS Source",
        "organization": "Official Portal",
        "state": "India",
        "type": "rss",
        "url": "https://example.com/recruitment.rss",
    }
]


def env_required(name: str, prompt: bool = False) -> str:
    val = os.environ.get(name, "").strip()
    if not val and prompt:
        try:
            val = getpass.getpass(f"Enter {name}: ").strip()
        except (EOFError, KeyboardInterrupt):
            val = ""
    if not val:
        print(f"Missing required environment variable: {name}", file=sys.stderr)
        sys.exit(1)
    return val


def is_physio_relevant(text: str) -> bool:
    lowered = clean_text(text).lower()
    return any(k.lower() in lowered for k in KEYWORDS)


def normalize_url(url: str) -> str:
    return url.strip().split("#")[0]


def load_sources() -> list[dict[str, str]]:
    raw = os.environ.get("JOB_SOURCES_JSON", "").strip()
    if not raw:
        return DEFAULT_SOURCES
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        print(
            "Invalid JOB_SOURCES_JSON in .env (use a JSON array on one line). "
            "Using the default source.",
            file=sys.stderr,
        )
        return DEFAULT_SOURCES
    if not isinstance(parsed, list):
        raise ValueError("JOB_SOURCES_JSON must be a JSON array")
    return parsed


def supabase_headers(service_key: str) -> dict[str, str]:
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def fetch_existing_urls(supabase_url: str, service_key: str) -> set[str]:
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/govt_jobs"
    params = {"select": "source_url,apply_url", "limit": "5000"}
    resp = requests.get(endpoint, headers=supabase_headers(service_key), params=params, timeout=20)
    resp.raise_for_status()

    seen: set[str] = set()
    for row in resp.json():
        for key in ("source_url", "apply_url"):
            val = row.get(key)
            if val:
                seen.add(normalize_url(val))
    return seen


def parse_rss_source(source: dict[str, str]) -> list[dict[str, Any]]:
    feed = feedparser.parse(source["url"])
    items: list[dict[str, Any]] = []
    for entry in feed.entries:
        title = clean_text(entry.get("title") or "")
        link = normalize_url(entry.get("link") or "")
        summary = clean_text(BeautifulSoup(entry.get("summary") or "", "html.parser").get_text(" ", strip=True))
        if not title or not link:
            continue
        if not is_physio_relevant(f"{title} {summary}"):
            continue
        items.append(
            {
                "designation": title[:240],
                "organization": source["organization"],
                "state": source.get("state", "India"),
                "vacancies": None,
                "qualification": "See official notification",
                "salary_min": None,
                "salary_max": None,
                "pay_level": None,
                "last_date": None,
                "status": "OPEN",
                "notification_pdf_url": link if link.lower().endswith(".pdf") else None,
                "apply_url": link,
                "source_url": source["url"],
                "verification_status": "AWAITING_VERIFICATION",
            }
        )
    return items


def parse_html_source(source: dict[str, str]) -> list[dict[str, Any]]:
    resp = requests.get(
        source["url"],
        headers={"User-Agent": "PHYSIOPATH-Monitor/1.0 (+https://github.com)"},
        timeout=25,
    )
    resp.raise_for_status()
    soup = BeautifulSoup(resp.content, "html.parser")
    items: list[dict[str, Any]] = []

    for anchor in soup.find_all("a", href=True):
        text = clean_text(anchor.get_text(" ", strip=True))
        href = normalize_url(urljoin(source["url"], anchor["href"]))
        if len(text) < 8 or not is_physio_relevant(f"{text} {href}"):
            continue
        items.append(
            {
                "designation": text[:240],
                "organization": source["organization"],
                "state": source.get("state", "India"),
                "vacancies": None,
                "qualification": "See official notification",
                "salary_min": None,
                "salary_max": None,
                "pay_level": None,
                "last_date": None,
                "status": "OPEN",
                "notification_pdf_url": href if href.lower().endswith(".pdf") else None,
                "apply_url": href,
                "source_url": source["url"],
                "verification_status": "AWAITING_VERIFICATION",
            }
        )
    return items


def insert_jobs(supabase_url: str, service_key: str, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/govt_jobs"
    resp = requests.post(endpoint, headers=supabase_headers(service_key), json=rows, timeout=25)
    resp.raise_for_status()
    return len(rows)


def repair_existing_designations(supabase_url: str, service_key: str) -> int:
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/govt_jobs"
    headers = supabase_headers(service_key)
    resp = requests.get(
        endpoint,
        headers=headers,
        params={"select": "id,designation", "limit": "5000"},
        timeout=20,
    )
    resp.raise_for_status()

    repaired_count = 0
    for row in resp.json():
        original = row.get("designation") or ""
        repaired = clean_text(original)
        if repaired == original:
            continue
        update = requests.patch(
            endpoint,
            headers=headers,
            params={"id": f"eq.{row['id']}"},
            json={"designation": repaired[:240]},
            timeout=20,
        )
        update.raise_for_status()
        repaired_count += 1
    return repaired_count


def main() -> None:
    supabase_url = os.environ.get("SUPABASE_URL", "").strip()
    if not supabase_url:
        supabase_url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    if not supabase_url:
        print(
            "Missing required environment variable: SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL",
            file=sys.stderr,
        )
        sys.exit(1)

    service_key = env_required("SUPABASE_SERVICE_ROLE_KEY", prompt=True)

    repaired = repair_existing_designations(supabase_url, service_key)
    if repaired:
        print(f"Repaired {repaired} existing designation(s).")

    sources = load_sources()

    existing_urls = fetch_existing_urls(supabase_url, service_key)
    batch_seen: set[str] = set()
    new_rows: list[dict[str, Any]] = []

    for source in sources:
        source_type = source.get("type", "html").lower()
        try:
            candidates = (
                parse_rss_source(source) if source_type == "rss" else parse_html_source(source)
            )
        except Exception as exc:
            print(f"[WARN] Failed source {source.get('name', source['url'])}: {exc}", file=sys.stderr)
            continue

        for row in candidates:
            dedupe_key = normalize_url(row["apply_url"] or row["source_url"])
            digest = hashlib.sha256(f"{dedupe_key}|{row['designation']}".encode()).hexdigest()
            if dedupe_key in existing_urls or digest in batch_seen:
                continue
            batch_seen.add(digest)
            existing_urls.add(dedupe_key)
            new_rows.append(row)

    inserted = insert_jobs(supabase_url, service_key, new_rows)
    print(f"Inserted {inserted} new AWAITING_VERIFICATION job(s).")


if __name__ == "__main__":
    main()
