// Runs on Wednesdays at 02:00 UTC and starts a full rebuild with new research.
// Runs again at 08:00 and 14:00 UTC, rebuilding only if the live site still
// shows last week (say the first build failed). The research takes minutes and
// scheduled functions stop after 30 seconds, so the work happens in the build
// and this only pulls the trigger.
import { shouldRebuild, startBuild } from '../../src/schedule.js';

export default async () => {
  const hook = process.env.BUILD_HOOK_URL;
  if (!hook) throw new Error('BUILD_HOOK_URL is not set: create a build hook in Netlify and add its URL as an environment variable.');
  const { build, why } = await shouldRebuild({ site: process.env.URL });
  console.log(build ? `Starting a build: ${why}` : `No build needed: ${why}`);
  if (build) await startBuild(hook);
};

// Netlify reads this statically, so it must stay a literal. Keep it equal to CRON in src/schedule.js.
export const config = { schedule: '0 2,8,14 * * 3' };
