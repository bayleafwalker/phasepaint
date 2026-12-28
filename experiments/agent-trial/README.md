# A paired kernel-writing trial

One Claude Code 2.1.358 run per task and language, using the Haiku alias resolved to `claude-haiku-5-5`. Each call started a fresh session with no tools. The model supplied only a function body. The harness supplied both slice wrappers, the panic handler where needed and the build flags. This measures a narrow editing task with an example, leaving setup and project navigation untested.

| Task | Cases | Blood attempts to pass | Rust attempts to pass | Blood median build (ms) | Rust median build (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rotate within a 16-entry bank | 24 | 3 | 1 | 296.06 | 113.04 |
| Round and blend three channels | 768 | 1 | 1 | 307.09 | 94.03 |
| Reject a bad batch before writing | 30 | 2 | 1 | 317.99 | 91.05 |
| Pooled build samples | | | | 309.78 | 95.19 |

Rust passed three first submissions. Blood passed one. All six tasks passed within the two-repair budget. For Blood validation the parser rejected `as u64` and suggested `.to_u64()`. The repair removed casts on lengths and used conversions on u32 values. For rotation the first diagnostic identified a redundant `.to_u64()` on the loop index. The second reported `invalid_operator: found u32` at `!15u32`. The model subtracted the low bits to recover the bank. This last response came in a Markdown fence. The harness removed the fence and kept the code intact. A strict raw-body parser would have rejected it.

## Procedure

The same task text and example structure were used in both languages, varying the language name, statement syntax and index type/conversion. To inspect a prompt run `python3 task.py blood wrap` or substitute `rust` and either `alpha` or `validate`. The six initial calls ran concurrently. Each received the generated prompt on stdin with these CLI options.

```text
--print --model haiku --no-session-persistence --tools '' --output-format json
--strict-mcp-config --setting-sources '' --system-prompt 'Return only the requested function body.'
```

The check harness was written before reading the responses. Each failed submission got a fresh session with the original prompt, previous answer and actual build diagnostic. For example, `python3 retry.py blood-wrap-2` prints the third prompt. No human fixes to model code. The files under `bodies/` contain the submitted text only. Suffixes count submissions starting with the second.

## Offline replay

Use the repository toolchain with Blood 0.0.25, rustc 1.100.1 with the wasm32-unknown-unknown target, wasm-ld, Python 3 and Node 24.22.3. Run in this directory in a sandbox. The commands compile the saved bodies and execute only import-free Wasm under Node. No model connection is needed.

```sh
python3 replay.py
python3 timings.py > /tmp/replication.csv
```

Replay expects the three historical compiler rejections. A changed pass/fail outcome returns a failure. The harness enforces a 30-second build and five-second test timeout per submission. It compares all 256 words of a guarded slab, including source arrays and unused space, with an arithmetic oracle. Cases include repeated destinations, empty inputs, extreme steps, every blend weight and late invalid indices. Deliberate writes to guards, an input and the output must be detected. The validation test also injects a partial write on a rejected batch.

Each successful body got one warmup, then seven distinct edits replacing the first key index with `(i + n) - n` for n from 1 to 7, typed for each language. Each edit changed the source while preserving the tested behavior. The order alternated within pairs. Timings cover the release size-optimized compiler command through linking, excluding source writing, model calls and test execution. All 42 measured builds passed. See `timings.csv` for individual observations.

The paired results describe this host and these compiler invocations, including a package driver for Blood and direct rustc for Rust. Cache state, host load, training exposure and sampling can affect the outcome. Three tasks and one sampled answer per language and task cannot establish general language rankings or a population success rate.
