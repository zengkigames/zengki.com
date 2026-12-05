# zengki.com

The site for **Zengki Games**. It opens in black-and-white sumi ink on paper and turns into the neon world of *Ashes to Light* as you scroll.

It's a static site: plain HTML, CSS and JavaScript (ES modules), with no build step and no dependencies. The only outside request is Google Fonts.

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```sh
python3 -m http.server 8765
# open http://127.0.0.1:8765
```

## What's on the page

| Section | What happens |
|---|---|
| **Loader** | A minimal counter (000 to 100). The counter slides away and the mark is painted live, slowly (a breath per stroke), in place in the hero, and each stroke is heard as it is written: the Z in three brush strokes, the ensō around it, and the vermilion seal 禅気 pressed down last. The page comes in around it while the ensō is drawn. Skip with the button, Esc, Space or Enter. Later visits in the same session run faster. |
| **Hero** | Minimal: the mark, a small ZENGKI GAMES wordmark and one line, 夢を形に (*yume o katachi ni*, "giving dreams a form") down the right edge, and quiet captions along the bottom. As you scroll away, the mark drifts up more slowly than the page and fades. With a mouse, the scene leans in 3D like a drifting camera: the mark tilts and the text shifts by different amounts. On touch screens it drifts on its own. |
| **Studio** | On the left, a small manifesto that inks in word by word (each word fades in continuously) as you scroll, a short brush stroke under it, then the three tenets in small type. |
| **Work** | A quiet games list. Hovering a row draws a line under it and shows a floating preview. |
| **The fall** | A long pinned scroll scene (eased, so fast scrolling glides instead of jumping). An ink fruit is painted, *a delight to the eyes* (Gen 3:6), and bitten. After a soft bloom of light, the brushwork re-inks in neon, crimson cracks run out from the bite and a synthwave grid rises: *Then the eyes of both were opened* (Gen 3:7). This is the game's own idea: the neon is what the world looks like after the fall. |
| **Ashes to Light** | Key art from the title screen, the Day Dial gem, *Cast out of Eden. Carried into the light.*, and ash-grey particles that turn gold as they rise. |
| **Story, seven stages, survivors, the run** | The stages scroll sideways while you scroll down. Each card has its own palette, glyph, quest and boss. Sheol's boss and the ending are left out on purpose. |
| **Gallery** | Two marquees of real in-game captures that speed up with scroll and pause on hover. Click a shot to open it full size. |
| **Ascent and contact** | The night fades to gold and back to paper: *From ashes, light.* The page ends on the Contact section (the nav's Contact link jumps here): a large **@zengkigames** link to Instagram, with a brush underline that repaints on hover. |

**Motion.** Mouse-wheel and trackpad scrolling has inertia (`js/smooth.js`): the page keeps its native scroll, so sticky sections, the scrollbar, keyboard and touch scrolling all behave normally; only wheel input is eased, and in-page links glide to their section. Text arrives line by line: each word sits in a mask and slides up into it, and the words of one line share a delay. Every brush stroke (the mark, the studio rule, the contact underline, the fruit) is painted once onto its own layer and then revealed along the brush path, so the brush glides at any frame rate instead of jumping between frames. That painting is heavy, so it is done a few bristles at a time: the mark's while the loader counts, the fruit's in idle moments after the intro. The mark's animation also keeps its own clock, so if the page is busy for a moment the brush slows down instead of skipping ahead.

The mouse pointer is the normal one. Scrolled back to the very top, the address drops its `#section`, so refreshing there starts at the top.

**Wind.** Ink dust and small brush-painted bamboo leaves blow across the paper sections (`js/wind.js`), in slow gusts from left to right. Moving the mouse stirs them: anything near the pointer is carried along its path, and leaves spin and turn over. Far-off motes are smaller, fainter and slower, and shift less as the view leans with the mouse. The wind fades out for the fruit scene and the neon sections.

**Sound.** On by default, with one switch at the bottom left (`js/sound.js`):

- while the mark is painted, each stroke is heard as a brush on paper (louder where the brush presses and moves fast, scratchier where it runs dry), with drips for the ensō's splash and a stamp for the seal;
- once the mark is finished the wind rises (its gusts follow the wind on screen), and about two seconds later the theme, 暗夜微风 (`assets/audio/an-ye-wei-feng.mp3`), fades in and loops;
- links give a soft wooden tick on hover.

Turning the switch off silences all of it; turning it on brings the music and the wind back. The choice is remembered for the visit. Browsers only allow sound after the visitor clicks, taps or presses a key on the page (a scroll wheel does not count), so until then the switch waits and a faint *Click anywhere for sound* shows at the bottom. To use another track, change `MUSIC` at the top of `js/sound.js`.

`prefers-reduced-motion` is respected: the loader shows the finished mark, inertia scrolling and the hero's mouse depth are off, the marquees become plain scrollers, the wind is sparse and slow, sound starts off, and the flash, shake and grain are turned down or off.

## Files

```
index.html
css/site.css
js/brush.js     bristle brush engine (wet core, ragged edges, dry-brush streaks)
js/mark.js      the Zengki mark: Z + ensō + seal, painted live or all at once
js/smooth.js    inertia scrolling for wheels and trackpads, and gliding in-page links
js/main.js      loader, hero depth, scroll scenes, text reveals, particles, interactions
js/sound.js     music, wind, brush, seal and hover sounds
js/wind.js      blowing ink dust and leaves
assets/audio/   the theme music
assets/brand/   favicon, touch icon, social card, logo PNGs (ink and paper colours)
assets/games/ashes-to-light/   screenshots (full and -sm), hero crop, Day Dial gem
tools/mark.html render the mark at any size (?size=1024&bg=paper|ink|none&seal=0&ink=%23hex)
tools/og.html   the 1200x630 social card
CNAME           zengki.com, for GitHub Pages
```

## The mark

The logo is drawn in code, not stored as a picture: `js/brush.js` simulates each bristle of a brush, and `zengkiStrokes()` defines the Z and the ensō.

- **The ensō** is one breath in the manner of Chinese and Japanese brush circles: a heavy press at the upper right that throws drops and runs down in drips, a sweep anticlockwise over the top and down the left where outer bristles split away (flying white, 飞白), and a long taper that runs out at the lower right. The circle stays open, with dry specks across the gap.
- **The Z** is written in running script to match: a 横 pressed at both ends, a 撇 that dries into flying white as it falls, and a wavering 捺 whose flat blade sweeps out through the gap in the circle. To change the shape, edit the control points, widths and `dry` values there. Every copy of the mark (loader, hero, nav, footer, exports) updates with it.

The seal reads 禅気 (*zen* + *ki*, "zen spirit"), as a play on Zengki. It is set in `drawSeal()` in `js/mark.js` and is easy to change.

### Re-exporting the brand images

With the folder served on port 8765:

```sh
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless=new --hide-scrollbars --window-size=1200,630 --virtual-time-budget=6000 \
  --screenshot=og.png "http://127.0.0.1:8765/tools/og.html"
"$CHROME" --headless=new --hide-scrollbars --default-background-color=00000000 --window-size=1024,1024 \
  --virtual-time-budget=5000 --screenshot=mark.png "http://127.0.0.1:8765/tools/mark.html?size=1024&bg=none"
```

Then convert `og.png` to `assets/brand/og.jpg` and resize the mark for `favicon.png` (64 px) and `apple-touch-icon.png` (180 px).

## Screenshots

The *Ashes to Light* images are unretouched frames from the game's own autopilot tour (`-autopilot -captureDir …`), taken from the 0.1.0 macOS build. To refresh them, run a newer build the same way and replace the files in `assets/games/ashes-to-light/`, keeping the names. Each shot has a full-size file and an 800 px `-sm` file.

## Deploying (GitHub Pages at zengki.com)

The site is served by GitHub Pages straight from the repository root. There is no build step: `.nojekyll` tells Pages to serve the files as they are, and `CNAME` holds the custom domain `zengki.com`.

### 1. Turn on Pages (once)

In the repository on GitHub: **Settings → Pages**.

- **Source:** Deploy from a branch. **Branch:** `main`, folder `/ (root)`. Save.
- **Custom domain:** `zengki.com`. Save. (It should already be filled in from `CNAME`.)
- Once the DNS check passes, tick **Enforce HTTPS**. The certificate can take up to an hour to appear.

On a free GitHub plan, Pages works only for public repositories.

### 2. Point the domain at GitHub (Namecheap)

In Namecheap: **Domain List → zengki.com → Manage → Advanced DNS**. Delete the parking records (the `@` URL redirect or A record, and the `www` CNAME to `parkingpage.namecheap.com`), then add:

| Type | Host | Value |
|---|---|---|
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| AAAA | `@` | `2606:50c0:8000::153` |
| AAAA | `@` | `2606:50c0:8001::153` |
| AAAA | `@` | `2606:50c0:8002::153` |
| AAAA | `@` | `2606:50c0:8003::153` |
| CNAME | `www` | `zengkigames.github.io.` |

GitHub then serves `zengki.com` and redirects `www.zengki.com` to it.

### 3. Verify the domain (recommended)

In your GitHub **account (or organization) Settings → Pages → Add a domain**, enter `zengki.com`. GitHub shows a TXT record (`_github-pages-challenge-zengkigames`); add it in Namecheap's Advanced DNS. This stops anyone else's repository from claiming the domain.

### Checking

```sh
dig +short zengki.com A            # the four 185.199.x.153 addresses
dig +short www.zengki.com CNAME    # zengkigames.github.io.
```

DNS changes usually show up within minutes on Namecheap, but can take up to a day.

Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.
