#!/usr/bin/env node
import { readFile, readdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

// The hosted Ubuntu runner includes Ruby/Psych. Parse the actual event, job,
// and step mappings without YAML 1.1 coercion of literal keys such as `on`.
// Resolve aliases at inspected paths; malformed structures fail closed.
function structuredWorkflowViolations(sources) {
  const parser = fileURLToPath(new URL("./workflow-security-parser.rb", import.meta.url));
  const result = spawnSync('/usr/bin/ruby', ['-ryaml', '-rjson', '-rdigest', parser], {
    // The supported system Ruby is preinstalled on the hosted Ubuntu image
    // and macOS. Do not resolve a checkout-controlled PATH/Gem loader or
    // pass inherited workflow credentials into this data-only parser.
    env: {PATH: '/usr/bin:/bin', LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8'},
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
    const violations = structuredWorkflowViolations({[name]: source});
    if ((violations.length === 0) !== pass) {
      throw new Error('CodeQL execution boundary self-test failed: ' + name + ': ' + violations.join('; '));
    }
  }
}

async function publicationBoundarySelfTest() {
  const autoName = 'article-publication-lifecycle.yml';
  const manualName = 'article-ghost.yml';
  const pageName = 'page-ghost.yml';
  const [auto, manual, page] = await Promise.all([autoName, manualName, pageName].map((name) =>
    readFile(path.join(root, '.github/workflows', name), 'utf8')));
  const recheckLabel = '      - name: Reverify current main immediately before operation\n';
  const operationLabel = '      - name: Execute guarded Article operation';
  const recheckStart = manual.indexOf(recheckLabel);
  const recheckEnd = manual.indexOf(operationLabel, recheckStart + recheckLabel.length);
  if (recheckStart === -1 || recheckEnd === -1) {
    throw new Error('Missing manual recheck fixture');
  }
  const recheckStep = manual.slice(recheckStart, recheckEnd);
  const changeRecheck = (change) => {
    const changed = change(recheckStep);
    if (changed === recheckStep) throw new Error('Manual recheck fixture did not change');
    return manual.slice(0, recheckStart) + changed + manual.slice(recheckEnd);
  };
  // Exercise each Article current-main gate as an isolated valid YAML
  // step. Require the fixture mutation to take effect and the exact authority
  // violation, not a coincidental unrelated parser error.
  const changeGuard = (source, label, followingLabel, change) => {
    const marker = '      - name: ' + label + '\n';
    const nextMarker = '      - name: ' + followingLabel;
    const start = source.indexOf(marker), end = source.indexOf(nextMarker, start + marker.length);
    if (start === -1 || end === -1 || source.indexOf(marker, start + marker.length) !== -1) {
      throw new Error('Missing or repeated authority fixture: ' + label);
    }
    const original = source.slice(start, end), changed = change(original, marker);
    if (changed === original) throw new Error('Authority fixture did not change: ' + label);
    return source.slice(0, start) + changed + source.slice(end);
  };
  const autoLateLabel = 'Reverify exact current main before Ghost operations';
  const manualEarlyLabel = 'Verify dispatch source is still current main';
  const autoViolation = autoName + ': exact-main publication recheck must precede the first Ghost operation';
  const earlyViolation = manualName + ': manual Article checkout must follow its exact-main preflight';
  const autoGuard = change => changeGuard(auto, autoLateLabel, 'Preflight every selected production transition', change);
  const earlyGuard = change => changeGuard(manual, manualEarlyLabel, 'Check out exact authorized source', change);
  const exactGuardFixtures = [
    [autoName, autoGuard(() => ''), false, 'automatic exact-main guard absent', autoViolation],
    [autoName, autoGuard(step => step.replace('test "$CURRENT_MAIN_SHA" = "$SOURCE_SHA"', 'true')), false, 'automatic exact-main guard bypassed', autoViolation],
    [autoName, autoGuard(step => step.replace("if: steps.discover.outputs.has_articles == 'true'", 'if: false')), false, 'automatic exact-main guard skipped', autoViolation],
    [autoName, autoGuard((step, marker) => step.replace(marker, marker + '        continue-on-error: true\n')), false, 'automatic exact-main guard must fail closed', autoViolation],
    [autoName, autoGuard(step => step + '      - name: Inert intervening fixture\n        run: echo inert\n\n'), false, 'automatic exact-main guard must immediately precede preflight', autoViolation],
    [autoName, autoGuard(step => step.replace('GITHUB_TOKEN: ', 'OTHER_FIXTURE_TOKEN: ')), false, 'automatic exact-main read authority drift', autoViolation],
    [autoName, autoGuard(step => step + step), false, 'automatic exact-main guard repeated', autoViolation],
    [manualName, earlyGuard(() => ''), false, 'manual exact-main preflight absent', earlyViolation],
    [manualName, earlyGuard(step => step.replace('test "$CURRENT_MAIN_SHA" = "$OX0_ARTICLE_SOURCE_SHA"', 'true')), false, 'manual exact-main preflight bypassed', earlyViolation],
    [manualName, earlyGuard((step, marker) => step.replace(marker, marker + '        if: false\n')), false, 'manual exact-main preflight skipped', earlyViolation],
    [manualName, earlyGuard((step, marker) => step.replace(marker, marker + '        continue-on-error: true\n')), false, 'manual exact-main preflight must fail closed', earlyViolation],
    [manualName, earlyGuard(step => step + '      - name: Inert intervening fixture\n        run: echo inert\n\n'), false, 'manual exact-main preflight must immediately precede checkout', earlyViolation],
    [manualName, earlyGuard(step => step.replace('GITHUB_TOKEN: ', 'OTHER_FIXTURE_TOKEN: ')), false, 'manual exact-main preflight authority drift', earlyViolation]
  ];
  // Mutate just the reviewed inspection job, reject no-op fixture edits and
  // keep the generated YAML structurally valid so the negative controls
  // exercise the credential/AST boundary rather than duplicate-key parsing.
  const inspectionStart = manual.indexOf('\n  inspect-prior:\n');
  if (inspectionStart === -1) throw new Error('Missing inspection fixture');
  const changeInspection = (change) => {
    const inspected = manual.slice(inspectionStart);
    const changed = change(inspected);
    if (changed === inspected) throw new Error('Inspection fixture did not change');
    return manual.slice(0, inspectionStart) + changed;
  };
  const inspectionSecret = changeInspection((section) => section.replace(/^    env:[ \t]*$/m,
    (line) => line + '\n      FIXTURE: ' + '$' + '{{ toJSON(secrets) }}'));
  const inspectionContainer = changeInspection((section) => section.replace('  inspect-prior:\n',
    '  inspect-prior:\n    container:\n      image: fixture.invalid/review-only:inert\n      env:\n        NODE_OPTIONS: inert-fixture-value\n'));
  const inspectionTimeout = changeInspection((section) => section.replace(/^    timeout-minutes:[ \t]*10[ \t]*$/m,
    '    timeout-minutes: 11'));
  const inspectionFormatting = changeInspection((section) => section.replace(/^    timeout-minutes:[ \t]*10[ \t]*$/m,
    '    # Inert formatting fixture\n    timeout-minutes:    10'));
  // Anchor an already-reviewed credential mapping. The anchor alone is
  // accepted, while an unauthorized step reusing its alias must fail. This
  // proves resolution of authority at the alias use, not just discovery of
  // the secret at a declaration already outside a reviewed operation.
  const preflightEnv = /(      - name: Preflight every selected production transition\n        if:[^\n]+\n        env:)[ \t]*\n/;
  const anchoredAuto = auto.replace(preflightEnv, '$1 &reviewed_ghost_env\n');
  const aliasAuto = anchoredAuto.replace('      - name: Publish exact merged Articles\n',
    '      - name: Inert unauthorized alias fixture\n        env: *reviewed_ghost_env\n        run: echo inert\n\n      - name: Publish exact merged Articles\n');
  if (anchoredAuto === auto || aliasAuto === anchoredAuto) throw new Error('Credential alias fixture did not change');
  const addJobEnvironment = (source, job, key, value) => {
    const start = source.indexOf('\n  ' + job + ':\n');
    if (start === -1) throw new Error('Missing publication job fixture: ' + job);
    const tail = source.slice(start);
    const replacement = tail.replace(/^    env:[ \t]*$/m, (line) => line + '\n      ' + key + ': ' + value);
    if (replacement === tail) throw new Error('Publication job env fixture did not change');
    return source.slice(0, start) + replacement;
  };
  const jobEnvironmentFixtures = [
    [autoName, auto, 'main-publish'], [manualName, manual, 'article'], [pageName, page, 'page']
  ].flatMap(([name, source, job]) => ['BASH_ENV', 'NODE_OPTIONS'].map(key =>
    [name, addJobEnvironment(source, job, key, 'inert-fixture-value'), false,
      job + ' inherited ' + key, name + ': publication job must retain its exact reviewed environment']));
  const addJobContainer = (source, job, container) => {
    const header = '  ' + job + ':\n';
    if (!source.includes(header)) throw new Error('Missing publication container fixture: ' + job);
    return source.replace(header, header + container);
  };
  const containerFixtures = [
    [autoName, auto, 'main-publish'], [manualName, manual, 'article'], [pageName, page, 'page']
  ].flatMap(([name, source, job]) => [
    ['image', '    container: fixture.invalid/review-only:inert\n'],
    ...['NODE_OPTIONS', 'BASH_ENV'].map(key => [key,
      '    container:\n      image: fixture.invalid/review-only:inert\n      env:\n        ' + key + ': inert-fixture-value\n'])
  ].map(([label, container]) => [
    name, addJobContainer(source, job, container), false, job + ' unreviewed container ' + label,
    name + ': publication job must not declare an unreviewed container'
  ]));
  const cases = [
    ...exactGuardFixtures,
    ...jobEnvironmentFixtures,
    ...containerFixtures,
    [autoName, auto.replace('      SOURCE_SHA: ' + '$' + '{{ github.sha }}\n', '      SOURCE_SHA: inert-fixture\n'), false,
      'automatic approved source binding changed', autoName + ': publication job must retain its exact reviewed environment'],
    [manualName, manual.replace('      OX0_ARTICLE_PREVIOUS_SHA: ' + '$' + '{{ inputs.previous_source_sha }}\n', ''), false,
      'manual previous source binding missing', manualName + ': publication job must retain its exact reviewed environment'],
    [pageName, page.replace('      OX0_PAGE_OPERATION: ' + '$' + '{{ inputs.operation }}\n', '      OX0_PAGE_OPERATION: inert-fixture\n'), false,
      'page approved operation binding changed', pageName + ': publication job must retain its exact reviewed environment'],
    [autoName, auto, true, 'automatic workflow'],
    [manualName, manual, true, 'manual workflow'],
    [pageName, page, true, 'existing independent Page workflow'],
    [pageName, page.replace('          fetch-depth: 0\n', ''), false, 'Page checkout history regression', pageName + ': Page checkout must retain full history without persisted credentials'],
    [pageName, page.replace('          fetch-depth: 0', '          fetch-depth: 1'), false, 'Page shallow checkout regression', pageName + ': Page checkout must retain full history without persisted credentials'],
    [pageName, page.replace('on:\n', 'on:\n  schedule: []\n'), false, 'Page foreign event'],
    [pageName, page.replace("github.ref == 'refs/heads/main'", "github.ref == 'refs/heads/other'"), false, 'Page guarded main branch drift'],
    [pageName, page.replace('name: Reverify current main immediately before operation', 'name: omitted exact-main recheck'), false, 'Page recheck removed'],
    [pageName, page.replace('node scripts/workflow-dispatch-page.mjs "$MANIFEST_PATH"', 'node scripts/workflow-dispatch-article.mjs "$MANIFEST_PATH"'), false, 'Page credential command drift'],
    [pageName, page.replace('OX0_PAGE_GHOST_ID: ', 'UNEXPECTED_ID: '), false, 'Page exact credential env drift'],
    [autoName, auto.replace('on:\n', 'on:\n  schedule: []\n'), false, 'unapproved event'],
    [autoName, auto.replace("      - 'host/**'\n", ''), false, 'missing publication path'],
    [autoName, auto.replace('pr.get("merge_commit_sha") == sha', 'pr.get("merged_at")'), false, 'proof omits exact merge identity'],
    [autoName, auto.replace('scripts/discover-article-publication.py', 'scripts/unrelated.py'), false, 'discovery helper substitution', autoName + ': exact unconditional Article discovery must precede Ghost authority'],
    [autoName, auto.replace('name: Discover Articles affected by this main push\n', 'name: Discover Articles affected by this main push\n        continue-on-error: true\n'), false, 'discovery must fail closed', autoName + ': exact unconditional Article discovery must precede Ghost authority'],
    [autoName, auto.replace('name: Discover Articles affected by this main push\n', 'name: Discover Articles affected by this main push\n        if: false\n'), false, 'discovery must not be skipped', autoName + ': exact unconditional Article discovery must precede Ghost authority'],
    [autoName, auto.replace('name: Prove source is a reviewed PR merge to main\n', 'name: Prove source is a reviewed PR merge to main\n        continue-on-error: true\n'), false, 'proof must fail closed'],
    [manualName, manual.replace("github.ref == 'refs/heads/main'", "github.ref == 'refs/heads/other'"), false, 'wrong manual job branch'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert AST fixture\n        run: GHOST_ADMIN_API_KEY\n      - name: Check out exact merged main source"), false, 'unexpected Ghost reference in scalar'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert AST fixture\n        with:\n          fixture: GHOST_ADMIN_API_KEY\n      - name: Check out exact merged main source"), false, 'unexpected nested Ghost reference'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        env:\n          FIXTURE: " + '$' + "{{ toJSON(secrets) }}\n      - name: Check out exact merged main source"), false, 'unreviewed whole secret context'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        env:\n          FIXTURE: " + '$' + "{{ secrets[inputs.fixture] }}\n      - name: Check out exact merged main source"), false, 'unreviewed dynamic secret binding'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        if: secrets.fixture != ''\n        run: echo inert\n      - name: Check out exact merged main source"), false, 'unreviewed implicit secret context'],
    [autoName, auto.replace("      - name: Trigger profile Publications refresh", "      - name: Trigger profile Publications refresh\n        continue-on-error: true"), false, 'profile operation additional execution field'],
    [manualName, 'env:\n  BASH_ENV: inert-fixture-path\n' + manual, false, 'inspection inherited shell startup environment'],
    [manualName, 'env:\n  NODE_OPTIONS: inert-fixture-option\n' + manual, false, 'inspection inherited Node preload environment'],
    [autoName, 'env:\n  NODE_OPTIONS: inert-fixture-option\n' + auto, false, 'automatic publication inherited environment'],
    [pageName, 'env:\n  BASH_ENV: inert-fixture-path\n' + page, false, 'Page publication inherited environment'],
    [manualName, manual.replace("inputs.operation == 'inspect-prior'", "inputs.operation == 'publish'"), false, 'inspection operation guard drift'],
    [manualName, manual.replace('name: Verify inspection dispatch is still current main', 'name: omitted early verification'), false, 'inspection early guard changes'],
    [manualName, manual.replace('name: Reverify exact current main before read-only inspection', 'name: omitted late verification'), false, 'inspection late guard changes'],
    [manualName, manual.replace('run: node scripts/inspect-approved-prior.mjs\n', 'run: node scripts/workflow-dispatch-article.mjs\n'), false, 'inspection credential operation substitution'],
    [manualName, manual.replace('  inspect-prior:\n', '  inspect-prior: &inspection\n'), false, 'inspection anchor forbidden'],
    [manualName, inspectionSecret, false, 'inspection job-level secret authority', manualName + ': read-only prior inspection must retain its exact reviewed job structure'],
    [manualName, inspectionContainer, false, 'inspection unreviewed container', manualName + ': read-only prior inspection must retain its exact reviewed job structure'],
    [manualName, inspectionTimeout, false, 'inspection exact reviewed timeout drift', manualName + ': read-only prior inspection must retain its exact reviewed job structure'],
    [manualName, inspectionFormatting, true, 'inspection harmless formatting'],
    [manualName, manual.replace('PROFILE_REPO_DISPATCH_TOKEN: ', 'UNREVIEWED_PROFILE_TOKEN: '), false, 'profile credential binding drift'],
    [manualName, manual.replace("if: inputs.operation == 'publish'", "if: always()"), false, 'profile operation guard drift'],
    [manualName, manual.replace("echo '::notice::Profile Publications refresh dispatch accepted.'", "echo 'inert changed command'"), false, 'profile exact command drift'],
    ['other.yml', 'jobs:\n  fixture:\n    steps:\n      - env:\n          FIXTURE: ' + '$' + '{{ secrets.fixture }}\n        run: echo inert\n', false, 'secret context outside reviewed workflows'],
    [autoName, anchoredAuto, true, 'reviewed credential anchor alone'],
    [autoName, aliasAuto, false, 'secret context through alias', autoName + ': Credential authority outside a reviewed operation'],
    [autoName, auto.replace('GHOST_ADMIN_API_KEY: ', 'OTHER_FIXTURE_KEY: '), false, 'credential shape drift'],
    [autoName, changeGuard(auto, 'Prove source is a reviewed PR merge to main', 'Discover Articles affected by this main push',
      step => step.replace('          set -eu\n', '          set -u\n')), false, 'reviewed proof executable body drift',
      autoName + ': exact reviewed-merge proof must run unconditionally before any Ghost authority'],
    [autoName, auto.replace('node scripts/main-push-article.mjs "$manifest" plan-publish', 'node scripts/main-push-article.mjs "$manifest" unrelated'), false, 'reviewed execution step drift'],
    [manualName, manual.replace('node scripts/validate-editorial-release.mjs', 'echo unreviewed'), false, 'editorial batch validation drift'],
    [manualName, manual.replace('node scripts/validate-guide-recovery.mjs', 'echo unreviewed'), false, 'Guide recovery validation drift'],
    [manualName, manual.replace('posts/local-llm-coding-agent-basic-operation/article.json', 'posts/other/article.json'), false, 'Guide recovery notification scope drift'],
    [manualName, manual.replace('name: Validate repository and selected Article', 'name: omitted exact validation'), false, 'editorial and regular article validation missing'],
    [manualName, manual.replace('name: Reverify current main immediately before operation', 'name: unrelated verification'), false, 'manual authority ordering drift'],
    [manualName, changeRecheck((step) => step.replace('          set -eu\n', '          set -e\n')), false, 'manual recheck executable body drift'],
    [manualName, changeRecheck(() => recheckLabel + '        uses: fixture/action@' + 'a'.repeat(40) + '\n\n'), false, 'manual recheck must be an executable run step'],
    [manualName, changeRecheck((step) => step.replace('GITHUB_TOKEN: ', 'OTHER_FIXTURE_KEY: ')), false, 'manual recheck credential binding drift'],
    [manualName, changeRecheck((step) => step.replace(recheckLabel, recheckLabel + '        if: false\n')), false, 'manual recheck must run unconditionally'],
    [manualName, changeRecheck((step) => step.replace(recheckLabel, recheckLabel + '        continue-on-error: true\n')), false, 'manual recheck must fail closed'],
    [manualName, changeRecheck((step) => step + step), false, 'manual recheck must be unique'],
    ['other.yml', 'jobs:\n  fixture:\n    steps:\n      - run: GHOST_ADMIN_API_KEY\n', false, 'Ghost authority outside reviewed workflows'],
  ];
  for (const [file, source, pass, label, requiredViolation] of cases) {
    const violations = structuredWorkflowViolations({[file]: source});
    if ((violations.length === 0) !== pass || (requiredViolation && !violations.includes(requiredViolation))) {
      throw new Error('Publication boundary self-test failed: ' + label + ': ' + violations.join('; '));
    }
  }
  // Exercise benign YAML defaults as data only; inherited execution settings
  // are outside the reviewed publication contract at either scope.
  for (const [name, source, job] of [
    [autoName, auto, 'main-publish'], [manualName, manual, 'article']
  ]) {
    const jobHeader = '  ' + job + ':\n';
    const fixtures = [
      ['workflow', 'defaults:\n  run:\n    shell: bash\n' + source],
      ['job', source.replace(jobHeader, jobHeader + '    defaults:\n      run:\n        shell: bash\n')]
    ];
    for (const [scope, fixture] of fixtures) {
      if (fixture === source) throw new Error('Inherited defaults fixture did not change');
      const expected = name + ': publication ' + scope + ' must not declare inherited defaults';
      const violations = structuredWorkflowViolations({[name]: fixture});
      if (!violations.includes(expected)) {
        throw new Error('Publication inherited defaults self-test failed: ' + scope + ': ' + violations.join('; '));
      }
    }
  }
  // The separate tag-only migration is an exact AST authority, not a
  // blanket exception for arbitrary credential-bearing manual steps.
  const migrationName = 'article-binding-migration.yml';
  const migration = await readFile(path.join(root, '.github/workflows', migrationName), 'utf8');
  const migrationCases = [
    ['exact reviewed operation', migration, true],
    ['push event', migration.replace('  workflow_dispatch:', '  push:'), false],
    ['alternate input', migration.replace('      confirmation:', '      other_confirmation:'), false],
    ['unguarded credential execution', migration.replace('run: node scripts/migrate-approved-bindings.mjs\n', 'run: echo skipped\n'), false],
    ['remove current authority step', migration.replace('      - name: Reverify exact current main immediately before migration', '      - name: No current authority'), false],
    ['continue after failed recheck', migration.replace('      - name: Reverify exact current main immediately before migration\n', '      - name: Reverify exact current main immediately before migration\n        continue-on-error: true\n'), false],
    ['repeated attempt', migration.replace("github.run_attempt == '1'", "github.run_attempt != '0'"), false],
    ['workflow-level credentials', 'env:\n  EXTRA: $' + '{{ secrets.GHOST_ADMIN_API_KEY }}\n' + migration, false],
    ['unreviewed step after guard', migration.replace('      - name: Execute one-time tag-only migration (sanitized)', '      - run: echo intervene\n      - name: Execute one-time tag-only migration (sanitized)'), false],
    ['changed approved source pin', migration.replace('ref: $' + '{{ inputs.source_sha }}', 'ref: main'), false],
  ];
  for (const [label, fixture, shouldPass] of migrationCases) {
    if (!shouldPass && fixture === migration) throw new Error('Migration negative fixture did not change: ' + label);
    const violations = structuredWorkflowViolations({[migrationName]: fixture});
    if ((violations.length === 0) !== shouldPass) throw new Error('Migration authority self-test failed: ' + label);
  }
  const diagnosticName = 'article-projection-diagnostics.yml';
  const diagnostic = await readFile(path.join(root, '.github/workflows', diagnosticName), 'utf8');
  for (const [label, fixture, shouldPass] of [
    ['exact GET-only operation', diagnostic, true],
    ['untrusted event', diagnostic.replace('  workflow_dispatch:', '  pull_request_target:'), false],
    ['write authority', diagnostic.replace('contents: read', 'contents: write'), false],
    ['repeated attempt', diagnostic.replace("github.run_attempt == '1'", "github.run_attempt != '0'"), false],
    ['different input', diagnostic.replace('      source_tree:', '      unexpected_tree:'), false],
    ['mutation command', diagnostic.replace('run: node scripts/inspect-approved-posts.mjs\n', 'run: node scripts/migrate-approved-bindings.mjs\n'), false],
    ['credential scope expansion', 'env:\n  EXTRA: $' + '{{ secrets.GHOST_ADMIN_API_KEY }}\n' + diagnostic, false],
    ['continue after failure', diagnostic.replace('      - name: Verify exact current source and diagnostic scope without Ghost credentials\n', '      - name: Verify exact current source and diagnostic scope without Ghost credentials\n        continue-on-error: true\n'), false],
    ['checkout mutable ref', diagnostic.replace('ref: $' + '{{ inputs.source_sha }}', 'ref: main'), false],
    ['no read scope', diagnostic.replace('inspect-uncertain-first-and-extra4:', 'other-read:'), false]
  ]) {
    if (!shouldPass && fixture === diagnostic) throw new Error('Diagnostic negative fixture did not change: ' + label);
    const violations = structuredWorkflowViolations({[diagnosticName]: fixture});
    if ((violations.length === 0) !== shouldPass) throw new Error('Diagnostic authority self-test failed: ' + label);
  }
  const recoveryName = 'article-binding-recovery.yml';
  const recovery = await readFile(path.join(root, '.github/workflows', recoveryName), 'utf8');
  const recoveryCases = [
    ['exact reviewed recovery', recovery, true],
    ['push event', recovery.replace('  workflow_dispatch:', '  push:'), false],
    ['additional input', recovery.replace('      confirmation:', '      unsafe_input:'), false],
    ['original incident workflow substitution', recovery.replace('run: node scripts/recover-approved-bindings.mjs\n', 'run: node scripts/migrate-approved-bindings.mjs\n'), false],
    ['remove diagnostic guard', recovery.replace('case "$DIAGNOSTIC_RECEIPT"', 'case example'), false],
    ['remove current authority', recovery.replace('      - name: Reverify exact current main immediately before recovery', '      - name: No current authority'), false],
    ['second new run', recovery.replace("github.run_number == '1'", "github.run_number != '0'"), false],
    ['remove pre-checkout run-number guard', recovery.replace('          test "$GITHUB_RUN_NUMBER" = 1\n', ''), false],
    ['retry attempt', recovery.replace("github.run_attempt == '1'", "github.run_attempt != '0'"), false],
    ['workflow-level credentials', 'env:\n  EXTRA: $' + '{{ secrets.GHOST_ADMIN_API_KEY }}\n' + recovery, false],
    ['changed source', recovery.replace('ref: $' + '{{ inputs.source_sha }}', 'ref: main'), false],
    ['unreviewed step after guard', recovery.replace('      - name: Execute one-time remaining11 tag-only recovery (sanitized)', '      - run: echo intervene\n      - name: Execute one-time remaining11 tag-only recovery (sanitized)'), false]
  ];
  for (const [label, fixture, shouldPass] of recoveryCases) {
    if (!shouldPass && fixture === recovery) throw new Error('Recovery negative fixture did not change: ' + label);
    const violations = structuredWorkflowViolations({[recoveryName]: fixture});
    if ((violations.length === 0) !== shouldPass) throw new Error('Recovery authority self-test failed: ' + label);
  }
  console.log('Publication boundary controls: PASS');
}

async function systemRubyBoundarySelfTest() {
  const fixture = await mkdtemp(path.join(tmpdir(), 'ox0-ruby-boundary-'));
  const originalPath = process.env.PATH;
  const originalRubyOpt = process.env.RUBYOPT;
  const restore = (name, value) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  const harmlessWorkflow = {'other.yml': 'jobs:\n  fixture:\n    steps:\n      - run: echo inert\n'};
  try {
    await writeFile(path.join(fixture, 'ruby'), '#!/bin/sh\nexit 91\n', {mode: 0o700});
    const loader = path.join(fixture, 'fixture.rb');
    await writeFile(loader, 'exit 92\n', {mode: 0o600});
    process.env.PATH = fixture + ':' + (originalPath ?? '');
    if (structuredWorkflowViolations(harmlessWorkflow).length) throw new Error('Fixed system Ruby PATH control failed');
    restore('PATH', originalPath);
    process.env.RUBYOPT = '-r' + loader;
    if (structuredWorkflowViolations(harmlessWorkflow).length) throw new Error('Fixed system Ruby loader control failed');
  } finally {
    restore('PATH', originalPath);
    restore('RUBYOPT', originalRubyOpt);
    await rm(fixture, {recursive: true, force: true});
  }
  console.log('System Ruby PATH and loader controls: PASS');
}

if (process.argv.includes('--self-test')) {
  permissionSelfTest();
  armRunnerOwnershipSelfTest();
  codeqlBoundarySelfTest();
  await publicationBoundarySelfTest();
  await systemRubyBoundarySelfTest();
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
for (const violation of structuredWorkflowViolations(Object.fromEntries(workflowSources))) fail(violation);

if (!workflowSources.has('article-binding-migration.yml')) fail('approved one-time binding migration workflow is missing');
if (!workflowSources.has('article-projection-diagnostics.yml')) fail('approved read-only projection diagnostics workflow is missing');
if (!workflowSources.has('article-binding-recovery.yml')) fail('approved one-time binding recovery workflow is missing');
for (const publicationWorkflow of ['article-publication-lifecycle.yml', 'article-ghost.yml', 'page-ghost.yml', 'article-binding-migration.yml', 'article-projection-diagnostics.yml', 'article-binding-recovery.yml']) {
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
    if (expectation.state === 'active' && (typeof expectation.workflow !== 'string' || !expectation.workflow.trim())) {
      fail(`Active Actions event policy ${expectation.id} must name its workflow`);
      continue;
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
    .sort();
  if (!sameSet(activePolicyWorkflows, ['.github/workflows/article-publication-lifecycle.yml'])) {
    fail(`unexpected active Actions event-policy workflow ownership: ${JSON.stringify(activePolicyWorkflows)}`);
  }
}

const lifecycle = await readFile(path.join(root, '.github/workflows/article-publication-lifecycle.yml'), 'utf8');
for (const invariant of [
  'ref: ${{ env.SOURCE_SHA }}',
  'OX0_ARTICLE_PREVIOUS_SHA: ${{ github.event.before }}',
  'npm ci --ignore-scripts',
  'environment: ox0-blog',
  'node scripts/main-push-article.mjs "$manifest" publish'
]) {
  if (!lifecycle.includes(invariant)) fail(`publication trust-boundary invariant missing: ${invariant}`);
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
