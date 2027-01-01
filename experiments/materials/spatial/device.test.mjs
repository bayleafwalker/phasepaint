import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchDevice } from './device-check.mjs';

test('hardware comparisons reject a partial model name, a different GPU and software fallback', () => {
  const device = 'AMD Radeon RX 9070 XT';
  const gl = 'ANGLE (AMD, AMD Radeon RX 9070 XT (radeonsi gfx1201 ACO), OpenGL ES 3.2)';
  const native = 'AMD Radeon RX 9070 XT (radeonsi, gfx1201, ACO, DRM 3.64)';
  matchDevice(device, gl);
  matchDevice(device, native, true);
  assert.throws(() => matchDevice('', gl), /model name/);
  assert.throws(() => matchDevice(' AMD Radeon RX 9070 XT', gl), /model name/);
  assert.throws(() => matchDevice(device, 'Test, ' + device + ', OpenGL ES 3.2'), /WebGL/);
  assert.throws(() => matchDevice(device, 'ANGLE (' + device + ', Other device, OpenGL ES 3.2)'), /WebGL/);
  assert.throws(() => matchDevice('AMD Radeon RX 9070', gl), /WebGL/);
  assert.throws(() => matchDevice('AMD Radeon RX 9070', native, true), /GLES/);
  assert.throws(() => matchDevice(device, 'AMD Radeon 610M (radeonsi)', true), /GLES/);
  assert.throws(() => matchDevice('llvmpipe', 'llvmpipe (LLVM 23.1.7)', true));
  assert.throws(() => matchDevice('SwiftShader', 'ANGLE (Google, SwiftShader, OpenGL ES 3.2)'));
  assert.throws(() => matchDevice(device, 'ANGLE (AMD, ' + device + ' (software rasterizer), OpenGL)'));
});
