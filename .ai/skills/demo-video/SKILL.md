---
name: demo-video
description: Record an annotated demo video or GIF of the local app (highlight boxes, arrows, zoom, Japanese captions, subtitles). Use for demo videos, walkthroughs, how-to recordings and animated GIFs.
allowed-tools: Bash(./.ai/skills/demo-video/scripts/*) Bash(./bin/playwright:*)
---

# Demo video

Do not write recording code. Write a scenario and run the scripts from the repository root.
The containers, the `playwright` service and the Vite dev server must be running.

```bash
./.ai/skills/demo-video/scripts/record.sh .ai/skills/demo-video/scenarios/login.json login
./.ai/skills/demo-video/scripts/to-gif.sh storage/playwright/demo/login/video.webm "$HOME/login-demo.gif"
```

Then open `storage/playwright/demo/<name>/frames.png` (one frame per caption) and check it before reporting.
Fix any `WARNING` line, and say so if you could not.

## Look

Colours, fonts and shapes come from `theme.css`. Do not style demos anywhere else, and do not edit the
theme for a single video unless the user asks for a different look.

## Scenario

JSON with `start` (path), optional `scale` (default 1.6) and `steps`. Keep one-off scenarios in
`storage/playwright/demo/`; add reusable ones to `scenarios/`.

| Key | Meaning |
| --- | --- |
| `action` | `click`, `fill` or `finish` (large closing caption) |
| `target` | `{ "selector": "#login" }` or `{ "role": "link", "name": "Log in" }` |
| `value` | Text typed by `fill`. It appears in the video, so use demo data only |
| `note` | Label at the end of the arrow |
| `caption` | Bottom caption, also written to `subtitles.vtt` |
| `speech` | Text for narration when it should differ from `caption` (kept in `captions.json`) |
| `zoom` | Zoom to the target |
| `side` | `right`, `bottom`, `left` or `top`; when omitted, one that covers no other UI |
| `waitForUrl` | Set on a click that navigates, e.g. `**/dashboard` |

The session starts logged out. To demo something behind the login, add
`"login": { "email": "test@example.com", "password": "password" }` at the top level; it signs in before recording.

Find selectors with a snapshot (`click` a ref first to see what a menu contains):

```bash
./bin/playwright open http://localhost/login
./bin/playwright snapshot
./bin/playwright close
```

See `scenarios/appearance.json` for logged-in, menu and icon-button steps.

## Limits

- Zoom transforms `<body>`; pages with fixed headers or toasts may need `zoom` left off.
- There is no audio. The subtitle timings are the input for adding narration later.
