// Run under a protected scheduler identity with the matching deployment's
// environment. This worker has no HTTP endpoint and accepts no identifiers.
import { pathToFileURL } from 'node:url';
import { createBilling } from '../server/modules/billing/index.mjs';
import { database } from '../server/shared/database.mjs';

export async function reviewPayments({env=process.env, connect=database, fetcher}={}) {
  const module=createBilling({env,connect,fetcher});
  if (!module.sweep) throw Error('Billing reconciliation disabled');
  return module.sweep();
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==2) throw Error('This task accepts no arguments');
    const counts=await reviewPayments();
    console.info(JSON.stringify({event:'billing.reconciled',...counts}));
    if (counts.failed || counts.skipped || counts.awaiting) process.exitCode=2;
  } catch {
    console.error('Billing review did not run. Check deployment binding, permissions and configuration.');
    process.exitCode=1;
  }
}
