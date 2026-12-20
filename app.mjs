import { GestureControl, recognizesOpenPalm, shapeFeatures } from './gestures.mjs';

const $ = id => document.getElementById(id);
const video = $('webcam');
const preview = $('hand-preview');
const ctx = preview.getContext('2d', { alpha: false });
const fingertips = new Set([4, 8, 12, 16, 20]);
const control = new GestureControl();
const { stations, intro, title } = await fetch('./campus.json', {cache:'no-cache'}).then(r=>r.json());
document.querySelector('.intro h1').textContent = title;
document.querySelector('.intro-copy').textContent = intro;
document.querySelector('.route-heading .overline').textContent = stations.every(s=>s.url.startsWith('demo-')) ? '示範路線' : '校園路線';
let scene = 0;
let viewer, loading = false;
let recognizer, stream, starting = false, frameId;
let lastVideoTime = -1;
let lastRun = -1;
let prefetched;
const progress = (value, label) => {
  const box = $('gesture-progress');
  box.hidden = false;
  $('progress-bar').value = value;
  $('progress-value').textContent = String(value) + '%';
  $('progress-label').textContent = label;
};
const hideProgress = () => { $('gesture-progress').hidden = true; };
const initialView = { pitch: 0, yaw: 0, hfov: 95 };

const sceneId = index => 'stop' + index;
const numberLabel = index => String(index + 1).padStart(2, '0');

function setNotice(text = '') {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function renderRoute() {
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
    extra.className = 'route-arrow';
    extra.textContent = '›';
    extra.setAttribute('aria-hidden', 'true');
    button.append(number, title, extra);
    button.addEventListener('click', () => showScene(index));
    item.append(button);
    return item;
  });
  $('route-list').replaceChildren(...stops);
  updateScene();
}

function updateScene() {
  const stop = stations[scene];
  document.querySelector('.scene-type').textContent = stop.url.startsWith('demo-') ? '360° 示範全景' : '360° 校園全景';
  $('stop-description').textContent = stop.description || '';
  $('stop-description').hidden = !stop.description;
  $('station-index').textContent = numberLabel(scene);
  $('scene-label').textContent = stations[scene].name;
  $('previous').disabled = loading || scene === 0;
  $('next').disabled = loading || scene === stations.length - 1;
  $('reset-view').disabled = loading || !viewer?.isLoaded();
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
        sceneId(index), { panorama: url, ...initialView }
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
$('reset-view').onclick = () => {
  if (viewer?.isLoaded()) viewer.lookAt(initialView.pitch, initialView.yaw, initialView.hfov, 450);
};
$('fullscreen').onclick = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => setNotice('未能離開全螢幕。'));
  } else if ($('screen').requestFullscreen) {
    $('screen').requestFullscreen().catch(() => setNotice('瀏覽器未能開啟全螢幕。'));
  } else {
    setNotice('呢個瀏覽器未支援全螢幕。');
  }
};

renderRoute();

function applyGesture(result, now) {
  const dual = result.landmarks.length === 2;
  const points = result.landmarks[0];
  const world = result.worldLandmarks[0];
  let pose = null;
  if (!dual && points && world) {
    const best = result.gestures[0]?.[0];
    const category = best?.score >= .6 ? best.categoryName : '';
    if (recognizesOpenPalm(category, shapeFeatures(world))) {
      pose = { mode: 'turn', x: 1 - points[0].x, y: points[0].y };
    }
  }
  const action = control.step(pose, now);
  if (viewer?.isLoaded()) {
    if (action.dx) viewer.setYaw(viewer.getYaw() + 215 * action.dx, false);
    if (action.dy) viewer.setPitch(Math.max(-85, Math.min(85, viewer.getPitch() - 140 * action.dy)), false);
  }
  const messages = {
    idle: dual ? '請只舉起一隻手轉視角。' : points ? '請張開手掌轉視角。' : '未偵測到手。',
    turn: '單手轉望中'
  };
  if ($('status').textContent !== messages[action.mode]) $('status').textContent = messages[action.mode];
}

function drawPreview(hands) {
  const { videoWidth: w, videoHeight: h } = video;
  if (preview.width !== w || preview.height !== h) {
    preview.width = w;
    preview.height = h;
  }
  // Mirror the finished frame in CSS so the joints always match the camera image.
  ctx.drawImage(video, 0, 0, w, h);
  const unit = Math.min(w, h) / 200;
  for (const points of hands) {
    ctx.beginPath();
    for (const { start, end } of recognizer.constructor.HAND_CONNECTIONS) {
      ctx.moveTo(points[start].x * w, points[start].y * h);
      ctx.lineTo(points[end].x * w, points[end].y * h);
    }
    ctx.strokeStyle = '#62ef59';
    ctx.lineWidth = 1.8 * unit;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 0.65 * unit;
    points.forEach(({ x, y }, index) => {
      const tip = fingertips.has(index);
      ctx.beginPath();
      ctx.arc(x * w, y * h, (tip ? 3.1 : 2.4) * unit, 0, Math.PI * 2);
      ctx.fillStyle = tip ? '#ffcc19' : '#fff';
      ctx.fill();
      ctx.stroke();
    });
  }
}

function loop(now) {
  if (!stream) return;
  try {
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime && now - lastRun >= 30) {
      lastVideoTime = video.currentTime;
      lastRun = now;
      const result = recognizer.recognizeForVideo(video, now);
      drawPreview(result.landmarks);
      applyGesture(result, now);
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
  preview.hidden = true;
  ctx.clearRect(0, 0, preview.width, preview.height);
  control.reset();
  lastVideoTime = -1;
  lastRun = -1;
  $('camera-label').textContent = '開啟手勢控制';
  hideProgress();
  $('camera').setAttribute('aria-pressed', 'false');
}

async function loadRecognizer() {
  const { FilesetResolver, GestureRecognizer } = await import('./vendor/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks('./vendor/wasm');
  return GestureRecognizer.createFromOptions(fileset, {
    runningMode: 'VIDEO',
    numHands: 2,
    baseOptions: { modelAssetPath: './vendor/gesture_recognizer.task' }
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
    progress(8, '準備 MediaPipe');
    $('status').textContent = '正在準備 MediaPipe，第一次開啟需時較長。';
    progress(25, '載入辨識程式');
    recognizer ??= await loadRecognizer();
    progress(68, 'MediaPipe 模型已載入');
    $('status').textContent = '請允許瀏覽器使用鏡頭。';
    progress(78, '等待鏡頭權限');
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    progress(92, '啟動鏡頭');
    drawPreview([]);
    preview.hidden = false;
    $('camera-label').textContent = '關閉手勢控制';
    $('camera').setAttribute('aria-pressed', 'true');
    progress(100, '手勢控制已準備');
    $('status').textContent = '手勢辨識中。張開一隻手掌轉動視角。';
    setTimeout(hideProgress, 900);
    frameId = requestAnimationFrame(loop);
  } catch (error) {
    console.error(error);
    stopCamera();
    hideProgress();
    $('status').textContent = error.name === 'NotAllowedError'
      ? '請喺瀏覽器網址列允許使用鏡頭。'
      : '未能啟動手勢控制。請檢查鏡頭連接。';
  } finally {
    starting = false;
    $('camera').disabled = false;
  }
};
window.addEventListener('pagehide', stopCamera);
