import { ForwardFlick, GestureControl, recognizesOpenPalm, shapeFeatures } from './gestures.mjs';

import { watchCampus } from './campus-data.mjs?v=1';

const $ = id => document.getElementById(id);
const video = $('webcam');
const preview = $('hand-preview');
const ctx = preview.getContext('2d', { alpha: false });
const fingertips = new Set([4, 8, 12, 16, 20]);
const control = new GestureControl();
const push = new ForwardFlick();
let pushNoticeUntil = 0;
let stations = [];
function renderCampus(data) {
  const { intro, title } = data;
  stations = data.stations;
  document.querySelector('.intro h1').textContent = title;
  document.querySelector('.intro-copy').textContent = intro;
  document.querySelector('.route-heading .overline').textContent = stations.every(s=>s.url.startsWith('demo-')) ? '示範路線' : '校園路線';
  renderRoute();
}
let scene = 0;
let viewer, loading = false;
let recognizer, stream, starting = false, frameId;
let lastVideoTime = -1;
let lastRun = -1;
let prefetched;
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
      if (queuedCampus) { updateCampus(queuedCampus); if (loading) return; }
      setNotice();
      updateScene();
      const neighbor = stations[scene + 1];
      if (neighbor) {
        prefetched = new Image();
        prefetched.fetchPriority = 'low';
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
  if (queuedCampus) { updateCampus(queuedCampus); if (loading) return; }
  updateScene();
  setNotice('未能顯示全景。可以試另一站，或者用開啟咗硬件加速嘅 Chrome 或 Edge。');
}

function showScene(index) {
  if (loading || !stations[index]) return false;
  push.step(null);
  control.reset();
  pushNoticeUntil = 0;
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

let queuedCampus;
function updateCampus(data) {
  if (loading) { queuedCampus = data; return; }
  queuedCampus = null;
  const old = stations[scene];
  if (old && JSON.stringify(stations) === JSON.stringify(data.stations)) {
    document.querySelector('.intro h1').textContent = data.title;
    document.querySelector('.intro-copy').textContent = data.intro;
    return;
  }
  const next = data.stations.findIndex(stop => stop.url === old?.url);
  const changed = data.stations.length !== stations.length ||
    data.stations.some((stop,i)=>stop.url !== stations[i]?.url);
  scene = next < 0 ? Math.min(scene, data.stations.length-1) : next;
  if (!old) setNotice();
  renderCampus(data);
  if (viewer && changed) installViewer();
  $('enter').disabled = false;
  $('camera').disabled = starting;
}
// The practice link uses only bundled examples and never changes the published route.
if (new URLSearchParams(location.search).get('practice') === 'push') {
  updateCampus({
    title: '手勢練習',
    intro: '開啟手勢控制，張掌向鏡頭推一下，試下由第一站行到第三站。',
    stations: [0,1,2].map(i=>({name: '示範站點 ' + (i+1), url: 'demo-' + i + '.jpg'}))
  });
} else {
  watchCampus(updateCampus, ()=>setNotice('未能載入站點，請重新整理頁面。'));
}


let pausedByFist = false;
let openSince = null;
let lastOpen = null;

function palmSample(points) {
  // Measure both palm axes in units of frame height, independent of finger spread.
  const aspect = video.videoWidth / video.videoHeight;
  const span = (a,b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
  return {
    size: (span(0,9) + span(5,17)) / 2,
    x: (points[0].x + points[9].x) / 2,
    y: (points[0].y + points[9].y) / 2
  };
}

function applyGesture(result, now) {
  const dual = result.landmarks.length === 2;
  const points = result.landmarks[0];
  const world = result.worldLandmarks[0];
  let pose = null;
  if (!dual && points && world) {
    const best = result.gestures[0]?.[0];
    const category = best?.score >= .6 ? best.categoryName : '';
    const fist = best?.categoryName === 'Closed_Fist' && best.score >= .45;
    const folded = [8,12,16,20].every(tip => {
      const distance = i => Math.hypot(world[i].x-world[0].x, world[i].y-world[0].y, world[i].z-world[0].z);
      return distance(tip) < distance(tip-2);
    });
    const open = category === 'Open_Palm' || (!pausedByFist && (!category || category === 'None') &&
      recognizesOpenPalm(category, shapeFeatures(world)));
    if (fist || folded) {
      pausedByFist = true;
    } else if (open) {
      pose = { mode: 'turn', x: 1 - points[0].x, y: points[0].y };
    }
  }
  if (pausedByFist) {
    // Discard all motion during repositioning, including temporary tracking loss.
    control.reset();
    push.step(null, now);
    pushNoticeUntil = 0;
    if (!pose || now - lastOpen > 250) openSince = null;
    if (pose) {
      openSince ??= now;
      lastOpen = now;
    }
    if (openSince === null || now - openSince < 120) {
      if ($('status').textContent !== '視角已鎖定。移好位置後張掌解鎖。') $('status').textContent = '視角已鎖定。移好位置後張掌解鎖。';
      return;
    }
    pausedByFist = false;
    openSince = lastOpen = null;
  }
  const sample = pose && !loading && viewer?.isLoaded() ? palmSample(points) : null;
  if (push.step(sample, now)) {
    control.reset();
    const moved = moveScene(1);
    $('status').textContent = moved
      ? '前進到「' + stations[scene].name + '」。收手後可再推。'
      : stations.length === 1 ? '目前只有一站，未有下一站。' : '已到最後一站。';
    pushNoticeUntil = now + 1200;
    return;
  }
  // The return stroke should not move the new view.
  if (now - push.lastFire < 650) {
    control.reset();
    return;
  }
  const action = control.step(pose, now);
  if (viewer?.isLoaded()) {
    if (action.dx) viewer.setYaw(viewer.getYaw() + 215 * action.dx, false);
    if (action.dy) viewer.setPitch(Math.max(-85, Math.min(85, viewer.getPitch() - 140 * action.dy)), false);
  }
  if (now < pushNoticeUntil) return;
  const messages = {
    idle: dual ? '請只舉起一隻手轉視角。' : points ? '請張開手掌轉視角。' : '未偵測到手。',
    turn: '張掌轉視角，握拳鎖定，向前推一站。'
  };
  if ($('status').textContent !== messages[action.mode]) $('status').textContent = messages[action.mode];
}

function drawPreview(hands, frame) {
  const { videoWidth: w, videoHeight: h } = video;
  if (preview.width !== w || preview.height !== h) {
    preview.width = w;
    preview.height = h;
  }
  // Mirror the finished frame in CSS so the joints always match the camera image.
  ctx.drawImage(frame ?? video, 0, 0, w, h);
  const unit = Math.min(w, h) / 200;
  for (const points of hands) {
    ctx.beginPath();
    for (const { start, end } of recognizer.connections) {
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

let videoFrames = typeof video.requestVideoFrameCallback === 'function';
let busy = false, generation = 0, interval = 30, averageCost = 25;
let statsStart = 0, results = 0, frameWatchdog;
const timing = $('hand-timing');
function scheduleFrame() {
  frameId = videoFrames ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
}
async function loop(now) {
  if (!stream) return;
  clearTimeout(frameWatchdog);
  scheduleFrame();
  if (busy || document.hidden || video.readyState < 2 ||
      video.currentTime === lastVideoTime || now - lastRun < interval - 2) return;
  lastVideoTime = video.currentTime;
  lastRun = now;
  const started = performance.now(), token = generation;
  busy = true;
  let result;
  try {
    result = await recognizer.run(video,started);
    if (!result || token !== generation || !stream || document.hidden) return;
    const cost = performance.now() - started;
    averageCost += .2 * (cost - averageCost);
    interval = Math.min(90, Math.max(30, averageCost * (recognizer.background ? 1.05 : 1.45)));
    applyGesture(result, started);
    drawPreview(result.landmarks, result.frame);
    results++;
    if (now - statsStart >= 1000) {
      timing.textContent = Math.round(results * 1000 / (now - statsStart)) + ' FPS · ' +
        Math.round(averageCost) + ' ms · ' + (recognizer.background ? '背景辨識' : '標準辨識');
      statsStart = now;
      results = 0;
    }
  } catch (error) {
    if (token !== generation) return;
    console.error(error);
    stopCamera();
    recognizer?.close();
    recognizer = null;
    $('status').textContent = '手勢辨識中斷。請重新開啟鏡頭。';
  } finally {
    result?.frame?.close();
    busy = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!stream) return;
  generation++;
  control.reset();
  push.step(null);
  openSince = lastOpen = null;
  statsStart = performance.now();
  results = 0;
});

function stopCamera() {
  generation++;
  clearTimeout(frameWatchdog);
  if (videoFrames) video.cancelVideoFrameCallback(frameId);
  else cancelAnimationFrame(frameId);
  timing.textContent = '';
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  preview.hidden = true;
  ctx.clearRect(0, 0, preview.width, preview.height);
  control.reset();
  push.reset();
  pushNoticeUntil = 0;
  pausedByFist = false;
  openSince = lastOpen = null;
  lastVideoTime = -1;
  lastRun = -1;
  $('camera-label').textContent = '開啟手勢控制';
  hideProgress();
  $('camera').setAttribute('aria-pressed', 'false');
}

let pending, timer, began, autoHide;
function hideProgress() {
  clearTimeout(autoHide);
  clearInterval(timer);
  $('gesture-progress').hidden = true;
}
function phase(label, percent) {
  $('progress-label').textContent = label;
  $('progress-value').textContent = percent == null ? '' : percent + '%';
  if (percent == null) $('progress-bar').removeAttribute('value');
  else $('progress-bar').value = percent;
}
function tick() {
  $('elapsed').textContent = ((performance.now() - began) / 1000).toFixed(1) + ' 秒';
}
function begin() {
  hideProgress();
  began = performance.now();
  $('retry').hidden = true;
  $('gesture-progress').hidden = false;
  $('bytes').textContent = '';
  tick();
  timer = setInterval(tick, 200);
}
function finish(label) {
  clearInterval(timer);
  tick();
  phase(label, 100);
  autoHide = setTimeout(hideProgress, 1800);
}
function failure(camera, error) {
  hideProgress();
  console.error(error);
  $('status').textContent = !camera ? 'MediaPipe 載入失敗，請檢查網絡再試。'
    : error.name === 'NotAllowedError' ? '請先允許瀏覽器使用鏡頭，再試一次。' : '未能啟動鏡頭，請檢查連接再試。';
  $('retry').hidden = false;
  $('retry').textContent = camera ? '重試鏡頭' : '重新載入 MediaPipe';
  $('retry').onclick = () => camera || retryCamera ? $('camera').click() : preload();
}
let retryCamera = false;

let refresh = false;
async function loadRecognizer() {
  phase('準備 MediaPipe');
  const {createHandEngine} = await import('./hand-engine.mjs?v=1');
  const mb = value => (value / 1e6).toFixed(2);
  return createHandEngine((loaded,total,percent,cached)=>{
    if (percent == null) {
      phase('正在初始化模型');
      $('bytes').textContent = (cached ? '本機快取 ' : '已讀取 ') + mb(loaded) + ' MB';
    } else {
      phase('載入 MediaPipe', percent);
      $('bytes').textContent = mb(loaded) + ' / ' + mb(total) + ' MB';
    }
  },()=>starting,refresh);
}
function preload() {
  if (recognizer || pending) return pending;
  begin();
  $('status').textContent = '預載期間可以照常瀏覽校園。';
  pending = loadRecognizer().then(model => {
    recognizer = model;
    refresh = false;
    if (!starting) {
      finish('MediaPipe 已就緒');
      $('status').textContent = '手勢模型已就緒，按上方按鈕開啟鏡頭。';
    }
  }).catch(error => {
    refresh = true;
    retryCamera = starting;
    failure(false, error);
  }).finally(() => { pending = null; });
  return pending;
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
    showScene(scene);
    if (!recognizer) {
      const ready = preload();
      $('status').textContent = '模型就緒後會要求鏡頭權限。';
      await ready;
      if (!recognizer) return;
    } else begin();
    phase('等待鏡頭權限');
    $('status').textContent = '請允許瀏覽器使用鏡頭。';
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
      audio: false
    });
    phase('正在啟動鏡頭');
    video.srcObject = stream;
    await video.play();
    drawPreview([]);
    preview.hidden = false;
    $('camera-label').textContent = '關閉手勢控制';
    $('camera').setAttribute('aria-pressed', 'true');
    finish('手勢控制已就緒');
    $('status').textContent = '張掌轉視角，向鏡頭快推一下前進一站。';
    statsStart = performance.now();
    results = 0;
    scheduleFrame();
    if (videoFrames) {
      // Some browsers skip presentation callbacks for a hidden webcam element.
      frameWatchdog = setTimeout(() => {
        if (!stream) return;
        video.cancelVideoFrameCallback(frameId);
        videoFrames = false;
        scheduleFrame();
      }, 700);
    }
  } catch (error) {
    stopCamera();
    failure(true, error);
  } finally {
    starting = false;
    $('camera').disabled = false;
  }
};
window.addEventListener('pagehide', stopCamera);
async function schedulePreload() {
  const cover = document.querySelector('.cover-image');
  await cover.decode().catch(() => {});
  const start = () => {
    if (document.hidden) return;
    if (!recognizer && !pending && !starting && $('retry').hidden) preload();
  };
  setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 4000 });
    else start();
  }, 350);
}
schedulePreload();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !recognizer && !pending) schedulePreload();
});
