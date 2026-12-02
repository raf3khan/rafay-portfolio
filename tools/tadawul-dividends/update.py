"""Refresh labs/tadawul-dividends/data/dividends.json from Argaam's free public pages.

Runs in GitHub Actions (no API keys, no Claude). Easy Sahm stopped serving this script in November 2026, so the
sources are now Argaam's public market calendar (robots.txt allows it):
  * /en/calendar/calendardetailpartial/...   10 days of Tadawul and Nomu events per request
  * /en/calendar/calendardetail/<id>         one event's text, e.g. "A 4% cash dividend for H1 2026, at SAR 0.04 per share."
  * /en/company/calendar/details/...         the full page, whose company menu gives ticker, short name, sector and price
  * /ar/company/calendar/details/...         the same menu with Arabic short names

Rules: never delete what a person or Claude entered by hand except events that are long past, never overwrite an
existing name, nameAr, sector or period, skip any dividend whose amount isn't stated or that still needs a
shareholder vote, and stop with an error (writing nothing) if the pages stop parsing.
"""
import datetime as dt
import gzip
import html as htmllib
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "labs" / "tadawul-dividends" / "data" / "dividends.json"
UA = "Mozilla/5.0 (compatible; rafkhan-dividend-calendar/2.0; +https://rafkhan.com/labs/tadawul-dividends/)"
BASE = "https://www.argaam.com"
KEEP_DAYS = 45
LOOKAHEAD_WINDOWS = 9  # 9 x 10 days: Saudi companies announce eligibility dates up to about 10 weeks ahead
PAY_WITHIN_DAYS = 60

# Argaam's sector headings mapped to the calendar's sector filter
SECTORS = {
    "Energy": "Energy", "Materials": "Materials", "Capital Goods": "Capital Goods",
    "Transportation": "Transportation", "Consumer Durables & Apparel": "Consumer Discretionary",
    "Consumer Services": "Consumer Services", "Media and Entertainment": "Media",
    "Consumer Discretionary Distribution & Retail": "Retail",
    "Consumer Staples Distribution & Retail": "Consumer Staples", "Food & Beverages": "Food & Beverages",
    "Health Care Equipment & Svc": "Health Care", "Pharma, Biotech & Life Sciences": "Health Care",
    "Banks": "Banks", "Financial Services": "Financial Services", "Insurance": "Insurance",
    "Telecommunication Services": "Telecom", "Utilities": "Utilities", "REITs": "REITs",
    "Real Estate Mgmt & Dev't": "Real Estate", "Software & Services": "Software & Services",
    "Household & Personal Products": "Consumer Staples", "CEFs": "Financial Services", "ETFs": "Financial Services",
}
PERIOD_WORDS = {
    "first quarter": "Q1", "second quarter": "Q2", "third quarter": "Q3", "fourth quarter": "Q4",
    "first half": "H1", "second half": "H2", "first nine months": "9M", "nine months": "9M",
    "fiscal year": "FY", "year": "FY",
}
PENDING_VOTE = re.compile(r"\b(recommend\w*|subject to\b|to vote|will vote|shareholders.{0,40}approv\w*)", re.I)


def fetch(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
                "Accept-Language": "en", "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=40) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
                if not body:
                    raise RuntimeError(f"empty response, HTTP {r.status}, headers {dict(r.headers)}")
                return body.decode("utf-8", "replace")
        except Exception as e:  # network hiccup: retry with backoff
            print(f"fetch failed ({i + 1}/{tries}) {url}: {e}", file=sys.stderr)
            time.sleep(2 ** (i + 1))
    raise RuntimeError(f"could not fetch {url}")


def text(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.S)
    s = htmllib.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\s+", " ", s).strip()


def parse_companies(page):
    """Company menu: {SHORT NAME: {ticker, name, sector, price}} in page order, sector from the heading above each list."""
    out = {}
    market = None
    sector = None
    token = re.compile(r'<a[^>]*\brel-mid="(\d+)"|<span[^>]*\bclass="head sectorfilterremove_main"[^>]*>([^<]+)</span>'
                       r'|(<span[^>]*\brelf-stocksymbol="[^"]*"[^>]*>)')
    for m in token.finditer(page):
        if m.group(1):
            market = m.group(1)
        elif m.group(2):
            sector = htmllib.unescape(m.group(2)).strip()
        else:
            a = attrs(m.group(3))
            if not re.fullmatch(r"\d{4}", a.get("relf-stocksymbol", "")) or not a.get("relf-companyname"):
                continue
            short = a["relf-companyname"].strip()
            label = "Nomu" if market == "14" else SECTORS.get(sector, "Other")
            try:
                price = float(a.get("relf-close") or 0)
            except ValueError:
                price = 0.0
            out.setdefault(short.upper(), {"ticker": a["relf-stocksymbol"], "name": short, "sector": label, "price": price})
    return out


def attrs(tag):
    return {k: htmllib.unescape(v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', tag)}


def describe(page):
    """Short fingerprint of a page that failed to parse, for the Action log."""
    title = re.search(r"<title>(.*?)</title>", page, re.S)
    return f"{len(page)} bytes, title {text(title.group(1)) if title else '?'!r}, starts {text(page)[:300]!r}"


def parse_arabic_names(page):
    out = {}
    for tag in re.findall(r'<span[^>]*\brelf-stocksymbol="\d{4}"[^>]*>', page):
        a = attrs(tag)
        if a.get("relf-companyname"):
            out[a["relf-stocksymbol"]] = a["relf-companyname"].strip()
    return out


def parse_events(partial):
    """Rows of one 10-day calendar slice: (date, event, company, id)."""
    rows = []
    for block in re.split(r'<div class="aplusholdBM">', partial)[1:]:
        h = re.search(r"<h2>\s*(\d{1,2} [A-Za-z]+ \d{4})\s*</h2>", block)
        if not h:
            continue
        day = dt.datetime.strptime(h.group(1), "%d %B %Y").date()
        for row in block.split('<div class="row">')[1:]:  # the header row has class "row labh main" and no link
            r = re.search(r'<div class="colum events">(.*?)</div>.*?<div class="colum company">(.*?)</div>'
                          r'.*?<a id="(\d+)"', row, re.S)
            if r:
                rows.append((day, text(r.group(1)), text(r.group(2)).upper(), r.group(3)))
    return rows


def parse_detail(page):
    info = {m.group(1).strip(): text(m.group(2)) for m in
            re.finditer(r"<label>([^<]+)</label>\s*<span[^>]*>(.*?)</span>", page, re.S)}
    desc = re.search(r'<div class="row desc">(.*?)</div>\s*</div>', page, re.S)
    return info, text(desc.group(1)) if desc else ""


def amount(desc):
    m = re.search(r"SAR\s*(\d+(?:\.\d+)?)\s*(?:per|a|an|/|for each)\s*(?:share|unit)", desc, re.I)
    return float(m.group(1)) if m else None


def period(desc):
    m = re.search(r"\b(Q[1-4]|H[12]|9M|FY)\s*(\d{4}(?:/\d{2,4})?)\b", desc)
    if m:
        return f"{m.group(1)} {m.group(2)}"
    for words, code in PERIOD_WORDS.items():
        m = re.search(r"\b" + words + r"\s+(?:of\s+)?(?:the\s+)?(?:fiscal\s+)?(?:year\s+)?(\d{4})\b", desc, re.I)
        if m:
            return f"{code} {m.group(1)}"
    return None


def main():
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=3))).date()
    data = json.loads(DATA.read_text(encoding="utf-8"))

    mdY = f"{today.month}-{today.day}-{today.year}"
    page = fetch(f"{BASE}/en/company/calendar/details/marketid/3/{mdY}/home")
    companies = parse_companies(page)
    if len(companies) < 200:
        raise RuntimeError(f"Argaam company menu changed: only {len(companies)} companies parsed; page: {describe(page)}")
    try:
        names_ar = parse_arabic_names(fetch(f"{BASE}/ar/company/calendar/details/marketid/3/{mdY}/home"))
    except Exception as e:
        print(f"Arabic names skipped: {e}", file=sys.stderr)
        names_ar = {}

    rows = []
    for w in range(LOOKAHEAD_WINDOWS):
        start = today + dt.timedelta(days=10 * w)
        dmY = f"{start.day}-{start.month}-{start.year}"  # this endpoint takes day-month-year
        rows += parse_events(fetch(f"{BASE}/en/calendar/calendardetailpartial/marketid/3/startdate/{dmY}/type/home/0/0/0/3,14"))
        time.sleep(1)
    if not rows:
        raise RuntimeError("Argaam calendar layout changed: no events parsed")
    days = sorted({r[0] for r in rows})
    if days[0] > today + dt.timedelta(days=3):
        raise RuntimeError(f"Argaam calendar dates look wrong: first day parsed is {days[0]}")

    eligibility = [r for r in rows if r[1].startswith("Eligibility for Cash Dividend")]
    payouts = [r for r in rows if r[1].startswith("Cash Dividend Distribution")]
    print(f"companies: {len(companies)}, Arabic names: {len(names_ar)}, calendar rows: {len(rows)}, "
          f"eligibility events: {len(eligibility)}, payouts: {len(payouts)}")

    events = data.get("events", [])
    index = {(e["ticker"], e.get("recordDate") or e.get("exDate")): e for e in events}
    added, changed, skipped = [], [], []

    for day, _, short, event_id in eligibility:
        co = companies.get(short)
        if not co:
            skipped.append(f"{short} {day}: company not in Argaam menu")
            continue
        info, desc = parse_detail(fetch(f"{BASE}/en/calendar/calendardetail/{event_id}"))
        time.sleep(0.5)
        dps = amount(desc)
        if dps is None:
            skipped.append(f"{co['ticker']} {day}: no amount in '{desc[:80]}'")
            continue
        if PENDING_VOTE.search(desc):
            skipped.append(f"{co['ticker']} {day}: waits for a shareholder vote")
            continue
        record_date = day.isoformat()
        pays = sorted(p[0] for p in payouts if p[2] == short and day <= p[0] <= day + dt.timedelta(days=PAY_WITHIN_DAYS))
        pay_date = pays[0].isoformat() if pays else None
        prd = period(desc)

        e = index.get((co["ticker"], record_date))
        if e is None:
            # the same ticker within 3 days is the same dividend with a corrected date
            for (t, d), cand in index.items():
                if t == co["ticker"] and d and abs((dt.date.fromisoformat(d) - day).days) <= 3:
                    e = cand
                    break
        if e is None:
            e = {"ticker": co["ticker"], "name": co["name"].title() if co["name"].isupper() and len(co["name"]) > 5 else co["name"],
                 "sector": co["sector"], "dps": dps, "recordDate": record_date}
            if names_ar.get(co["ticker"]):
                e["nameAr"] = names_ar[co["ticker"]]
            if prd:
                e["period"] = prd
            if pay_date:
                e["payDate"] = pay_date
            events.append(e)
            index[(co["ticker"], record_date)] = e
            added.append(f"{co['ticker']} {e['name']} {record_date} SAR {dps}")
            continue
        before = json.dumps(e, sort_keys=True, ensure_ascii=False)
        if pay_date and not e.get("payDate"):
            e["payDate"] = pay_date
        if prd and not e.get("period"):
            e["period"] = prd
        if not e.get("dps"):
            e["dps"] = dps
        if json.dumps(e, sort_keys=True, ensure_ascii=False) != before:
            changed.append(f"{co['ticker']} {record_date}")

    # refresh share prices for every event we hold (annualDps stays as last entered)
    by_ticker = {c["ticker"]: c for c in companies.values()}
    for e in events:
        c = by_ticker.get(e["ticker"])
        if c and c["price"] > 0:
            e["price"] = c["price"]

    cutoff = (today - dt.timedelta(days=KEEP_DAYS)).isoformat()
    kept = [e for e in events if (e.get("payDate") or e.get("recordDate") or e.get("exDate") or "9999") >= cutoff]
    removed = [f"{e['ticker']} {e.get('recordDate')}" for e in events if e not in kept]
    kept.sort(key=lambda e: (e.get("recordDate") or e.get("exDate"), e["ticker"]))

    data["events"] = kept
    data["updated"] = today.isoformat()
    data["sample"] = False
    DATA.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("added:", added or "none")
    print("changed:", changed or "none")
    print("skipped:", skipped or "none")
    print("removed:", removed or "none")


if __name__ == "__main__":
    main()
