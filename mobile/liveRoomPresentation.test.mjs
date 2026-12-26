import test from 'node:test';
import assert from 'node:assert/strict';
import {roomMicStatus,roomAudioLabel} from './liveRoomPresentation.mjs';
test('room status never labels connecting, muted or private-check microphone as speaking',()=>{
 for(const phone of ['permission','starting','idle','test','local','picker'])assert.equal(roomMicStatus({phone}).active,false);
 assert.equal(roomMicStatus({scheduled:true,phone:'live',studio:false}).active,false);
 assert.equal(roomMicStatus({phone:'live',mic:{ready:true,hasMic:true,muted:true}}).label,'Muted');
 assert.equal(roomMicStatus({phone:'live',mic:{ready:false,hasMic:true,muted:false}}).active,false);
 assert.equal(roomMicStatus({phone:'live',mic:{ready:true,hasMic:true,muted:false}}).active,true);
 assert.equal(roomMicStatus({phone:'live',studio:false}).active,true);
 assert.equal(roomAudioLabel({relayActive:false}),'Audio off');
 assert.equal(roomAudioLabel({relayActive:true,scheduled:true}),'Scheduled');
 assert.equal(roomAudioLabel({relayActive:true}),'Audio source ready');
 assert.equal(roomAudioLabel({relayActive:true},{phone:'live'}),'Audio connected');
});
