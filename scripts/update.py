#!/usr/bin/env python3
"""Daily price check for the LEGO wishlist.

Reads wishlist.json, looks every set up at Svijet Kockica and Dexy Co Kids
(whichever shop the link came from), and writes data.json for the page.
Set details (English name, theme, pieces, image) are fetched once and reused.

Only the Python standard library is needed. Pillow is used to shrink new
images when it is installed (it is in the GitHub Action); otherwise macOS
`sips` is tried.
"""
import html
import json
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WISHLIST = ROOT / "wishlist.json"
DATA = ROOT / "data.json"
IMG_DIR = ROOT / "img"
EUR_TO_BAM = 1.95583  # fixed rate (BAM is pegged to the euro)
UA = "Mozilla/5.0 (compatible; wishlist-price-check/1.0)"
DELAY = 1.0  # seconds between requests, to be polite to the shops

SK = "Svijet Kockica"
DEXY = "Dexy Co Kids"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def get(url, binary=False, tries=3):
    for attempt in range(tries):
        try:
            url = urllib.parse.quote(url, safe=":/?&=%#+,;@~")
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "bs,en;q=0.8"})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
            time.sleep(DELAY)
            return body if binary else body.decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            err = e
        except Exception as e:  # network hiccup: retry
            err = e
        time.sleep(3 * (attempt + 1))
    raise err


def num(s):
    """'1.234,56' / '1234.56' / '184,45' -> float"""
    s = s.strip().replace("\xa0", "").replace(" ", "")
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    else:
        s = s.replace(",", ".")
    return round(float(s), 2)


def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


# ---------------------------------------------------------------- Svijet Kockica
SK_API = "https://svijetkockica.ba/wp-json/wc/store/v1/products"


def sk_parse(p):
    pr = p["prices"]
    div = 10 ** pr.get("currency_minor_unit", 2)
    price = int(pr["price"]) / div
    regular = int(pr["regular_price"] or pr["price"]) / div
    # The shop's sales come from a discount plugin that the plain price fields
    # don't show; the rendered price_html does (<del>old</del> <ins>new</ins>).
    ph = p.get("price_html") or ""
    amt = lambda frag: [num(x) for x in re.findall(r"([\d.,]+)\s*<span[^>]*currencySymbol", frag)]
    dl = amt("".join(re.findall(r"<del.*?</del>", ph, re.S)))
    ins = amt("".join(re.findall(r"<ins.*?</ins>", ph, re.S)))
    if dl and ins:
        regular, price = max(dl), min(ins)
    elif amt(ph):
        price = min(amt(ph))
        regular = max(regular, price)
    pieces = None
    for a in p.get("attributes", []):
        if "kockica" in a["name"].lower() and a["terms"]:
            try:
                pieces = int(re.sub(r"\D", "", a["terms"][0]["name"]))
            except ValueError:
                pass
    imgs = [i["src"] for i in p.get("images", [])]
    prod = [i for i in imgs if "_Prod" in i]
    cats = [c["name"] for c in p.get("categories", [])]
    return {
        "set": (p.get("sku") or "").strip(),
        "name": html.unescape(p["name"]),
        "theme": re.sub(r"^LEGO\s*", "", cats[0]).strip() if cats else "",
        "pieces": pieces,
        "image": (prod or imgs or [None])[0],
        "offer": {
            "shop": SK,
            "url": p["permalink"],
            "price": round(price, 2),
            "regular": round(max(regular, price), 2),
            "on_sale": price < regular,
        },
    }


def sk_by_slug(slug):
    data = json.loads(get(f"{SK_API}?slug={urllib.parse.quote(slug)}"))
    return sk_parse(data[0]) if data else None


def sk_by_set(setnum):
    data = json.loads(get(f"{SK_API}?search={setnum}&per_page=20"))
    for p in data:
        if (p.get("sku") or "").strip() == setnum:
            return sk_parse(p)
    return None


# ---------------------------------------------------------------- Dexy
DEXY_CARD = re.compile(r'<div class="nb-component nb-product-card[^"]*"((?:\s*[\w-]+="[^"]*")*)\s*>')
DEXY_PRICE = re.compile(r'<div class="nb-component nb-price ([^"]*)".*?nbf-price-value"\s*>\s*([\d.,]+)', re.S)


def dexy_parse(page, code):
    """Find one product by its code in a Dexy listing page."""
    cards = list(DEXY_CARD.finditer(page))
    for i, m in enumerate(cards):
        attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
        if attrs.get("data-productcode", "").strip().upper() != code:
            continue
        card = page[m.end(): cards[i + 1].start() if i + 1 < len(cards) else m.end() + 10000]
        listed = num(attrs["data-productprice"])
        prev = num(attrs.get("data-productprevprice") or attrs["data-productprice"])
        # Dexy has two kinds of sale. A markdown lowers data-productprice and keeps
        # the old one in data-productprevprice. A promo discount leaves both at the
        # full price; only the price shown on the card ("nbf-price-sale") is lower.
        shown = [num(v) for cls, v in DEXY_PRICE.findall(card)
                 if "nbf-price-sale" in cls.split() and "hidden" not in cls.split()]
        price = min([listed] + shown[:1])
        regular = max(prev, listed)
        link = re.search(r'href="(https://www\.dexyco\.ba/[^"]+/\d+-[^"]+)"', card)
        return {
            "name": html.unescape(attrs.get("data-productname", "")).strip(),
            "offer": {
                "shop": DEXY,
                "url": link.group(1) if link else f"https://www.dexyco.ba/proizvodi?search={code}",
                "price": price,
                "regular": regular,
                "on_sale": price < regular,
            },
        }
    return None


def dexy_by_set(setnum):
    code = f"LE{setnum}"  # Dexy only finds the LE-prefixed code
    return dexy_parse(get(f"https://www.dexyco.ba/proizvodi?search={code}"), code)


def dexy_page_info(url):
    """Set number, name and image from a Dexy product page (for Dexy links)."""
    page = get(url)
    m = re.search(r"Šifra proizvoda:\s*LE\s*(\d{4,7})", text(page))
    og = lambda k: (re.search(rf'<meta property="og:{k}" content="([^"]*)"', page) or [None, None])[1]
    title = (og("title") or "").split("|")[0].strip()
    return {"set": m.group(1) if m else None, "name": html.unescape(title), "image": og("image")}


# ---------------------------------------------------------------- Brickset (English name, theme, EU price)
def brickset(setnum):
    try:
        page = get(f"https://brickset.com/sets/{setnum}-1")
    except urllib.error.HTTPError:
        return {}

    def dd(label):
        m = re.search(rf"<dt>{label}</dt>\s*<dd>(.*?)</dd>", page, re.S)
        return text(m.group(1)) if m else ""

    info = {"name_en": dd("Name"), "theme_en": dd("Theme")}
    pcs = re.sub(r"\D", "", dd("Pieces").split(" ")[0] if dd("Pieces") else "")
    if pcs:
        info["pieces"] = int(pcs)
    eur = re.search(r"€\s*([\d.,]+)", dd("RRP"))
    if eur:
        info["eu_eur"] = num(eur.group(1))
    img = re.search(r'<meta property="og:image" content="([^"]+)"', page)
    if img:
        info["image_bs"] = img.group(1)
    return info


# ---------------------------------------------------------------- images
def save_image(url, setnum):
    out = IMG_DIR / f"{setnum}.jpg"
    if out.exists():
        return f"img/{out.name}"
    if not url:
        return None
    IMG_DIR.mkdir(exist_ok=True)
    raw = get(url, binary=True)
    try:
        from io import BytesIO
        from PIL import Image

        im = Image.open(BytesIO(raw)).convert("RGB")
        im.thumbnail((300, 300))
        im.save(out, "JPEG", quality=70, optimize=True, progressive=True)
    except ImportError:
        tmp = out.with_suffix(".orig")
        tmp.write_bytes(raw)
        if shutil.which("sips"):
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", "300",
                            str(tmp), "--out", str(out)], check=True, capture_output=True)
            tmp.unlink()
        else:
            tmp.rename(out)
    return f"img/{out.name}"


# ---------------------------------------------------------------- main
def wishlist_entries():
    raw = json.loads(WISHLIST.read_text(encoding="utf-8"))
    for e in raw["sets"]:
        yield {"link": e} if isinstance(e, str) else e


def main():
    old = {}
    if DATA.exists():
        old = {s["set"]: s for s in json.loads(DATA.read_text(encoding="utf-8")).get("sets", [])}
    old_by_link = {s.get("link"): s for s in old.values() if s.get("link")}

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    out, seen, problems = [], set(), []
    for i, e in enumerate(wishlist_entries(), 1):
        link = (e.get("link") or "").strip()
        setnum = str(e.get("set") or "").strip()
        log(f"[{i}] {link or setnum}")
        sk = dx = None
        meta = {}
        try:
            if not setnum and link in old_by_link:
                setnum = old_by_link[link]["set"]
            if "svijetkockica.ba" in link and not setnum:
                slug = link.rstrip("/").split("/")[-1]
                sk = sk_by_slug(slug)
                setnum = sk["set"] if sk else ""
            elif "dexyco.ba" in link and not setnum:
                meta = dexy_page_info(link)
                setnum = meta.get("set") or ""
            if not setnum:
                problems.append(f"could not find a set number for {link}")
                continue
            if setnum in seen:
                log(f"    duplicate {setnum}, skipped")
                continue
            seen.add(setnum)

            prev = old.get(setnum, {})
            prev_offers = {o["shop"]: o for o in prev.get("offers", [])}
            offers = []
            for shop, fn in ((SK, lambda: sk if sk else sk_by_set(setnum)), (DEXY, lambda: dexy_by_set(setnum))):
                try:
                    r = fn()
                    if shop == SK:
                        sk = r
                    else:
                        dx = r
                    if r:
                        offers.append({**r["offer"], "seen": today})
                except Exception as ex:  # shop down: keep yesterday's price
                    log(f"    {shop} failed: {ex}")
                    problems.append(f"{setnum}: {shop} check failed ({ex})")
                    if shop in prev_offers:
                        offers.append({**prev_offers[shop], "stale": True})

            entry = {k: prev[k] for k in ("name_en", "name_bs", "theme", "pieces", "image", "eu_eur") if prev.get(k)}
            if not entry.get("name_en"):
                bs = brickset(setnum)
                entry.update({k: v for k, v in {
                    "name_en": bs.get("name_en"),
                    "theme": bs.get("theme_en"),
                    "pieces": bs.get("pieces"),
                    "eu_eur": bs.get("eu_eur"),
                }.items() if v})
                meta.setdefault("image_bs", bs.get("image_bs"))
            if sk:
                entry.setdefault("name_bs", sk["name"])
                entry.setdefault("theme", sk["theme"])
                entry.setdefault("pieces", sk["pieces"])
            entry.setdefault("name_en", (dx or {}).get("name", "").title().replace("Lego ", "") or meta.get("name") or setnum)
            entry.setdefault("name_bs", entry["name_en"])
            if not entry.get("image"):
                url = (sk or {}).get("image") or meta.get("image") or meta.get("image_bs")
                entry["image"] = save_image(url, setnum)

            entry.update({
                "set": setnum,
                "link": link or None,
                "note": e.get("note") or "",
                "stars": int(e.get("stars") or 0),
                "offers": sorted(offers, key=lambda o: o["price"]),
            })
            if entry.get("eu_eur"):
                entry["eu_bam"] = round(entry["eu_eur"] * EUR_TO_BAM, 2)
            out.append({k: v for k, v in entry.items() if v not in (None, "")})
            o = entry["offers"]
            log("    " + (", ".join(f"{x['shop']} {x['price']}{' SALE' if x['on_sale'] else ''}" for x in o) or "not sold locally"))
        except Exception as ex:
            problems.append(f"{link or setnum}: {ex}")
            log(f"    ERROR {ex}")
            if setnum in old and setnum not in seen:
                out.append(old[setnum])
                seen.add(setnum)

    DATA.write_text(json.dumps({
        "checked": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "eur_to_bam": EUR_TO_BAM,
        "sets": out,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"\n{len(out)} sets written to data.json")
    for p in problems:
        log("  ! " + p)


if __name__ == "__main__":
    main()
