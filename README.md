# Chrome plugins

Small Chrome extensions (Manifest V3) with no dependencies. The extension UI is in Polish.

| Extension | What it does | Shortcut |
| --- | --- | --- |
| [YouTube Topics](youtube-topics) (YouTube Tematy) | Replaces the algorithmic YouTube home page with **your own topics**. Each topic is a private playlist that the extension creates in one click, with an optional description of what to look for. Videos you have started are at the top of each topic. A daily review (a scheduled Claude task) adds new videos that match each description, and the home page shows what was added. It also hides Shorts, related videos and end screens. All changes to your account go through the official **YouTube Data API v3** with Google sign-in (OAuth). Diagrams and setup: [youtube-topics/README.md](youtube-topics/README.md). | – |
| [YouTube Focus](youtube-focus) | Click the icon to dim everything except the video you are watching. Click again or press Esc to turn it off. Works in the current tab, on YouTube and other sites with video. | Alt+Shift+F |
| [PiP Anywhere](pip-anywhere) | Opens the current video in Picture in Picture, even when the site blocks it or the video is inside an iframe. Click again to close. | Alt+Shift+P |
| [Invert Colors](invert-colors) | Inverts colors on every site while keeping photos, videos and background images as they are. Stays on until you click again. | Alt+Shift+I |
| [WP Clean](wp-clean) (WP bez reklam) | Hides ad slots on Wirtualna Polska sites (wp.pl, money.pl, o2.pl, pudelek.pl and others). Ads still load but stay invisible, so the site does not detect an ad blocker. | – |

## Installation

1. Get the repository: `git clone https://github.com/zdzislawbela/chrome-plugins.git` or **Code → Download ZIP**.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the extension's folder, e.g. `youtube-topics`.
4. Pin the icon via the puzzle icon next to the address bar.

Change keyboard shortcuts at `chrome://extensions/shortcuts`.

YouTube Topics needs a one-time Google Cloud project (free) for its OAuth client. Steps are in [youtube-topics/README.md](youtube-topics/README.md#first-run).

## Notes

- **YouTube Topics** tracks watch progress itself, from the player in this Chrome, because the YouTube Data API does not expose watch history. Videos watched on a phone or TV do not count as started.
- **Invert Colors** treats small background images (under 64 px) as page elements and inverts them. Sites that are already dark become light.
- **WP Clean** does not remove video ads played before a clip in the WP player. It relies on how WP marks ad slots, so it may need fixes after WP changes its pages.
