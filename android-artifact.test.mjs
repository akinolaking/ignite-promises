import test from 'node:test';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('published current Android APK matches its signature, package, version, dashboard and API', {
  skip: process.env.GITHUB_ACTIONS !== 'true',
}, () => {
  const current=JSON.parse(readFileSync('releases/android/current.json','utf8')).versionCode;
  for(const code of current===22?[21,22]:[21])execFileSync('bash',['validation/android/check-distribution.sh',String(code)],{stdio:'inherit'});
});
