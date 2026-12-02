# Favicon — not yet supplied

Empty on purpose. The favicon derives from the square mark in `../logos/`, which does not exist yet.

## What is needed

| File | Purpose |
| --- | --- |
| `favicon.ico` | 16, 32 and 48px, for older browsers |
| `favicon-16.png`, `favicon-32.png` | Modern browser tab icon |
| `apple-touch-icon.png` | 180×180, iOS home screen. Ally ships as a responsive web app with nothing to install from an app store (PRD 9.1), so the home-screen icon is the only app icon users will see |
| `icon-192.png`, `icon-512.png` | Android and PWA install prompt |
| `site.webmanifest` | Name, short name, theme colour, icon list |

Theme colour should be `#FFFFFF`, matching the top of the app background gradient, so the browser chrome
does not clash with the page. Background colour `#F7F7F9`.
