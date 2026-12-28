#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { core::arch::wasm32::unreachable() }

// The host supplies disjoint, aligned, in-bounds slices in wasm memory.
#[no_mangle]
pub unsafe extern "C" fn cycle(
    out: *mut u32, size: usize, offsets: *const u32, count: usize,
    keys: *const u32, n: usize, ramp: *const u32, colors: usize, step: u32,
) {
    use core::slice::{from_raw_parts, from_raw_parts_mut};
    let pixels = from_raw_parts_mut(out, size);
    let indices = from_raw_parts(offsets, count);
    let palette = from_raw_parts(ramp, colors);
    for (i, &k) in from_raw_parts(keys, n).iter().enumerate() {
        let color = (k & !15) | ((k + step) & 15);
        pixels[indices[i] as usize] = palette[color as usize];
    }
}
