This is not an installation tutorial. It assumes you have Oh My Pi (OMP) configured with a local model and uses a Rust project for its examples. For other languages, substitute the project's language server and established build and test commands.

## 1. Narrow the objective first

Instead of asking an agent to “implement this feature,” define what success means. Record the current branch or base commit, the allowed change scope, behavior that must remain intact, and the existing test commands. Divide the work into small independently testable steps. Keep the acceptance criteria stable; don't change the tests merely to make a candidate pass. If the scope needs to expand, examine why and what it affects first.

For example, suppose a parser must accept an escaped delimiter without changing the behavior of ordinary delimiters. Specify those two cases, keep the existing invalid-input behavior, and identify the parser package's actual tests. This is an illustrative contract, not a reported benchmark result.

## 2. Check that the tools actually work in your existing OMP session

From the root of the Rust workspace, these are ordinary checks and a launch example:

```bash
omp --version
rustup show active-toolchain
rust-analyzer --version
omp --thinking xhigh
```

The pinned OMP 19.8.14 CLI documentation describes `--thinking` and `--model`. The `xhigh` setting was requested in B8/B9; it does not mean every model or inference backend implements the setting identically. Choose a supported model. If your desired local model is already the default, you do not need to hardcode its name again. To select another one, use an exact model ID verified in your existing configuration with `--model`. OMP also supports cycling configured models with `Ctrl+P`. Don't blindly copy settings or disable approvals across the board.

In a rustup-managed environment, `rustup component add rust-analyzer` may be needed if Rust Analyzer is absent. Check the project's actual toolchain and analyzer version first. B9 qualified a stable Rust/Cargo 1.101.0 and the corresponding Rust Analyzer; that does not require every reader to install the same version.

**Recorded experiment settings, not universal defaults:** Apple M1 Max (64 GB), Muse-Glimmer-1.5-30B INT4-Q4_K GGUF, OMP 19.8.14, `xhigh`, a 262,144-token context and a 65,536-token output limit. Don't copy them into an incompatible model or memory budget. A larger context does not guarantee higher quality or faster execution.

In OMP, run `/mcp list` to inspect registered MCP servers and their status. If Context7 is configured but not loading, use `/mcp test <actual-server-name>` and `/mcp reload` to diagnose the connection. A registered server doesn't prove that useful documentation reached the model. **Registration, a successful call, and relevant returned evidence are different things.** If the server has not been configured, refer to the official MCP configuration documentation. Keep credentials out of prompts and logs.

Do the same for Rust Analyzer: a binary installed on your computer isn't proof that OMP used it. Have the agent invoke the relevant `lsp` operations: `status`, `symbols`, `definition`, `references`, or `diagnostics`. Ask which actual code path the returned evidence points to, rather than accepting guessed filenames or API behavior.

## 3. Give the agent an initial instruction you can reuse

```text
Objective: [one feature or defect and objective acceptance criteria]

Before editing, inspect the current source and existing tests. Trace the actual entry point through the relevant implementation and output. When Rust Analyzer is available, use relevant definitions, references, or symbols and report their actual evidence. For uncertain library APIs or version-specific behavior, use Context7 with only the public library name, version, and API question. Say when the returned documentation is irrelevant or insufficient. Do not send private project details or secrets to external tools.

Implement in small testable steps within the approved scope. After each step, run the project's real checks and relevant tests. When an error occurs, examine the actual diagnostic, investigate the cause, revise, and verify again. Do not weaken existing tests or acceptance criteria. Correct ordinary tool input errors without bypassing a denied action or expanding permissions.

At completion, report the changes, commands actually run, actual results, unverified cases, and remaining risks. Keep working toward the objective criteria; if a scope or permission issue arises, or meaningful progress cannot be demonstrated, report the cause and the next action. Do not substitute your own assessment for the separate final evaluation.
```

Start from a trusted working branch. Reading the code and establishing where a change belongs come before editing. Out-of-scope permissions and external changes remain under the user's control.

## 4. Run the feedback loop with real evidence

- **Ground the contract:** identify the actual entry point and behavior to change. If the LSP result doesn't identify the right code, refine the symbol or path search.
- **Implement one step:** make the smallest coherent change and run the project's established checks. For a Rust project with an existing lockfile, examples are `cargo check --locked` and `cargo test --locked -p <package>`. Substitute the real package name and follow the project's CI commands if they differ.
- **Feed back errors:** return the actual important compiler diagnostic or failed test expectation to the next turn. Correct ordinary tool input errors, but don't override a denied operation or grant broader permissions.
- **Continue the next step:** retain previous acceptance checks while adding the next required behavior. If the same failure persists, examine real changes, diagnostics, hypotheses and resource state rather than stopping after an arbitrary small number of retries. A genuine scope, safety, service or persistent no-progress problem still needs a decision.
- **Evaluate separately:** inspect the final change scope, run the existing regression suite and independently chosen acceptance checks, and seek a separate review where practical. Model-authored tests are useful, but they aren't a substitute for an independent acceptance contract. Never mark a check as passing if it was not actually run.

A useful follow-up is concrete: 'The relevant test failed. Explain the expected versus actual result, identify the implementation responsible, then change only what is necessary and rerun this test and its regression checks.' That is an illustrative follow-up; supply the real diagnostic and command in your own session.

In an ordinary interactive OMP session, send the diagnostic or next objective as a follow-up in the same session. The documented `--resume` option lets you select a saved session if needed. This is **not the same automation as our B8/B9 experiment controller**. That controller independently retained exact stage evidence and managed qualification gates against a fixed evaluation contract. The same workflow principles can be applied manually in OMP without claiming identical automation, approvals, or reproducibility.

## 5. What changed, and what the experiment cannot establish

In [Bonus 5](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/), Glimmer completed 22/24 scored features (91.67) and Sol High completed 24/24 (100) on the same frozen task. In [Bonus 6 (B9)](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/), Glimmer completed 23/24 (95.83); independently of that held-out evaluation, it passed all 25 public stage checks and 1,997 regression tests (1,992 existing and 5 authored by the model).

B9 recorded 11 successful native Rust Analyzer responses from 12 attempts, of which 9 were independently accepted as substantive evidence. Two actual Context7 calls formed one relevant resolve-and-query pair for the public `fancy-regex` 0.16.2 documentation: it supported the lookahead/backtracking question but did not answer the requested byte-offset API detail. These are reasons to verify the evidence, not merely count connected tools.

This was an informed repeat of the same task under an improved workflow condition. It does not guarantee the same score on a new task, isolate the causal effect of tools, or measure general coding intelligence. The practical conclusion is narrower: for coding tasks with objectively testable acceptance criteria, a local model can do useful work, and the operating workflow matters.

## 6. Beyond basic operation

For more advanced operation, consider goal-oriented execution, project-specific policy, tool scopes, and independent validation automation. Ordinary interactive OMP and the experimental controller remain distinct. The use of a built-in goal mode or an extension not evaluated by B9 should not be presented as reproducing its result.

---

### Public technical references

- [OMP v19.8.14](https://github.com/can1357/oh-my-pi/releases/tag/v19.8.14) and its [CLI reference](https://github.com/can1357/oh-my-pi/blob/v19.8.14/docs/cli-reference.md)
- [MCP configuration documentation at v19.8.14](https://github.com/can1357/oh-my-pi/blob/v19.8.14/docs/mcp-config.md)
- [LSP tools at v19.8.14](https://github.com/can1357/oh-my-pi/blob/v19.8.14/docs/tools/lsp.md) and [LSP configuration](https://github.com/can1357/oh-my-pi/blob/v19.8.14/docs/lsp-config.md)
- [Rust Analyzer binary installation](https://rust-analyzer.github.io/book/rust_analyzer_binary.html) and the Cargo Book's [`cargo check`](https://doc.rust-lang.org/cargo/commands/cargo-check.html) and [`cargo test`](https://doc.rust-lang.org/cargo/commands/cargo-test.html) references
- [B9 public aggregate and evaluation limits](https://github.com/luceat-lux-vestra/ox0-blog/blob/1777c32cae658f37d7843b18805bc3be4a09de2e/assets/articles/local-llm-benchmark-bonus-6-arkst-tool-evidence/aggregate-metrics.json)
