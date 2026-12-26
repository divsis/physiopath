import getpass
import hashlib
import json
import math
import os
import re
import sys
import time
from typing import Any
from urllib.parse import urljoin, urlparse

import feedparser
import pandas as pd
import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from ftfy import fix_text

load_dotenv()

PHYSIO_KEYWORDS = (
    "physiotherap",
    "physical therap",
    "rehabilitation therapist",
    "rehabilitation",
    "bpt",
    "bachelor of physiotherapy",
    "mpt",
    "master of physiotherapy",
    "फिजियोथेरेपी",
    "फिजियो",
    "बीपीटी",
    "एमपीटी",
    "पुनर्वास",
    "भौतिक चिकित्स",
)

EXCLUDED_PATTERNS = (
    r"\bmedical representative\b",
    r"\bpharma(?:ceutical)? sales\b",
    r"\btelecaller\b",
    r"\bsoftware engineer\b",
    r"\bdriver\b",
)

DEFAULT_SEARCH_TERMS = (
    "physiotherapist",
    "BPT physiotherapist",
    "physiotherapy rehabilitation",
    "MPT physiotherapist",
)
DEFAULT_JOBSPY_SITES = ("indeed", "naukri", "linkedin", "glassdoor")


def clean_text(text: Any) -> str:
    """Repair mojibake and normalize Unicode while preserving Devanagari."""
    if text is None:
        return ""
    repaired = fix_text(str(text), normalization="NFC")
    repaired = re.sub(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f]", "", repaired)
    return re.sub(r"\s+", " ", repaired).strip()


def clean_scalar(value: Any) -> Any:
    """Convert pandas/numpy missing values and scalars to JSON-safe Python values."""
    if value is None:
        return None
    try:
        missing = pd.isna(value)
        if isinstance(missing, bool) and missing:
            return None
        if not isinstance(missing, bool) and bool(missing):
            return None
    except (TypeError, ValueError):
        pass

    if hasattr(value, "item"):
        try:
            value = value.item()
        except (ValueError, TypeError):
            pass
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, (str, int, float, bool)):
        return value
    return clean_text(value)


def scalar_text(value: Any) -> str:
    value = clean_scalar(value)
    return clean_text(value) if value is not None else ""


def first_nonempty(*values: Any) -> Any:
    for value in values:
        cleaned = clean_scalar(value)
        if cleaned is not None and cleaned != "":
            return cleaned
    return None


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


def normalize_url(url: str) -> str:
    return clean_text(url).strip().split("#")[0]


def table_name() -> str:
    name = os.environ.get("PRIVATE_JOBS_TABLE", "private_jobs").strip() or "private_jobs"
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
        raise ValueError("PRIVATE_JOBS_TABLE must be a simple PostgreSQL table name")
    return name


def is_private_physio_job(text: str) -> bool:
    cleaned = clean_text(text)
    lowered = cleaned.lower()
    if any(re.search(pattern, lowered, flags=re.IGNORECASE) for pattern in EXCLUDED_PATTERNS):
        return False

    phrase_keywords = tuple(keyword for keyword in PHYSIO_KEYWORDS if keyword not in {"bpt", "mpt"})
    if any(keyword.lower() in lowered for keyword in phrase_keywords):
        return True
    return bool(re.search(r"\b(?:BPT|MPT)\b", cleaned, flags=re.IGNORECASE))


def split_csv_env(name: str, default: tuple[str, ...] = ()) -> list[str]:
    raw = os.environ.get(name, "").strip()
    values = raw.split(",") if raw else list(default)
    return [clean_text(value) for value in values if clean_text(value)]


def load_sources() -> list[dict[str, Any]]:
    raw = os.environ.get("PRIVATE_JOB_SOURCES_JSON", "").strip()
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        print(
            f"[WARN] Invalid PRIVATE_JOB_SOURCES_JSON: {exc}. Skipping configured career-page sources.",
            file=sys.stderr,
        )
        return []
    if not isinstance(parsed, list):
        print("[WARN] PRIVATE_JOB_SOURCES_JSON must be a JSON array; skipping sources.", file=sys.stderr)
        return []
    return [source for source in parsed if isinstance(source, dict) and source.get("url")]


def parse_int_env(name: str, default: int, minimum: int = 1) -> int:
    try:
        return max(minimum, int(os.environ.get(name, str(default))))
    except (TypeError, ValueError):
        print(f"[WARN] Invalid {name}; using {default}.", file=sys.stderr)
        return default


def safe_api_error(exc: Exception) -> str:
    response = getattr(exc, "response", None)
    status = getattr(response, "status_code", None)
    suffix = f" (HTTP {status})" if status else ""
    return f"{type(exc).__name__}{suffix}"


def supabase_headers(service_key: str) -> dict[str, str]:
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def supabase_endpoint(supabase_url: str) -> str:
    return f"{supabase_url.rstrip('/')}/rest/v1/{table_name()}"


def supabase_error_summary(response: requests.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        return f"HTTP {response.status_code} (response body was not JSON)"

    if not isinstance(payload, dict):
        return f"HTTP {response.status_code} (unexpected error response)"

    code = clean_text(payload.get("code") or "")
    message = clean_text(payload.get("message") or payload.get("error") or "")
    summary = f"HTTP {response.status_code}"
    if code:
        summary += f" {code}"
    if message:
        summary += f": {message}"
    return summary


def fetch_existing_urls(supabase_url: str, service_key: str) -> set[str]:
    resp = requests.get(
        supabase_endpoint(supabase_url),
        headers=supabase_headers(service_key),
        params={"select": "source_url,apply_url", "limit": "5000"},
        timeout=20,
    )
    resp.raise_for_status()

    seen: set[str] = set()
    for row in resp.json():
        for key in ("source_url", "apply_url"):
            value = row.get(key)
            if value:
                seen.add(normalize_url(value).lower())
    return seen


def repair_existing_designations(supabase_url: str, service_key: str) -> int:
    endpoint = supabase_endpoint(supabase_url)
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


def parse_salary_amount(value: Any) -> int | None:
    value = clean_scalar(value)
    if value is None or isinstance(value, bool):
        return None
    try:
        amount = float(str(value).replace(",", "").replace("₹", "").replace("INR", "").strip())
    except (TypeError, ValueError):
        return None
    return int(round(amount)) if math.isfinite(amount) and amount >= 0 else None


def qualification_from_text(text: str) -> str:
    cleaned = clean_text(text)
    patterns = (
        (r"\bBachelor(?:'s)?\s+of\s+Physiotherapy\b", "Bachelor of Physiotherapy"),
        (r"\bB\.?P\.?T\.?\b", "BPT"),
        (r"\bMaster(?:'s)?\s+of\s+Physiotherapy\b", "Master of Physiotherapy"),
        (r"\bM\.?P\.?T\.?\b", "MPT"),
        (r"\bDPT\b", "DPT"),
        (r"\bDiploma\s+in\s+Physiotherapy\b", "Diploma in Physiotherapy"),
    )
    matches = [label for pattern, label in patterns if re.search(pattern, cleaned, re.IGNORECASE)]
    return ", ".join(dict.fromkeys(matches)) if matches else "See original job listing"


def normalize_employment_type(value: Any, text: str = "") -> str | None:
    candidate = scalar_text(value)
    if not candidate:
        lowered = clean_text(text).lower()
        for pattern, label in (
            (r"\bfull[- ]?time\b", "Full-time"),
            (r"\bpart[- ]?time\b", "Part-time"),
            (r"\bcontract(?:ual)?\b", "Contract"),
            (r"\bintern(ship)?\b", "Internship"),
            (r"\btemporary\b", "Temporary"),
        ):
            if re.search(pattern, lowered):
                return label
        return None
    return candidate[:80]


def make_job_row(
    designation: Any,
    company: Any,
    location: Any,
    employment_type: Any,
    qualification: Any,
    salary_min: Any,
    salary_max: Any,
    apply_url: Any,
    source_url: Any,
    source_platform: Any,
    context: str = "",
) -> dict[str, Any] | None:
    title = scalar_text(designation)
    company_name = scalar_text(company)
    details = scalar_text(context)
    combined = f"{title} {company_name} {scalar_text(location)} {details}"
    if not title or not is_private_physio_job(combined):
        return None

    application_url = normalize_url(scalar_text(apply_url))
    page_url = normalize_url(scalar_text(source_url)) or application_url
    if not application_url:
        application_url = page_url
    if not page_url:
        return None

    return {
        "designation": title[:240],
        "company": company_name[:240] or "Information Not Available",
        "location": scalar_text(location)[:240] or "India",
        "employment_type": normalize_employment_type(employment_type, combined),
        "qualification": scalar_text(qualification)[:500] or qualification_from_text(combined),
        "salary_min": parse_salary_amount(salary_min),
        "salary_max": parse_salary_amount(salary_max),
        "status": "OPEN",
        "apply_url": application_url,
        "source_url": page_url,
        "source_platform": scalar_text(source_platform)[:80] or "Unknown",
        "verification_status": "AWAITING_VERIFICATION",
    }


def scrape_jobspy_terms(terms: list[str], sites: list[str], location: str) -> list[dict[str, Any]]:
    try:
        from jobspy import scrape_jobs
    except ImportError as exc:
        print(f"[WARN] python-jobspy is unavailable: {exc}", file=sys.stderr)
        return []

    hours_old = parse_int_env("PRIVATE_JOB_HOURS_OLD", 72)
    results_wanted = parse_int_env("PRIVATE_JOB_RESULTS_PER_TERM", 25)
    rows: list[dict[str, Any]] = []

    for index, term in enumerate(terms):
        try:
            records = scrape_jobs(
                site_name=sites,
                search_term=term,
                location=location,
                results_wanted=results_wanted,
                hours_old=hours_old,
                country_indeed="India",
                verbose=0,
            )
            attrs = getattr(records, "attrs", {}) or {}
            for site, error in (attrs.get("errors") or {}).items():
                print(f"[WARN] JobSpy {site} failed for {term!r}: {error}", file=sys.stderr)
            for site, warnings in (attrs.get("warnings") or {}).items():
                print(f"[WARN] JobSpy {site} warnings for {term!r}: {warnings}", file=sys.stderr)

            for record in records.to_dict(orient="records"):
                row = make_job_row(
                    designation=record.get("title"),
                    company=record.get("company"),
                    location=first_nonempty(record.get("location"), location),
                    employment_type=record.get("job_type"),
                    qualification=None,
                    salary_min=record.get("min_amount"),
                    salary_max=record.get("max_amount"),
                    apply_url=first_nonempty(record.get("job_url_direct"), record.get("job_url")),
                    source_url=first_nonempty(record.get("job_url"), record.get("job_url_direct")),
                    source_platform=record.get("site"),
                    context=first_nonempty(record.get("description"), ""),
                )
                if row:
                    rows.append(row)
        except Exception as exc:
            print(f"[WARN] JobSpy search failed for {term!r}: {exc}", file=sys.stderr)
        if index < len(terms) - 1:
            time.sleep(1)
    return rows


def jooble_search(term: str, location: str, api_key: str) -> list[dict[str, Any]]:
    endpoint = f"https://jooble.org/api/{api_key}"
    resp = requests.post(endpoint, json={"keywords": term, "location": location}, timeout=30)
    resp.raise_for_status()
    result: list[dict[str, Any]] = []
    for job in resp.json().get("jobs", []):
        context = clean_text(job.get("snippet") or job.get("description") or "")
        row = make_job_row(
            designation=job.get("title"),
            company=job.get("company"),
            location=job.get("location") or location,
            employment_type=job.get("type"),
            qualification=None,
            salary_min=None,
            salary_max=None,
            apply_url=job.get("link"),
            source_url=job.get("link"),
            source_platform="Jooble",
            context=context,
        )
        if row:
            result.append(row)
    return result


def adzuna_search(term: str, location: str, app_id: str, app_key: str) -> list[dict[str, Any]]:
    endpoint = "https://api.adzuna.com/v1/api/jobs/in/search/1"
    hours_old = parse_int_env("PRIVATE_JOB_HOURS_OLD", 72)
    params = {
        "app_id": app_id,
        "app_key": app_key,
        "results_per_page": parse_int_env("PRIVATE_JOB_RESULTS_PER_TERM", 25),
        "what": term,
        "where": location,
        "max_days_old": max(1, math.ceil(hours_old / 24)),
        "sort_by": "date",
        "content-type": "application/json",
    }
    resp = requests.get(endpoint, params=params, timeout=30)
    resp.raise_for_status()
    result: list[dict[str, Any]] = []
    for job in resp.json().get("results", []):
        company = job.get("company") or {}
        place = job.get("location") or {}
        context = clean_text(job.get("description") or "")
        row = make_job_row(
            designation=job.get("title"),
            company=company.get("display_name"),
            location=place.get("display_name") or location,
            employment_type=job.get("contract_type"),
            qualification=None,
            salary_min=job.get("salary_min"),
            salary_max=job.get("salary_max"),
            apply_url=job.get("redirect_url"),
            source_url=job.get("redirect_url"),
            source_platform="Adzuna",
            context=context,
        )
        if row:
            result.append(row)
    return result


def api_searches(terms: list[str], location: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    jooble_key = os.environ.get("JOOBLE_API_KEY", "").strip()
    adzuna_app_id = os.environ.get("ADZUNA_APP_ID", "").strip()
    adzuna_app_key = os.environ.get("ADZUNA_APP_KEY", "").strip()

    for term in terms:
        if jooble_key:
            try:
                rows.extend(jooble_search(term, location, jooble_key))
            except Exception as exc:
                print(f"[WARN] Jooble search failed for {term!r}: {safe_api_error(exc)}", file=sys.stderr)
        if adzuna_app_id and adzuna_app_key:
            try:
                rows.extend(adzuna_search(term, location, adzuna_app_id, adzuna_app_key))
            except Exception as exc:
                print(f"[WARN] Adzuna search failed for {term!r}: {safe_api_error(exc)}", file=sys.stderr)
    return rows


def source_company(source: dict[str, Any]) -> str:
    explicit = source.get("company") or source.get("organization") or source.get("name")
    if explicit:
        return clean_text(explicit)
    return urlparse(source["url"]).hostname or "Information Not Available"


def parse_rss_source(source: dict[str, Any]) -> list[dict[str, Any]]:
    feed = feedparser.parse(source["url"])
    rows: list[dict[str, Any]] = []
    for entry in feed.entries:
        title = clean_text(entry.get("title") or "")
        link = normalize_url(entry.get("link") or "")
        summary = clean_text(
            BeautifulSoup(entry.get("summary") or "", "html.parser").get_text(" ", strip=True)
        )
        row = make_job_row(
            designation=title,
            company=source_company(source),
            location=source.get("location", "India"),
            employment_type=source.get("employment_type"),
            qualification=source.get("qualification"),
            salary_min=source.get("salary_min"),
            salary_max=source.get("salary_max"),
            apply_url=link,
            source_url=source["url"],
            source_platform=source.get("source_platform") or source.get("name") or "RSS",
            context=summary,
        )
        if row:
            rows.append(row)
    return rows


def parse_html_source(source: dict[str, Any]) -> list[dict[str, Any]]:
    response = requests.get(
        source["url"],
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-IN,en;q=0.9,hi;q=0.8",
            "Referer": source["url"],
        },
        timeout=25,
    )
    response.raise_for_status()
    soup = BeautifulSoup(response.content, "html.parser")
    rows: list[dict[str, Any]] = []

    for anchor in soup.find_all("a", href=True):
        title = clean_text(anchor.get_text(" ", strip=True))
        apply_url = normalize_url(urljoin(source["url"], anchor["href"]))
        context_node = anchor
        for _ in range(4):
            parent = context_node.parent
            if parent is None or getattr(parent, "name", None) in {"body", "html"}:
                break
            context_node = parent
            if len(context_node.get_text(" ", strip=True)) > 1000:
                break
        context = clean_text(context_node.get_text(" ", strip=True))
        row = make_job_row(
            designation=title,
            company=source_company(source),
            location=source.get("location", "India"),
            employment_type=source.get("employment_type"),
            qualification=source.get("qualification"),
            salary_min=source.get("salary_min"),
            salary_max=source.get("salary_max"),
            apply_url=apply_url,
            source_url=source["url"],
            source_platform=source.get("source_platform") or source.get("name") or "Career page",
            context=context,
        )
        if row:
            rows.append(row)
    return rows


def parse_configured_sources(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for source in sources:
        source_type = str(source.get("source_type") or source.get("feed_type") or "html").lower()
        try:
            candidates = parse_rss_source(source) if source_type == "rss" else parse_html_source(source)
            rows.extend(candidates)
        except Exception as exc:
            print(f"[WARN] Failed source {source.get('name', source['url'])}: {exc}", file=sys.stderr)
    return rows


def insert_jobs(supabase_url: str, service_key: str, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0
    endpoint = supabase_endpoint(supabase_url)
    headers = supabase_headers(service_key)
    inserted = 0
    failed_batches: list[str] = []
    for start in range(0, len(rows), 100):
        batch = rows[start : start + 100]
        try:
            resp = requests.post(endpoint, headers=headers, json=batch, timeout=25)
            resp.raise_for_status()
            inserted += len(batch)
        except Exception as exc:
            response = getattr(exc, "response", None)
            detail = supabase_error_summary(response) if response is not None else str(exc)
            failed_batches.append(detail)
            print(
                f"[WARN] Failed Supabase insert batch {start // 100 + 1}: {detail}",
                file=sys.stderr,
            )
    if failed_batches:
        raise RuntimeError(
            f"{len(failed_batches)} Supabase insert batch(es) failed: "
            + "; ".join(failed_batches)
        )
    return inserted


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
    table_name()  # Validate the configurable table name before network requests.
    location = os.environ.get("PRIVATE_JOB_LOCATION", "India").strip() or "India"
    terms = split_csv_env("PRIVATE_SEARCH_TERMS", DEFAULT_SEARCH_TERMS)
    sites = split_csv_env("JOBSPY_SITES", DEFAULT_JOBSPY_SITES)

    repaired = repair_existing_designations(supabase_url, service_key)
    if repaired:
        print(f"Repaired {repaired} existing designation(s).")

    existing_urls = fetch_existing_urls(supabase_url, service_key)
    sources = load_sources()
    candidates = scrape_jobspy_terms(terms, sites, location)
    candidates.extend(api_searches(terms, location))
    candidates.extend(parse_configured_sources(sources))

    batch_seen: set[str] = set()
    new_rows: list[dict[str, Any]] = []
    for row in candidates:
        apply_url = normalize_url(row.get("apply_url") or "")
        source_url = normalize_url(row.get("source_url") or "")
        dedupe_key = (apply_url or source_url).lower()
        if not dedupe_key:
            continue
        digest = hashlib.sha256(
            f"{dedupe_key}|{row['designation'].casefold()}".encode("utf-8")
        ).hexdigest()
        if dedupe_key in existing_urls or digest in batch_seen:
            continue
        batch_seen.add(digest)
        existing_urls.add(dedupe_key)
        new_rows.append(row)

    inserted = insert_jobs(supabase_url, service_key, new_rows)
    print(f"Inserted {inserted} new AWAITING_VERIFICATION private job(s) into {table_name()}.")


if __name__ == "__main__":
    main()
