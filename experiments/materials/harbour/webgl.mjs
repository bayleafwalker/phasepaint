// Minimal WebGL2 host for a Harbour reader. The room still owns all painting
// logic; this host only uploads the borrowed RGBA frame into a GPU texture and
// composites it with a single triangle. WebGL2's unpack row/pixel offsets let
// dirty rectangles reference the existing full frame without copying tiles.
export function createWebGLHost(canvas, room) {
  const gl = canvas.getContext('webgl2', {alpha: false, antialias: false});
  if (!gl) throw Error('WebGL2 is unavailable');
  const vertex = `#version 300 es
    out vec2 uv;
    void main() {
      vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
      // The oversized triangle avoids a diagonal seam. Its visible viewport
      // portion covers p=[0,1], so p itself is the texture coordinate.
      uv = vec2(p.x, 1.0 - p.y);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`;
  const fragment = `#version 300 es
    precision mediump float;
    uniform sampler2D frame;
    in vec2 uv;
    out vec4 color;
    void main() { color = texture(frame, uv); }`;
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error('WebGL2 shader failed: ' + gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error('WebGL2 program failed: ' + gl.getProgramInfoLog(program));
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, room.width, room.height, 0,
    gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'frame'), 0);
  canvas.width = room.width; canvas.height = room.height;
  gl.viewport(0, 0, room.width, room.height);
  const upload = (pixels, rectangle) => {
    if (!rectangle) {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, room.width, room.height,
        gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return room.width * room.height;
    }
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, room.width);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, rectangle.x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, rectangle.y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rectangle.x, rectangle.y,
      rectangle.width, rectangle.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return rectangle.width * rectangle.height;
  };
  let first = true;
  return Object.freeze({
    draw(ms, branch = room.branches[0]) {
      const pixels = room.draw(ms, branch);
      let submittedPixels = 0, uploads = 0;
      if (first || !room.dirtyRects) {
        submittedPixels += upload(pixels); uploads++;
        first = false;
      } else for (const rectangle of room.dirtyRects) {
        submittedPixels += upload(pixels, rectangle); uploads++;
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return {pixels, submittedPixels, uploads};
    },
    gl,
  });
}
