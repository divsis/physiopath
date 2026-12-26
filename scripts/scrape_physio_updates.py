import email.utils
import getpass
import hashlib
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import date, datetime, timezone
from typing import Any

import feedparser
import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from ftfy import fix_text

load_dotenv()

PUBMED_SEARCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
PUBMED_FETCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
DEFAULT_PUBMED_QUERY = (
    '((physiotherapy[Title/Abstract] OR physiotherapist[Title/Abstract] '
    'OR "physical therapy"[Title/Abstract] OR rehabilitation[Title/Abstract]) '
    'AND ("Clinical Trial"[Publication Type] OR "Systematic Review"[Publication Type] '
    'OR "Meta-Analysis"[Publication Type] OR "Practice Guideline"[Publication Type] '
    'OR "Guideline"[Publication Type]))'
)

PHYSIO_KEYWORDS = (
    "physiotherap",
    "physiotherapist",
    "physical therap",
    "rehab",
    "rehabilitation",
    "bpt",
    "mpt",
    "occupational therap",
    "फिजियोथेरेपी",
    "फिजियो",
    "बीपीटी",
    "एमपीटी",
    "पुनर्वास",
    "भौतिक चिकित्स",
)

DEFAULT_SOURCES: list[dict[str, str]] = [
    {
        "name": "Google News - Global Physiotherapy",
        "url": "https://news.google.com/rss/search?q=physiotherapy+OR+physiotherapist&hl=en-US&gl=US&ceid=US:en",
        "category": "NEWS",
    },
    {
        "name": "Google News - India Physiotherapy Policy",
        "url": "https://news.google.com/rss/search?q=physiotherapy+OR+BPT+OR+MPT+India+policy&hl=en-IN&gl=IN&ceid=IN:en",
        "category": "NEWS",
    },
    {
        "name": "Google News - Rehabilitation Research",
        "url": "https://news.google.com/rss/search?q=rehabilitation+research+physiotherapy+OR+physical+therapy&hl=en-US&gl=US&ceid=US:en",
        "category": "RESEARCH",
    },
]


def clean_text(text: Any) -> str:
    """Repair mojibake and normalize text to NFC, preserving Devanagari Unicode."""
    if text is None:
        return ""
    repaired = fix_text(str(text), normalization="NFC")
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


def normalize_url(url: str) -> str:
    return clean_text(url).strip().split("#")[0]


def updates_table_name() -> str:
    name = os.environ.get("PHYSIO_UPDATES_TABLE", "physio_updates").strip() or "physio_updates"
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
        raise ValueError("PHYSIO_UPDATES_TABLE must be a simple PostgreSQL table name")
    return name


def is_physio_relevant(text: str) -> bool:
    cleaned = clean_text(text)
    lowered = cleaned.lower()
    if any(keyword in lowered for keyword in PHYSIO_KEYWORDS if keyword not in {"bpt", "mpt"}):
        return True
    return bool(re.search(r"\b(?:BPT|MPT)\b", cleaned, flags=re.IGNORECASE))


def normalize_published_at(value: Any) -> str | None:
    if value is None:
        return None

    if hasattr(value, "tm_year"):
        try:
            parsed = datetime(*value[:6], tzinfo=timezone.utc)
            return parsed.isoformat(timespec="seconds").replace("+00:00", "Z")
        except (TypeError, ValueError, OverflowError):
            return None

    raw = clean_text(value)
    if not raw:
        return None

    candidate = raw.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(candidate)
    except ValueError:
        try:
            parsed = email.utils.parsedate_to_datetime(raw)
        except (TypeError, ValueError, OverflowError):
            return None

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    parsed = parsed.astimezone(timezone.utc)
    return parsed.isoformat(timespec="seconds").replace("+00:00", "Z")


def load_sources() -> list[dict[str, Any]]:
    raw = os.environ.get("PHYSIO_UPDATE_SOURCES_JSON", "").strip()
    if not raw:
        return DEFAULT_SOURCES
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        print(
            f"[WARN] Invalid PHYSIO_UPDATE_SOURCES_JSON: {exc}. Using default RSS sources.",
            file=sys.stderr,
        )
        return DEFAULT_SOURCES
    if not isinstance(parsed, list):
        print("[WARN] PHYSIO_UPDATE_SOURCES_JSON must be a JSON array; using defaults.", file=sys.stderr)
        return DEFAULT_SOURCES
    return [source for source in parsed if isinstance(source, dict) and source.get("url")]


def supabase_headers(service_key: str) -> dict[str, str]:
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def supabase_endpoint(supabase_url: str) -> str:
    return f"{supabase_url.rstrip('/')}/rest/v1/{updates_table_name()}"


def check_supabase_response(response: requests.Response) -> None:
    if not response.ok:
        print(
            f"[ERROR] Supabase request failed: HTTP {response.status_code}; response: {response.text}",
            file=sys.stderr,
        )
        response.raise_for_status()


def fetch_existing_article_urls(supabase_url: str, service_key: str) -> set[str]:
    response = requests.get(
        supabase_endpoint(supabase_url),
        headers=supabase_headers(service_key),
        params={"select": "article_url", "limit": "5000"},
        timeout=20,
    )
    check_supabase_response(response)

    urls: set[str] = set()
    for row in response.json():
        article_url = row.get("article_url")
        if article_url:
            urls.add(normalize_url(article_url).lower())
    return urls


def ncbi_params() -> dict[str, str]:
    params = {
        "tool": "PHYSIOPATH-UpdatesMonitor",
        "email": os.environ.get("NCBI_EMAIL", "").strip(),
    }
    api_key = os.environ.get("NCBI_API_KEY", "").strip()
    if api_key:
        params["api_key"] = api_key
    return {key: value for key, value in params.items() if value}


def response_text(response: requests.Response) -> str:
    return clean_text(response.text)[:1200] or "empty response body"


def parse_pubmed_date(article: ET.Element) -> str | None:
    # Prefer the article's explicit publication date when present; fall back to journal issue date.
    date_node = article.find(".//Article/Journal/JournalIssue/PubDate")
    explicit_date = article.find(".//Article/ArticleDate")
    if explicit_date is not None:
        date_node = explicit_date

    if date_node is None:
        return None

    year_text = date_node.findtext("Year") or date_node.findtext("MedlineDate") or ""
    year_match = re.search(r"\b(19|20)\d{2}\b", year_text)
    if not year_match:
        return None
    year = int(year_match.group(0))

    month_text = (date_node.findtext("Month") or "").strip()
    day_text = (date_node.findtext("Day") or "").strip()
    if not month_text or not day_text:
        return None
    try:
        month = int(month_text)
    except ValueError:
        try:
            month = datetime.strptime(month_text[:3], "%b").month
        except ValueError:
            return None
    try:
        pub_date = date(year, month, int(day_text))
    except ValueError:
        return None
    return datetime(pub_date.year, pub_date.month, pub_date.day, tzinfo=timezone.utc).isoformat(
        timespec="seconds"
    ).replace("+00:00", "Z")


def xml_text(node: ET.Element | None) -> str:
    if node is None:
        return ""
    return clean_text(" ".join(part for part in node.itertext() if part.strip()))


def pubmed_row(article: ET.Element) -> dict[str, Any] | None:
    title = xml_text(article.find(".//ArticleTitle"))
    abstract_parts = [
        xml_text(node)
        for node in article.findall(".//Abstract/AbstractText")
        if xml_text(node)
    ]
    summary = clean_text(" ".join(abstract_parts))[:5000]
    if not title or not is_physio_relevant(f"{title} {summary}"):
        return None

    pmid = clean_text(article.findtext(".//PMID") or "")
    doi = ""
    for article_id in article.findall(".//PubmedData/ArticleIdList/ArticleId"):
        if article_id.attrib.get("IdType", "").lower() == "doi":
            doi = clean_text(article_id.text or "")
            break
    article_url = f"https://doi.org/{doi}" if doi else f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"
    if not pmid and not doi:
        return None

    journal = xml_text(article.find(".//Journal/Title")) or "PubMed"
    return {
        "title": title[:500],
        "summary": summary or None,
        "source_name": journal[:240],
        "category": "RESEARCH",
        "published_at": parse_pubmed_date(article),
        "article_url": normalize_url(article_url),
        "source_feed_url": "https://pubmed.ncbi.nlm.nih.gov/",
        "verification_status": "AWAITING_VERIFICATION",
    }


def fetch_pubmed_updates() -> list[dict[str, Any]]:
    query = os.environ.get("PUBMED_PHYSIO_QUERY", "").strip() or DEFAULT_PUBMED_QUERY
    params = {
        "db": "pubmed",
        "term": query,
        "reldate": 14,
        "datetype": "pdat",
        "sort": "pub_date",
        "retmax": 100,
        "retmode": "json",
        **ncbi_params(),
    }

    try:
        response = requests.get(PUBMED_SEARCH_URL, params=params, timeout=30)
        if not response.ok:
            print(
                f"[WARN] PubMed esearch failed: HTTP {response.status_code}: {response_text(response)}",
                file=sys.stderr,
            )
            response.raise_for_status()
        search_result = response.json().get("esearchresult", {})
        ids = search_result.get("idlist", [])
    except Exception as exc:
        print(f"[WARN] PubMed esearch failed: {exc}", file=sys.stderr)
        return []

    if not ids:
        return []

    # Stay below NCBI's unauthenticated request rate guidance.
    time.sleep(0.4)
    fetch_params = {
        "db": "pubmed",
        "id": ",".join(ids),
        "rettype": "abstract",
        "retmode": "xml",
        **ncbi_params(),
    }
    try:
        response = requests.get(PUBMED_FETCH_URL, params=fetch_params, timeout=30)
        if not response.ok:
            print(
                f"[WARN] PubMed efetch failed: HTTP {response.status_code}: {response_text(response)}",
                file=sys.stderr,
            )
            response.raise_for_status()
        root = ET.fromstring(response.content)
    except Exception as exc:
        print(f"[WARN] PubMed efetch failed: {exc}", file=sys.stderr)
        return []

    rows: list[dict[str, Any]] = []
    for article in root.findall(".//PubmedArticle"):
        row = pubmed_row(article)
        if row:
            rows.append(row)
    return rows


def parse_rss_source(source: dict[str, Any]) -> list[dict[str, Any]]:
    url = normalize_url(str(source["url"]))
    response = requests.get(
        url,
        headers={"User-Agent": "PHYSIOPATH-UpdatesMonitor/1.0 (+https://physiopath.in)"},
        timeout=25,
    )
    response.raise_for_status()
    feed = feedparser.parse(response.content)
    if getattr(feed, "bozo", False) and not feed.entries:
        raise ValueError(f"Feed parse failed: {getattr(feed, 'bozo_exception', 'invalid RSS/XML')}")

    rows: list[dict[str, Any]] = []
    for entry in feed.entries:
        title = clean_text(entry.get("title") or "")
        summary_html = entry.get("summary") or entry.get("description") or ""
        summary = clean_text(BeautifulSoup(summary_html, "html.parser").get_text(" ", strip=True))
        article_url = normalize_url(entry.get("link") or "")
        if not title or not article_url or not is_physio_relevant(f"{title} {summary}"):
            continue

        published_value = (
            entry.get("published_parsed")
            or entry.get("updated_parsed")
            or entry.get("published")
            or entry.get("updated")
        )
        rows.append(
            {
                "title": title[:500],
                "summary": summary[:5000] or None,
                "source_name": clean_text(source.get("name") or "RSS feed")[:240],
                "category": clean_text(source.get("category") or "NEWS").upper()[:80],
                "published_at": normalize_published_at(published_value),
                "article_url": article_url,
                "source_feed_url": url,
                "verification_status": "AWAITING_VERIFICATION",
            }
        )
    return rows


def parse_rss_sources(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for source in sources:
        try:
            candidates = parse_rss_source(source)
            rows.extend(candidates)
        except Exception as exc:
            print(f"[WARN] Failed RSS source {source.get('name', source.get('url'))}: {exc}", file=sys.stderr)
    return rows


def insert_updates(supabase_url: str, service_key: str, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0

    endpoint = supabase_endpoint(supabase_url)
    headers = supabase_headers(service_key)
    inserted = 0
    for start in range(0, len(rows), 100):
        batch = rows[start : start + 100]
        response = requests.post(endpoint, headers=headers, json=batch, timeout=25)
        check_supabase_response(response)
        inserted += len(batch)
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
    updates_table_name()

    existing_urls = fetch_existing_article_urls(supabase_url, service_key)
    candidates = fetch_pubmed_updates()
    candidates.extend(parse_rss_sources(load_sources()))

    batch_seen: set[str] = set()
    new_rows: list[dict[str, Any]] = []
    for row in candidates:
        article_url = normalize_url(row.get("article_url") or "")
        if not article_url:
            continue
        article_key = article_url.lower()
        digest = hashlib.sha256(
            f"{article_key}|{row['title'].casefold()}".encode("utf-8")
        ).hexdigest()
        if article_key in existing_urls or digest in batch_seen:
            continue
        batch_seen.add(digest)
        existing_urls.add(article_key)
        new_rows.append(row)

    inserted = insert_updates(supabase_url, service_key, new_rows)
    print(f"Inserted {inserted} new AWAITING_VERIFICATION physiotherapy update(s) into {updates_table_name()}.")


if __name__ == "__main__":
    main()
