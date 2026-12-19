# ox0-blog agent bootstrap

Read the repository-local authorities before work:

- [Portable AI-assisted execution governance](docs/engineering/agent-execution-policy.md): EG-AI-001 (v2) — 3-layer model, authorization, bounded work units, review isolation, replacement-first design, native CI observation, and anti-hardcoding.
- [Recovery and exact evidence](docs/engineering/agent-recovery.md)
- [Content Workflow Contract v1](docs/workflow/README.md), including responsibilities, state machines, integrations and Article Git policy
- [Authoring](docs/authoring.md), [claim proof](docs/article-claim-proof.md), [publication](docs/article-publication.md), and [remote-resource safety](docs/remote-resource-policy.md) when applicable
- [Repository hardening policy](.github/repository-policy.json) and [dependency lifecycle](.github/dependency-update-policy.json)

EG-AI-001 owns the shared execution lifecycle; recovery owns durable execution
state. Domain contracts own Article readiness, locale equivalence, claim proof,
public sanitization, task-scoped merge authorization and Ghost publication gates.
They are not competing generic execution procedures. Resolve conflicts with the
responsible owner before dependent mutation. Existing implementation and policy
are audit inputs; replace obsolete paths directly without weakening actual
security, correctness, privacy or publication obligations. Local policies are
self-contained; central provenance is not a runtime dependency.
