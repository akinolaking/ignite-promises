import {test} from 'node:test';
import assert from 'node:assert/strict';
import {microphonePermission} from './microphonePermission.mjs';
test('already granted microphone skips a second Android permission activity', async()=>{
 const audio={getRecordingPermissionsAsync:async()=>({granted:true}),requestRecordingPermissionsAsync:()=>assert.fail()};
 assert.equal((await microphonePermission(audio,{currentState:'active'},new AbortController().signal)).granted,true);
});
test('first permission waits for the app to return before recording', async()=>{
 const app={currentState:'active'};
 const audio={requestRecordingPermissionsAsync:async()=>{app.currentState='background';setTimeout(()=>app.currentState='active',10);return {granted:true}}};
 await microphonePermission(audio,app,new AbortController().signal);
 assert.equal(app.currentState,'active');
});
test('cancelling a pending microphone request skips the system dialog',async()=>{
 const task=new AbortController();
 const audio={getRecordingPermissionsAsync:async()=>{task.abort()},requestRecordingPermissionsAsync:()=>assert.fail()};
 assert.equal((await microphonePermission(audio,{},task.signal)).granted,false);
});
