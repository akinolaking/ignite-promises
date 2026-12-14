// One bounded pull from a dedicated Google Play test subscription. Keep
// credentials in the private worker environment. No public callback required.
import { pathToFileURL } from 'node:url';
import { createBilling } from '../server/modules/billing/index.mjs';
import { database } from '../server/shared/database.mjs';

export async function processPlayUpdates({env=process.env,connect=database,fetcher}={}) {
  const module=createBilling({env,connect,fetcher});
  if (!module.playUpdates) throw Error('Google Play test notifications disabled');
  return module.playUpdates();
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==2) throw Error('This task accepts no arguments');
    const result=await processPlayUpdates();
    console.info(JSON.stringify({event:'billing.play_notifications',...result}));
    if (result.retry) process.exitCode=2;
  } catch {
    console.error('Play notification pull failed. Check the preview binding, permissions and queue configuration.');
    process.exitCode=1;
  }
}
