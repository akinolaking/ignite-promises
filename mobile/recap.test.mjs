import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardSummary, firstJourneyEligible, weekEnding, entryTime } from './recap.mjs';

test('first-day history never replaces older, locked or unloaded records', () => {
  const today='2026-03-01';
  assert.equal(firstJourneyEligible([],today),true);
  assert.equal(firstJourneyEligible([{day:today}],today),true);
  assert.equal(firstJourneyEligible([{day:today},{day:'2026-02-28'}],today),false);
  assert.equal(firstJourneyEligible([],today,1),false);
  assert.equal(firstJourneyEligible([],today,0,'2026-02-01'),false);
});

test('seven days end today and use a calendar boundary through leap day and new year', () => {
  const days = weekEnding('2024-03-01');
  assert.equal(days[0].day,'2024-02-24');
  assert.deepEqual(days[5], {day:'2024-02-29',weekday:'Thursday'});
  assert.equal(weekEnding('2027-01-01')[0].day,'2026-12-26');
});

test('recaps count days once, include secondary moods and never expose reflections', () => {
  const history=[
    {day:'2026-12-24',moodId:'tired',context:{moodIds:['tired','tired','peaceful']},reflection:'private'},
    {day:'2026-12-24',moodId:'sad'},
    {day:'2026-12-18',moodId:'peaceful'},
    {day:'2026-12-17',moodId:'worried'},
    {day:'2026-11-25',moodId:'worried'},
    {day:'2026-11-24',moodId:'grateful'},
    {day:'2026-12-25',moodId:'grateful'}
  ];
  const week=dashboardSummary(history,'week','2026-12-24');
  assert.equal(week.count,2);
  assert.equal(week.days[6].moodId,'tired');
  assert.equal(week.days[5].moodId,undefined);
  assert.deepEqual(week.feelings,[{moodId:'peaceful',count:2},{moodId:'tired',count:1}]);
  const month=dashboardSummary(history,'month','2026-12-24');
  assert.equal(month.count,4);
  assert.deepEqual(month.feelings.map(x=>x.count),[2,2,1]);
  assert.ok(!JSON.stringify(month).includes('private'));
});

test('absent times stay empty and real entry times use the local clock', () => {
  assert.equal(entryTime(null),'');
  assert.equal(entryTime('bad'),'');
  assert.equal(entryTime(new Date(2026,5,2,0,9)),'12:09 am');
  assert.equal(entryTime(new Date(2026,5,2,15,8)),'3:08 pm');
});
