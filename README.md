# Vamos

A one-page family weekend guide to Madrid in Spanish, English, Russian and Portuguese. It rebuilds itself every Wednesday at 02:00 UTC, using the Gemini API for research, translation and the hero image.

## Put it online

1. Push this repository to GitHub and import it in Netlify. `netlify.toml` already has the build settings.
2. Create a Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) on a project **with billing enabled**. Google Search and image generation have no free API tier.
3. In Netlify, open **Project configuration → Build & deploy** (or **Developer settings**) **→ Build hooks** and create a hook for the `main` branch.
4. Under **Environment variables**, add both of these and mark them as secret:
   - `GEMINI_API_KEY`: the key
   - `BUILD_HOOK_URL`: the hook's URL
5. Deploy. To test the schedule, open **Functions → weekly-rebuild → Run now**.

The first deploy fails with a clear message if it runs before the key is added. Add the key and deploy again.

## How the weekly run works

`netlify/functions/weekly-rebuild.mjs` fires on the cron `0 2 * * 3` and calls the build hook. The build (`scripts/build.js`) then does the work, because scheduled functions are limited to 30 seconds.

| Step | Done by |
| --- | --- |
| Days off, Thursday to Wednesday | Code, from the official school calendar in `data/school-calendar.json`. When the Comunidad publishes a new PDF, Gemini reads it and the result must pass sanity checks. |
| Forecast | Open-Meteo (no key needed) |
| City events feed | Parsed by code, so titles, dates and links are exact. Gemini adds descriptions and missing times. |
| [Madrid with Kids](https://madridwithkids.com/) calendar | Read by code from the site's public events API, so titles, times, venues and links are exact. Gemini adds a description and the family price. These events, like the feed's, always make the page. |
| Madrid with Kids weekly roundup | Gemini picks out what's on during the edition's days and checks each plan's own page. These picks rank ahead of other search results. |
| Other events, day trips, getaways | Six more narrow Gemini requests in parallel |
| Checks | Code: wrong dates, duplicates, dead links, and pages that don't mention the event are dropped |
| Translation | Gemini, once, on the final list |
| Hero image | Gemini, from the forecast. If that fails, a Wikimedia Commons photo of Madrid in similar weather. |

If a step fails, the page goes out without it. If there isn't enough for a useful page, the build fails and last week's site stays up.

Pushing code midweek reuses this week's content, which is kept in Netlify's build cache, so it costs nothing. Set `FORCE_REFRESH=1` to research again.

## Work on it locally

```sh
npm install
npm run build:sample && npm run serve   # sample content, no key needed
npm test
```

For a real edition, run `cp .env.example .env`, add your key to `.env` (ignored by git) and run `npm run build`.

## Settings

`src/config.js` holds the household description, sources, models and limits. These environment variables are optional:

| Variable | Effect |
| --- | --- |
| `GEMINI_MODELS`, `GEMINI_IMAGE_MODELS` | Comma-separated model IDs, tried in order |
| `GEMINI_SEARCH=off` | Research only from the listed pages, without Google Search |
| `FORCE_REFRESH=1` | Ignore the live edition and research again |
| `EDITION_DATE=YYYY-MM-DD` | Build as if it were this date |

## Before you make it public

Google's [terms for search grounding](https://aistudio.google.com/docs/terms) say grounded results may be shown only to the person who submitted the prompt, only alongside Google's search suggestions, and limit caching them. This site deliberately leaves the suggestions out, so with search on it doesn't meet those terms, public or private. `GEMINI_SEARCH=off` avoids the problem but gives fewer events. If you leave search on, at least keep the site private (Netlify can password-protect it on some plans).
