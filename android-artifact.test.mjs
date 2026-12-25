import test from 'node:test';
import {execFileSync} from 'node:child_process';

test('published Android 21 APK matches its signature, package, version, dashboard and API', {
  skip: process.env.GITHUB_ACTIONS !== 'true',
}, () => {
  execFileSync('bash', ['validation/android/check-distribution.sh'], {stdio: 'inherit'});
});
