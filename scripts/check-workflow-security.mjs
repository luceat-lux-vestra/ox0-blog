#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const fail = (message) => {
  console.error(`WORKFLOW_SECURITY_FAIL: ${message}`);
  process.exitCode = 1;
};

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

// The hosted Ubuntu runner includes Ruby/Psych. Parse actual job/step mappings,
// including YAML aliases; do not count shell text or comments as action uses.
// Syntax-node traversal preserves literal scalar keys without object conversion.
// Resolve anchors at the inspected paths; parse errors fail closed.
function codeqlBoundaryViolations(sources) {
  const parser = String.raw`
    sources = JSON.parse(STDIN.read)
    violations = []
    sources.each do |name, source|
      # Read syntax nodes, not YAML 1.1 Ruby objects. Actions treats scalar
      # mapping keys such as yes/on as distinct strings.
      stream = Psych.parse_stream(source)
      raise "#{name}: expected one YAML document" unless stream.children.size == 1
      root = stream.children.first.root
      anchors = {}
      root.each do |node|
        next if node.is_a?(Psych::Nodes::Alias)
        anchor = node.respond_to?(:anchor) && node.anchor
        next unless anchor
        raise "#{name}: duplicate YAML anchor #{anchor}" if anchors.key?(anchor)
        anchors[anchor] = node
      end
      resolve = lambda do |node|
        node.is_a?(Psych::Nodes::Alias) ? anchors.fetch(node.anchor) : node
      end
      scalar = lambda do |node|
        node = resolve.call(node)
        raise "#{name}: expected scalar" unless node.is_a?(Psych::Nodes::Scalar)
        node.value
      end
      mapping = lambda do |node|
        node = resolve.call(node)
        raise "#{name}: expected mapping" unless node.is_a?(Psych::Nodes::Mapping)
        result = {}
        node.children.each_slice(2) do |key_node, value|
          key = scalar.call(key_node)
          raise "#{name}: unsupported merge key" if key == "<<"
          raise "#{name}: duplicate key #{key}" if result.key?(key)
          result[key] = value
        end
        result
      end
      jobs = mapping.call(mapping.call(root).fetch("jobs"))
      allowed_job = {"codeql.yml" => "analyze", "validate.yml" => "codeql-runtime"}[name]
      jobs.each do |job_id, job_node|
        job = mapping.call(job_node)
        next unless job.key?("steps")
        steps = resolve.call(job.fetch("steps"))
        raise "#{name}: invalid steps" unless steps.is_a?(Psych::Nodes::Sequence)
        steps.children.each do |step_node|
          step = mapping.call(step_node)
          next unless step.key?("uses")
          ref = scalar.call(step.fetch("uses"))
          next unless ref.match?(%r{\Agithub/codeql-action/}i)
          unless job_id == allowed_job
            violations << "#{name} introduces CodeQL outside its reviewed job: #{job_id}"
          end
        end
      end
    end
    puts JSON.generate(violations)
  `;
  const result = spawnSync('ruby', ['-ryaml', '-rjson', '-e', parser], {
    input: JSON.stringify(sources),
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    return ['Workflow YAML parsing failed: ' + (result.error?.message || result.stderr)];
  }
  try {
    const violations = JSON.parse(result.stdout);
    if (!Array.isArray(violations) || !violations.every((value) => typeof value === 'string')) {
      throw new Error('invalid parser output');
    }
    return violations;
  } catch (error) {
    return ['Workflow YAML parser returned invalid output: ' + error.message];
  }
}

function codeqlBoundarySelfTest() {
  const ref = 'github/codeql-action/init@' + 'a'.repeat(40);
  const job = (id) => '  ' + id + ':\n    steps:\n      - uses: ' + ref + '\n';
  const runtime = 'jobs:\n' + job('codeql-runtime');
  const production = 'jobs:\n' + job('analyze');
  const commented = runtime.replace('    steps:', '# comment about ' + ref + '\n    steps:');
  const shell = '  harmless:\n    steps:\n      - run: echo "' + ref + '"\n';
  const alias = 'jobs:\n  codeql-runtime:\n    steps: &scan\n      - uses: ' + ref +
    '\n  other:\n    steps: *scan\n';
  const scalarAlias = 'jobs:\n  codeql-runtime:\n    steps:\n      - uses: &ref ' + ref +
    '\n  other:\n    steps:\n      - uses: *ref\n';
  const cases = [
    ['validate.yml', runtime, true],
    ['codeql.yml', production, true],
    ['validate.yml', runtime + job('other'), false],
    ['codeql.yml', production + job('other'), false],
    ['validate.yml', 'jobs:\n' + job('other'), false],
    ['other.yml', production, false],
    ['other.yml', 'jobs:\n' + shell, true],
    ['validate.yml', commented + shell, true],
    ['validate.yml', alias, false],
    ['validate.yml', scalarAlias, false],
    ['validate.yml', 'jobs:\n' + job('yes') + '  on:\n    steps:\n      - run: echo ok\n', false],
    ['validate.yml', runtime + '  yes:\n    env:\n      RELEASE_DATE: 2026-12-13\n    steps:\n      - run: echo ok\n  on:\n    steps:\n      - run: echo ok\n', true],
    ['validate.yml', 'jobs:\n' + job('codeql-runtime') + job('codeql-runtime'), false],
    ['validate.yml', 'jobs: [', false],
  ];
  for (const [name, source, pass] of cases) {
    const violations = codeqlBoundaryViolations({[name]: source});
    if ((violations.length === 0) !== pass) {
      throw new Error('CodeQL execution boundary self-test failed: ' + name + ': ' + violations.join('; '));
    }
  }
}

if (process.argv.includes('--self-test')) {
  permissionSelfTest();
  armRunnerOwnershipSelfTest();
  codeqlBoundarySelfTest();
  process.exit(0);
}

const policy = JSON.parse(await readFile(path.join(root, '.github/repository-policy.json'), 'utf8'));

const workflowDir = path.join(root, '.github/workflows');
const entries = (await readdir(workflowDir)).filter((name) => /\.ya?ml$/.test(name)).sort();

const prTargetFiles = [];
const workflowSources = new Map();

for (const entry of entries) {
  const rel = `.github/workflows/${entry}`;
  const source = await readFile(path.join(workflowDir, entry), 'utf8');
  workflowSources.set(entry, source);

  for (const violation of topLevelPermissionViolations(source, rel)) fail(violation);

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


const dependencyRegistry = JSON.parse(await readFile(path.join(root, '.github/dependency-update-policy.json'), 'utf8'));
const runnerSources = new Map([...workflowSources].map(([name, source]) => ['.github/workflows/' + name, source]));
const actionlintConfig = await readFile(path.join(root, '.github/actionlint.yaml'), 'utf8');
for (const violation of armRunnerOwnershipViolations(dependencyRegistry, runnerSources, actionlintConfig)) fail(violation);

// New CodeQL execution authority must be designed explicitly rather than
// silently appearing in an unrelated workflow outside the reviewed contract.
for (const violation of codeqlBoundaryViolations(Object.fromEntries(workflowSources))) fail(violation);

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
      !sameSet(publicationPolicy.allowed_events || [], ['push'])) {
    fail('Actions event policy 5156 must remain active for article-publication-lifecycle.yml with protected-main push only');
  }

  const activePolicyWorkflows = eventPolicyExpectations
    .filter((entry) => entry.state === 'active')
    .map((entry) => entry.workflow)
    .filter(Boolean)
    .sort();
  if (!sameSet(activePolicyWorkflows, ['.github/workflows/article-publication-lifecycle.yml'])) {
    fail(`unexpected active Actions event-policy workflow ownership: ${JSON.stringify(activePolicyWorkflows)}`);
  }
}

const lifecycle = await readFile(path.join(root, '.github/workflows/article-publication-lifecycle.yml'), 'utf8');
for (const invariant of [
  "branches: [main]",
  'ref: ${{ env.SOURCE_SHA }}',
  'OX0_ARTICLE_PREVIOUS_SHA: ${{ github.event.before }}',
  'Prove source is a reviewed PR merge to main',
  'npm ci --ignore-scripts',
  'environment: ox0-blog',
  'node scripts/main-push-article.mjs "$manifest" publish'
]) {
  if (!lifecycle.includes(invariant)) fail(`publication trust-boundary invariant missing: ${invariant}`);
}
if (/^  (?:pull_request|pull_request_target|workflow_dispatch|schedule):/m.test(lifecycle) ||
    !/^  push:\r?\n    branches: \[main\]/m.test(lifecycle)) {
  fail('article publication lifecycle must retain only protected-main push authority');
}
const validation = workflowSources.get('validate.yml') || '';
if (!validation.includes('npm run preview:articles') || /GHOST_ADMIN_API_KEY|environment: ox0-blog/.test(validation)) {
  fail('PR source validation must preserve HTML preview without Ghost authority');
}

function sameSet(left, right) {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
}

if (process.exitCode) process.exit(process.exitCode);
console.log('Workflow security and publication boundary checks: PASS');
