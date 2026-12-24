// On Android even an already-granted permission request can launch a new
// Activity. Never start capture until the permission UI has gone away.
export async function microphonePermission(audio, app, signal) {
  const current = await audio.getRecordingPermissionsAsync?.();
  if (signal.aborted) return {granted:false};
  const result = current?.granted ? current : await audio.requestRecordingPermissionsAsync();
  if (!result.granted || signal.aborted) return result;
  for (let i=0; i<30 && !signal.aborted && app.currentState!=='active'; i++) {
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  if (!signal.aborted && app.currentState!=='active') throw Error('Microphone paused');
  return result;
}
