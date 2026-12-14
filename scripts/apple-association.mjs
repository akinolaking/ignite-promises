import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const productionProject = 'prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk';
const testingProject = 'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b';

export function appleAssociation(env) {
  const details = [];
  const association = { applinks: { details } };
  const live = env.VERCEL_PROJECT_ID === productionProject;
  const testing = env.VERCEL_PROJECT_ID === testingProject &&
    env.VERCEL_PROJECT_PRODUCTION_URL === 'ignite-promises-testing.vercel.app';
  const appID = env.PROMISES_IOS_APP_ID;
  if (env.VERCEL_ENV !== 'production' || (!live && !testing) || !appID) return association;
  if (!/^[A-Z0-9]{10}\.com\.onenetservers\.ignitepromises$/.test(appID)) {
    throw Error('Verify the Promises iOS application identifier');
  }
  details.push({ appIDs: [appID], components: [{ '/': '/j/??????' }] });
  return association;
}

export function writeAppleAssociation(out, env) {
  return writeFile(join(out, '.well-known', 'apple-app-site-association'), JSON.stringify(appleAssociation(env)));
}
