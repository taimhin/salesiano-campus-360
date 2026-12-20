// Classic worker: the bundled MediaPipe runtime uses importScripts for its WASM glue.
let model;
self.onmessage = async ({data}) => {
  const {frame, stamp} = data;
  try {
    if (data.type === 'init') {
      const {GestureRecognizer} = await import(data.bundle);
      model = await GestureRecognizer.createFromOptions(data.files, {
        runningMode: 'VIDEO', numHands: 2,
        baseOptions: {modelAssetBuffer: new Uint8Array(await data.model.arrayBuffer())}
      });
      self.postMessage({type:'ready'});
      return;
    }
    const {landmarks, worldLandmarks, gestures} = model.recognizeForVideo(frame, stamp);
    // Return the very same frame to keep the skeleton and webcam aligned.
    self.postMessage({type:'result', frame, landmarks, worldLandmarks, gestures}, [frame]);
  } catch (error) {
    frame?.close();
    self.postMessage({type:'error', message:String(error)});
  }
};
