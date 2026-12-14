# Hack Unwrapped

**Your year in hackathons, unwrapped.** Point it at your Devpost or Devfolio profile and get a swipeable, Spotify-Wrapped-style story of your hackathon year: how many you joined versus how many you actually shipped, your wins, your busiest month, your stack, your squad, and an AI-written hacker personality with a gentle roast. It plays with its own soundtrack and animations, and ends on a card you can share as an image or a link.

Live: https://hack-unwrapped.netlify.app

Built for **Netlify Unwrapped**, Track 2, theme: **Year in review**.

## How to use it (simple steps)

### If you use Devfolio (easiest)

1. Open https://hack-unwrapped.netlify.app
2. In the **Devfolio** box, type only your username. Example: `dhananjaypai08`. You can also paste your profile link, like `devfolio.co/@dhananjaypai08`.
3. Pick the year (2026 or 2025).
4. Tap **Unwrap my year**.
5. Wait a few seconds. Your story starts by itself. Tap the screen to go to the next slide, hold to pause, and tap 🔊 for music.
6. At the end, tap **Download image** or **Copy link** to share it.

No sign-up, no password. Your Devfolio profile just has to be public.

### If you use Devpost (one extra step, best on a computer)

Devpost blocks servers from reading profiles, so your own browser does the reading.

**On a computer:**

1. Open https://hack-unwrapped.netlify.app
2. Find the button **🎁 Unwrap my Devpost**. Drag it up onto your bookmarks bar. (No bookmarks bar? Press Ctrl+Shift+B on Windows, or Cmd+Shift+B on a Mac, to show it.)
3. Open your own Devpost profile, for example `devpost.com/yourname`.
4. Click the **🎁 Unwrap my Devpost** bookmark you just added.
5. A new tab opens with your year. If nothing happens, allow pop-ups for devpost.com and click the bookmark again.

**On a phone:**

1. On https://hack-unwrapped.netlify.app, press and hold **🎁 Unwrap my Devpost** and choose **Copy link**.
2. Bookmark any page, then edit that bookmark: paste the copied link as its address and name it **Unwrap my Devpost**.
3. Open your Devpost profile, `devpost.com/yourname`.
4. Tap the address bar, type **Unwrap my Devpost**, and tap the bookmark when it shows in the list. (On iPhone Safari, open your bookmarks and tap it there.)

Phones make this fiddly, so a computer is the smooth way.

### Use both

Fill in Devfolio and use the Devpost bookmark: the app puts both together and counts a hackathon only once if it's on both sites.

### Something went wrong?

- **"Profile not found"**: check the spelling of your username and that your profile is public.
- **0 hackathons**: try the other year, or check that your projects are public on your profile.
- **lablab.ai or DoraHacks**: these can't be read yet, so the app tells you instead of guessing.

## Real data, not a form

You never type your stats. Every number comes from public profile pages, and if a platform can't be read, the app says so instead of guessing.

| Platform | How it's read |
| --- | --- |
| Devfolio | Netlify Functions read the public profile (name, skills, all-time stats), the same public project list the profile's Projects tab shows, and each project page (hackathon, date, tech tags, prizes won, teammates) |
| Devpost | Devpost turns away servers, so a one-click bookmark runs in the visitor's own browser on their Devpost profile, reads the public profile, hackathons and project pages, and hands them to the app. Functions then parse them and look up hackathon dates through Devpost's public hackathon search |
| MLH | MLH has no public hacker profiles, so we read MLH's public season event list and tag which of your hackathons were MLH events |
| lablab.ai | Not read: lablab became Starfield Labs and old profiles were not carried over |
| DoraHacks | Not read: it turns away automated readers, and we don't work around that |

The server identifies itself honestly (`HackUnwrapped/1.0`). Sites that turn automated readers away are reported as unavailable, never bypassed. The same hackathon listed on two platforms is counted once.

## How Netlify powers it

- **Netlify AI Gateway** (core feature): after the numbers are counted, a function calls Claude through AI Gateway with the Anthropic SDK and no API key of our own. The model gets only the computed stats and project taglines, and writes the year headline, the archetype explanation, the hacker personality, superpower and kryptonite, a roast, build genres, and a prophecy for next year. It is told never to invent facts, and the app falls back to plain numbers if the AI doesn't answer. It uses Claude Haiku, caches each story in Netlify Blobs so a replayed profile costs nothing, and stops calling the model past a fixed budget, so the free site stays up all year.
- **Netlify Blobs**: each wrap is saved under a short id so `/w/<id>` replays the whole story for anyone, and profile reads are cached for 3 hours.
- **Netlify Functions** stream NDJSON, so the loading screen shows each platform finishing live.

## The experience

- Full-screen story slides with tap, swipe and hold-to-pause, clip-path transitions, floating shapes and confetti on wins.
- An original upbeat soundtrack synthesized in the browser with Web Audio (no audio files), with a mute button that remembers your choice. Motion respects `prefers-reduced-motion`.
- A summary card drawn on canvas for download or the native share sheet.

## Run it

```bash
npm install
npx netlify dev
npm test
```

AI Gateway activates after the site's first production deploy.

## Privacy

Only public pages are read. A wrap is stored so its share link works; nothing else is kept. Not affiliated with Devpost, Devfolio, lablab.ai, DoraHacks or MLH.

## License

MIT
