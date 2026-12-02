"""One-off check: can a GitHub runner read Saudi Exchange's public dividends calendar? Prints what comes back."""
import gzip, re, urllib.request
UA = "Mozilla/5.0 (compatible; rafkhan-dividend-calendar/2.0; +https://rafkhan.com/labs/tadawul-dividends/)"
for url in ["https://www.saudiexchange.sa/robots.txt",
            "https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-financial-calendars/dividends?locale=en"]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*;q=0.8", "Accept-Language": "en", "Accept-Encoding": "gzip"})
        with urllib.request.urlopen(req, timeout=40) as r:
            b = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                b = gzip.decompress(b)
            t = b.decode("utf-8", "replace")
            title = re.search(r"<title>(.*?)</title>", t, re.S)
            print(url, r.status, len(t), title.group(1).strip()[:100] if title else "-")
            print("  robots:" if "robots" in url else "  text:", re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", t, flags=re.S)))[:1500])
            print("  ajax hints:", sorted(set(re.findall(r'["\'](/wps/[^"\']*(?:ividend|alendar)[^"\']*)["\']', t)))[:20])
    except Exception as e:
        print(url, "ERROR", e)
