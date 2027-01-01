# ![Propan Frame](branding/banner.png)

<p align="center">See more videos per row on YouTube and read more of each title beside the player.</p>

<p align="center">
  <a href="https://addons.mozilla.org/firefox/addon/propan-frame-for-youtube/"><strong>Add to Firefox</strong></a> &nbsp; · &nbsp; <a href="https://github.com/PropanVibe/propan-frame/releases/tag/v1.0">Release notes for 1.0</a> &nbsp; · &nbsp; <a href="README.ru.md">Русский</a>
</p>

## More room for titles

Smaller thumbnails leave more room for text in the recommendations beside the player. Here’s the same video at the same window width.

![A suggested video before and after enabling Propan Frame, with the first recommendation enlarged for comparison.](branding/firefox/03-titles.png)

On the left, the title ends at “Animated…”. On the right, “GASLIGHT | Animated Short Film 2021” fits on two lines.

## Browsing and playback

- **Home.** The grid adapts as you resize the window or open the sidebar.
- **Full screen.** Scroll down over the video to browse recommendations in a single row. Scroll up to close the row.
- **Search.** Sponsored thumbnails line up with the videos around them. Ads stay visible.
- **Channels.** The Videos and Shorts tabs use the same spacing between cards.

<details>
<summary>View four more screenshots</summary>

![Two rows of videos on the YouTube home page, before and after enabling Propan Frame.](branding/firefox/01-grid.png)

At this width, four videos fit in a row instead of three.

![A video playing on the left with Shorts and suggested videos on the right.](branding/firefox/02-watch.png)

Shorts and compact recommendations sit beside the player.

![A sponsored video between two Blender tutorials in search results.](branding/firefox/04-search.png)

The sponsored result lines up with the two tutorials.

![The same channel showing landscape videos and portrait Shorts.](branding/firefox/05-channel.png)

The gaps between cards stay the same when you switch tabs.

[Full gallery with English captions](branding/gallery.md)

</details>

## Installation

**Firefox Desktop 153 or later.** Open [Propan Frame on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/propan-frame-for-youtube/) and click **Add to Firefox**. There’s nothing to configure.

<details>
<summary>Chrome · manual installation from source</summary>

1. [Download the 1.0 source ZIP](https://github.com/PropanVibe/propan-frame/archive/refs/tags/v1.0.zip) and extract it to a folder you can keep.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder inside the extracted project.

Keep this folder in place. Updates are manual.

</details>

<details>
<summary>Build and test locally</summary>

Run these commands from the project root with Python 3.9 or later. Use new output paths for each build. The packager won’t overwrite an existing ZIP.

```sh
python3 tools/package.py firefox dist/propan-frame-firefox.zip
python3 tools/package.py chrome dist/propan-frame-chrome.zip
```

**Firefox.** Extract the Firefox ZIP. At `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the extracted `manifest.json`. Permanent installation requires Mozilla’s signature.

</details>

## Privacy

Layout changes happen in your browser on `www.youtube.com`. Propan Frame has no analytics and sends no viewing history to the developer.

## Development

Run `./tools/validate.sh` with Node.js 20+ and Python 3.9+. Use `./tools/validate.sh all` to include browser tests in Chrome and Firefox ESR.

[Testing guide (RU)](tests/README.md) · [Layout and limitations (RU)](docs/layout.md) · [Store assets (RU)](branding/README.md)

---

For feedback and permission requests, [contact the developer](https://propanvibe.github.io/#contact).

Code and documentation text under the [MIT License](LICENSE) · [Logo and artwork terms](BRANDING.md)

An independent project by PropanVibe. Not affiliated with Google or YouTube. YouTube is a trademark of Google LLC. [Google brand guidelines](https://about.google/brand-resource-center/)
