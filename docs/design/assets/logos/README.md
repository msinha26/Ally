# Logos — not yet supplied

This folder is empty on purpose. No logo, wordmark or brand mark was supplied with the PRD or the
screens canvas, and none should be invented here.

The welcome screen (S1, `../../mockups/screens/Main.dc.html`) currently carries a text title, not a mark.

## What is needed before the first public build

| File | Purpose |
| --- | --- |
| `ally-logo.svg` | Primary lockup, source of truth, scalable |
| `ally-logo.png` | Raster export at @1x, @2x and @3x for contexts that reject SVG |
| `ally-mark.svg` | Square mark on its own, no wordmark, for the avatar slot and the app shell |
| `ally-logo-mono.svg` | Single-colour version for low-contrast and print contexts |

Match `../../design-guidelines.md`: the accent is `#F2A7B8` on `#4A1A2C`, headings are Plus Jakarta Sans.
A mark placed on the accent fill must keep 4.5:1 against it, which rules out light pinks and most greys.
