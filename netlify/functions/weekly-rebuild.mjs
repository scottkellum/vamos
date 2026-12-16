// Runs every Wednesday at 02:00 UTC and starts a full rebuild of the site.
// The research takes minutes and scheduled functions stop after 30 seconds,
// so the work happens in the build and this only pulls the trigger.
export default async () => {
  const hook = process.env.BUILD_HOOK_URL;
  if (!hook) throw new Error('BUILD_HOOK_URL is not set: create a build hook in Netlify and add its URL as an environment variable.');
  const url = new URL(hook);
  url.searchParams.set('trigger_title', 'Weekly edition');
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'weekly', signal: AbortSignal.timeout(8_000) });
      if (!res.ok) throw new Error(`build hook answered HTTP ${res.status}`);
      return;
    } catch (err) {
      if (attempt === 3) throw new Error(`Could not start the weekly build: ${err.message}`);
    }
  }
};

export const config = { schedule: '0 2 * * 3' };
