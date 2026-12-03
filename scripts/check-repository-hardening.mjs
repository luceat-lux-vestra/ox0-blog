#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const fail = (message) => {
  console.error(`HARDENING_REASSESSMENT_FAIL: ${message}`);
  process.exitCode = 1;
};

const EPHEMERAL_WORKFLOW = /^(?:research|temporary|tmp|experiment)(?:[-_].*)?\.ya?ml$/i;

function ephemeralWorkflowLifecycleViolations(source, rel) {
  const name = path.basename(rel);
  if (!EPHEMERAL_WORKFLOW.test(name)) return [];

  const header = source.split(/\r?\n/).slice(0, 20);
  const owner = header.some((line) => /^#\s*lifecycle-owner:[ \t]*\S[^\r\n]*$/i.test(line));
  const retire = header.some((line) => /^#\s*lifecycle-retire:[ \t]*\S[^\r\n]*$/i.test(line));
  const violations = [];
  if (!owner) violations.push(`${rel} is ephemeral and lacks non-empty # lifecycle-owner: header metadata`);
  if (!retire) violations.push(`${rel} is ephemeral and lacks non-empty # lifecycle-retire: header metadata`);
  return violations;
}

function topLevelPermissionViolations(source, rel) {
  const lines = source.split(/\r?\n/);
  const index = lines.findIndex((line) => /^permissions:(?:\s.*)?$/.test(line));
  if (index < 0) return [`${rel} lacks explicit workflow permissions`];

  const header = lines[index].trim();
  if (header === 'permissions: {}' || header === 'permissions: read-all') return [];
  if (header !== 'permissions:') {
    return [`${rel} uses unsupported workflow-level permissions form: ${header}`];
  }

  const violations = [];
  let entries = 0;
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const line = lines[cursor];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^\S/.test(line)) break;

    const match = line.match(/^  ([A-Za-z0-9_-]+):\s*(read|none|write)\s*(?:#.*)?$/);
    if (!match) {
      violations.push(`${rel} has unsupported workflow-level permission entry: ${line.trim()}`);
      continue;
    }
    entries += 1;
    if (match[2] === 'write') {
      violations.push(`${rel} grants workflow-level ${match[1]}:write; move write authority to the exact job`);
    }
  }
  if (entries === 0 && violations.length === 0) {
    violations.push(`${rel} has an empty permissions block; use permissions: {} explicitly`);
  }
  return violations;
}

function permissionSelfTest() {
  const cases = [
    ['read-only block', 'permissions:\n  contents: read\n', true],
    ['explicit empty', 'permissions: {}\n', true],
    ['read-all', 'permissions: read-all\n', true],
    ['none block', 'permissions:\n  contents: none\n', true],
    ['workflow write', 'permissions:\n  contents: read\n  issues: write\n', false],
    ['inline write mapping', 'permissions: { contents: read, issues: write }\n', false],
    ['write-all', 'permissions: write-all\n', false],
    ['missing declaration', 'name: fixture\n', false]
  ];
  for (const [name, source, shouldPass] of cases) {
    const observed = topLevelPermissionViolations(source, 'fixture.yml');
    if ((observed.length === 0) !== shouldPass) {
      throw new Error(`permission self-test ${name} failed: ${JSON.stringify(observed)}`);
    }
  }
  console.log('Workflow permission negative controls: PASS');
}

function lifecycleSelfTest() {
  const valid = [
    '# lifecycle-owner: issue #61',
    '# lifecycle-retire: remove after bounded research concludes',
    'name: Research fixture'
  ].join('\n');
  const missingOwner = [
    '# lifecycle-owner: ',
    '# lifecycle-retire: remove after bounded research concludes',
    'name: Research fixture'
  ].join('\n');
  const missingRetire = [
    '# lifecycle-owner: issue #61',
    '# lifecycle-retire: ',
    'name: Research fixture'
  ].join('\n');

  const cases = [
    ['permanent workflow needs no lifecycle metadata', 'validate.yml', 'name: Validate', 0],
    ['ephemeral workflow with lifecycle metadata', 'research-fixture.yml', valid, 0],
    ['ephemeral workflow missing owner', 'research-fixture.yml', missingOwner, 1],
    ['ephemeral workflow missing retirement', 'experiment-fixture.yaml', missingRetire, 1]
  ];

  for (const [name, rel, source, expectedViolations] of cases) {
    const observed = ephemeralWorkflowLifecycleViolations(source, rel);
    if (observed.length !== expectedViolations) {
      throw new Error(`lifecycle self-test ${name} failed: ${JSON.stringify(observed)}`);
    }
  }
  console.log('Workflow lifecycle negative controls: PASS');
}

function armRunnerOwnershipViolations(registry, sources, config) {
  const violations = [];
  const owners = Array.isArray(registry?.entries) ? registry.entries.filter((entry) =>
    entry?.id === 'github-hosted-arm64-runner') : [];
  const owner = owners[0];
  const label = owner?.provenance?.label;
  const isArm = (value) => typeof value === 'string' && /^ubuntu-\d{2}\.\d{2}-arm$/.test(value);
  if (registry?.schema !== 'ox0-blog/dependency-update-policy/v1' || registry?.policy !== 'EG-DEP-001' ||
      owners.length !== 1 || owner?.strategy !== 'UPDATE_PR' || owner?.revisit !== undefined ||
      !['owner', 'authority', 'mechanism', 'validation'].every((key) =>
        typeof owner?.[key] === 'string' && owner[key].trim()) || !isArm(label)) {
    violations.push('ARM64 runner requires exactly one ordinary UPDATE_PR ownership entry with a literal label');
  }
  const paths = owner?.source_paths;
  const validPaths = Array.isArray(paths) && paths.length > 0 &&
    new Set(paths).size === paths.length && paths.every((file) => sources.has(file));
  if (!validPaths) violations.push('ARM64 runner source scope must be non-empty, unique, and tracked');
  const owned = new Set(validPaths ? paths : []);
  for (const [file, source] of sources) {
    // Same literal job-selector form as the existing timeout check. The
    // independent central YAML audit and actionlint cover broader YAML syntax.
    const selectors = [...source.matchAll(/^ {4}runs-on:[ \t]*([^\r\n#]*)(?:#.*)?$/gm)]
      .map((match) => match[1].trim().replace(/^(["'])(.*)\1$/, '$2'));
    if (owned.has(file)) {
      if (!selectors.length || selectors.some((selector) => selector !== label)) {
        violations.push(file + ' runner selectors must all equal the registered ARM64 label');
      }
    } else if (selectors.some(isArm)) {
      violations.push(file + ' has an ARM64 runner outside registered ownership');
    }
  }
  const compatibility = owner?.compatibility;
  if (compatibility?.tool !== 'actionlint' || compatibility?.config_path !== '.github/actionlint.yaml' ||
      JSON.stringify(compatibility?.exact_labels) !== JSON.stringify([label])) {
    violations.push('actionlint compatibility must bind only the registered ARM64 label');
  }
  const lines = config.split(/\r?\n/).filter((line) => line.trim() && !/^\s*#/.test(line))
    .map((line) => line.trimEnd());
  if (JSON.stringify(lines) !== JSON.stringify(['self-hosted-runner:', '  labels:', '    - ' + label])) {
    violations.push('actionlint config must contain exactly the registered runner label without extra labels');
  }
  return violations;
}

function armRunnerOwnershipSelfTest() {
  const file = '.github/workflows/fixture.yml';
  const other = '.github/workflows/other.yml';
  const first = 'ubuntu-90.04-arm';
  const future = 'ubuntu-92.04-arm';
  const entry = (label) => ({
    id: 'github-hosted-arm64-runner', strategy: 'UPDATE_PR', owner: 'fixture', authority: 'fixture',
    mechanism: 'fixture', validation: 'fixture', source_paths: [file], provenance: {label},
    compatibility: {tool: 'actionlint', config_path: '.github/actionlint.yaml', exact_labels: [label]},
  });
  const registry = (...entries) => ({schema: 'ox0-blog/dependency-update-policy/v1', policy: 'EG-DEP-001', entries});
  const config = (label) => 'self-hosted-runner:\n  labels:\n    - ' + label + '\n';
  const workflow = (...labels) => labels.map((label, index) =>
    '  job' + index + ':\n    runs-on: ' + label + '\n').join('');
  const sources = (...labels) => new Map([[file, workflow(...labels)], [other, workflow('ubuntu-latest')]]);
  const good = entry(first);
  const cases = [
    ['current multiple jobs', registry(good), sources(first, first), config(first), true],
    ['future generation', registry(entry(future)), sources(future, future), config(future), true],
    ['stale selector', registry(entry(future)), sources(first, future), config(future), false],
    ['stale compatibility', registry(entry(future)), sources(future), config(first), false],
    ['missing owner', registry(), sources(first), config(first), false],
    ['duplicate owner', registry(good, good), sources(first), config(first), false],
    ['freeze', registry({...good, strategy: 'REVIEWED_FREEZE'}), sources(first), config(first), false],
    ['missing scope', registry({...good, source_paths: []}), sources(first), config(first), false],
    ['duplicate scope', registry({...good, source_paths: [file, file]}), sources(first), config(first), false],
    ['unknown scope', registry({...good, source_paths: [file + '.missing']}), sources(first), config(first), false],
    ['unowned consumer', registry(good), new Map([[file, workflow(first)], [other, workflow(first)]]), config(first), false],
    ['missing selector', registry(good), sources(), config(first), false],
    ['nonliteral selector', registry(good), sources('[self-hosted, arm64]'), config(first), false],
    ['unknown label', registry(entry('ubuntu-unknown')), sources('ubuntu-unknown'), config('ubuntu-unknown'), false],
    ['wildcard compatibility', registry(good), sources(first), config(first) + '    - "*"\n', false],
  ];
  for (const [name, policy, workflows, cfg, shouldPass] of cases) {
    const observed = armRunnerOwnershipViolations(policy, workflows, cfg);
    if ((observed.length === 0) !== shouldPass) {
      throw new Error('ARM64 runner ownership self-test ' + name + ' failed: ' + JSON.stringify(observed));
    }
  }
  console.log('ARM64 runner ownership controls: PASS');
}

// Policy fields are explicit contracts, not inferred defaults.
const reviewFieldTypes = {
  required_approving_review_count: 'count',
  dismiss_stale_reviews_on_push: 'boolean',
  required_reviewers: 'reviewers',
  require_code_owner_review: 'boolean',
  require_last_push_approval: 'boolean',
  required_review_thread_resolution: 'boolean',
  require_extra_approval_for_unattributed_changes: 'boolean',
  allowed_merge_methods: 'strings'
};

function fieldValid(value, type) {
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'count') return Number.isInteger(value) && value >= 0;
  if (type === 'strings') return Array.isArray(value) && value.every(x => typeof x === 'string' && x.length > 0) && new Set(value).size === value.length;
  if (type === 'reviewers') return Array.isArray(value) && value.every(x => x !== null && typeof x === 'object' && !Array.isArray(x));
  return false;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

function mergePolicyViolations(main) {
  const errors = [];
  for (const [key, type] of Object.entries(reviewFieldTypes)) {
    if (!fieldValid(main?.[key], type)) errors.push('main.' + key + ' missing or malformed');
  }
  for (const key of ['strict_required_status_checks', 'do_not_enforce_on_create']) {
    if (!fieldValid(main?.[key], 'boolean')) errors.push('main.' + key + ' missing or malformed');
  }
  const contexts = main?.required_context_targets;
  const integrations = main?.required_context_integrations;
  if (!fieldValid(contexts, 'strings') || contexts.length === 0) {
    errors.push('main.required_context_targets missing or malformed');
  } else if (!integrations || typeof integrations !== 'object' || Array.isArray(integrations) ||
      !sameSet(Object.keys(integrations), contexts) ||
      !Object.values(integrations).every(id => Number.isInteger(id) && id > 0)) {
    errors.push('main.required_context_integrations must bind every required context to an explicit integration');
  }
  return errors;
}

function mergeRuleViolations(main, pr, checks) {
  const errors = mergePolicyViolations(main);
  if (errors.length) return errors;
  for (const [key, type] of Object.entries(reviewFieldTypes)) {
    const expected = main[key], observed = pr?.[key];
    const equal = fieldValid(observed, type) && (
      type === 'strings' ? sameSet(observed, expected) :
      type === 'reviewers' ? sameSet(observed.map(x => JSON.stringify(canonical(x))), expected.map(x => JSON.stringify(canonical(x)))) :
      observed === expected);
    if (!equal) errors.push('pull_request.' + key + ' drifted or missing');
  }
  if (checks?.strict_required_status_checks_policy !== main.strict_required_status_checks)
    errors.push('required_status_checks.strict_required_status_checks_policy drifted or missing');
  if (checks?.do_not_enforce_on_create !== main.do_not_enforce_on_create)
    errors.push('required_status_checks.do_not_enforce_on_create drifted or missing');
  const observed = checks?.required_status_checks;
  if (!Array.isArray(observed) || observed.some(x => !x || typeof x.context !== 'string') ||
      observed.length !== main.required_context_targets.length ||
      !sameSet(observed.map(x => x.context), main.required_context_targets)) {
    errors.push('required_status_checks.contexts drifted or missing');
  } else {
    for (const item of observed) {
      if (item.integration_id !== main.required_context_integrations[item.context])
        errors.push('required_status_checks.integration_id drifted or missing for ' + item.context);
    }
  }
  return errors;
}

function mergeRuleSelfTest() {
  const main = {
    required_approving_review_count: 0, dismiss_stale_reviews_on_push: true,
    required_reviewers: [], require_code_owner_review: false,
    require_last_push_approval: false, required_review_thread_resolution: true,
    require_extra_approval_for_unattributed_changes: true, allowed_merge_methods: ['squash'],
    strict_required_status_checks: false, do_not_enforce_on_create: false,
    required_context_targets: ['Fixture Gate'], required_context_integrations: {'Fixture Gate': 42}
  };
  const pr = Object.fromEntries(Object.keys(reviewFieldTypes).map(key => [key, main[key]]));
  const checks = {strict_required_status_checks_policy: false, do_not_enforce_on_create: false,
    required_status_checks: [{context: 'Fixture Gate', integration_id: 42}]};
  const assertClean = (errors, label) => {
    if (errors.length) throw new Error(label + ': ' + errors.join('; '));
  };
  const assertRejected = (errors, key) => {
    if (!errors.some(error => error.includes(key))) throw new Error('negative control missed ' + key);
  };
  assertClean(mergeRuleViolations(main, pr, checks), 'valid merge rules');
  for (const [key, type] of Object.entries(reviewFieldTypes)) {
    const changed = type === 'boolean' ? !pr[key] : type === 'count' ? 1 :
      type === 'strings' ? ['merge'] : [{reviewer: {id: 7, type: 'Team'}}];
    assertRejected(mergeRuleViolations(main, {...pr, [key]: changed}, checks), key);
    assertRejected(mergeRuleViolations(main, {...pr, [key]: undefined}, checks), key);
    assertRejected(mergePolicyViolations({...main, [key]: undefined}), key);
  }
  for (const key of ['strict_required_status_checks_policy', 'do_not_enforce_on_create']) {
    assertRejected(mergeRuleViolations(main, pr, {...checks, [key]: true}), key);
    assertRejected(mergeRuleViolations(main, pr, {...checks, [key]: undefined}), key);
  }
  assertRejected(mergeRuleViolations(main, pr, {...checks, required_status_checks: []}), 'contexts');
  assertRejected(mergeRuleViolations(main, pr, {...checks, required_status_checks: [{context: 'Fixture Gate', integration_id: 43}]}), 'integration_id');
  assertRejected(mergeRuleViolations(main, pr, {...checks, required_status_checks: [{context: 'Fixture Gate'}]}), 'integration_id');
  assertRejected(mergeRuleViolations(main, pr, {...checks, required_status_checks: [checks.required_status_checks[0], checks.required_status_checks[0]]}), 'contexts');
  assertRejected(mergePolicyViolations({...main, required_context_integrations: {}}), 'required_context_integrations');
  console.log('Merge-rule drift negative controls: PASS');
}

if (process.argv.includes('--self-test')) {
  permissionSelfTest();
  lifecycleSelfTest();
  armRunnerOwnershipSelfTest();
  mergeRuleSelfTest();
  process.exit(0);
}

const policy = JSON.parse(await readFile(path.join(root, '.github/repository-policy.json'), 'utf8'));

for (const violation of mergePolicyViolations(policy.main)) fail(violation);

if (policy.assessment?.name !== 'Hardening Reassessment') fail('assessment name drifted');
if (policy.repository?.allow_squash_merge !== true) fail('squash merge must be enabled');
if (policy.repository?.allow_merge_commit !== false) fail('merge commits must be disabled');
if (policy.repository?.allow_rebase_merge !== false) fail('rebase merge must be disabled');
if (policy.repository?.allow_update_branch !== true) fail('branch update support must be enabled');
if (JSON.stringify(policy.main?.allowed_merge_methods) !== JSON.stringify(['squash'])) {
  fail('main must be squash-only');
}

const workflowDir = path.join(root, '.github/workflows');
const entries = (await readdir(workflowDir)).filter((name) => /\.ya?ml$/.test(name)).sort();

for (const retiredFailureWorkflow of ['failure-classification.yml', 'failure-declaration.yml', 'failure-triage.yml']) {
  if (entries.includes(retiredFailureWorkflow)) {
    fail(`retired failure-triage automation must remain absent: ${retiredFailureWorkflow}`);
  }
}
if ((policy.main?.required_context_targets || []).includes('failure-triage')) {
  fail('retired failure-triage context must not return to the main merge policy');
}

const prTargetFiles = [];
const workflowSources = new Map();

for (const entry of entries) {
  const rel = `.github/workflows/${entry}`;
  const source = await readFile(path.join(workflowDir, entry), 'utf8');
  workflowSources.set(entry, source);

  for (const violation of topLevelPermissionViolations(source, rel)) fail(violation);

  for (const violation of ephemeralWorkflowLifecycleViolations(source, rel)) fail(violation);

  const checkoutCount = [...source.matchAll(/uses:\s*actions\/checkout@[0-9a-f]{40}/g)].length;
  const persistFalseCount = [...source.matchAll(/persist-credentials:\s*false/g)].length;
  if (checkoutCount !== persistFalseCount) {
    fail(`${rel} must disable persisted credentials on every checkout (${checkoutCount} checkout, ${persistFalseCount} hardened)`);
  }

  const runsOnCount = [...source.matchAll(/^\s{4}runs-on:/gm)].length;
  const timeoutCount = [...source.matchAll(/^\s{4}timeout-minutes:/gm)].length;
  if (runsOnCount !== timeoutCount) {
    fail(`${rel} must bound every runner job with timeout-minutes (${runsOnCount} jobs, ${timeoutCount} timeouts)`);
  }

  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*uses:\s*([^#\s]+).*$/);
    if (!match) continue;
    const ref = match[1];
    if (ref.startsWith('./')) continue;
    const at = ref.lastIndexOf('@');
    const pin = at >= 0 ? ref.slice(at + 1) : '';
    if (!/^[0-9a-f]{40}$/.test(pin)) fail(`${rel} has mutable action ref: ${ref}`);
  }

  if (/^\s{2}pull_request_target:/m.test(source)) prTargetFiles.push(rel);
}


function codeqlPins(source) {
  const found = { init: [], analyze: [] };
  for (const match of source.matchAll(/github\/codeql-action\/(init|analyze)@([0-9a-f]{40})(?:\s+#.*)?/g)) {
    found[match[1]].push(match[2]);
  }
  return found;
}

function workflowJobBlock(source, job) {
  const header = '  ' + job + ':\n';
  const start = source.indexOf(header);
  if (start < 0) return null;
  const tailStart = start + header.length;
  const tail = source.slice(tailStart);
  const next = tail.search(/^  [A-Za-z0-9_-]+:\n/m);
  return next < 0 ? source.slice(start) : source.slice(start, tailStart + next);
}

const dependencyRegistry = JSON.parse(await readFile(path.join(root, '.github/dependency-update-policy.json'), 'utf8'));
const runnerSources = new Map([...workflowSources].map(([name, source]) => ['.github/workflows/' + name, source]));
const actionlintConfig = await readFile(path.join(root, '.github/actionlint.yaml'), 'utf8');
for (const violation of armRunnerOwnershipViolations(dependencyRegistry, runnerSources, actionlintConfig)) fail(violation);

const codeqlConsumers = [...workflowSources.entries()]
  .filter(([, source]) => source.includes('github/codeql-action/'))
  .map(([name]) => name)
  .sort();
if (JSON.stringify(codeqlConsumers) !== JSON.stringify(['codeql.yml', 'validate.yml'])) {
  fail('CodeQL action consumers must be exactly codeql.yml and validate.yml; actual=' + JSON.stringify(codeqlConsumers));
}

const productionCodeql = workflowSources.get('codeql.yml') || '';
if (/^  (?:pull_request|pull_request_target|push):/m.test(productionCodeql)) {
  fail('production CodeQL must remain schedule/manual only');
}
for (const fragment of [
  'workflow_dispatch:',
  'schedule:',
  '- javascript-typescript',
  '- actions',
  'build-mode: none',
  'security-events: write',
  'remote_main=',
  'persist-credentials: false'
]) {
  if (!productionCodeql.includes(fragment)) fail('production CodeQL contract missing: ' + fragment);
}
const productionPins = codeqlPins(productionCodeql);
if (productionPins.init.length !== 1 ||
    productionPins.analyze.length !== 1 ||
    productionPins.init[0] !== productionPins.analyze[0]) {
  fail('production CodeQL init/analyze immutable pin contract drifted');
}

const validateWorkflow = workflowSources.get('validate.yml') || '';
const runtime = workflowJobBlock(validateWorkflow, 'codeql-runtime');
if (!runtime) {
  fail('canonical validate.yml CodeQL runtime adapter is missing');
} else {
  for (const fragment of [
    'name: CodeQL Runtime',
    'timeout-minutes: 12',
    'permissions:',
    'contents: read',
    'pull-requests: read',
    'trusted-codeql-runtime-validation.py?ref=$BASE_SHA',
    'files?per_page=100&page=$page',
    'trusted-codeql-runtime-validation.py self-test',
    'trusted-codeql-runtime-validation.py check-contract',
    'languages: actions',
    'build-mode: none',
    'category: "/language:actions"',
    'upload: never',
    'runner.temp',
    'trusted-codeql-runtime-validation.py verify'
  ]) {
    if (!runtime.includes(fragment)) fail('PR CodeQL runtime adapter missing contract fragment: ' + fragment);
  }

  if (/^    if:/m.test(runtime)) {
    fail('PR CodeQL runtime adapter must remain an always-present Merge Gate member');
  }

  const checkoutName = '      - name: Check out exact PR head for CodeQL runtime\n';
  const checkoutStart = runtime.indexOf(checkoutName);
  const checkoutTail = checkoutStart < 0 ? '' : runtime.slice(checkoutStart + checkoutName.length);
  const nextStep = checkoutTail.search(/^      - name:/m);
  const checkout = checkoutStart < 0
    ? ''
    : checkoutName + (nextStep < 0 ? checkoutTail : checkoutTail.slice(0, nextStep));
  for (const fragment of [
    'repository: ${{ github.event.pull_request.head.repo.full_name }}',
    'ref: ${{ github.event.pull_request.head.sha }}',
    'persist-credentials: false'
  ]) {
    if (!checkout.includes(fragment)) fail('PR CodeQL runtime exact-head checkout missing: ' + fragment);
  }

  for (const forbidden of [
    'security-events: write',
    'actions: write',
    'id-token: write',
    'packages: write',
    'GHOST_ADMIN_API_KEY',
    'upload-artifact@',
    'upload: always'
  ]) {
    if (runtime.includes(forbidden)) fail('PR CodeQL runtime gained forbidden authority: ' + forbidden);
  }

  const runtimePins = codeqlPins(runtime);
  if (runtimePins.init.length !== 1 ||
      runtimePins.analyze.length !== 1 ||
      runtimePins.init[0] !== runtimePins.analyze[0] ||
      productionPins.init.length !== 1 ||
      runtimePins.init[0] !== productionPins.init[0]) {
    fail('PR CodeQL runtime immutable pin does not match production');
  }
}

if (!validateWorkflow.includes('needs: [validate, security, dependency-review, preview, codeql-runtime]') ||
    !validateWorkflow.includes("const required = ['validate', 'security', 'dependency-review', 'codeql-runtime'];")) {
  fail('Merge Gate exact five-member CodeQL runtime topology drifted');
}

const runtimePolicy = policy.security_analysis?.codeql_pr_runtime;
if (!runtimePolicy ||
    runtimePolicy.workflow !== '.github/workflows/validate.yml' ||
    runtimePolicy.job !== 'codeql-runtime' ||
    runtimePolicy.language !== 'actions' ||
    runtimePolicy.build_mode !== 'none' ||
    runtimePolicy.upload !== 'never' ||
    runtimePolicy.production_evidence !== false ||
    runtimePolicy.production_authority !== '.github/workflows/codeql.yml' ||
    runtimePolicy.trust_domain !== 'untrusted-pr-codeql-runtime') {
  fail('repository policy CodeQL PR runtime contract drifted');
}

for (const publicationWorkflow of ['article-publication-lifecycle.yml', 'article-ghost.yml']) {
  const source = workflowSources.get(publicationWorkflow) || '';
  if (/CodeQL|codeql/.test(source)) {
    fail(publicationWorkflow + ' must remain outside CodeQL execution and evidence authority');
  }
}

const allowed = [...policy.actions.allowed_pull_request_target_workflows].sort();
if (JSON.stringify(prTargetFiles.sort()) !== JSON.stringify(allowed)) {
  fail(`pull_request_target ownership drifted: actual=${JSON.stringify(prTargetFiles)} expected=${JSON.stringify(allowed)}`);
}

const eventPolicyExpectations = policy.actions?.event_policy_expectations;
if (!Array.isArray(eventPolicyExpectations)) {
  fail('actions.event_policy_expectations must be an array');
} else {
  const byId = new Map();
  for (const expectation of eventPolicyExpectations) {
    if (!Number.isInteger(expectation.id) || expectation.id <= 0) {
      fail(`Actions event policy id ${JSON.stringify(expectation.id)} must be a positive integer`);
      continue;
    }
    if (byId.has(expectation.id)) {
      fail(`Actions event policy id ${expectation.id} is declared more than once`);
      continue;
    }
    if (!['active', 'absent'].includes(expectation.state)) {
      fail(`Actions event policy ${expectation.id} has unsupported state ${JSON.stringify(expectation.state)}`);
    }
    byId.set(expectation.id, expectation);
  }

  const publicationPolicy = byId.get(5156);
  if (!publicationPolicy ||
      publicationPolicy.state !== 'active' ||
      publicationPolicy.workflow !== '.github/workflows/article-publication-lifecycle.yml' ||
      !sameSet(publicationPolicy.allowed_events || [], ['pull_request_target', 'push'])) {
    fail('Actions event policy 5156 must remain active for article-publication-lifecycle.yml with pull_request_target + push only');
  }

  const activePolicyWorkflows = eventPolicyExpectations
    .filter((entry) => entry.state === 'active')
    .map((entry) => entry.workflow)
    .filter(Boolean)
    .sort();
  if (!sameSet(activePolicyWorkflows, allowed)) {
    fail(`active Actions event-policy workflow ownership drifted: actual=${JSON.stringify(activePolicyWorkflows)} expected=${JSON.stringify(allowed)}`);
  }
}

const lifecycle = await readFile(path.join(root, '.github/workflows/article-publication-lifecycle.yml'), 'utf8');
for (const invariant of [
  "github.event.pull_request.head.repo.full_name == github.repository",
  'ref: ${{ env.BASE_SHA }}',
  'path: tooling',
  'path: candidate',
  'working-directory: tooling',
  'npm ci --ignore-scripts',
  'Reverify exact PR head before Ghost access'
]) {
  if (!lifecycle.includes(invariant)) fail(`publication trust-boundary invariant missing: ${invariant}`);
}
if (lifecycle.includes('working-directory: candidate\n        run: npm ci')) {
  fail('candidate-controlled dependencies must not execute with Ghost authority');
}
for (const trigger of ['pull_request_target:', 'push:']) {
  if (!lifecycle.includes(trigger)) {
    fail(`article publication lifecycle lost event required by Actions policy 5156: ${trigger}`);
  }
}

const drift = policy.live_drift;
for (const control of [
  'actions.event_policy.5156.article_publication_lifecycle_exact_scope'
]) {
  if (!(drift?.manual_readback || []).includes(control)) {
    fail(`live_drift.manual_readback is missing ${control}`);
  }
}

if (drift?.workflow !== '.github/workflows/repository-drift.yml') {
  fail('recurring live-drift workflow ownership is missing');
} else {
  const driftWorkflow = await readFile(path.join(root, drift.workflow), 'utf8');
  for (const fragment of [
    'schedule:',
    'workflow_dispatch:',
    'permissions:\n  contents: read',
    'persist-credentials: false',
    'node scripts/check-repository-hardening.mjs --live'
  ]) {
    if (!driftWorkflow.includes(fragment)) fail(`repository drift workflow missing contract fragment: ${fragment}`);
  }
}

function ghApi(endpoint) {
  try {
    return JSON.parse(execFileSync('gh', ['api', endpoint], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }));
  } catch (error) {
    const detail = error?.stderr?.toString?.().trim() || error?.message || String(error);
    fail(`live readback failed for ${endpoint}: ${detail}`);
    return null;
  }
}

function sameSet(left, right) {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
}

if (process.argv.includes('--live')) {
  const fullName = policy.repository?.full_name;
  const repository = ghApi(`repos/${fullName}`);
  if (repository) {
    for (const [key, expected] of [
      ['visibility', policy.repository.visibility],
      ['default_branch', policy.repository.default_branch],
      ['archived', false]
    ]) {
      if (!(key in repository)) fail(`live repository readback omitted ${key}; evidence is insufficient`);
      else if (repository[key] !== expected) fail(`live repository ${key}=${JSON.stringify(repository[key])}; expected ${JSON.stringify(expected)}`);
    }
  }

  const summaries = ghApi(`repos/${fullName}/rulesets?includes_parents=false`);
  let ruleset = null;
  if (Array.isArray(summaries)) {
    const matches = summaries.filter((entry) => entry.name === 'Protect main' && entry.target === 'branch');
    if (matches.length !== 1) fail(`expected exactly one repository branch ruleset named Protect main; found ${matches.length}`);
    else ruleset = ghApi(`repos/${fullName}/rulesets/${matches[0].id}?includes_parents=false`);
  }

  if (ruleset) {
    if (ruleset.name !== 'Protect main' || ruleset.target !== 'branch' ||
        ruleset.source_type !== 'Repository' || ruleset.source !== fullName) fail('Protect main source or target drifted or missing');
    if (ruleset.enforcement !== 'active') fail(`Protect main enforcement=${ruleset.enforcement}; expected active`);
    const refs = ruleset.conditions?.ref_name;
    if (!refs || !Array.isArray(refs.include) || refs.include.length !== 1 || !sameSet(refs.include, ['~DEFAULT_BRANCH']) || !Array.isArray(refs.exclude) || refs.exclude.length !== 0) {
      fail('Protect main must target only the default branch');
    }

    const observedRules = Array.isArray(ruleset.rules) ? ruleset.rules : [];
    if (observedRules.some(rule => !rule || typeof rule.type !== 'string')) fail('Protect main malformed rules');
    const byType = new Map(observedRules.filter(rule => rule && typeof rule.type === 'string').map(rule => [rule.type, rule.parameters || {}]));
    if (byType.size !== observedRules.length) fail('Protect main duplicate or malformed rules');
    const requiredTypes = ['deletion', 'non_fast_forward', 'required_linear_history', 'pull_request', 'required_status_checks'];
    for (const type of requiredTypes) if (!byType.has(type)) fail(`Protect main is missing ${type}`);

    for (const violation of mergeRuleViolations(
      policy.main, byType.get('pull_request'), byType.get('required_status_checks')
    )) fail('Protect main ' + violation);

    if ('bypass_actors' in ruleset) {
      if (!Array.isArray(ruleset.bypass_actors) || ruleset.bypass_actors.length !== 0) {
        fail('Protect main has a live bypass actor');
      }
    } else {
      console.log('MANUAL_READBACK_REQUIRED: main.routine_bypass_actors (GitHub hides this field without ruleset write access)');
    }
  }

  const sbom = ghApi(`repos/${fullName}/dependency-graph/sbom`);
  if (sbom && !sbom.sbom) fail('Dependency Graph SBOM response is missing sbom');

  const pvr = ghApi(`repos/${fullName}/private-vulnerability-reporting`);
  if (pvr && pvr.enabled !== true) fail('private vulnerability reporting is not enabled');

  for (const control of drift?.manual_readback || []) {
    console.log(`MANUAL_READBACK_REQUIRED: ${control}`);
  }
}

if (process.exitCode) process.exit(process.exitCode);
console.log(process.argv.includes('--live')
  ? 'Hardening reassessment repository + readable live policy: PASS (manual assertions remain explicit)'
  : 'Hardening reassessment repository policy: PASS');
