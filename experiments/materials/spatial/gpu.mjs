import { plan, PERIOD } from "./world.mjs";

// The checked-in Night Mail ink endpoints and row speeds. The tests compare
// these against web/night.js. Use the same step and residual
// arithmetic to avoid rounding discrepancies at half intensity.
export const stops = [
  "6a548c",
  "f8bbbc",
  "875260",
  "ffbb58",
  "ffb547",
  "ffffbf",
  "4c456f",
  "aebce0",
  "743133",
  "fc7841",
  "388b9e",
  "b8e3cc",
  "bc5851",
  "ffda7c",
  "451c39",
  "ed6655",
  "121c36",
  "2f4d75",
  "1c3455",
  "4184a0",
  "325771",
  "7ec3ca",
  "8d4760",
  "f8916a",
  "dd6550",
  "fff4a8",
  "703649",
  "c14d3c",
  "e09862",
  "fff3b1",
  "524465",
  "f6b48c",
];
export const speeds = [7, 5, 11, 3, 13, 5, 3, 6, 1, 2, 3, 4, 7, 5, 2, 1];
const rgb = stops.map((hex) =>
  [0, 2, 4].map((pos) => parseInt(hex.slice(pos, pos + 2), 16)),
);
export function palette(frame) {
  const data = new Uint8ClampedArray(1024);
  const step = Math.floor(frame / 360);
  for (let i = 0; i < 256; i++) {
    const row = i >> 4,
      speed = speeds[row];
    const phaseIndex =
      ((i + step * speed) & 15) + ((frame % 360) * speed) / 360;
    const u = 0.5 - 0.5 * Math.cos((Math.PI * 2 * phaseIndex) / 16);
    const a = rgb[row * 2],
      b = rgb[row * 2 + 1];
    for (let k = 0; k < 3; k++) data[i * 4 + k] = a[k] + (b[k] - a[k]) * u;
    data[i * 4 + 3] = 255;
  }
  return data;
}

// Preserve the artwork functions. Gate BOTH time and palette lookups by the
// authored rectangle. The original viewer animates colours across the plate.
export function boundedShader(plate) {
  function replace(needle, source) {
    if (plate.split(needle).length !== 2)
      throw Error("Night Mail shader source has changed");
    plate = plate.replace(needle, source);
  }
  replace(
    "uniform float time;",
    `uniform float clockPhase;
uniform ivec4 motionBounds;
uniform sampler2D frozen;
uniform ivec2 offsetPixels;
float time;
bool moving;`,
  );
  replace(
    "return texelFetch(inks,ivec2(int(key)&15,row),0).rgb;",
    "ivec2 uv=ivec2(int(key)&15,row); return moving ? texelFetch(inks,uv,0).rgb : texelFetch(frozen,uv,0).rgb;",
  );
  replace(
    `ivec2 d=2*resolution;
  // Split quotient and remainder before multiplying at terapixel scale.
  ivec2 n=(2*at+1)*(drift<0 ? extent%d : extent);
  ivec2 grid=originPixel+(n+min(sign(n),ivec2(0))*(d-1))/d;
  if(drift<0)grid+=(2*at+1)*(extent/d);`,
    `ivec2 a=2*at+1, d=2*resolution;
  // Split quotient and remainder before multiplication. At 16384 pixels
  // the remainder product still fits signed 32-bit arithmetic.
  ivec2 grid=originPixel+a*(extent/d)+(a*(extent%d))/d;
  moving=all(greaterThanEqual(grid,motionBounds.xy)) && all(lessThan(grid,motionBounds.zw));
  time=moving ? clockPhase:0.0;`,
  );
  replace(
    `ivec2 origin=ivec2(250003+drift*391,757006-drift*83);
    // Negative offsets address the full field in the static exhibit.
    if(drift<0)origin=ivec2(-drift-1,0);
    vec2 sampleAt=vec2(origin+(drift<0 ? grid : at));`,
    `vec2 sampleAt=vec2(grid+(moving ? offsetPixels:ivec2(0)));`,
  );
  // Both the handout and the live view target RGBA8. Keep palette lookups
  // at full precision and choose the final byte once, including early exits
  // in the artwork. Implicit conversion varied between cold and warm draws.
  replace("void main(){", "void paintViewport(){");
  return `precision highp sampler2D;
${plate}
void main(){
  paintViewport();
  pixel=roundEven(clamp(pixel,0.,1.)*255.)/255.;
}`;
}

export function createRenderer(canvas, plate) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw Error("This experiment needs WebGL2");
  const program = gl.createProgram();
  function shader(type, source) {
    const id = gl.createShader(type);
    gl.shaderSource(id, "#version 300 es\n" + source);
    gl.compileShader(id);
    if (!gl.getShaderParameter(id, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(id));
    gl.attachShader(program, id);
    gl.deleteShader(id);
  }
  shader(
    gl.VERTEX_SHADER,
    "void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.0*v-1.0,0.,1.);}",
  );
  shader(gl.FRAGMENT_SHADER, boundedShader(plate));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.disable(gl.DITHER);
  gl.enable(gl.SCISSOR_TEST);
  const loc = Object.fromEntries(
    [
      "originPixel",
      "extent",
      "resolution",
      "motionBounds",
      "drift",
      "clockPhase",
      "inks",
      "frozen",
      "offsetPixels",
    ].map((name) => [name, gl.getUniformLocation(program, name)]),
  );
  for (const unit of [1, 0]) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      16,
      16,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      palette(0),
    );
    gl.uniform1i(unit ? loc.frozen : loc.inks, unit);
  }
  let previous = null;
  const stats = { draws: 0, pixels: 0 };
  function draw(world, view, tick, force = false) {
    const width = gl.drawingBufferWidth,
      height = gl.drawingBufferHeight;
    const action = plan(previous, world, view, width, height, tick, force);
    previous = action;
    const { rect, frame } = action;
    if (!rect) return action;
    gl.viewport(0, 0, width, height);
    gl.scissor(rect.x, height - rect.y - rect.h, rect.w, rect.h);
    const { x, y, w, h } = world.live;
    gl.uniform4i(loc.motionBounds, x, y, x + w, y + h);
    gl.uniform2i(loc.originPixel, view.x, view.y);
    gl.uniform2i(loc.extent, view.w, view.h);
    gl.uniform2i(loc.resolution, width, height);
    gl.uniform1f(loc.clockPhase, frame / PERIOD);
    gl.uniform1i(loc.drift, world.id === "field" ? 1 : 0);
    const angle = (Math.PI * 2 * frame) / PERIOD;
    gl.uniform2i(
      loc.offsetPixels,
      Math.round(128 * Math.sin(angle)),
      Math.round(64 * Math.cos(angle)) - 64,
    );
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      16,
      16,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      palette(frame),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.draws++;
    stats.pixels += rect.w * rect.h;
    return action;
  }
  function pixels() {
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    const rgba = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    if (gl.getError() !== gl.NO_ERROR) throw Error("WebGL readback failed");
    return rgba;
  }
  return { draw, stats, pixels };
}
