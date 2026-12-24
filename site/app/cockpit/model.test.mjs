import test from 'node:test'
import assert from 'node:assert/strict'
import {accessError,canClaim,incidentCategory,matches,permissions,reviewCandidates,sections} from './model.ts'

test('staff navigation never falls back to a broader workspace',()=>{
  assert.deepEqual(permissions.technical,['health','incidents'])
  assert.deepEqual(permissions.safeguarding,['alerts','reviews'])
  assert.deepEqual(permissions.reviewer,['reports'])
  assert.deepEqual(permissions.independent,['reviews'])
  assert.deepEqual(permissions.invited,['invitation'])
  assert.equal(permissions.admin.includes('reports'),false)
  for(const [role,areas] of Object.entries(permissions)){
    assert.equal(areas.length,new Set(areas).size)
    for(const area of areas)assert.ok(Object.hasOwn(sections,area))
    for(const area of ['access','finance','audit','providers','applications','resources','overview','live']){
      assert.equal(areas.includes(area),role==='admin')
    }
  }
})

test('only escalated unassigned requests and open contact concerns can be referred',()=>{
  const alerts=[
    {id:'new',status:'open'},
    {id:'assigned',status:'open',escalated:'now'},
    {id:'eligible',status:'accepted',escalated:'now'},
    {id:'closed',status:'closed',escalated:'now'},
    {id:'concern',status:'closed',escalated:'now',concern:'conduct'},
  ]
  assert.deepEqual(reviewCandidates(alerts,[{id:'assigned'}]).map(x=>x.id),['eligible','concern'])
})

test('a claimed alert cannot be reassigned until 24 hours have elapsed',()=>{
  const row={claimed:'2026-10-01T10:00:00Z'}
  assert.equal(canClaim(row,Date.parse('2026-10-02T09:59:59Z')),false)
  assert.equal(canClaim(row,Date.parse('2026-10-02T10:00:00Z')),true)
  assert.equal(canClaim({claimed:'invalid'}),false)
})

test('logs are searchable and an incident is linked to the appropriate service',()=>{
  assert.ok(matches('sTrIpE','stripeWebhook','503'))
  assert.equal(incidentCategory('stripeWebhook'),'billing')
  assert.equal(incidentCategory('media'),'audio')
  assert.equal(incidentCategory('me'),'accounts')
  assert.equal(incidentCategory('entries'),'sync')
  assert.equal(incidentCategory('unknown'),'security')
})

test('the UI discloses neither internal errors nor a false successful write',()=>{
  assert.match(accessError({status:403,code:'mfa_required'}),/two-step/)
  assert.match(accessError({status:403}),/does not have access/)
  assert.match(accessError({status:409}),/Refresh/)
  assert.match(accessError(new Error('database credential'),true),/could not be confirmed/)
  assert.doesNotMatch(accessError(new Error('database credential')),/credential/)
})
