import getpass
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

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
    "master of physiotherapy",
    "bpt",
    "rehabilitation",
    "फिजियोथेरेपी",
    "फिजियो",
    "एमपीटी",
    "बीपीटी",
    "पुनर्वास",
    "भौतिक चिकित्स",
)

INSTITUTION_KEYWORDS = (
    "college",
    "university",
    "institute",
    "school",
    "academy",
    "hospital",
    "medical",
    "campus",
    "centre",
    "center",
    "faculty",
    "department",
)

NON_COLLEGE_PREFIXES = (
    "neurology",
    "cardiology",
    "physiotherapy",
    "orthopedics",
    "dermatology",
    "radiology",
    "anatomy",
    "physiology",
    "pathology",
    "kannada",
    "hindi",
    "english",
    "arunachal pradesh",
    "east sikkim",
)

NOTICE_PATTERNS = (
    r"\bcourses?\s*-\s*20\d{2}\b",
    r"\bpost\s+baccalaureate\b",
    r"\bcounsel(?:l)?ing\b",
    r"\bseat\s+matrix\b",
    r"\bprospectus\b",
    r"\bbrochure\b",
    r"\bnotification\b",
    r"\bapplication\s+form\b",
    r"\bm\.?sc\s+nursing\s*/\s*mpt\b",
)

DIRECTORY_PATH_RE = re.compile(
    r"/(?:master-of-physiotherapy|physiotherapy|bpt|mpt)/[^/?#]*-(?:colleges|universities|institutes)(?:/|$)",
    re.IGNORECASE,
)

DEFAULT_SOURCES = [
    {
        "name": "Example MPT Admissions Feed",
        "organization": "Official University Portal",
        "state": "India",
        "type": "Government",
        "source_type": "rss",
        "url": "https://example.com/mpt-admissions.rss",
        "entrance_exam": None,
        "academic_session": None,
    }
]


def clean_text(text: str) -> str:
    """Repair mojibake and normalize Unicode while preserving Devanagari."""
    repaired = fix_text(text or "", normalization="NFC")
    repaired = re.sub(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f]", "", repaired)
    return re.sub(r"\s+", " ", repaired).strip()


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


class SourceFetchError(RuntimeError):
    pass


def cache_path_for_url(url: str) -> Path:
    digest = hashlib.sha256(normalize_url(url).encode("utf-8")).hexdigest()
    return Path(".cache") / "mpt_sources" / f"{digest}.txt"


def read_stale_cache(url: str) -> str | None:
    if os.environ.get("ALLOW_STALE_SOURCE_CACHE", "0") != "1":
        return None
    path = cache_path_for_url(url)
    try:
        content = path.read_text(encoding="utf-8")
        return content if content.strip() else None
    except (OSError, UnicodeDecodeError):
        return None


def write_source_cache(url: str, content: str) -> None:
    if os.environ.get("ALLOW_STALE_SOURCE_CACHE", "0") != "1" or not content:
        return
    path = cache_path_for_url(url)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    except OSError:
        pass


def browser_headers(source_url: str) -> dict[str, str]:
    return {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,hi;q=0.8",
        "Upgrade-Insecure-Requests": "1",
        "Referer": source_url,
    }


def fetch_with_curl(url: str) -> str:
    try:
        from curl_cffi import requests as curl_requests
    except ImportError as exc:
        raise SourceFetchError("curl_cffi is not installed") from exc

    resp = curl_requests.get(url, impersonate="chrome", timeout=30)
    resp.raise_for_status()
    return resp.text


def fetch_with_playwright(url: str) -> str:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise SourceFetchError(
            "playwright is not installed; run 'python -m playwright install chromium'"
        ) from exc

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            context = browser.new_context(
                user_agent=browser_headers(url)["User-Agent"],
                locale="en-US",
                extra_http_headers={
                    "Accept-Language": "en-US,en;q=0.9,hi;q=0.8",
                    "Upgrade-Insecure-Requests": "1",
                    "Referer": url,
                },
            )
            page = context.new_page()
            response = page.goto(url, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(1000)
            if response is not None and response.status >= 400:
                raise SourceFetchError(f"Playwright HTTP {response.status}")
            return page.content()
        finally:
            browser.close()


def fetch_html_with_fallback(source: dict[str, Any]) -> str:
    url = source["url"]
    fetcher = str(source.get("fetcher") or "auto").strip().lower()
    if fetcher not in {"auto", "requests", "curl", "playwright"}:
        fetcher = "auto"

    errors: list[str] = []

    if fetcher in {"auto", "requests"}:
        try:
            session = requests.Session()
            resp = session.get(url, headers=browser_headers(url), timeout=25)
            if resp.status_code == 403:
                raise SourceFetchError("HTTP 403 Forbidden")
            resp.raise_for_status()
            content = resp.text
            write_source_cache(url, content)
            return content
        except Exception as exc:
            errors.append(f"requests: {exc}")

    if fetcher in {"auto", "curl"}:
        try:
            content = fetch_with_curl(url)
            write_source_cache(url, content)
            return content
        except Exception as exc:
            errors.append(f"curl: {exc}")

    if fetcher in {"auto", "playwright"}:
        try:
            content = fetch_with_playwright(url)
            write_source_cache(url, content)
            return content
        except Exception as exc:
            errors.append(f"playwright: {exc}")

    cached = read_stale_cache(url)
    if cached:
        print(f"[WARN] Using stale cache for {source.get('name', url)}", file=sys.stderr)
        return cached

    raise SourceFetchError("; ".join(errors) or "No fetch method succeeded")


def looks_like_notice_or_portal(text: str) -> bool:
    lowered = clean_text(text).lower()
    return any(re.search(pat, lowered) for pat in NOTICE_PATTERNS)


def is_valid_college_name(name: str) -> bool:
    cleaned = clean_text(name)
    lowered = cleaned.lower()

    if looks_like_notice_or_portal(cleaned):
        return False

    # Reject facet counts like "Raichur - [ 1 ]" or "Physiotherapy - (338)"
    if re.search(r"[-–—:]?\s*[\[\(]\s*\d+\s*[\]\)]", cleaned):
        return False

    if lowered.startswith(NON_COLLEGE_PREFIXES) and not any(
        k in lowered for k in ("college", "university", "institute", "school", "academy", "hospital")
    ):
        return False

    # Reject plural directory/listing labels
    if re.search(r"\b(colleges|universities|institutes)\s+in\b", lowered):
        return False
    if lowered.endswith((" colleges", " universities", " institutes")):
        return False

    if any(k in lowered for k in ("view all", "filter", "sort by", "show all", "select all")):
        return False

    if len(cleaned) < 12:
        return False

    return any(k in lowered for k in INSTITUTION_KEYWORDS)


def normalize_college_type(raw_type: str | None, context_text: str = "") -> str:
    val = (raw_type or "").strip().lower()
    context = clean_text(context_text).lower()

    if val in {"private", "pvt", "deemed", "self-financed"}:
        return "Private"
    if val in {"government", "govt", "public"}:
        return "Government"

    if val == "aggregator":
        if re.search(r"\b(private|privately managed|self[- ]?financed)\b", context):
            return "Private"
        if re.search(r"\b(government|govt\.?|public)\b", context):
            return "Government"
        return "Unknown"

    if re.search(r"\b(private|privately managed|self[- ]?financed)\b", context):
        return "Private"
    if re.search(r"\b(government|govt\.?|public)\b", context):
        return "Government"
    return "Unknown"


def load_sources() -> list[dict[str, Any]]:
    raw = os.environ.get("MPT_COLLEGE_SOURCES_JSON", "").strip()
    if not raw:
        return DEFAULT_SOURCES
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        print(
            "Invalid MPT_COLLEGE_SOURCES_JSON in .env (use a JSON array on one line). "
            "Using the default source.",
            file=sys.stderr,
        )
        return DEFAULT_SOURCES
    if not isinstance(parsed, list):
        raise ValueError("MPT_COLLEGE_SOURCES_JSON must be a JSON array")
    return parsed


def supabase_headers(service_key: str) -> dict[str, str]:
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def fetch_existing_keys(supabase_url: str, service_key: str) -> set[str]:
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/mpt_colleges"
    params = {"select": "name,official_website", "limit": "5000"}
    resp = requests.get(endpoint, headers=supabase_headers(service_key), params=params, timeout=20)
    resp.raise_for_status()

    seen: set[str] = set()
    for row in resp.json():
        website = row.get("official_website")
        name = clean_text(row.get("name") or "").lower()
        if website:
            seen.add(f"url:{normalize_url(website).lower()}")
        if name:
            seen.add(f"name:{name}")
    return seen


def build_college_row(
    source: dict[str, Any],
    title: str,
    url: str,
    details: dict[str, Any] | None = None,
    context_text: str = "",
) -> dict[str, Any]:
    details = details or {}
    source_exam = clean_text(str(source.get("entrance_exam") or ""))
    if source_exam.lower() in {"multiple", "varies", "various", "unknown", ""}:
        source_exam = None
    entrance_exam = details.get("entrance_exam") or source_exam
    return {
        "name": title[:240],
        "state": source.get("state", "India"),
        "type": normalize_college_type(source.get("type"), context_text),
        "total_seats": details.get("total_seats"),
        "entrance_exam": entrance_exam,
        "tuition_fee": details.get("tuition_fee"),
        "hostel_fee": details.get("hostel_fee"),
        "mess_fee": details.get("mess_fee"),
        "living_cost_estimate": details.get("living_cost_estimate"),
        "official_website": url or source["url"],
        "academic_session": source.get("academic_session"),
        "verification_status": "AWAITING_VERIFICATION",
    }


def parse_rss_source(source: dict[str, Any]) -> list[dict[str, Any]]:
    try:
        feed_text = fetch_html_with_fallback(source)
        feed = feedparser.parse(feed_text)
    except Exception:
        feed = feedparser.parse(source["url"])
    items: list[dict[str, Any]] = []
    for entry in feed.entries:
        title = clean_text(entry.get("title") or "")
        link = normalize_url(entry.get("link") or "")
        summary = clean_text(
            BeautifulSoup(entry.get("summary") or "", "html.parser").get_text(" ", strip=True)
        )
        if not title or not link:
            continue
        if not is_physio_relevant(f"{title} {summary}"):
            continue
        details = extract_details_from_text(f"{title} {summary}", source)
        rss_context = f"{title} {summary}"
        if not is_valid_college_name(title):
            continue
        items.append(build_college_row(source, title, link, details, rss_context))
    return items


def parse_html_source(source: dict[str, Any]) -> list[dict[str, Any]]:
    html = fetch_html_with_fallback(source)
    soup = BeautifulSoup(html, "html.parser")
    items: list[dict[str, Any]] = []
    fetched_urls: set[str] = set()

    enrich_enabled = os.environ.get("ENRICH_DETAIL_PAGES", "0") == "1"
    try:
        max_detail_pages = int(os.environ.get("ENRICH_DETAIL_MAX_PAGES", "10"))
    except ValueError:
        max_detail_pages = 10

    for anchor in soup.find_all("a", href=True):
        text = clean_text(anchor.get_text(" ", strip=True))
        href = normalize_url(urljoin(source["url"], anchor["href"]))

        if href.lower().endswith(".pdf"):
            print(f"[PDF] Prospectus link found for {text or 'college'}: {href}", file=sys.stderr)

        parsed_href = urlparse(href)
        if any(k in parsed_href.query.lower() for k in ("city=", "state=", "spec=", "facet=", "page=")):
            continue
        if DIRECTORY_PATH_RE.search(parsed_href.path):
            continue

        if len(text) < 8 or not is_physio_relevant(f"{text} {href}"):
            continue

        context = nearest_entry_context(anchor)

        if not is_valid_college_name(text):
            continue

        details = extract_details_from_text(f"{text} {context}", source)

        if enrich_enabled and len(fetched_urls) < max_detail_pages:
            details = enrich_from_detail_page(source, href, details, fetched_urls)

        items.append(build_college_row(source, text, href, details, context))
    return items


def parse_inr_amount(text: str) -> int | None:
    if not text:
        return None

    normalized = clean_text(text).replace(",", "").upper()
    match = re.search(
        r"(?:₹|RS\.?|INR)?\s*([0-9]+(?:\.[0-9]+)?)(?:\s*)(LAKH|LAKHS|LAC|LACS|CR|CRORE|K)?",
        normalized,
        flags=re.IGNORECASE,
    )
    if not match:
        return None

    try:
        amount = float(match.group(1))
    except ValueError:
        return None

    unit = (match.group(2) or "").lower()
    if unit in {"lakh", "lakhs", "lac", "lacs"}:
        amount *= 100_000
    elif unit in {"cr", "crore"}:
        amount *= 10_000_000
    elif unit == "k":
        amount *= 1_000

    amount = round(amount)
    return amount if amount > 0 else None


def extract_details_from_text(text: str, source: dict[str, Any] | None = None) -> dict[str, Any]:
    cleaned = clean_text(text)

    total_seats: int | None = None
    seat_patterns = (
        r"(?:total\s+)?seats?\s*(?:[:=\-]\s*|is\s+)([0-9]{1,4})",
        r"intake\s*(?:[:=\-]\s*|is\s+)([0-9]{1,4})",
        r"([0-9]{1,4})\s+(?:total\s+)?seats?",
    )
    for pattern in seat_patterns:
        match = re.search(pattern, cleaned, flags=re.IGNORECASE)
        if match:
            try:
                candidate = int(match.group(1))
                if 1 <= candidate <= 1000:
                    total_seats = candidate
                    break
            except ValueError:
                pass

    def extract_fee(keywords: tuple[str, ...]) -> int | None:
        keyword_pattern = "|".join(re.escape(keyword) for keyword in keywords)
        pattern = (
            rf"(?:{keyword_pattern})[^\n{{<>}}]{{0,80}}?"
            r"((?:₹|rs\.?|inr)?\s*[0-9][0-9,]*(?:\.[0-9]+)?\s*(?:lakh(?:s)?|lac(?:s)?|crore(?:s)?|k)?)"
        )
        match = re.search(pattern, cleaned, flags=re.IGNORECASE)
        return parse_inr_amount(match.group(1)) if match else None

    tuition_fee = extract_fee(("tuition fee", "course fee", "annual fee", "total fee"))
    hostel_fee = extract_fee(("hostel fee", "hostel charges", "hostel accommodation"))
    mess_fee = extract_fee(("mess fee", "mess charges", "mess and food"))

    entrance_exam: str | None = None
    exam_patterns = (
        (r"JMI\s+Entrance", "JMI Entrance"),
        (r"Karnataka\s+(?:PGCET|PG\s*CET)", "Karnataka PGCET"),
        (r"CUET\s*-?\s*PG", "CUET-PG"),
        (r"\bMET\b", "MET"),
        (r"IPU\s+CET", "IPU CET"),
        (r"NEET\s*-?\s*PG", "NEET-PG"),
        (r"(?:State\s+(?:Entrance|CET)|State\s+CET)", "State Entrance / CET"),
        (r"University\s+Merit", "University Merit"),
    )
    for pattern, label in exam_patterns:
        if re.search(pattern, cleaned, flags=re.IGNORECASE):
            entrance_exam = label
            break

    if entrance_exam is None and source:
        source_exam = clean_text(str(source.get("entrance_exam") or ""))
        if source_exam and source_exam.lower() not in {"multiple", "varies", "various", "unknown"}:
            entrance_exam = source_exam

    living_cost_estimate = (
        hostel_fee + mess_fee
        if hostel_fee is not None and mess_fee is not None
        else None
    )

    return {
        "total_seats": total_seats,
        "tuition_fee": tuition_fee,
        "hostel_fee": hostel_fee,
        "mess_fee": mess_fee,
        "living_cost_estimate": living_cost_estimate,
        "entrance_exam": entrance_exam,
    }


def insert_colleges(supabase_url: str, service_key: str, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0

    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/mpt_colleges"
    base_headers = supabase_headers(service_key)
    prefer = "return=minimal"

    if os.environ.get("SUPABASE_MERGE_DUPLICATES", "0") == "1":
        prefer = "resolution=merge-duplicates,return=minimal"

    inserted = 0
    batch_size = 100
    for start in range(0, len(rows), batch_size):
        batch = rows[start : start + batch_size]
        headers = dict(base_headers)
        headers["Prefer"] = prefer

        try:
            resp = requests.post(endpoint, headers=headers, json=batch, timeout=25)
            if resp.status_code in {429, 500, 502, 503, 504}:
                resp = requests.post(endpoint, headers=headers, json=batch, timeout=25)
            resp.raise_for_status()
            inserted += len(batch)
        except Exception as exc:
            print(
                f"[WARN] Failed Supabase insert batch {start // batch_size + 1}: {exc}",
                file=sys.stderr,
            )
    return inserted


def repair_existing_names(supabase_url: str, service_key: str) -> int:
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/mpt_colleges"
    headers = supabase_headers(service_key)
    resp = requests.get(
        endpoint,
        headers=headers,
        params={"select": "id,name", "limit": "5000"},
        timeout=20,
    )
    resp.raise_for_status()

    repaired_count = 0
    for row in resp.json():
        original = row.get("name") or ""
        repaired = clean_text(original)
        if repaired == original:
            continue
        update = requests.patch(
            endpoint,
            headers=headers,
            params={"id": f"eq.{row['id']}"},
            json={"name": repaired[:240]},
            timeout=20,
        )
        update.raise_for_status()
        repaired_count += 1
    return repaired_count


def nearest_entry_context(anchor: Any) -> str:
    current = anchor
    for _ in range(6):
        current = current.parent
        if current is None:
            break
        if current.name in {"tr", "li", "article", "section"}:
            text = clean_text(current.get_text(" ", strip=True))
            if len(text) >= 20:
                return text
        if current.name == "div":
            text = clean_text(current.get_text(" ", strip=True))
            if 20 <= len(text) <= 8000:
                return text
    return clean_text(anchor.get_text(" ", strip=True))


def needs_detail_enrichment(details: dict[str, Any]) -> bool:
    return (
        details.get("total_seats") is None
        or details.get("tuition_fee") is None
        or details.get("entrance_exam") is None
    )


def enrich_from_detail_page(
    source: dict[str, Any],
    detail_url: str,
    details: dict[str, Any],
    fetched_urls: set[str],
) -> dict[str, Any]:
    if not needs_detail_enrichment(details):
        return details

    normalized = normalize_url(detail_url)
    if normalized.lower().endswith(".pdf"):
        return details

    source_host = urlparse(source["url"]).hostname
    detail_host = urlparse(normalized).hostname
    if not detail_host or (source_host and detail_host != source_host):
        return details

    try:
        html = fetch_html_with_fallback({**source, "url": normalized})
    except Exception as exc:
        print(f"[WARN] Failed detail page {normalized}: {exc}", file=sys.stderr)
        fetched_urls.add(normalized)
        return details

    fetched_urls.add(normalized)
    detail_text = clean_text(BeautifulSoup(html, "html.parser").get_text(" ", strip=True))
    extracted = extract_details_from_text(detail_text, source)

    merged = dict(details)
    for key in ("total_seats", "tuition_fee", "hostel_fee", "mess_fee", "entrance_exam"):
        if merged.get(key) is None and extracted.get(key) is not None:
            merged[key] = extracted[key]

    if merged.get("hostel_fee") is not None and merged.get("mess_fee") is not None:
        merged["living_cost_estimate"] = merged["hostel_fee"] + merged["mess_fee"]
    else:
        merged["living_cost_estimate"] = None
    return merged


def main() -> None:
    supabase_url = (
        os.environ.get("SUPABASE_URL", "").strip()
        or os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    )
    if not supabase_url:
        print(
            "Missing required environment variable: SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL",
            file=sys.stderr,
        )
        sys.exit(1)

    service_key = env_required("SUPABASE_SERVICE_ROLE_KEY", prompt=True)

    repaired = repair_existing_names(supabase_url, service_key)
    if repaired:
        print(f"Repaired {repaired} existing college name(s).")

    sources = load_sources()
    existing_keys = fetch_existing_keys(supabase_url, service_key)
    batch_seen: set[str] = set()
    new_rows: list[dict[str, Any]] = []

    for source in sources:
        source_kind = str(source.get("source_type") or source.get("feed_type") or "html").lower()
        try:
            candidates = (
                parse_rss_source(source) if source_kind == "rss" else parse_html_source(source)
            )
        except Exception as exc:
            print(f"[WARN] Failed source {source.get('name', source['url'])}: {exc}", file=sys.stderr)
            continue

        for row in candidates:
            url_key = f"url:{normalize_url(row['official_website'] or source['url']).lower()}"
            name_key = f"name:{row['name'].lower()}"
            digest = hashlib.sha256(f"{url_key}|{name_key}".encode()).hexdigest()
            if url_key in existing_keys or name_key in existing_keys or digest in batch_seen:
                continue
            batch_seen.add(digest)
            existing_keys.add(url_key)
            existing_keys.add(name_key)
            new_rows.append(row)

    if os.environ.get("DRY_RUN", "0") == "1":
        print(f"[DRY_RUN] Would insert {len(new_rows)} row(s).")
        for row in new_rows[:10]:
            print(json.dumps(row, ensure_ascii=False))
        return

    inserted = insert_colleges(supabase_url, service_key, new_rows)
    print(f"Inserted {inserted} new AWAITING_VERIFICATION MPT college(s).")


if __name__ == "__main__":
    main()
