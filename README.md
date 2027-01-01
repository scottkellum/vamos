# Vamos

A one-page family weekend guide to Madrid in Spanish, English, Russian and Portuguese. It rebuilds itself every Wednesday at 02:00 UTC, using the Gemini API for research, translation and the hero image.

## Put it online

1. Push this repository to GitHub and import it in Netlify. `netlify.toml` already has the build settings.
2. Create a Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) on a project **with billing enabled**. Google Search and image generation have no free API tier.
3. In Netlify, open **Project configuration → Developer settings → Continuous deployment → Build hooks** and create a hook for the `main` branch.
4. Under **Project configuration → Environment variables**, add both of these and tick **Contains secret values**. If your plan shows scopes, choose at least **Builds** and **Functions**; without a scope picker, every variable already reaches both.
   - `GEMINI_API_KEY`: the key (the build needs it)
   - `BUILD_HOOK_URL`: the hook's URL (the scheduled function needs it)
5. Deploy. Functions only see environment variables from the deploy they came with, so after adding or changing one, deploy again (**Deploys → Trigger deploy**). Then check **Cloud compute → Functions**: `weekly-rebuild` should have a **Scheduled** badge and show its next run.
6. Set up the GitHub backup: in the repository's **Settings → Secrets and variables → Actions**, add the secret `BUILD_HOOK_URL` (the same hook URL) and, under **Variables**, `SITE_URL` (the site's address, such as `https://example.netlify.app`).
7. Test both paths:
   - Netlify: **Cloud compute → Functions → weekly-rebuild → Run now**. Outside Wednesday 02:00–08:00 UTC it only builds if the site is out of date; its log says what it decided.
   - GitHub: **Actions → Weekly edition → Run workflow**. A deploy titled "Manual edition (GitHub)" should appear under **Deploys** in Netlify within seconds and finish in a few minutes.

The first deploy fails with a clear message if it runs before the key is added. Add the key and deploy again.

## How the weekly run works

Two schedules start builds through the same build hook, and a build started by the hook always fetches new data and asks Gemini for a new edition covering Thursday to the following Wednesday. The build (`scripts/build.js`) does the work, because scheduled functions are limited to 30 seconds.

- **Netlify** (`netlify/functions/weekly-rebuild.mjs`) runs on Wednesdays at 02:00 UTC (03:00 in Madrid in winter, 04:00 in summer) and always starts a build. It runs again at 08:00 and 14:00 UTC, and builds again only if the live site still shows last week.
- **GitHub Actions** (`.github/workflows/weekly.yml`) is the backup. It runs on Wednesdays at 03:17, 09:17 and 15:17 UTC and every morning at 06:17 UTC. It reads the live `edition.json` and starts a build only if the site shows an older week, so a good week still costs one Gemini run. A run that can't start a build, or can't read the live site, fails; GitHub notifies whoever last edited the schedule in `weekly.yml` (by email, if Actions notifications are on in their GitHub settings). The run log says what it found.

The decision logic is in `src/schedule.js`. Both checks need to read `edition.json` from the live site, so they can't help while the site is password-protected.

Scheduled functions run only on the published deploy, and the schedule comes from that deploy: a deploy made without the function (by CLI or drag and drop) has no schedule. If you lock auto-publishing or stop builds in Netlify, the weekly build doesn't go live.

In a public repository, GitHub turns scheduled workflows off after 60 days without a commit. If **Actions** says the workflow is disabled, turn it back on there.

### If the site didn't update

1. **Netlify → Deploys**: look for a deploy titled "Weekly edition" on Wednesday. If there is one and it failed, its log says why; the site that was live stays up. A build also fails if Netlify's secret scanning finds a key in the output.
2. If there is none, open **Cloud compute → Functions → weekly-rebuild**. No function, or no **Scheduled** badge, means the published deploy doesn't include it. An error about `BUILD_HOOK_URL` means the variable is missing, isn't available to functions, or was added after the last deploy. Function logs may only go back 24 hours, so press **Run now** to see a fresh one.
3. **GitHub → Actions → Weekly edition** shows each backup run and what it decided.
4. Check that the build hook still exists and builds `main`; that builds are active (**Project configuration → Developer settings → Continuous deployment → Build settings → Build status**); and that the team hasn't run out of credits, which pauses projects and stops new deploys (**Team → Billing**).

## What the build does

| Step | Done by |
| --- | --- |
| Days off, Thursday to Wednesday | Code, from the official school calendar in `data/school-calendar.json`. When the Comunidad publishes a new PDF, Gemini reads it and the result must pass sanity checks. |
| Forecast | Open-Meteo (no key needed) |
| City events feed | Parsed by code, so titles, dates and links are exact. Gemini adds descriptions and missing times. |
| [Madrid with Kids](https://madridwithkids.com/) calendar | Read by code from the site's public events API, so titles, times, venues and links are exact. Gemini adds a description and the family price. These events, like the feed's, always make the page. |
| [Canwegoo](https://canwegoo.com/madrid/buscar/) listings | Read by code from the public data file behind its search page. Code keeps plans on during the edition that suit a 3- and a 6-year-old within 10 km of Chamberí, leaving out sold-out shows and day camps: the nearest 120 go to Gemini. Gemini picks up to 20 and reads each plan's schedule text to place it on the right days. Names, venues and links (Canwegoo's page for each plan) come from the listing. |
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
