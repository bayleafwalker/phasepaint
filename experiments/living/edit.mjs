import { validate } from './validate.mjs';

const EDITABLE = new Set(['color', 'rect', 'path', 'seed', 'clock', 'coverage', 'joints', 'parts']);

/** Return a validated scene with one layer's editable fields replaced. */
export function edit(scene, layerId, patch) {
  validate(scene);
  if (typeof layerId !== 'string') throw new TypeError('layerId must be a string');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new TypeError('patch must be an object');
  }
  const keys = Object.keys(patch);
  if (keys.length === 0) throw new TypeError('patch must contain an editable field');
  for (const key of keys) {
    if (!EDITABLE.has(key)) throw new TypeError(`cannot edit field: ${key}`);
  }
  const index = scene.layers.findIndex(layer => layer.id === layerId);
  if (index < 0) throw new RangeError(`unknown layer: ${layerId}`);
  const current = scene.layers[index];
  for (const key of keys) {
    if ((key === 'path' && current.kind !== 'pose') ||
        (key === 'seed' && current.kind !== 'ripple') ||
        (key === 'clock' && (current.kind === 'plate' || current.kind === 'mask')) ||
        (key === 'coverage' && current.kind !== 'mask' && current.kind !== 'pose') ||
        ((key === 'joints' || key === 'parts') && current.kind !== 'articulated')) {
      throw new TypeError(`${key} cannot be edited on a ${current.kind} layer`);
    }
  }
  const layers = scene.layers.slice();
  layers[index] = { ...current, ...patch,
    ...(Object.hasOwn(patch, 'rect') ? { rect: patch.rect.slice() } : {}),
    ...(Object.hasOwn(patch, 'path') ? { path: patch.path.map(pair => pair.slice()) } : {}),
    ...(Object.hasOwn(patch, 'joints') ? { joints: patch.joints.map(joint => ({ ...joint,
      pivot: joint.pivot.slice(), path: joint.path.map(pose => pose.slice()) })) } : {}),
    ...(Object.hasOwn(patch, 'parts') ? { parts: patch.parts.map(part => ({ ...part,
      rect: part.rect.slice() })) } : {}) };
  const next = { ...scene, layers };
  validate(next);
  return next;
}

/** Small reversible edit stack. apply returns the new scene; undo/redo return null when unavailable. */
export function createHistory(initialScene) {
  validate(initialScene);
  let current = initialScene;
  const undoStack = [];
  const redoStack = [];
  return {
    get scene() { return current; },
    apply(layerId, patch) {
      const next = edit(current, layerId, patch);
      undoStack.push(current);
      current = next;
      redoStack.length = 0;
      return current;
    },
    undo() {
      if (undoStack.length === 0) return null;
      redoStack.push(current);
      current = undoStack.pop();
      return current;
    },
    redo() {
      if (redoStack.length === 0) return null;
      undoStack.push(current);
      current = redoStack.pop();
      return current;
    },
  };
}
