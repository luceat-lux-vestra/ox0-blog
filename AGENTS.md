# ox0-blog agent bootstrap

The common execution authority is EG-AI-001. For owner-authorized agent work
under that policy, the approved maintainer runtime resolves this stable
identifier using its owner-provisioned, access-controlled policy configuration.
Verify the authenticated authoritative immutable revision and exact applicable
shared contract bytes from that same revision, load them in the actual runtime,
and retain the verified revision throughout the work unit. Resolve the current
authority again for a new authorized work unit. If the mapping, revision,
required content or actual load cannot be verified, stop governed work and
obtain the approved configuration from the owner. Do not guess a locator or
reconstruct shared policy from a local copy. Private locators, credentials and
runtime configuration remain outside public source.

Public contributors follow [CONTRIBUTING.md](CONTRIBUTING.md) and the target
contracts. Review-only tools assess those public obligations; neither needs or
receives private policy access or maintainer authority to alter checkpoints,
managed branches, merge decisions, or Ghost state.

Read the repository-specific authorities before work:

- [Target execution contract](docs/engineering/agent-execution-policy.md) and [recovery and exact evidence](docs/engineering/agent-recovery.md).
- [Content Workflow Contract v1](docs/workflow/README.md), including the [Article Git policy](docs/workflow/git-policy.md), responsibilities and state transitions.
- [Authoring](docs/authoring.md), [claim proof](docs/article-claim-proof.md), [live verification](docs/live-verification-policy.md), [publication](docs/article-publication.md), and [remote-resource safety](docs/remote-resource-policy.md) when applicable.
- [Repository hardening policy](.github/repository-policy.json) and [dependency lifecycle](.github/dependency-update-policy.json).

These target contracts own Article readiness, locale equivalence, claim proof,
public sanitization, task-scoped merge authorization and Ghost publication gates.
Shared execution policy does not replace them or grant any mutation authority.
Resolve a conflict with the responsible owner before dependent work. No product,
privacy, security, correctness or publication obligation may be weakened merely
to satisfy an execution or review gate.
