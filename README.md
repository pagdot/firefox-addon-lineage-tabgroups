# Lineage Tab Groups

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.txt)
[![Firefox 139+](https://img.shields.io/badge/firefox-139%2B-orange)](https://addons.mozilla.org/en-US/firefox/addon/lineage-tab-groups/)
[![Get it on AMO](https://img.shields.io/amo/v/lineage-tab-groups?label=Get%20on%20AMO)](https://addons.mozilla.org/en-US/firefox/addon/lineage-tab-groups/)
 
**Lineage Tab Groups** keeps related tabs together. Every tab opened *from* another tab (link click, Ctrl+click, middle-click, `window.open`) is placed in the same tab group as the tab that opened it if it is already in a group. Both are placed together in a new tab group otherwise.

Tabs with no opener (Ctrl+T, session restore, a new window) are never touched, and pinned tabs are never moved into a group. Tabs opened from a pinned tab are instead grouped with their siblings. A **Group now** button in the options panel applies the same rule to tabs that are already open, collapsing opener chains into a single group.

This extension is based on [New Tab Same Group](https://addons.mozilla.org/en-US/firefox/addon/new-tab-same-group/) and inspired by [Tree Style Tab](https://addons.mozilla.org/en-US/firefox/addon/tree-style-tab/). The Icon is based on [Firefox Kit with tab groups](https://github.com/FirefoxUX/acorn-icons/blob/a922261e1e0b94e7e8d5afb0e4f20c6fa6e6d062/illustrations/mobile/svg/kit/kit-tab-groups.svg).

---

## 🚀 Features

- A tab opened from a link (Ctrl+click, middle-click, open in new tab) is grouped with the tab the link was clicked from
- If that source tab isn't in a group yet, a new group is created containing both the source tab and the new tab
- New groups are named after the initial tab
- Tabs opened from the same tab keep the order in which they were opened, whenever the extension creates or joins their group (e.g. a burst of tabs opened from a tab that is not in a group yet — the newest one lands at the end of its siblings)
- A tab opened from a source that is already in a group is placed there by Firefox itself, directly after the source — the extension leaves it exactly where Firefox put it and never moves it (no visible tab jumping)
- Pinned tabs are excluded: a pinned tab is never put into a group, and a pinned opener is never dragged into a new one. Instead, the new tab joins a group with the other (unpinned) tabs that were opened from that same pinned tab (a group is created when none exists yet)
- Tabs opened without a source (Ctrl+T, session restore, new window) are left outside any group
- **Group now** button in the options panel: one click moves every already-open tab in the window into the group of the tab that opened it (a group is created when the opener isn't grouped yet; tabs opened from a pinned opener are grouped with their siblings)
- Zero tracking
- Works with both classic horizontal tabs and vertical as well

---

## 📸 Screenshots

![Options page screenshot](images/lineage-tabgroups-capture-1.png)

*Screenshot of the options panel.*

---

## 🛠 Requirements

- Firefox 139 or higher
- The browser’s native tab grouping system must be enabled
- Other browsers with tab group support (not tested)

---

## 🤖 Use of AI

The code of this extension is based on [New Tab Same Group](https://addons.mozilla.org/en-US/firefox/addon/new-tab-same-group/) and extended by the use of AI, reviewed tested and reworked by me (a human). I kept it simple so I'm able to review it well enough.


## ⚙️ How to Enable Tab Groups in Firefox

This extension works with both **classic horizontal tabs** and **vertical tabs in the sidebar**.

If you don’t see tab groups:

- Open the sidebar via `F9` or View → Sidebar → Tabs
- Right-click on a tab and choose **Move Tab to New Group**

### If tab grouping is missing entirely:

1. Go to `about:config`
2. Search for `browser.tabs.grouping.enabled`
3. If it exists, set it to `true`
4. Restart Firefox

> 🟣 Note: This extension only works with **native tab grouping**, not third-party tab managers.

---

## 🧩 Installation

Download from [addons.mozilla.org](https://addons.mozilla.org/en-US/firefox/addon/lineage-tab-groups/).


## 📝 License

MIT — see [`LICENSE.txt`](LICENSE.txt)
