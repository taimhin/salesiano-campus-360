// These sizes and the cache revision belong to the vendored MediaPipe build.
const revision = 'campus-hands-704377259-1';
const lengths = {
  'vision_bundle.mjs': 137735, 'gesture_recognizer.task': 8373440,
  'vision_wasm_internal.js': 204284, 'vision_wasm_internal.wasm': 9574032,
  'vision_wasm_nosimd_internal.js': 204137, 'vision_wasm_nosimd_internal.wasm': 9448638
};
const size = path => lengths[path.split('/').pop()];
async function assets(report, urgent, refresh) {
  const abort = new AbortController();
  let loaded = 0, total = 0, last = -1, cached = 0;
  let cache;
  try { cache = await caches.open(revision); } catch { /* Storage may be disabled. */ }
  function count(bytes) {
    loaded += bytes;
    const percent = Math.min(99, Math.floor(100 * loaded / total));
    if (total && last !== percent) {
      last = percent;
      report(loaded, total, percent);
    }
  }
  async function read(path) {
    const url = new URL(path, import.meta.url).href;
    if (!refresh && cache) {
      const hit = await cache.match(url).then(r=>r?.blob()).catch(()=>null);
      if (hit?.size === size(path)) {
        cached++;
        count(hit.size);
        return hit;
      }
    }
    let timeout;
    const arm = () => {
      clearTimeout(timeout);
      timeout = setTimeout(()=>abort.abort(), 45000);
    };
    try {
      arm();
      const res = await fetch(url, {signal: abort.signal, priority: urgent() ? 'auto' : 'low',
        cache: refresh ? 'reload' : 'default'});
      if (!res.ok) throw Error(path + ' HTTP ' + res.status);
      const reader = res.body.getReader(), chunks = [];
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        arm();
        chunks.push(value);
        count(value.byteLength);
      }
      const blob = new Blob(chunks);
      if (blob.size !== size(path)) throw Error('Incomplete file: ' + path);
      if (cache) cache.put(url, new Response(blob)).catch(()=>{});
      return blob;
    } finally { clearTimeout(timeout); }
  }
  const urls = [];
  function objectUrl(blob, type) {
    const url = URL.createObjectURL(blob.slice(0, blob.size, type));
    urls.push(url);
    return url;
  }
  try {
    // The model does not depend on SIMD detection. Start it alongside the JS bundle.
    const [runtime,model] = await Promise.all([
      (async()=>{
        const bundle = objectUrl(await read('./vendor/vision_bundle.mjs'), 'text/javascript');
        const {FilesetResolver,GestureRecognizer} = await import(bundle);
        const files = await FilesetResolver.forVisionTasks('./vendor/wasm');
        total = size(files.wasmBinaryPath) + size(files.wasmLoaderPath)
          + lengths['vision_bundle.mjs'] + lengths['gesture_recognizer.task'];
        count(0);
        const [js,wasm] = await Promise.all([read(files.wasmLoaderPath),read(files.wasmBinaryPath)]);
        files.wasmLoaderPath = objectUrl(js,'text/javascript');
        files.wasmBinaryPath = objectUrl(wasm,'application/wasm');
        return {bundle,files,GestureRecognizer};
      })(),
      read('./vendor/gesture_recognizer.task')
    ]);
    report(loaded,total,null,cached===4);
    return {...runtime, model, release:()=>urls.forEach(u=>URL.revokeObjectURL(u))};
  } catch (error) {
    abort.abort();
    urls.forEach(u=>URL.revokeObjectURL(u));
    throw error;
  }
}

function workerEngine({bundle,files,model}) {
  const worker = new Worker(new URL('./hand-worker.js?v=1', import.meta.url));
  let active;
  function settle(error, result) {
    const job = active;
    if (!job) { result?.frame?.close(); return; }
    active = null;
    clearTimeout(job.timer);
    if (error) job.reject(error);
    else job.resolve(result);
  }
  worker.onerror = e => settle(Error(e.message || 'Worker failed'));
  worker.onmessageerror = () => settle(Error('Worker message failed'));
  worker.onmessage = ({data}) => settle(data.type === 'error' ? Error(data.message) : null, data);
  function send(data, transfer, timeout) {
    return new Promise((resolve,reject)=>{
      active = {resolve,reject,timer:setTimeout(()=>settle(Error('Hand worker timeout')),timeout)};
      try { worker.postMessage(data,transfer); }
      catch (error) { data.frame?.close(); settle(error); }
    });
  }
  return {
    init: () => send({type:'init',bundle,files,model},[],20000),
    async run(video,stamp) {
      const frame = await createImageBitmap(video);
      return send({type:'frame',frame,stamp},[frame],6000);
    },
    close() { worker.terminate(); settle(Error('Stopped')); }
  };
}

export async function createHandEngine(report, urgent, refresh = false) {
  const resources = await assets(report, urgent, refresh);
  const {GestureRecognizer,files,model} = resources;
  let worker, local;
  async function useLocal() {
    worker?.close();
    worker = null;
    local = await GestureRecognizer.createFromOptions(files,{
      runningMode:'VIDEO', numHands:2,
      baseOptions:{modelAssetBuffer:new Uint8Array(await model.arrayBuffer())}
    });
  }
  try {
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
      try {
        worker = workerEngine(resources);
        await worker.init();
      } catch (error) {
        console.warn('Using foreground hand tracking',error);
        await useLocal();
      }
    } else await useLocal();
    return {
      connections: GestureRecognizer.HAND_CONNECTIONS,
      get background(){return !!worker;},
      async run(video,stamp) {
        if (worker) {
          try { return await worker.run(video,stamp); }
          catch (error) {
            if (!video.srcObject || video.readyState < 2) return null;
            console.warn('Hand worker interrupted',error);
            await useLocal();
          }
        }
        return local.recognizeForVideo(video,stamp);
      },
      close() { worker?.close(); local?.close(); resources.release(); }
    };
  } catch (error) {
    worker?.close();
    resources.release();
    throw error;
  }
}
