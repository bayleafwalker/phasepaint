# Three paintings on a static site

Build from the Phasepaint root with Node 24. The export can live at any URL depth.

```sh
node web/exhibit/build.cjs /tmp/gallery/paintings/views
python3 -m http.server 8080 --bind 127.0.0.1 --directory /tmp/gallery
```

[The Night Mail](http://127.0.0.1:8080/paintings/views/?scene=mail) · [Drifting Static](http://127.0.0.1:8080/paintings/views/?scene=field) · [The Passing Light](http://127.0.0.1:8080/paintings/views/?scene=light)

For a static deployment copy the directory under `paintings/views/` and merge [these rules](headers.txt) into the host's root `_headers`. Preserve existing policies and old hashed files while previous pages are open. Only the player and immutable assets are needed. The [default Workers routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) serves matching assets before application code. The [billing rules](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) distinguish direct asset requests from Worker invocations. Verify the deployed routes independently.

The gallery uses the SDK's shared viewport, submission and device code with a fixed catalogue. It requests five files per cold visit. The HTML, CSS, player, cycling Wasm and reviewed shader total 40,712 bytes for either procedural scene. The indexed version loads the other Wasm and long-form pack for 933,795 bytes. These counts use file lengths before HTTP compression and headers. Moving and seeking the loaded scene makes no further requests. A different painting, page reload or empty cache can require another transfer.

The 68,800 × 28,800 panorama and 3,440,000 × 1,440,000 field evaluate the selected view locally. The field begins paused. Use Detail to inspect a small region. The maximum colour buffer is 3,440 × 1,440. The lighthouse has a fixed 1,720 × 720 art grid. All three use WebGL2 here. The standalone SDK supports additional CPU paths.

```sh
node web/exhibit/test.cjs
node web/exhibit/worker.test.cjs
```

The browser check uses Playwright and Chromium. It blocks network access after loading and compares the lighthouse edge against Blood CPU output. Pass `--overflow` to restore unsafe coordinate multiplication and observe the field corner test fail. The Worker check needs Wrangler available to Node, for example via NODE_PATH to a local site installation. It binds a loopback socket with a sentinel application and verifies headers, byte equality and direct routing. It makes no deployment.
