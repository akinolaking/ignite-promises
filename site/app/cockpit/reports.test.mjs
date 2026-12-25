import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pageRange,csv,dateMatches,statusMatches} from './reports.ts'
test('the last page remains valid as filters and live totals change',()=>{
 assert.deepEqual(pageRange(51,2,25),{current:2,pages:3,start:50,end:51})
 assert.deepEqual(pageRange(9,2,25),{current:0,pages:1,start:0,end:9})
 assert.equal(pageRange(0,100,10).current,0)
 assert.equal(pageRange(60,0,0).end,10)
})
test('date filters use inclusive UTC dates and response class filters use exact ranges',()=>{
 assert.equal(dateMatches('2026-12-24T23:30:00-02:00','2026-12-25','2026-12-25'),true)
 assert.equal(dateMatches('2026-12-26T00:00:00Z','','2026-12-25'),false)
 assert.equal(statusMatches(429,'4'),true)
 assert.equal(statusMatches(500,'4'),false)
})
test('CSV safely quotes embedded delimiters and neutralises formulas',()=>{
 assert.equal(csv([['He said "hi", today',' =1+2',42]]),'"He said ""hi"", today","\' =1+2","42"\r\n')
})
