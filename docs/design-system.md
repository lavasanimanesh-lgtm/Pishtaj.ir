# PTF Design System — v1 (2026-12-30)

A presentation-only layer that raises the visual quality of the existing site
**without changing brand, products, images or copy**. One stylesheet, loaded last
on every public page.

- Stylesheet: `assets/css/design-system.css` (~700 lines, 151 rules)
- Enrolment: `_tools/design-system/enroll.py` (add / `--check` / `--remove`)
- Scope: 700 public pages (`crm/**` deliberately excluded — the panel keeps its
  own dense UI)

## Why a separate file (and not an edit of `site-shell.css`)

`tools/sync_site_shell.py` regenerates `assets/css/site-shell.css` from
`home-shell-base.css` + `overrides.css`; anything hand-added there would be lost
on the next sync. The design layer is therefore its own file, injected **inside
the shared shell-assets block**:

```html
…<noscript>…</noscript><link rel="stylesheet" href="/assets/css/design-system.css?v=20261230-1"><!--/ptf-shell-assets--></head>
```

Because `strip_shell()` in `tools/sync_site_shell.py` removes that block before
hashing, page content hashes in `_tools/site-shell/preservation.json` are
unaffected by enrolment (a single exception, below).

The block is also the last element in `<head>`, which means the layer wins
specificity ties against `assets/css/style.css` and per-page `<style>` blocks,
while any page rule that is explicitly more specific (`.section-copy h2`,
`.hero h1`, inline styles) still wins — exactly the intended override order.

## Layer map

| Layer | File | Role |
|---|---|---|
| 1 | `assets/css/style.css` | base site styles (kept as-is) |
| 2 | `assets/css/home.css`, page `<style>` | page/section design (kept) |
| 3 | `assets/css/site-shell.css` | shared header/footer contract |
| 4 | `assets/css/design-system.css` | **this layer** — refinement, tokens, consistency |

## Tokens

All values live in `:root` and are namespaced `--ds-*` so they never collide with
the legacy `--red/--orange/--line/--shadow` variables used by page styles.

- **Colour** — brand hues unchanged (`#ef4b1a`, `#f79400`); plus two derived ramps:
  - `--ds-brand-ink:#c3370d` (5.42:1 on white) and `--ds-brand-2-ink:#8a5300`
    (6.33:1) for **small text** (kickers, labels, links, chips, table links);
  - `--ds-brand-deep:#cf3f15` → `--ds-brand-2-deep:#a85c00` for the **CTA
    gradient** (white text 4.80:1 → 5.00:1 end-to-end; the old `#f79400` end was 2.28:1).
  - ink scale 900→300 with 500 (#525d6b, 6.69:1) as the muted body colour; the old
    `#94a3b8` placeholder grey (2.56:1 — fails AA) is replaced by `--ds-ink-400` (4.73:1).
- **Spacing** — strict 8-point: 4 (hairline), 8, 16, 24, 32, 40, 48, 64, 80, 96, 120.
  Section rhythm `--ds-section-y: clamp(48px, 6vw, 96px)`.
- **Type** — modular 1.25 scale, fluid via `clamp()`: xs .78 → display
  clamp(2.1,4.2vw,3.5)rem; leading 1.3 tight / 1.9 body; measure 70ch.
- **Radius** — 8/12/16/20/24/28/pill.
- **Elevation** — e1…e4, ambient and low-opacity (≤12 %), never harsh.
- **Z-layers** — base 0, raised 10, sticky 100, header 10060, menu 10065,
  overlay 10100, toast 10200 (matches the existing header/menu values).
- **Motion** — 120/180/260 ms, `cubic-bezier(.22,.61,.36,1)`; everything is
  neutralised under `prefers-reduced-motion: reduce`.

## 12-column grid

```html
<div class="g12 g12--center">
  <div class="c8">…</div><div class="c4">…</div>
</div>
```

`.g12` = `repeat(12, minmax(0,1fr))` + token gap; `.c1 … .c12`, `.start-*`,
`.g12--tight|--loose|--center`. Existing card grids are re-based on the same
columns so no markup had to change: 3-up groups span 4, 4-up groups span 3,
tablet spans 6/4, phones span 12.

## Typography hierarchy

- One rhythm for `h1…h6` (tight leading, negative tracking, `text-wrap: balance`).
- Element-level sizes so the scale applies site-wide, but page-level selectors
  (`.hero h1`, `.section-copy h2`, `.article-content h2`) still override them.
- `p` capped at 70ch (`--ds-measure`) for a stable line length; `text-wrap: pretty`
  removes orphans.

## Components normalised

Buttons (`.btn/.bt`, primary/ghost, 48px min height, 12px radius, unified hover
lift), chips, cards (one radius/border/shadow set for `.svc-card`, `.service-card`,
`.value-card`, `.cat-item`, `.rel-item`, `.side-card`, `.ptf-box`…), `.rich-list`
markers, `.related-links`, breadcrumbs `.ptf-bc`, article body links/headings/
blockquotes/code/captions, tables (dark header, zebra, hover, rounded shell),
form fields (brand focus ring), FAQ `<details>` (+/− affordance), TOC `.kc-toc`,
`.kc-byline`, callouts `.warn`, `.article-cta`, hero type, footer links.

Only *properties*, never structure: no markup, class, copy, image or URL changed.

## Optical alignment details

- `scroll-padding-top` = header height + 16px, so TOC/anchor jumps land below the
  fixed header instead of underneath it.
- Equal internal paddings on every card family; image wrappers locked to 16:10.
- `font-variant-numeric: tabular-nums` on byline dates; `text-align: start` in
  tables (RTL-safe), `inset-inline-*` logical properties throughout.
- Tables get `overflow` shells so wide comparison tables scroll instead of
  breaking the page on tablets.

## Breakpoints

| Range | Behaviour |
|---|---|
| ≤1200 | container 1120, gutter 16 |
| ≤1024 | header 76px, 3-up→2-up, hero/about/contact stacks |
| ≤792 | section rhythm down, 3-up→2-up (related-articles→1-up), article padding 24 |
| ≤560 | everything 1-up, buttons full-width, TOC single column |

## Enrolment & verification

```bash
python3 _tools/design-system/enroll.py           # inject/refresh the link
python3 _tools/design-system/enroll.py --check   # 699 pages, 0 missing
python3 -c "import tinycss2; …"                  # 151 rules, 0 parse errors
node _tools/arch/arch-guard.js --quiet           # PASS
node _tools/uat/run-ci-gate.js                   # see release gate
```

Rollback: `python3 _tools/design-system/enroll.py --remove` (no other file needs
to change).

## One hash refreshed on purpose

`index.html` was the only page whose shell-assets block had no closing
`<!--/ptf-shell-assets-->` marker, so `strip_shell()` could not remove it and the
block was part of the protected hash. The marker is now present (structure fixed)
and the page hash in `preservation.json` was refreshed **once** for that reason —
no article text, headline, CTA or image changed.

## Contrast audit (WCAG 2.1 AA)

| Foreground / background | Ratio | Verdict |
|---|---|---|
| `--ds-brand-ink` #c3370d on white | 5.42 | AA (normal text) |
| `--ds-brand-2-ink` #8a5300 on white | 6.33 | AA |
| white on CTA gradient start #cf3f15 / end #a85c00 | 4.80 / 5.00 | AA |
| `--ds-ink-500` #525d6b on white / on #f6f7f9 | 6.69 / 6.25 | AA |
| `--ds-ink-400` #697485 on white | 4.73 | AA |
| `--ds-ink-600` #3d4653 on white | 9.55 | AAA |
| footer link #c7d3e2 on #0a1420 | 12.21 | AAA |
| footer body #a9b7c9 on #0a1420 | 9.09 | AAA |
| callout text #7a4a00 on #fff5e6 | 6.93 | AA |
| legacy `#ef4b1a` on white | 3.69 | large text only → replaced by ink variant for small text |
| legacy `#f79400` on white | 2.28 | decorative only → never used for text now |
