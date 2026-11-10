# Design System: Acme Advisory

## Identity

- **Aesthetic**: Obsidian Capital (Homepage Asset Pack v2)
- **Differentiation anchor**: Full-bleed architectural photography, Cormorant
  Garamond headlines in white/gold, a hexagonal gold "S" seal, and tabular gold
  figures on near-black. Luxury restraint — dark room, one metal.
- **Mood**: Discreet. High-trust. Investment-grade.

### 2026-08-12 — redesign from Homepage Asset Pack v2

Replaces the 2026-08-05 "Private Ledger" warm-paper system for the public
marketing surface. The consulting-only business model is unchanged: no remodel
catalog, no `/services` / `/work` / `/areas/*`, CTA remains a booking verb
(**Book a Time →**), and every public figure still comes from `lib/about.ts` /
`lib/consulting.ts` — the mock's `$250M` / `98%` placeholders are **not**
adopted.

**What carried forward from Private Ledger:** sharp corners (`--radius: 0`),
mono labels, no glassmorphism, no SaaS card soup, no invented testimonials.

**What changed:** dark-first chrome, Cormorant Garamond + Instrument Sans
(2026-08-14; Playfair + Inter were the pack defaults and read as generic), gold
seal `#D4AF37`, hexagonal S mark, full-bleed hero photography allowed for atmosphere.

## Why this is not "every other consulting site"

The pack's skyline hero is deliberate atmosphere for an owner's-rep practice
that advises on capital projects — not a contractor lead-gen collage. We still
refuse:

- Gradient orbs / glassmorphism
- Rounded pill clusters and multi-layer shadows
- "Trusted by" logo strips with invented clients
- Fake project names or fake performance percentages
- Remodel-catalog routes that were removed 2026-08-05

## Colors

Two themes. Dark is the **default** marketing read. Every pair below is
checked with the WCAG relative-luminance formula.

### Dark — "Obsidian Capital" (default)

| Token | Value | Use |
|---|---|---|
| `--background` | `#0B0B0D` | true black page |
| `--surface` | `#121214` | raised panels, service bar |
| `--foreground` | `#EDEDED` | primary type |
| `--muted-foreground` | `#A0A0A0` | secondary type |
| `--border` | `#1A1A1C` | hairlines |
| `--border-strong` | `#EDEDED` | focus / strong rules |
| `--surface-inverted` | `#EDEDED` | rare inverted strips |
| `--foreground-inverted` | `#0B0B0D` | type on inverted |
| `--brand-red` (gold) | `#D4AF37` | seal, CTAs, accents |
| `--brand-red-strong` | `#F5C26B` | hover |
| `--brand-red-paper` | `#7A5A10` | gold on ivory inverted |
| `--brand-blue` (dark gold) | `#B8860B` | secondary metal |
| `--error` | `#E2685F` | destructive only |

### Light — "Ivory Capital"

| Token | Value | Use |
|---|---|---|
| `--background` | `#F7F4EC` | warm paper |
| `--surface` | `#FFFFFF` | panels |
| `--foreground` | `#0B0B0D` | ink |
| `--muted-foreground` | `#6E6250` | captions |
| `--border` | `#E4DCC8` | hairlines |
| `--surface-inverted` | `#0B0B0D` | dark chrome bars |
| `--foreground-inverted` | `#EDEDED` | type on chrome |
| `--brand-red` | `#8A6414` | gold on paper (AA) |
| `--brand-red-strong` | `#6E4F0C` | hover |
| `--brand-red-paper` | `#D4AF37` | gold on black chrome |
| `--brand-blue` | `#7A4A22` | bronze secondary |
| `--error` | `#8B2331` | destructive |

## Typography

| Role | Family | Notes |
|---|---|---|
| Display / H1–H2 | **Cormorant Garamond** | High-contrast editorial luxury; replaced Playfair 2026-08-14 |
| UI / body | **Instrument Sans** | Quiet modern grotesk; replaced Inter (AI-default) 2026-08-14 |
| Lede / emphasis | **Cormorant Garamond** (`font-serif`) | Same family, lighter weight |
| Mono labels | **Geist Mono** | sheet stamps, nav labels |

Do **not** reintroduce Inter or Playfair Display — they read as generic AI
consulting-site defaults.

## Components

- **Primary CTA**: solid gold (`bg-brand-red`), black/near-black label, arrow
- **Secondary CTA**: text or ghost gold outline
- **Header**: always dark chrome (`surface-inverted` in light / `background` in dark), gold active underline optional
- **Service bar**: five equal columns on desktop, horizontal scroll or stack on mobile — content mapped to real consulting capabilities, not invented products
- **Featured work**: real Anytown renovation photos only; labels describe the work, never fictional towers
- **Radius**: `0px` sitewide

## Motion

Subtle: hero fade-in, service row hover border, project strip scroll affordance.
No bounce, no parallax noise.

## Assets

| Path | Role |
|---|---|
| `public/img/hero/coastal-sunset.webp` | Homepage hero + about/schedule grounds |
| `public/img/textures/black-gold-marble.webp` | Rates/principles grounds + CTA texture |
| `public/img/projects/*-after.webp` | Featured work + interior sheet grounds / atmosphere bands |
| `lib/marketing-imagery.ts` | Canonical map of reviewed grounds per sheet |
| `components/marketing/atmosphere-band.tsx` | Mid-page full-bleed photographic breaks |
| `public/img/brand/logo-hex-s.png` | Raster source for icons |
| `components/brand/logo.tsx` | Canonical SVG mark |
| `app/icon.svg`, `app/favicon.ico`, `public/icon-*.png` | Regenerated 2026-08-12 |

## Hard rules (unchanged)

- Brand colors are tokens — never hardcode hex in components
- Money/claims still import from consulting-terms / about / consulting
- CTA verb: **Book a Time →** (not "Pull a Ticket")
- If brand gold changes again, regenerate the **whole** icon set
