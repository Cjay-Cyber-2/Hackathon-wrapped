# Hack Unwrapped

**Your year in hackathons, unwrapped.** Drop your Devpost, Devfolio, lablab.ai or DoraHacks profile and get a swipeable story of your hackathon year: how many you joined versus how many you actually shipped, your wins, the prize pools you chased, your busiest month, your stack, your squad, and an AI-written hacker personality with a gentle roast. Then share it as an image or a link.

Built for **Netlify Unwrapped**, Track 2 (work tools or year in review), theme: **Year in review**.

## Real data, not a form

Every number comes from public profile pages, read at request time by Netlify Functions:

| Platform | What we read |
| --- | --- |
| Devpost | Profile, hackathons tab, every project page (built-with tags, which hackathon, winner labels), plus Devpost's public hackathon search for dates, themes, prize pools and registrant counts |
| Devfolio | Public profile and projects tab (embedded page data) |
| lablab.ai | Public profile (embedded page data) |
| DoraHacks | Public hacker page (beta) |
| MLH | MLH has no public hacker profiles, so we read MLH's public season event lists and tag which of your hackathons were MLH events |

The same hackathon listed on two platforms is counted once. If a platform can't be read, the app says so instead of guessing.

## How Netlify primitives power it

- **Netlify AI Gateway** (core feature): after the numbers are counted, a function calls Claude through AI Gateway with the Anthropic SDK and no API key. The model gets only the computed stats and project taglines, and writes the year headline, the archetype explanation, the hacker personality, superpower and kryptonite, a roast, AI-inferred build genres, and a prophecy for next year. It is told never to invent facts.
- **Netlify Functions** with streamed NDJSON responses, so the loading screen shows each platform finishing live.
- **Netlify Blobs**: each wrap is saved under a short id so `/w/<id>` replays the story for anyone, and profile reads are cached for 3 hours.

## Run it

```bash
npm install
npx netlify dev
```

AI Gateway activates after the site's first production deploy.

## Privacy

Only public profile pages are read. A wrap is stored so its share link works. Not affiliated with Devpost, Devfolio, lablab.ai, DoraHacks or MLH.

## License

MIT
