# A paired kernel-writing trial

## Blood authoring kit

Run from this directory. The offline commands use Python 3 and Blood 0.0.25. For the Wasm tests add wasm-ld and Node 24. Use a sandbox for generated code. The scripts share a scratch package under `.build/`, so run one command at a time.

```sh
python3 kit.py prompt wrap
python3 kit.py check bodies/blood-wrap-guided.txt
python3 kit.py test wrap bodies/blood-wrap-guided.txt
python3 test_kit.py
```

Choose `wrap`, `alpha` or `validate`. The prompt includes the interface, an example, a short language guide and the task. Save the returned function body to a file or pipe it into `check` and `test`. A single outer Markdown fence, optionally tagged with the matching language, is removed. Both commands exit nonzero on failure.

`check` runs the compiler's package typecheck without linking. Try `python3 kit.py check bodies/blood-wrap.txt` to see an expected failure. The original diagnostic points to line 6 in the generated wrapper. The kit identifies line 2 in the submitted body and explains that the index is already u64. It also recognises Rust-style casts and integer negation with `!` in the observed Blood diagnostics. Other diagnostics pass through. The hints depend on compiler wording.

`test` builds an import-free release Wasm module and checks the chosen task against the same oracle as the trial. A wrong bit mask can typecheck successfully. The diagnostic regression suite injects that mistake and verifies that the output check rejects it.

Here is a small example for the supplied slice wrapper. It guards a destination before writing the upper three bytes of a key. The loop counter is already u64, the stored offset is u32, and the mask is a typed literal.

```blood
for i in 0..keys.len() {
    let slot = offsets[i].to_u64()
    if slot >= pixels.len() { return }
    let upper = keys[i] & 0xffffff00u32
    pixels[slot] = upper
}
```

This example can write earlier entries before returning. For an all-or-nothing contract, complete the validation pass before any writes.

## Guided repeat

Six fresh tool-free sessions received prompts from `python3 kit.py prompt TASK --lang LANGUAGE`, using the same model alias, resolved model, session options, task specifications and guarded tests as below. Both languages received corresponding index, mask and arithmetic examples. The typecheck helper was tested separately. The model never invoked it. The saved responses have the suffix `-guided.txt`.

| First submission | Blood | Rust |
| --- | ---: | ---: |
| Original, with fence extraction | 1/3 | 3/3 |
| Guided, with fence extraction | 3/3 | 3/3 |
| Guided, strict code-only format | 2/3 | 2/3 |

Blood alpha used an untagged fence and Rust validation used a Rust-tagged fence. The harness accepted these delimiters without modifying code. All six guided submissions passed without diagnostic retries. The guide targets the earlier mistakes and the tasks were repeated. One new sample per task cannot establish causation or predict performance on unseen work. The build timings below belong to the original trial.

## Original trial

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
