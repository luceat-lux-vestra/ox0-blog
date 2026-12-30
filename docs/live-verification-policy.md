# Live verification policy

Use local and GitHub Actions fixtures to verify the code before activation. Do not publish temporary posts merely to prove mechanics or require a second Ghost deployment.

| Evidence | What it establishes |
|---|---|
| PR HTML artifact and successful validation | Reviewed source renders on that candidate. No Ghost interaction occurred. |
| Temporary Git fixtures and a simulated Ghost client | First-publish staging, exact readback, known revision, no-op and conservative failure handling in the tested cases. This is not live Ghost proof. |
| Owner-reviewed public bindings and exact authenticated readback | Known public posts still match the approved prior source and language mapping. Record counts or states, not private IDs or credentials, in public evidence. |
| Explicitly authorized real publication and fresh readback | Live production-path evidence for that exact source and observed operation. It is not proof for an unrelated article or candidate. |

Before activation, reconcile the actual Actions event policy against the reviewed push-only workflow and confirm the bindings/readback for existing posts. The protected `plan-publish` operation is read-only; use it only within that workflow's authorization and state. A separate staging instance is optional, not required.

The historical live-draft verifier is retired. The replacement does not create/update Ghost drafts from PRs and must not exercise production create, cleanup, or promotion simply for evidence.
