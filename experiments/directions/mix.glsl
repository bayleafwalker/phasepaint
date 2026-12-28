#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
out vec4 color;
uniform uint seedBase;
uint mix32(uint a, uint b) {
  uint x = a ^ (b * 0x9e3779b1u);
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
void main() {
  uint i = uint(gl_FragCoord.x) + uint(gl_FragCoord.y) * 2048u;
  uint h = mix32(i + seedBase, 0xa5a5f00du ^ (i * 0x85ebca6bu));
  color = vec4(float(h & 255u), float((h >> 8u) & 255u),
               float((h >> 16u) & 255u), float(h >> 24u)) / 255.0;
}
