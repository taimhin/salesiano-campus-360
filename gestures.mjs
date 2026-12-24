import { trainedForward } from './trained-forward.mjs';
import { trainedPalm } from './trained-palm.mjs';

function recognizes(model, features) {
  if (!features || features.length !== model.weights.length) return false;
  const score = features.reduce((total, feature, index) => {
    const normalized = (feature - model.mean[index]) / model.scale[index];
    return total + normalized * model.weights[index];
  }, model.bias);
  return 1 / (1 + Math.exp(-score)) >= model.threshold;
}

export const recognizesTrainedForward = features => recognizes(trainedForward, features);
export const recognizesOpenPalm = (category, features) => category === 'Open_Palm' ||
  (!category || category === 'None') && recognizes(trainedPalm, features);

const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, (a.z??0)-(b.z??0));

export function shapeFeatures(points) {
  const base = distance(points[0], points[9]);
  if (base < 0.00001) return null;
  const indices = [0, 2, 3, 4, 5, 6, 8, 9, 10, 12, 14, 16, 18, 20];
  return indices.flatMap((id, i) => indices.slice(i+1).map(j => distance(points[id], points[j])/base));
}

export class ForwardClassifier {
  constructor(){ this.samples = []; }
  fit(positive, negative) {
    if (positive.length < 24 || negative.length < 24) throw new Error('每類最少要有 24 個樣本。');
    this.samples = [...positive.map(vector => ({vector, yes:true})), ...negative.map(vector => ({vector, yes:false}))];
  }
  predict(vector) {
    if (!vector || !this.samples.length) return false;
    const nearest = this.samples.map(sample => ({yes:sample.yes, distance:Math.sqrt(
      vector.reduce((sum,v,i) => sum + (v-sample.vector[i])**2,0)/vector.length
    )})).sort((a,b) => a.distance-b.distance).slice(0,5);
    return nearest[0].distance < .20 && nearest.filter(sample => sample.yes).length >= 4;
  }
}

export function zoomPose(points) {
  return [[12,10],[16,14],[20,18]].every(([tip,joint]) => distance(points[tip],points[0]) < 1.08*distance(points[joint],points[0]));
}

export class ForwardFlick {
  constructor() { this.reset(); }
  reset() { this.frames = []; this.releaseSize = null; this.lastFire = -Infinity; }
  step(palm, now) {
    if (!palm) { this.frames = []; return false; }
    if (this.releaseSize !== null) {
      if (now-this.lastFire >= 650 && palm.size <= this.releaseSize) this.releaseSize = null;
      return false;
    }
    const last = this.frames.at(-1);
    // Accept a steady, slower approach.
    if (last && now-last.time > 220) this.frames = [];
    this.frames = this.frames.filter(frame => now-frame.time <= 900);
    this.frames.push({...palm,time:now});
    const first = this.frames[0];
    const recent = this.frames.slice(-4);
    const rising = recent.every((frame, index) => index === 0 || frame.size >= recent[index - 1].size - .004);
    if (this.frames.length < 5 || now-first.time < 260 || !rising || palm.size < first.size*1.12 ||
        palm.size-first.size < .008 || palm.size-first.size < Math.hypot(palm.x-first.x,palm.y-first.y)*.35 ||
        Math.hypot(palm.x-first.x,palm.y-first.y) > .14) return false;
    this.lastFire = now;
    this.releaseSize = first.size*1.10;
    this.frames = [];
    return true;
  }
}

export class GestureControl {
  reset() { this.last = null; this.hold = null; this.locked = false; this.release = null; }
  constructor(){ this.reset(); }
  step(pose, now) {
    if (!pose?.forward) {
      this.hold = null;
      if (this.release === null) this.release = now;
      if (now-this.release >= 230) this.locked = false;
    } else {
      this.release = null;
      this.last = null;
      if (this.locked) return {mode:'forward', progress:1};
      if (this.hold === null) this.hold = now;
      const progress = Math.min(1,(now-this.hold)/700);
      if (progress === 1) {
        this.locked = true;
        return {mode:'forward',progress,next:true};
      }
      return {mode:'forward',progress};
    }
    if (!pose?.mode) { this.last = null; return {mode:'idle'}; }
    const previous = this.last;
    this.last = { ...pose, now };
    if (previous?.mode !== pose.mode || now-previous.now > 180) return {mode:pose.mode};
    const deadzone = (v,t) => Math.sign(v)*Math.max(0,Math.abs(v)-t);
    if (pose.mode === 'zoom') return {mode:'zoom', zoom:deadzone(pose.gap-previous.gap,.004)};
    if (pose.mode === 'dual') return {mode:'dual', zoom:deadzone(pose.gap-previous.gap,.002)};
    return {mode:'turn',dx:deadzone(pose.x-previous.x,.0015),dy:deadzone(pose.y-previous.y,.0015)};
  }
}
