import test from 'node:test';
import assert from 'node:assert/strict';
import {bookmarkKey,withBookmark} from './bookmark.mjs';

test('order repeated taps and deletion per user while other accounts can proceed independently',async()=>{
  const first=bookmarkKey('user_1'),other=bookmarkKey('user_2');
  const order=[];
  const gate=Promise.withResolvers();
  const save=withBookmark(first,async()=>{await gate.promise;order.push('save');});
  const unsave=withBookmark(first,async()=>{order.push('unsave');throw new Error('store failed');});
  const erase=withBookmark(first,async k=>{assert.equal(k,first);order.push('erase');});
  await withBookmark(other,async()=>order.push('other'));
  assert.deepEqual(order,['other']);
  gate.resolve();
  await Promise.all([save,assert.rejects(unsave,/store failed/),erase]);
  assert.deepEqual(order,['other','save','unsave','erase']);
  await assert.rejects(withBookmark(bookmarkKey(''),()=>assert.fail()),/unavailable/);
});
