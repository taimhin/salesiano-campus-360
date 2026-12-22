// Angles turn clockwise. An image's heading is its centre relative to the
// starting panorama. Each outbound yaw is measured on the parent's photo.
export const wrapAngle = degrees => ((degrees % 360) + 540) % 360 - 180;

export function walkMap(station) {
  const map = new Map();
  function add(id, url, heading = 0) {
    map.set(id, { id, url, heading: Number.isFinite(heading) ? heading : 0, index: map.size, paths: [] });
  }
  add('root', station.url);
  for (const point of station.points ?? []) add(point.id, point.url, point.heading);
  for (const { id, from, yaw, distance } of station.points ?? []) {
    const source = map.get(from), target = map.get(id);
    if (!source || source === target || !Number.isFinite(yaw) ||
        !Number.isFinite(distance) || distance <= 0) continue;
    const bearing = source.heading + yaw;
    source.paths.push({ to: id, yaw: wrapAngle(yaw), distance });
    target.paths.push({ to: from, yaw: wrapAngle(bearing + 180 - target.heading), distance });
  }
  return map;
}

// Only consider directly connected neighbours, never the global station list.
export function inFront(paths, yaw, hfov) {
  const limit = Math.min(25, hfov / 2);
  let target, bestAngle = Infinity, turn;
  for (const path of paths) {
    const delta = wrapAngle(path.yaw - yaw);
    const angle = Math.abs(delta);
    if (turn === undefined || angle < Math.abs(turn)) turn = delta;
    if (angle > limit) continue;
    if (!target || path.distance < target.distance ||
        (path.distance === target.distance && angle < bestAngle)) {
      target = path;
      bestAngle = angle;
    }
  }
  return { target, turn };
}
