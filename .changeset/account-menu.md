---
'@authowl/react': minor
---

`<UserButton />` has a new menu: the picture, name and contact of the person signed in, an icon for each action, and it closes on Escape, on a press outside and when the focus leaves it. In the account dialog the brand starts at the edge, and only the section scrolls, so the footer stays in sight.

The `inherit` theme (the default) now also follows the CSS `color-scheme` of the page when there is no `.dark` class. A page with `color-scheme: dark`, or `light dark` for a visitor whose system is dark, shows the components dark. Set `appearance.theme` to keep one look.
