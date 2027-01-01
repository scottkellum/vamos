// The GitHub backup for the weekly build (.github/workflows/weekly.yml). It starts
// a build only if the live site still shows an older week, so it costs nothing
// when Netlify's own schedule worked. With --force it always starts one.
import { shouldRebuild, startBuild } from '../src/schedule.js';

const hook = process.env.BUILD_HOOK_URL;
const site = process.env.SITE_URL?.replace(/\/+$/, '');
const force = process.argv.includes('--force');

if (!hook) throw new Error('Add the Netlify build hook URL as the repository secret BUILD_HOOK_URL.');
if (!site && !force) throw new Error('Add the site address (for example https://example.netlify.app) as the repository variable SITE_URL.');

const { build, why } = force ? { build: true, why: 'started by hand' } : await shouldRebuild({ site, first: false });
console.log(build ? `Starting a build: ${why}` : `No build needed: ${why}`);
// Fail the run, so GitHub flags it, rather than skipping quietly every week.
if (!build && /could not be read/.test(why)) {
  console.log(`::error::Could not read ${site}/edition.json. Check SITE_URL, and that the site is up and not password-protected.`);
  process.exitCode = 1;
}
if (build) {
  await startBuild(hook, fetch, force ? 'Manual edition (GitHub)' : 'Weekly edition (GitHub backup)');
  console.log('Build started: follow it under Deploys in Netlify.');
}
