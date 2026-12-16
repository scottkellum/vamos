// Carries the last edition from one Netlify build to the next (see scripts/build.js).
const DIR = '.cache/edition';

export const onPreBuild = async ({ utils }) => { await utils.cache.restore(DIR); };
export const onPostBuild = async ({ utils }) => { await utils.cache.save(DIR); };
