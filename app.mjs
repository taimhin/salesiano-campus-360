import { ForwardFlick, GestureControl, recognizesOpenPalm, shapeFeatures, zoomPose } from './gestures.mjs';

const $ = id => document.getElementById(id);
const video = $('webcam');
const control = new GestureControl();
const flick = new ForwardFlick();
const demoStations = ['中學部入口', '澤德樓', '思高樓', '操場', '有蓋走廊', '校園內庭']
  .map((name, index) => ({ name, url: 'demo-' + index + '.jpg' }));
const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
let stations = demoStations;
let imported = [];
let scene = 0;
let viewer, loading = false;
let recognizer, stream, starting = false, frameId;
let lastVideoTime = -1;
let lastRun = -1;
let prefetched;
let lastGesture = -Infinity;

const sceneId = index => 'stop' + index;
const numberLabel = index => String(index + 1).padStart(2, '0');

function setNotice(text = '') {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function renderRoute() {
  const demo = stations === demoStations;
  $('route-mode').textContent = demo ? '示範路線' : '匯入嘅路線';
  $('station-count').textContent = stations.length + ' 站';
  const stops = stations.map(({ name }, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'route-button';
    const number = document.createElement('span');
    number.className = 'route-num';
    number.textContent = numberLabel(index);
    const title = document.createElement('span');
    title.className = 'route-name';
    title.textContent = name;
    const extra = document.createElement('span');
    extra.className = demo ? 'route-arrow' : 'route-extra';
    extra.textContent = demo ? '›' : index * 3 + ' 米';
    if (demo) extra.setAttribute('aria-hidden', 'true');
    button.append(number, title, extra);
    button.addEventListener('click', () => showScene(index));
    item.append(button);
    return item;
  });
  $('route-list').replaceChildren(...stops);
  updateScene();
}

function updateScene() {
  $('station-index').textContent = numberLabel(scene);
  $('scene-label').textContent = stations[scene].name;
  $('scene-type').textContent = stations === demoStations ? '360° 示範全景' : '360° 實拍全景';
  $('previous').disabled = loading || scene === 0;
  $('next').disabled = loading || scene === stations.length - 1;
  for (const [index, item] of [...$('route-list').children].entries()) {
    const button = item.firstElementChild;
    if (index === scene) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  }
  const routeList = $('route-list');
  const current = routeList.children[scene];
  if (current) {
    const bounds = routeList.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.bottom > bounds.bottom) routeList.scrollTop += item.bottom - bounds.bottom;
    if (item.top < bounds.top) routeList.scrollTop += item.top - bounds.top;
  }
}

function installViewer() {
  viewer?.destroy();
  viewer = null;
  loading = true;
  updateScene();
  try {
    viewer = window.pannellum.viewer('panorama', {
      default: {
        firstScene: sceneId(scene),
        type: 'equirectangular',
        autoLoad: true,
        showFullscreenCtrl: false,
        minHfov: 35,
        maxHfov: 110,
        sceneFadeDuration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240,
        strings: {
          loadingLabel: '載入全景中…',
          webglError: '瀏覽器未能顯示 360° 全景。',
          fileAccessError: '未能載入全景相。'
        }
      },
      scenes: Object.fromEntries(stations.map(({ url }, index) => [
        sceneId(index), { panorama: url, yaw: 0, pitch: 0, hfov: 95 }
      ]))
    });
    viewer.on('load', () => {
      loading = false;
      setNotice();
      updateScene();
      const neighbor = stations[scene + 1];
      if (neighbor) {
        prefetched = new Image();
        prefetched.src = neighbor.url;
      } else {
        prefetched = undefined;
      }
    });
    viewer.on('error', onViewerError);
  } catch (error) {
    console.error(error);
    onViewerError();
  }
}

function onViewerError() {
  loading = false;
  updateScene();
  setNotice('未能顯示全景。可以試另一站，或者用開啟咗硬件加速嘅 Chrome 或 Edge。');
}

function showScene(index) {
  if (loading || !stations[index]) return false;
  $('cover').hidden = true;
  $('scene-overlay').hidden = false;
  const previous = scene;
  scene = index;
  setNotice();
  if (!viewer?.isLoaded()) {
    installViewer();
  } else if (index !== previous) {
    loading = true;
    updateScene();
    viewer.loadScene(sceneId(index));
  }
  return true;
}

function moveScene(amount) {
  return showScene(scene + amount);
}

$('enter').onclick = () => {
  if (showScene(scene)) $('fullscreen').focus({ preventScroll: true });
};
$('previous').onclick = () => moveScene(-1);
$('next').onclick = () => moveScene(1);
$('fullscreen').onclick = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => setNotice('未能離開全螢幕。'));
  } else if ($('screen').requestFullscreen) {
    $('screen').requestFullscreen().catch(() => setNotice('瀏覽器未能開啟全螢幕。'));
  } else {
    setNotice('呢個瀏覽器未支援全螢幕。');
  }
};

function setImportStatus(message) {
  $('import-status').hidden = false;
  $('import-status').textContent = message;
}

function switchRoute(target, start = true) {
  viewer?.destroy();
  viewer = null;
  prefetched = undefined;
  stations = target;
  scene = 0;
  loading = false;
  $('route-toggle').hidden = !imported.length;
  $('route-toggle').textContent = target === demoStations ? '切換到匯入路線' : '切換到示範路線';
  renderRoute();
  if (start) showScene(0);
}
$('route-toggle').onclick = () => switchRoute(stations === demoStations ? imported : demoStations);

async function preparePhoto(file) {
  let picture;
  try {
    picture = await createImageBitmap(file);
    if (Math.abs(picture.width / picture.height - 2) > 0.03) throw new Error('長闊比唔係 2:1');
    const name = file.name.replace(/\.[^.]+$/, '').replace(/^\d+\s*[-_.\s]+\s*/, '') || '全景站點';
    if (picture.width <= 4096) return { name, blob: file };
    const canvas = document.createElement('canvas');
    canvas.width = 4096;
    canvas.height = Math.round(picture.height * canvas.width / picture.width);
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.91));
    if (!blob) throw new Error('未能壓縮相片');
    return { name, blob };
  } catch (error) {
    throw new Error(file.name + ' 未能匯入，請確認係 2:1 全景相。', { cause: error });
  } finally {
    picture?.close();
  }
}

function openRouteStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('salesiano-360', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('routes');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function savedRoute(newPhotos) {
  const db = await openRouteStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('routes', newPhotos ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('routes');
      const request = newPhotos ? store.put(newPhotos, 'imported') : store.get('imported');
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
const createStops = photos => photos.map(({ name, blob }) => ({ name, url: URL.createObjectURL(blob) }));

const restored = savedRoute().then(photos => {
  if (!photos?.length) return;
  imported = createStops(photos);
  if (!viewer && !$('cover').hidden) switchRoute(imported, false);
  else {
    $('route-toggle').hidden = false;
    $('route-toggle').textContent = '切換到匯入路線';
  }
  setImportStatus('已搵到上次匯入嘅 ' + imported.length + ' 張全景相。');
}).catch(error => console.warn('未能讀取本機相片。', error));

$('route-files').onchange = async event => {
  const input = event.currentTarget;
  const files = [...input.files].sort((a, b) => collator.compare(a.name, b.name));
  if (!files.length) return;
  input.disabled = true;
  try {
    await restored;
    const photos = [];
    for (const [index, file] of files.entries()) {
      setImportStatus('處理全景相 ' + (index + 1) + ' / ' + files.length + '…');
      photos.push(await preparePhoto(file));
    }
    const previous = imported;
    imported = createStops(photos);
    switchRoute(imported);
    previous.forEach(({ url }) => URL.revokeObjectURL(url));
    try {
      await savedRoute(photos);
      setImportStatus('已匯入 ' + photos.length + ' 張全景相，並儲存喺呢個瀏覽器。');
    } catch (error) {
      console.warn('未能儲存全景相。', error);
      setImportStatus('已匯入 ' + photos.length + ' 張全景相。瀏覽器未能儲存，重開頁面要再匯入。');
    }
  } catch (error) {
    setImportStatus(error.message);
  } finally {
    input.value = '';
    input.disabled = false;
  }
};

renderRoute();

function applyGesture(result, now) {
  const dual = result.landmarks.length === 2;
  const points = result.landmarks[0];
  const world = result.worldLandmarks[0];
  let push = null;
  let pose = null;
  if (dual) {
    const bothOpen = result.landmarks.every((_, index) => {
      const best = result.gestures[index]?.[0];
      const category = best?.score >= .6 ? best.categoryName : '';
      const hand = result.worldLandmarks[index];
      return recognizesOpenPalm(category, hand ? shapeFeatures(hand) : null);
    });
    if (bothOpen) {
      const [a, b] = result.landmarks.map(hand => hand[9]);
      pose = { mode: 'dual', gap: Math.hypot((a.x - b.x) * video.videoWidth / video.videoHeight, a.y - b.y) };
    }
  } else if (points && world) {
    const best = result.gestures[0]?.[0];
    const category = best?.score >= .6 ? best.categoryName : '';
    const dist = (a, b) => Math.hypot(
      (points[a].x - points[b].x) * video.videoWidth, (points[a].y - points[b].y) * video.videoHeight
    );
    const palm = dist(0, 9);
    if (recognizesOpenPalm(category, shapeFeatures(world))) {
      pose = { mode: 'turn', x: 1 - points[0].x, y: points[0].y };
      push = { size: (palm + dist(5, 17)) / (2 * video.videoHeight), x: points[9].x, y: points[9].y };
    } else if (palm > 12 && zoomPose(world)) {
      pose = { mode: 'zoom', gap: dist(4, 8) / palm };
    }
  }
  if (flick.step(push, now)) {
    control.reset();
    lastGesture = now;
    $('status').textContent = moveScene(1) ? '已去下一站。請先收返隻手。'
      : scene === stations.length - 1 ? '已到最後一站。' : '載入緊，請稍後再推。';
    return;
  }
  const action = control.step(pose, now);
  if (viewer?.isLoaded()) {
    if (action.dx) viewer.setYaw(viewer.getYaw() + 215 * action.dx, false);
    if (action.dy) viewer.setPitch(Math.max(-85, Math.min(85, viewer.getPitch() - 140 * action.dy)), false);
    if (action.zoom) viewer.setHfov(Math.max(35, Math.min(110, viewer.getHfov() - (action.mode === 'dual' ? 100 : 45) * action.zoom)), false);
  }
  if (now - lastGesture < 900) return;
  const messages = {
    idle: dual ? '已偵測雙手。張開兩隻手掌可縮放。' : points ? '已偵測到手。張開手掌可轉望。' : '未偵測到手。',
    dual: '雙手縮放中',
    turn: '單手轉望中',
    zoom: '兩指縮放中'
  };
  if ($('status').textContent !== messages[action.mode]) $('status').textContent = messages[action.mode];
}

function loop(now) {
  if (!stream) return;
  try {
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime && now - lastRun >= 30) {
      lastVideoTime = video.currentTime;
      lastRun = now;
      applyGesture(recognizer.recognizeForVideo(video, now), now);
    }
    frameId = requestAnimationFrame(loop);
  } catch (error) {
    console.error(error);
    stopCamera();
    $('status').textContent = '手勢辨識中斷。請重新開啟鏡頭。';
  }
}

function stopCamera() {
  cancelAnimationFrame(frameId);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.hidden = true;
  control.reset();
  flick.reset();
  lastVideoTime = -1;
  lastRun = -1;
  lastGesture = -Infinity;
  $('camera-label').textContent = '開啟手勢控制';
  $('camera').setAttribute('aria-pressed', 'false');
}

async function downloadAsset(url, bytes) {
  const chunkSize = 1024 * 1024;
  const controller = new AbortController();
  const output = new Uint8Array(bytes);
  try {
    const offsets = Array.from({ length: Math.ceil(bytes / chunkSize) }, (_, index) => index * chunkSize);
    await Promise.all(offsets.map(async start => {
      const end = Math.min(start + chunkSize, bytes) - 1;
      const response = await fetch(url, {
        headers: { Range: 'bytes=' + start + '-' + end },
        signal: controller.signal
      });
      if (response.status !== 206) throw new Error('Range downloads unavailable');
      const part = new Uint8Array(await response.arrayBuffer());
      if (part.length !== end - start + 1) throw new Error('Incomplete MediaPipe asset');
      output.set(part, start);
    }));
    return output;
  } catch (error) {
    controller.abort();
    throw error;
  }
}

async function loadRecognizer() {
  const { FilesetResolver, GestureRecognizer } = await import('./vendor/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks('./vendor/wasm');
  const options = { runningMode: 'VIDEO', numHands: 2 };
  const modelPath = './vendor/gesture_recognizer.task';
  if (location.hostname.endsWith('.github.io')) {
    let wasmUrl;
    try {
      // Fetch both versioned binary assets in parallel on Pages.
      const wasmSize = fileset.wasmBinaryPath.includes('_nosimd_') ? 9448638 : 9574032;
      const [wasm, model] = await Promise.all([
        downloadAsset(fileset.wasmBinaryPath, wasmSize),
        downloadAsset(modelPath, 8373440)
      ]);
      wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      return await GestureRecognizer.createFromOptions({ ...fileset, wasmBinaryPath: wasmUrl }, {
        ...options,
        baseOptions: { modelAssetBuffer: model }
      });
    } catch (error) {
      console.warn('Using standard MediaPipe downloads.', error);
    } finally {
      if (wasmUrl) URL.revokeObjectURL(wasmUrl);
    }
  }
  return GestureRecognizer.createFromOptions(fileset, {
    ...options,
    baseOptions: { modelAssetPath: modelPath }
  });
}

$('camera').onclick = async () => {
  if (starting) return;
  if (stream) {
    stopCamera();
    $('status').textContent = '鏡頭已關閉。';
    return;
  }
  starting = true;
  $('camera').disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      $('status').textContent = '請用 HTTPS 網址或本機啟動檔開啟鏡頭。';
      return;
    }
    showScene(scene);
    $('status').textContent = '載入 MediaPipe 模型中，第一次開啟需時較長。';
    recognizer ??= await loadRecognizer();
    $('status').textContent = '請允許瀏覽器使用鏡頭。';
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    video.hidden = false;
    $('camera-label').textContent = '關閉手勢控制';
    $('camera').setAttribute('aria-pressed', 'true');
    frameId = requestAnimationFrame(loop);
  } catch (error) {
    console.error(error);
    stopCamera();
    $('status').textContent = error.name === 'NotAllowedError'
      ? '請喺瀏覽器網址列允許使用鏡頭。'
      : '未能啟動手勢控制。請檢查鏡頭連接。';
  } finally {
    starting = false;
    $('camera').disabled = false;
  }
};
window.addEventListener('pagehide', stopCamera);
