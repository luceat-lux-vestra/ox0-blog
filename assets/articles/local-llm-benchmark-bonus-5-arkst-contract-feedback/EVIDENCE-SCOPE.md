# Bonus 5 evidence scope

The public evidence is an aggregate of the two completed Arkst #198 feature
implementations. Both used the frozen baseline commit
`d4f04ad0272d77424d249b7b124a6693a1c698b7` (627 files), 25 cumulative public
acceptance cases, the same configured regression floor of 1,992 existing tests,
and the same pre-frozen independent evaluator (14 unscored controls plus 24
equally weighted feature cases). “Public” refers to cases available to the
model during the experiment, not a claim that all fixtures are published.
This is a single task comparison with different
agent workflows, not a controlled causal experiment or a general intelligence
assessment.

The local run used Muse Glimmer 1.5 30B INT4-Q4_K GGUF with OMP 19.8.14 on an
Apple M1 Max 64 GB, xhigh reasoning, a 262,144-token context setting, and a
65,536-token maximum output setting. The runtime was verified with the pinned
Rust/Cargo 1.101.0 toolchain; cache warming was disabled. Sol High used a
separate blind participant environment. Actual native and relay records verify
two successful Rust Analyzer calls from three attempts for Glimmer and five
successful calls for Sol. Glimmer made no Context7 calls. Sol actually used the
resolve/query tools (two attempts); the documents were delivered after its S2
submission, so the retrieval is not credited for that submission. The
availability of a tool is not counted as its use.

The verification controller returned actual public compiler, test, and ordinary
tool error feedback and retained the cumulative public contract. It restricted
project reads, edits, tests, and language/documentation tools to the authorized
scope; it did not grant blanket permission for out-of-scope access. Before the
formal evaluation an independent source-safety review confirmed that the
model's S5 correction of one authored assertion separated the output check
from required source echo, preserving the test and fixed public/existing
contracts. The reviewed receipt SHA-256 was
`0043f46cc9b28a196a36aacc9456de84e11d9be02cb2908a2b1f6c9694700a1f`.
No implementation patches or held-out case results were supplied to the
solvers by reviewers.

Both final candidates satisfied the public and regression gates. After
independent readiness reviews the unchanged final candidates were evaluated
once each using the pre-frozen held-out cases. Glimmer passed 22/24 and Sol
passed 24/24, each passing the 14 control cases. The exact aggregate records
the evaluation receipt digests and the measured progression, control counts,
timing, and actual tooling use. The aggregate SHA-256 is
`89f5c52dc1ed0293d56159dfdfd4cf18fd6acba3ff6f6fba7aa7883456fb500f`.

The underlying held-out case identities, failure details, candidate source,
raw model outputs, and private controller/solver records are deliberately
withheld. The public metrics and receipt digests summarize the measured
results and support the arithmetic, but do not provide a fully independently
reproducible copy of the hidden evaluation. Keeping those materials private
preserves the independence of further trials. The digest is integrity
provenance for the retained receipt, not public access to that receipt.
