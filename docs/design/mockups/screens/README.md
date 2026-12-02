# Screen mockups

These are the source files of the 20 Ally screens, copied out of the
[Ally — screens and navigation](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f)
canvas at canvas version `1796128269-67ba`.

## What is here

| File pattern | What it is |
| --- | --- |
| `Main.dc.html` … `Moderator.dc.html` | The 20 laptop and tablet screens, 1280×900, each a self-contained Design Component page |
| `PhoneHome.dc.html` | One example of a phone variant, 390×844. The phone variants are thin wrappers that re-render the laptop screen at phone width |
| `SideNav.dc.html`, `BottomNav.dc.html` | The two forms of the shared navigation, imported by every screen via `<dc-import>` |
| `ally.css` | The stylesheet all screens link. This is the authoritative source for Ally's colours, type and spacing, and is the basis of `../../design-guidelines.md` |
| `canvas.json` | The canvas index: frame geometry, titles and grouping for all 43 artboards |

## What these files do and do not do

They are the **authoritative markup, copy and layout** for each screen. Read them to answer "what exactly
does this screen say and show", down to the fixed microcopy.

They **do not render as plain HTML** opened from disk. Each one begins with
`<script src="./support.js"></script>` and uses `<x-dc>`, `<helmet>` and `<dc-import>` elements supplied
by the canvas runtime, which is not in this repo. To see the screens working, open the canvas link above
and press Play on S1.

Only the laptop screens and one phone example were copied. The remaining 19 phone artboards are wrappers
with no unique content; the canvas is the place to view them.

## Keeping them in step

The canvas is the editable original. If a screen changes there, re-copy the affected file here rather
than editing it in place, and note the new canvas version at the top of this file. If you change a screen
here instead, the canvas and the repo will disagree and the canvas will win the next time anyone looks.
