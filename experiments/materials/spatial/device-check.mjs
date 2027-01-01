import assert from "node:assert/strict";

// Keep software as the portable default. Hardware checks must also verify
// the reported device. A headless window may silently select a CPU renderer.
export function browserOptions({ CHROME, TEST_CHROME, PP_MATCH_GPU }) {
  return {
    executablePath: CHROME || TEST_CHROME || undefined,
    args: PP_MATCH_GPU === undefined
      ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
      : ["--enable-gpu", "--ozone-platform=wayland", "--use-gl=angle", "--use-angle=gl"],
  };
}

export function matchDevice(device, driver, native = false) {
  assert.ok(device?.trim() && device.trim() === device, "Expected a GPU model name");
  assert.doesNotMatch(driver, /swiftshader|llvmpipe|softpipe|software rasterizer/i);
  const name = native ? driver : /^ANGLE \([^,]+, (.+)\)$/.exec(driver)?.[1] ?? "";
  assert.ok(
    name === device || name.startsWith(device + " (") || name.startsWith(device + ","),
    "Unexpected " + (native ? "GLES" : "WebGL") + " renderer: " + driver,
  );
}
