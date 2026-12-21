// Client policy for the Goose recorder. These names are local preferences,
// not new CDP fields or a claim about every implementation of ABI 4.
export function sceneCapabilities(manifest) {
  if (manifest?.abi !== 4 || manifest.wireVersion !== 18)
    throw new Error('Expected the ABI 4 player and KSC0 version 18');
  return {
    representations: ['image'],
    retainedFrames: manifest.retainedFrames === true,
    scrollDeltas: manifest.scrollDeltas === true,
  };
}

// send is bound to the target session. Install the frame listener first.
export async function startImageStream(send, manifest, {
  width, height, fps, allowPartial, verticalScrollStrips, inkPatches, fullFrameRecovery, prefer = 'image',
}) {
  const player = sceneCapabilities(manifest);
  const fallback = prefer !== 'image';
  const params = {width, height};
  if (fps !== undefined) params.fps = fps;
  if (allowPartial === true && player.retainedFrames) params.allowPartial = true;
  if (!fallback && params.allowPartial && player.scrollDeltas && verticalScrollStrips === 1)
    params.verticalScrollStrips = 1;

  if (!fallback && params.allowPartial && inkPatches === 1) params.inkPatches = 1;
  if (!params.allowPartial && fullFrameRecovery === 1) params.fullFrameRecovery = 1;
  const reply = await send('Kitesurf.startSceneStream', params);
  return {
    representation: 'image', fallback, heartbeatMs: reply.heartbeatMs,
    ...(fullFrameRecovery !== undefined ? {fullFrameRecovery:params.fullFrameRecovery === 1 && reply.fullFrameRecovery === 1} : {}),
    ...(inkPatches !== undefined ? {inkPatches:params.inkPatches === 1 && reply.inkPatches === 1} : {}),
    verticalScrollStrips: params.verticalScrollStrips === 1 && reply.verticalScrollStrips === 1,
  };
}
