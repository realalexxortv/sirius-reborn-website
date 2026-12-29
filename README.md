# Sirius Reborn website

The website for **Sirius Reborn**, the 2003 classic fully remade in Unreal Engine.

It's a static site (plain HTML/CSS/JS) hosted on GitHub Pages via `.github/workflows/pages.yml` (`tools/build_site.py` generates per-route SEO/Open Graph HTML pages and `sitemap.xml` on every push) and comes with a small browser-based CMS for the news timeline and pages.

- **Site:** `index.html`
- **CMS:** `admin/` (open `/admin/` on the live site)

## How it's put together

| Path | What it is |
|---|---|
| `index.html`, `css/site.css`, `js/site.js` | The site. A clean-URL History API router (with backwards compatibility for legacy `#/...` links) renders the news timeline, single posts, wiki, nav map and pages inside the main panel. |
| `js/content.js` | Markdown rendering, date formatting and front matter helpers, shared by the site and the CMS. |
| `content/news.json` | All news posts: title, date, tag, timeline image, excerpt and the full Markdown body. |
| `content/pages/*.md` | Join the Crew (`donate.md`), Gallery, About, How it's done and Download pages (Markdown with a `title` / `subtitle` header). |
| `content/wiki/*.json` | The wiki: ships, systems, stations and weapons (see [The wiki](#the-wiki)). |
| `content/gallery.json`, `images/gallery/` | The Gallery page: the game's loading screens with the title card, newest first. The game repo's wiki update adds new ones; don't edit them here. |
| `content/roadmap.json` | The Roadmap page (`#/roadmap`, also the footer's status ring): the phase under way, its areas and their items, open or done. The game repo's release update writes it from the issues labelled `public`; don't edit it here. |
| `content/settings.json` | Tagline, build badge, project status ring, Community Hub links, footer text, the funding worker's URL. |
| `overlay/funding.html` | The stream overlay: a funding goal's bar and the crew names, for an OBS browser source (options at the top of the file). |
| `funding/` | The funding worker: Ko-fi and Patreon webhooks in, the goals and the last 10 backers out (see [funding/README.md](funding/README.md)). |
| `assets/ui/` | Every button, frame and panel, cropped straight from the mockup, plus the character cutouts and the nebula. |
| `tools/extract_assets.py` | Crops the buttons, frames and panels from `tools/mockup.png`, and turns the mockup's Forums hub badge and caption into YouTube (caption set in Barlow, `tools/fonts/`). |
| `tools/make_nav_buttons.py` | Makes the Join the Crew, How? and Roadmap buttons, which the mockup does not have: takes a cut button, paints its icon and label out, recolours it for How?, and draws a new icon and a Cinzel label (`tools/fonts/`). |
| `tools/make_share_image.py` | Makes `assets/share.jpg`, the default link preview image (Discord, X and others read it through the `og:` and `twitter:` tags in `index.html`): an in-game shot with the title over it. |
| `tools/build_site.py` | Builds `_site/` for GitHub Pages with per-post, per-page, per-map, and per-wiki-entry Open Graph/SEO HTML pages (using each post/page's first image), `sitemap.xml`, `robots.txt`, and `404.html`. |
| `tools/build_layers.py` | Cuts the characters (Trent from `tools/trent.png`, Juni from `tools/juni.jpg`) and the title (from the mockup) out of their backgrounds with rembg, grades the characters to match the nebula, and builds the nebula backdrop. |
| `admin/` | The CMS. |

### Layout

The page is a centred column, at most 1200px wide, that scrolls over a fixed nebula backdrop. Trent (left) and Juni (right) stand fixed just outside the column, partly behind it, so they stay at the sides as the window gets wider. The nav buttons stick to the top while you scroll. The footer panels are pinned to the bottom of the window and scaled to the column width. Below 900px wide the page switches to a stacked phone layout.

## The CMS

The CMS is a static page that commits to this repository through the GitHub API, so no server is involved. GitHub Pages republishes about a minute after each save.

**One-time setup:** create a fine-grained token for the CMS:

1. GitHub → Settings → Developer settings → [Fine-grained tokens → Generate new token](https://github.com/settings/personal-access-tokens/new)
2. Repository access: *Only select repositories* → this repository
3. Repository permissions: **Contents → Read and write**
4. Open `/admin/` on the site, paste the token and sign in. It stays in your browser only.

You can then:

- **News**: write, edit, unpublish (draft) and delete posts. Each post has a timeline image (shown in the round frame), an excerpt for the timeline and a full Markdown body with a live preview. You can upload images and embed YouTube videos.
- **Pages**: edit Join the Crew, Gallery, About and Download. The Gallery shows only the game's loading screens (`content/gallery.json`), which each wiki update brings up to date.
- **Wiki**: add our own summary and text to a wiki entry, or hide it (see below).
- **Funding**: the funding goals (text, target, monthly or since a date), payments added by hand, and hiding or voiding a payment. It needs the funding worker's admin token (funding/README.md).
- **Settings**: tagline, build badge, project status percentage and text, Community Hub links (an empty link disables its button; `#/wiki` opens the site's wiki) and footer text.

Uploaded images go to `images/uploads/`.

## The wiki

`#/wiki` on the site (the footer's Wiki button) lists the ships, systems, stations and weapons rebuilt for the game, one page each with in-game shots and stats.

The game repo fills it. After a change there that adds or changes one of them, its `Scripts/run_update_wiki.sh` reads the game's data, takes new in-game shots of what changed and opens a pull request here named **Wiki update** (or adds to the one already open). Nothing goes live until that PR is merged on GitHub.

- `content/wiki/<kind>.json` holds the entries, `images/wiki/<kind>/` their shots (WebP).
- Values from the original game's data (stats, the original descriptions) are marked on the site with a small amber CD icon: *pulled from the original Freelancer (2003) game data*.
- `summary`, `body` and `hidden` belong to the CMS (Wiki tab). Updates from the game keep them, and replace everything else.

## Local preview

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

The CMS also works locally at `http://localhost:8000/admin/`. It still saves to GitHub, not to your local files, so `git pull` afterwards.

## Re-cutting the UI assets

If the mockup changes, replace `tools/mockup.png` and run:

```sh
pip install numpy pillow opencv-python-headless "rembg[cpu]"
python3 tools/extract_assets.py
python3 tools/make_nav_buttons.py   # after extract_assets.py: builds on its buttons
python3 tools/build_layers.py   # first run downloads ~1 GB of segmentation models
```

To swap a character, replace `tools/trent.png` or `tools/juni.jpg` and run `python3 tools/build_layers.py characters`. If the new render's proportions differ, update the crop box in the script and `--ar` (width / height of the cutout) in `css/site.css`.

Crop coordinates are at the top of each script.

## Credits

Background: [“Cosmic Cliffs” in the Carina Nebula](https://webbtelescope.org/contents/media/images/2022/031/01G77PKB8NKR7S8Z6HBXMYATGJ) by NASA, ESA, CSA and STScI (public domain), rotated and cropped.

---

Sirius Reborn is a fan project and is not affiliated with Microsoft or Digital Anvil. Freelancer is a registered trademark of Microsoft Corporation.
