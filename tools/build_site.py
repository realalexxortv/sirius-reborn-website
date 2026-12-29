#!/usr/bin/env python3
"""Build the static GitHub Pages output in _site/ with per-route SEO/Open Graph HTML pages,
sitemap.xml, robots.txt, and 404.html.

Each news post, page, nav map system, and wiki entry gets its own clean-URL index.html with
matching <title>, <meta description>, canonical URL, Open Graph / Twitter Card tags (using the
first image of that post or page, falling back to assets/share.jpg), and Schema.org JSON-LD.

Usage:
    python3 tools/build_site.py
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import shutil
from pathlib import Path
from urllib.parse import quote

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"
SITE_URL = "https://siriusreborn.com"
SITE_NAME = "Sirius Reborn"
SITE_TITLE = "Sirius Reborn | Reimagining of the 2003 Classic"
DEFAULT_DESC = (
    "Sirius Reborn: the 2003 space classic, fully remade in Unreal Engine 5. "
    "Free. Development news, roadmap, wiki, gallery and downloads."
)
DEFAULT_IMAGE_ALT = "Sirius Reborn: Planet Manhattan in New York orbit with the game's title over it"

COPY_FILES = ["CNAME", ".nojekyll", "favicon.png"]
COPY_DIRS = ["assets", "css", "js", "content", "images", "admin", "overlay"]
PAGES = ["donate", "gallery", "about", "download", "privacy", "legal"]

WIKI_KINDS = [
    ("ships", "Ships", "Ship", "Fighters, freighters, transports and capital ships by house", "defender"),
    ("systems", "Systems", "System", "Rebuilt Sirius star systems", "new-york"),
    ("planets", "Planets", "Planet", "Landable worlds and uninhabited planets by space", "planet-manhattan"),
    ("stations", "Stations", "Station", "Dockable stations, outposts and shipyards by house", "baltimore-shipyard"),
    ("weapons", "Weapons", "Weapon", "Gun lines, signature Epics, Legendaries, missiles and mines", "justice"),
    ("guides", "Guides", "Guide", "In-depth pilot guides covering Sirius Reborn's gameplay systems", "armory-weapon-engineering"),
]

ARMORY_SUBTABS = [
    (
        "affixes",
        "Weapon Affixes",
        "Signature Epic and Legendary weapon bonuses and every gun that carries them.",
        "images/wiki/guides/weapons-families-mounts.webp",
    ),
    (
        "cores",
        "Weapon Cores",
        "Offense and Utility Weapon Cores installed into weapon sockets at the Hangar Armory Workbench.",
        "images/wiki/guides/armory-weapon-engineering.webp",
    ),
    (
        "stabilizers",
        "Armory Stabilizers",
        "Optional modifiers consumed alongside a Weapon Core craft to protect Frame Tolerance, preserve rolls, or overclock.",
        "images/wiki/guides/armory-weapon-engineering.webp",
    ),
    (
        "protocols",
        "Armory Protocols",
        "Macro weapon operations to extract cores, recalibrate rolls, rewire sockets, or transfer mods.",
        "images/wiki/guides/armory-weapon-engineering.webp",
    ),
]

MD_IMG_RE = re.compile(r'!\[[^\]]*\]\(([^)\s"]+)')
HTML_IMG_RE = re.compile(r'<img\b[^>]*\bsrc=["\']([^"\']+)["\']', re.IGNORECASE)
FRONT_MATTER_RE = re.compile(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?")
SEO_BLOCK_RE = re.compile(r"<!-- SEO:START -->[\s\S]*?<!-- SEO:END -->")


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:8]


def parse_front_matter(text: str) -> tuple[dict[str, str], str]:
    m = FRONT_MATTER_RE.match(text or "")
    meta: dict[str, str] = {}
    if not m:
        return meta, text or ""
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip().strip('"')
    return meta, text[m.end() :]


def extract_md_images(md_text: str) -> list[str]:
    imgs: list[str] = []
    for match in MD_IMG_RE.finditer(md_text or ""):
        imgs.append(match.group(1).strip())
    for match in HTML_IMG_RE.finditer(md_text or ""):
        imgs.append(match.group(1).strip())
    return imgs


def md_to_plain_excerpt(md_text: str, max_len: int = 200) -> str:
    """Extract the first readable plain-text paragraph from Markdown."""
    if not md_text:
        return ""
    for raw_para in re.split(r"\r?\n\s*\r?\n", md_text):
        line = raw_para.strip()
        if not line or line.startswith("#") or line.startswith("![") or line.startswith("[![") or line.startswith("<"):
            continue
        # Strip markdown links, emphasis, code, bullets
        text = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", line)
        text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
        text = re.sub(r"[*_`~>#]", "", text)
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 20:
            continue
        return truncate(text, max_len)
    return ""


def truncate(text: str, max_len: int = 200) -> str:
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    if len(clean) <= max_len:
        return clean
    cut = clean[: max_len - 1].rsplit(" ", 1)[0]
    return (cut or clean[: max_len - 1]).rstrip(" ,.;:") + "…"


def make_image_resolver(default_url: str, default_size: tuple[int, int]):
    size_cache: dict[str, tuple[int, int] | None] = {}

    def get_size(rel: str) -> tuple[int, int] | None:
        if rel not in size_cache:
            p = ROOT / rel
            if not p.is_file():
                size_cache[rel] = None
            else:
                try:
                    with Image.open(p) as im:
                        size_cache[rel] = im.size
                except Exception:
                    size_cache[rel] = None
        return size_cache[rel]

    def resolve(candidates: list[str | None]) -> tuple[str, int | None, int | None]:
        for raw in candidates:
            if not raw:
                continue
            s = raw.strip()
            if not s:
                continue
            if s.startswith("https://") or s.startswith("http://"):
                return s, None, None
            rel = s.lstrip("./").lstrip("/")
            sz = get_size(rel)
            if sz is not None:
                url = f"{SITE_URL}/{quote(rel, safe='/')}"
                return url, sz[0], sz[1]
        return default_url, default_size[0], default_size[1]

    return resolve


def build_seo_block(
    *,
    doc_title: str,
    og_title: str,
    description: str,
    canonical_url: str,
    image_url: str,
    image_w: int | None,
    image_h: int | None,
    image_alt: str,
    og_type: str = "website",
    published_date: str | None = None,
    noindex: bool = False,
) -> str:
    e = lambda s: html.escape(s, quote=True)
    desc = truncate(description or DEFAULT_DESC, 200)
    lines = [
        f"  <title>{e(doc_title)}</title>",
        f'  <meta name="description" content="{e(desc)}">',
    ]
    if noindex:
        lines.append('  <meta name="robots" content="noindex">')
    else:
        lines.append(f'  <link rel="canonical" href="{e(canonical_url)}">')
    lines.extend(
        [
            f'  <meta property="og:type" content="{e(og_type)}">',
            f'  <meta property="og:site_name" content="{e(SITE_NAME)}">',
            f'  <meta property="og:url" content="{e(canonical_url)}">',
            f'  <meta property="og:title" content="{e(og_title)}">',
            f'  <meta property="og:description" content="{e(desc)}">',
            f'  <meta property="og:image" content="{e(image_url)}">',
        ]
    )
    if image_w and image_h:
        lines.append(f'  <meta property="og:image:width" content="{image_w}">')
        lines.append(f'  <meta property="og:image:height" content="{image_h}">')
    lines.append(f'  <meta property="og:image:alt" content="{e(image_alt)}">')
    if published_date and og_type == "article":
        lines.append(f'  <meta property="article:published_time" content="{e(published_date)}">')
    lines.extend(
        [
            '  <meta name="twitter:card" content="summary_large_image">',
            '  <meta name="twitter:site" content="@alexxortv">',
            f'  <meta name="twitter:title" content="{e(og_title)}">',
            f'  <meta name="twitter:description" content="{e(desc)}">',
            f'  <meta name="twitter:image" content="{e(image_url)}">',
        ]
    )

    if not noindex:
        if og_type == "article":
            ld: dict[str, object] = {
                "@context": "https://schema.org",
                "@type": "Article",
                "headline": og_title,
                "description": desc,
                "image": [image_url],
                "url": canonical_url,
                "publisher": {"@type": "Organization", "name": SITE_NAME, "url": f"{SITE_URL}/"},
            }
            if published_date:
                ld["datePublished"] = published_date
        elif canonical_url == f"{SITE_URL}/":
            ld = {
                "@context": "https://schema.org",
                "@type": "WebSite",
                "name": SITE_NAME,
                "url": canonical_url,
                "description": desc,
                "image": image_url,
            }
        else:
            ld = {
                "@context": "https://schema.org",
                "@type": "WebPage",
                "name": og_title,
                "url": canonical_url,
                "description": desc,
                "primaryImageOfPage": image_url,
            }
        ld_json = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
        lines.append(f'  <script type="application/ld+json">{ld_json}</script>')

    return "\n".join(lines)


def write_route(
    template: str,
    rel_path: str,
    seo_block: str,
    sitemap: list[tuple[str, str | None]],
    lastmod: str | None = None,
    add_to_sitemap: bool = True,
) -> None:
    rendered, count = SEO_BLOCK_RE.subn(lambda _: seo_block, template, count=1)
    if count != 1:
        raise RuntimeError("index.html is missing <!-- SEO:START --> ... <!-- SEO:END --> markers")
    if rel_path == "/":
        dest = OUT / "index.html"
        canonical = f"{SITE_URL}/"
    elif rel_path == "/404.html":
        dest = OUT / "404.html"
        canonical = f"{SITE_URL}/"
    else:
        clean = rel_path.strip("/")
        dest = OUT / clean / "index.html"
        canonical = f"{SITE_URL}/{clean}/"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(rendered, encoding="utf-8")
    if add_to_sitemap:
        sitemap.append((canonical, lastmod))


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    for name in COPY_FILES:
        src = ROOT / name
        if src.exists():
            shutil.copy2(src, OUT / name)
    for name in COPY_DIRS:
        src = ROOT / name
        if src.exists():
            shutil.copytree(src, OUT / name)

    template = (ROOT / "index.html").read_text(encoding="utf-8")
    share_path = ROOT / "assets" / "share.jpg"
    share_ver = file_hash(share_path)
    with Image.open(share_path) as im:
        share_size = im.size
    default_img_url = f"{SITE_URL}/assets/share.jpg?v={share_ver}"
    resolve_img = make_image_resolver(default_img_url, share_size)

    sitemap: list[tuple[str, str | None]] = []

    # 1. Home
    home_seo = build_seo_block(
        doc_title=SITE_TITLE,
        og_title=SITE_NAME,
        description=DEFAULT_DESC,
        canonical_url=f"{SITE_URL}/",
        image_url=default_img_url,
        image_w=share_size[0],
        image_h=share_size[1],
        image_alt=DEFAULT_IMAGE_ALT,
    )
    write_route(template, "/", home_seo, sitemap)

    # 2. 404 fallback (keeps SPA booting for brand-new or unknown URLs)
    not_found_seo = build_seo_block(
        doc_title=f"Not found | {SITE_TITLE}",
        og_title=SITE_NAME,
        description=DEFAULT_DESC,
        canonical_url=f"{SITE_URL}/",
        image_url=default_img_url,
        image_w=share_size[0],
        image_h=share_size[1],
        image_alt=DEFAULT_IMAGE_ALT,
        noindex=True,
    )
    write_route(template, "/404.html", not_found_seo, sitemap, add_to_sitemap=False)

    # 3. News posts (/news/<slug>/)
    news_data = json.loads((ROOT / "content" / "news.json").read_text(encoding="utf-8"))
    for p in news_data.get("posts", []):
        if p.get("draft"):
            continue
        slug = p.get("slug", "").strip()
        if not slug:
            continue
        title = p.get("title") or slug
        desc = p.get("excerpt") or md_to_plain_excerpt(p.get("body", "")) or DEFAULT_DESC
        body_imgs = extract_md_images(p.get("body", ""))
        cover = p.get("image")
        if p.get("showImage") is False:
            candidates = body_imgs + ([cover] if cover else [])
        else:
            candidates = ([cover] if cover else []) + body_imgs
        img_url, img_w, img_h = resolve_img(candidates)
        rel = f"/news/{quote(slug, safe='')}/"
        seo = build_seo_block(
            doc_title=f"{title} | {SITE_TITLE}",
            og_title=f"{title} — {SITE_NAME}",
            description=desc,
            canonical_url=f"{SITE_URL}{rel}",
            image_url=img_url,
            image_w=img_w,
            image_h=img_h,
            image_alt=title,
            og_type="article",
            published_date=p.get("date"),
        )
        write_route(template, f"/news/{slug}/", seo, sitemap, lastmod=p.get("date"))

    # 4. Static Markdown pages (/donate/, /gallery/, /about/, /download/, /privacy/, /legal/)
    gallery_data = json.loads((ROOT / "content" / "gallery.json").read_text(encoding="utf-8"))
    for name in PAGES:
        md_path = ROOT / "content" / "pages" / f"{name}.md"
        if not md_path.exists():
            continue
        meta, body = parse_front_matter(md_path.read_text(encoding="utf-8"))
        title = meta.get("title") or name.capitalize()
        subtitle = meta.get("subtitle") or ""
        desc = md_to_plain_excerpt(body) or (f"{title} — {subtitle}. {DEFAULT_DESC}" if subtitle else DEFAULT_DESC)
        candidates = extract_md_images(body)
        if name == "gallery" and gallery_data:
            candidates.extend(e.get("image") for e in gallery_data if e.get("image"))
        img_url, img_w, img_h = resolve_img(candidates)
        rel = f"/{name}/"
        seo = build_seo_block(
            doc_title=f"{title} | {SITE_TITLE}",
            og_title=f"{title} — {SITE_NAME}",
            description=desc,
            canonical_url=f"{SITE_URL}{rel}",
            image_url=img_url,
            image_w=img_w,
            image_h=img_h,
            image_alt=f"{title} — {SITE_NAME}",
        )
        write_route(template, rel, seo, sitemap)

    # 5. Roadmap (/roadmap/)
    roadmap = json.loads((ROOT / "content" / "roadmap.json").read_text(encoding="utf-8"))
    rm_phase = roadmap.get("phase", "Development")
    rm_pct = roadmap.get("percent", 0)
    rm_desc = f"Sirius Reborn development roadmap: {rm_phase} is {rm_pct}% complete. Track planned and completed features."
    rm_seo = build_seo_block(
        doc_title=f"Roadmap | {SITE_TITLE}",
        og_title=f"Roadmap ({rm_phase} · {rm_pct}%) — {SITE_NAME}",
        description=rm_desc,
        canonical_url=f"{SITE_URL}/roadmap/",
        image_url=default_img_url,
        image_w=share_size[0],
        image_h=share_size[1],
        image_alt=DEFAULT_IMAGE_ALT,
    )
    write_route(template, "/roadmap/", rm_seo, sitemap, lastmod=roadmap.get("date"))

    # 6. Nav Map (/map/ and /map/<system-id>/)
    navmap = json.loads((ROOT / "content" / "wiki" / "navmap.json").read_text(encoding="utf-8"))
    universe_img = (navmap.get("backdrop") or {}).get("image") or "images/map/universe.webp"
    map_img, map_w, map_h = resolve_img([universe_img])
    map_seo = build_seo_block(
        doc_title=f"Nav Map | {SITE_TITLE}",
        og_title=f"Sirius Nav Map — {SITE_NAME}",
        description="Interactive Sirius Sector universe and system maps: planets, stations, trade lanes, jump gates, jump holes, and loot wrecks.",
        canonical_url=f"{SITE_URL}/map/",
        image_url=map_img,
        image_w=map_w,
        image_h=map_h,
        image_alt="Sirius Sector interactive universe map",
    )
    write_route(template, "/map/", map_seo, sitemap)

    for sys in navmap.get("systems", []):
        sid = sys.get("id", "").strip()
        if not sid:
            continue
        sname = sys.get("name") or sid
        shouse = sys.get("house") or "Sirius"
        sdesc = f"Interactive {sname} ({shouse}) system map for Sirius Reborn — planets, stations, trade lanes, jump gates, and wrecks."
        simg, sw, sh = resolve_img([sys.get("image"), universe_img])
        rel = f"/map/{quote(sid, safe='')}/"
        seo = build_seo_block(
            doc_title=f"{sname} | Nav Map | {SITE_TITLE}",
            og_title=f"{sname} System Map — {SITE_NAME}",
            description=sdesc,
            canonical_url=f"{SITE_URL}{rel}",
            image_url=simg,
            image_w=sw,
            image_h=sh,
            image_alt=f"{sname} system in Sirius Reborn",
        )
        write_route(template, f"/map/{sid}/", seo, sitemap)

    # 7. Wiki hub (/wiki/)
    wiki_seo = build_seo_block(
        doc_title=f"Wiki | {SITE_TITLE}",
        og_title=f"Sirius Wiki — {SITE_NAME}",
        description="Every ship, star system, planet, station, weapon, and pilot guide rebuilt for Sirius Reborn.",
        canonical_url=f"{SITE_URL}/wiki/",
        image_url=default_img_url,
        image_w=share_size[0],
        image_h=share_size[1],
        image_alt=DEFAULT_IMAGE_ALT,
    )
    write_route(template, "/wiki/", wiki_seo, sitemap)

    # 8. Wiki categories & entries
    for kind_key, kind_title, kind_one, blurb, cover_id in WIKI_KINDS:
        wiki_file = ROOT / "content" / "wiki" / f"{kind_key}.json"
        entries = []
        if wiki_file.exists():
            entries = [e for e in json.loads(wiki_file.read_text(encoding="utf-8")).get("entries", []) if not e.get("hidden")]

        cover_candidates: list[str | None] = []
        for e in entries:
            if e.get("id") == cover_id and e.get("images"):
                cover_candidates.append(e["images"][0])
                break
        for e in entries:
            if e.get("images"):
                cover_candidates.append(e["images"][0])
                break
        cat_img, cat_w, cat_h = resolve_img(cover_candidates)
        cat_seo = build_seo_block(
            doc_title=f"{kind_title} | Wiki | {SITE_TITLE}",
            og_title=f"{kind_title} — Sirius Wiki",
            description=f"{blurb} ({len(entries)} entries in the Sirius Reborn Wiki).",
            canonical_url=f"{SITE_URL}/wiki/{kind_key}/",
            image_url=cat_img,
            image_w=cat_w,
            image_h=cat_h,
            image_alt=f"{kind_title} — Sirius Reborn Wiki",
        )
        write_route(template, f"/wiki/{kind_key}/", cat_seo, sitemap)

        for e in entries:
            eid = e.get("id", "").strip()
            if not eid:
                continue
            ename = e.get("name") or eid
            esub = e.get("subtitle") or kind_one
            edesc = (
                e.get("summary")
                or md_to_plain_excerpt(e.get("body", ""))
                or (str(e.get("description") or "").split("\n")[0].strip())
                or f"{ename} ({esub}) in the Sirius Reborn Wiki."
            )
            eimgs = list(e.get("images") or []) + extract_md_images(e.get("body", ""))
            eimg, ew, eh = resolve_img(eimgs)
            rel = f"/wiki/{kind_key}/{quote(eid, safe='')}/"
            seo = build_seo_block(
                doc_title=f"{ename} | Wiki | {SITE_TITLE}",
                og_title=f"{ename} — Sirius Wiki",
                description=edesc,
                canonical_url=f"{SITE_URL}{rel}",
                image_url=eimg,
                image_w=ew,
                image_h=eh,
                image_alt=ename,
            )
            lastmod = e.get("updated") or e.get("added")
            write_route(template, f"/wiki/{kind_key}/{eid}/", seo, sitemap, lastmod=lastmod)

    # 9. Wiki weapon subtabs (/wiki/weapons/affixes/, cores/, stabilizers/, protocols/)
    for sub_key, sub_title, sub_desc, sub_img_path in ARMORY_SUBTABS:
        simg, sw, sh = resolve_img([sub_img_path])
        rel = f"/wiki/weapons/{sub_key}/"
        seo = build_seo_block(
            doc_title=f"{sub_title} | Wiki | {SITE_TITLE}",
            og_title=f"{sub_title} — Sirius Wiki",
            description=sub_desc,
            canonical_url=f"{SITE_URL}{rel}",
            image_url=simg,
            image_w=sw,
            image_h=sh,
            image_alt=f"{sub_title} — Sirius Reborn Wiki",
        )
        write_route(template, rel, seo, sitemap)

    # 10. sitemap.xml and robots.txt
    sm_lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for url, lastmod in sitemap:
        sm_lines.append("  <url>")
        sm_lines.append(f"    <loc>{html.escape(url)}</loc>")
        if lastmod and re.match(r"^\d{4}-\d{2}-\d{2}", str(lastmod)):
            sm_lines.append(f"    <lastmod>{str(lastmod)[:10]}</lastmod>")
        sm_lines.append("  </url>")
    sm_lines.append("</urlset>\n")
    (OUT / "sitemap.xml").write_text("\n".join(sm_lines), encoding="utf-8")

    robots = (
        "User-agent: *\n"
        "Allow: /\n"
        "Disallow: /admin/\n"
        "Disallow: /overlay/\n\n"
        f"Sitemap: {SITE_URL}/sitemap.xml\n"
    )
    (OUT / "robots.txt").write_text(robots, encoding="utf-8")

    print(f"Built {len(sitemap)} pages into {OUT} (share.jpg v={share_ver})")


if __name__ == "__main__":
    main()
