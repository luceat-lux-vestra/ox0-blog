#!/usr/bin/env node
import { readFile, readdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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

// The hosted Ubuntu runner includes Ruby/Psych. Parse the actual event, job,
// and step mappings without YAML 1.1 coercion of literal keys such as `on`.
// Resolve aliases at inspected paths; malformed structures fail closed.
function structuredWorkflowViolations(sources) {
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
      # Treat any secret-context token or named credential reference as
      # authority, not just a literal Ghost secret name. This deliberately
      # rejects unreviewed references in data as well as expressions, including
      # implicit if expressions and aliases; only exact reviewed operation
      # bindings below are exempt.
      credential_name = ->(value) { value.match?(/\bsecrets\b|GHOST_ADMIN_|PROFILE_REPO_DISPATCH_TOKEN/i) }
      credential_reference = lambda do |node, active = []|
        node = resolve.call(node)
        raise "#{name}: recursive YAML alias" if active.include?(node.object_id)
        if node.is_a?(Psych::Nodes::Scalar)
          credential_name.call(node.value)
        else
          (node.children || []).any? { |child| credential_reference.call(child, active + [node.object_id]) }
        end
      end
      credential_mapping = lambda do |fields|
        fields.any? { |key, value| credential_name.call(key) || credential_reference.call(value) }
      end
      workflow = mapping.call(root)
      jobs = mapping.call(workflow.fetch("jobs"))
      if ["article-publication-lifecycle.yml", "article-ghost.yml", "page-ghost.yml"].include?(name)
        sequence = lambda do |node|
          node = resolve.call(node)
          raise "#{name}: expected sequence" unless node.is_a?(Psych::Nodes::Sequence)
          node.children
        end
        scalar_list = ->(node) { sequence.call(node).map { |child| scalar.call(child) } }
        auto = name == "article-publication-lifecycle.yml"
        page = name == "page-ghost.yml"
        event, job_id = auto ? ["push", "main-publish"] : ["workflow_dispatch", page ? "page" : "article"]
        events = mapping.call(workflow.fetch("on"))
        if events.keys != [event]
          violations << "#{name} must declare exactly the #{event} event"
        end
        if jobs.keys != [job_id]
          violations << "#{name} must declare only its #{job_id} publication job"
        end
        job = mapping.call(jobs.fetch(job_id))
        # Reviewed publication steps have no inherited execution overrides.
        # A future workflow or job default requires separate policy review.
        {"workflow" => workflow, "job" => job}.each do |scope, fields|
          if fields.key?("defaults")
            violations << "#{name}: publication #{scope} must not declare inherited defaults"
          end
        end
        actual_guard = scalar.call(job.fetch("if")).split.join(" ")
        expected_guard = if auto
          "github.event_name == 'push' && github.ref == 'refs/heads/main' && github.event.forced == false && github.event.deleted == false && github.event.before != '0000000000000000000000000000000000000000'"
        elsif page
          "github.ref == 'refs/heads/main'"
        else
          "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && (inputs.operation == 'plan-publish' || inputs.operation == 'publish')"
        end
        unless actual_guard == expected_guard
          violations << "#{name}: #{job_id} must retain its exact protected-main job guard"
        end

        if auto
          push = mapping.call(events.fetch("push"))
          unless push.keys.sort == %w[branches paths] &&
                 scalar_list.call(push.fetch("branches")) == ["main"] &&
                 scalar_list.call(push.fetch("paths")).sort == ["host/**", "posts/**"]
            violations << "#{name}: push must be restricted to main and the exact publication paths"
          end

        end

        steps = sequence.call(job.fetch("steps")).map { |step| mapping.call(step) }
        step_name = ->(step) { step.key?("name") ? scalar.call(step["name"]) : "" }
        expression = ->(text) { '$' + '{{ ' + text + ' }}' }
        credential_env = {
          "GITHUB_TOKEN" => expression.call("github.token"),
          "GHOST_ADMIN_URL" => expression.call("vars.GHOST_ADMIN_URL || secrets.GHOST_ADMIN_URL"),
          "GHOST_ADMIN_API_KEY" => expression.call("secrets.GHOST_ADMIN_API_KEY")
        }
        if page
          credential_env.merge!({
            "OX0_PAGE_GHOST_ID" => expression.call("inputs.ghost_page_id"),
            "OX0_PAGE_EXPECTED_UPDATED_AT" => expression.call("inputs.expected_updated_at"),
            "OX0_PAGE_GHOST_SLUG" => expression.call("inputs.ghost_slug"),
            "OX0_PAGE_ADOPT_LOCALE" => expression.call("inputs.adopt_locale")
          })
        end
        credential_steps = auto ? {
          "Preflight every selected production transition" => "plan-publish",
          "Publish exact merged Articles" => "publish"
        } : { (page ? "Execute guarded Page operation" : "Execute guarded Article operation") => nil }
        # No named Ghost credentials at workflow/job scope or any unexpected
        # step (including nested aliases). Only the two reviewed env bindings
        # in these exact operations may carry Ghost authority.
        if credential_mapping.call(workflow.reject { |key, _| key == "jobs" }) ||
           credential_mapping.call(job.reject { |key, _| key == "steps" })
          violations << "#{name}: Credential authority is not allowed at workflow or job scope"
        end
        # Preserve the already-reviewed profile notification binding without
        # giving a step with the same name arbitrary credential authority.
        # Pin the exact existing guard, scalar env map and run body digest.
        # A changed operation requires an explicit policy update.
        profile_label = "Trigger profile Publications refresh"
        profile_indexes = []
        profile_digest = auto ? "c6a34993c854387bbe654a19bf9021165338daa5cdf1229f0f623f18cfb91427" :
                               "13bac38d45e7d3804786159d85b1c8830d225f16bf2a062bd6025dd797c46127"
        profile_guard = auto ? "steps.discover.outputs.has_articles == 'true'" : "inputs.operation == 'publish'"
        profile_env = {"PROFILE_REPO_DISPATCH_TOKEN" => expression.call("secrets.PROFILE_REPO_DISPATCH_TOKEN")}
        profile_valid = lambda do |step|
          step.keys.sort == %w[env if name run] &&
            mapping.call(step["env"]).transform_values { |value| scalar.call(value) } == profile_env &&
            scalar.call(step["if"]) == profile_guard &&
            Digest::SHA256.hexdigest(scalar.call(step["run"]).strip) == profile_digest
        end
        authority_indexes = []
        steps.each_with_index do |step, i|
          label = step_name.call(step)
          if !page && label == profile_label
            profile_indexes << i
            unless profile_valid.call(step)
              violations << "#{name}: profile credential requires its exact reviewed operation"
            end
            next
          end
          unless credential_steps.key?(label)
            if credential_mapping.call(step)
              violations << "#{name}: Credential authority outside a reviewed operation"
            end
            next
          end
          authority_indexes << i
          expected_keys = auto ? %w[env if name run] : %w[env name run]
          exact_env = step.key?("env") && mapping.call(step["env"]).transform_values { |value| scalar.call(value) }
          remaining_fields = step.reject { |key, _| key == "env" }
          actual_run = step.key?("run") && scalar.call(step["run"]).strip
          expected_run = if auto
            # Identical trusted, bounded Article loop; plan is read-only.
            operation = credential_steps.fetch(label)
            suffix = operation == "plan-publish" ? " > /dev/null" : ""
            [
              "set -eu",
              'while IFS= read -r manifest; do',
              '  [ -n "$manifest" ] || continue',
              '  node scripts/main-push-article.mjs "$manifest" ' + operation + suffix,
              'done < "$RUNNER_TEMP/publish-article-manifests.txt"'
            ].join("\n")
          elsif page
            'node scripts/workflow-dispatch-page.mjs "$MANIFEST_PATH"'
          else
            'node scripts/workflow-dispatch-article.mjs "$MANIFEST_PATH"'
          end
          unless step.keys.sort == expected_keys && exact_env == credential_env &&
                 !credential_mapping.call(remaining_fields) && actual_run == expected_run &&
                 (!auto || scalar.call(step["if"]) == "steps.discover.outputs.has_articles == 'true'")
            violations << "#{name}: Ghost authority requires the exact reviewed operation and credential bindings"
          end
        end
        if authority_indexes.map { |i| step_name.call(steps[i]) } != credential_steps.keys
          violations << "#{name}: reviewed Ghost operations are missing, repeated, or reordered"
        end
        if !page && (profile_indexes.length != 1 || authority_indexes.empty? || profile_indexes.first <= authority_indexes.last)
          violations << "#{name}: reviewed profile operation must follow the exact Ghost operation once"
        end

        if auto
          proof_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Prove source is a reviewed PR merge to main" }
          proof_index = proof_indexes.first
          proof = proof_index && steps[proof_index]
          # Bind the actual executable step, not merely labels or the
          # presence of substrings that resemble the required predicate.
          expected_proof = <<~'PROOF'
            set -eu
            merged_match="$(
              curl --fail --silent --show-error \
                --header "Authorization: Bearer $GITHUB_TOKEN" \
                --header 'Accept: application/vnd.github+json' \
                --header 'X-GitHub-Api-Version: 2022-11-28' \
                "https://api.github.com/repos/$GITHUB_REPOSITORY/commits/$SOURCE_SHA/pulls" \
              | python3 -c 'import json, os, sys; sha=os.environ["SOURCE_SHA"]; prs=json.load(sys.stdin); print(sum(1 for pr in prs if pr.get("merged_at") and pr.get("base", {}).get("ref") == "main" and pr.get("merge_commit_sha") == sha))'
            )"
            test "$merged_match" -ge 1 || {
              echo 'main push is not the exact merge commit of a reviewed PR; refusing automatic publication' >&2
              exit 1
            }
          PROOF
          if proof_indexes.length != 1 || authority_indexes.empty? || proof_index >= authority_indexes.first ||
             proof.keys.sort != %w[env name run] ||
             mapping.call(proof["env"]).transform_values { |value| scalar.call(value) } != {"GITHUB_TOKEN" => expression.call("github.token")} ||
             scalar.call(proof["run"]).strip != expected_proof.strip
            violations << "#{name}: exact reviewed-merge proof must run unconditionally before any Ghost authority"
          end
        else
          recheck_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Reverify current main immediately before operation" }
          recheck_index = recheck_indexes.first
          recheck = recheck_index && steps[recheck_index]
          # As with the automatic merge proof, require the actual unconditional
          # executable check and exact credential binding, not just its label.
          expected_recheck = <<~'RECHECK'
            set -eu
            CURRENT_MAIN_SHA="$(
              curl --fail --silent --show-error \
                --header "Authorization: Bearer $GITHUB_TOKEN" \
                --header 'Accept: application/vnd.github+json' \
                --header 'X-GitHub-Api-Version: 2022-11-28' \
                "https://api.github.com/repos/$GITHUB_REPOSITORY/git/ref/heads/main" \
              | python3 -c 'import json, sys; print(json.load(sys.stdin)["object"]["sha"])'
            )"
            test "$CURRENT_MAIN_SHA" = "$OX0_ARTICLE_SOURCE_SHA" || {
              echo 'main advanced during workflow; refusing stale Article operation' >&2
              exit 1
            }
          RECHECK
          if page
            expected_recheck = expected_recheck.gsub("OX0_ARTICLE_SOURCE_SHA", "OX0_PAGE_SOURCE_SHA").gsub("stale Article operation", "stale Page operation")
          end
          if recheck_indexes.length != 1 || authority_indexes.length != 1 ||
             recheck_index + 1 != authority_indexes.first ||
             recheck.keys.sort != %w[env name run] ||
             mapping.call(recheck["env"]).transform_values { |value| scalar.call(value) } != {"GITHUB_TOKEN" => expression.call("github.token")} ||
             scalar.call(recheck["run"]).strip != expected_recheck.strip
            violations << "#{name}: manual Ghost operation must follow its exact-main recheck"
          end
        end
      elsif credential_reference.call(root)
        violations << "#{name}: Credential authority outside reviewed Article or Page publication workflows"
      end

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
  const result = spawnSync('/usr/bin/ruby', ['-ryaml', '-rjson', '-rdigest', '-e', parser], {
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
  const cases = [
    [autoName, auto, true, 'automatic workflow'],
    [manualName, manual, true, 'manual workflow'],
    [pageName, page, true, 'existing independent Page workflow'],
    [pageName, page.replace('on:\n', 'on:\n  schedule: []\n'), false, 'Page foreign event'],
    [pageName, page.replace("github.ref == 'refs/heads/main'", "github.ref == 'refs/heads/other'"), false, 'Page guarded main branch drift'],
    [pageName, page.replace('name: Reverify current main immediately before operation', 'name: omitted exact-main recheck'), false, 'Page recheck removed'],
    [pageName, page.replace('node scripts/workflow-dispatch-page.mjs "$MANIFEST_PATH"', 'node scripts/workflow-dispatch-article.mjs "$MANIFEST_PATH"'), false, 'Page credential command drift'],
    [pageName, page.replace('OX0_PAGE_GHOST_ID: ', 'UNEXPECTED_ID: '), false, 'Page exact credential env drift'],
    [autoName, auto.replace('on:\n', 'on:\n  schedule: []\n'), false, 'unapproved event'],
    [autoName, auto.replace("      - 'host/**'\n", ''), false, 'missing publication path'],
    [autoName, auto.replace('pr.get("merge_commit_sha") == sha', 'pr.get("merged_at")'), false, 'proof omits exact merge identity'],
    [autoName, auto.replace('name: Prove source is a reviewed PR merge to main\n', 'name: Prove source is a reviewed PR merge to main\n        continue-on-error: true\n'), false, 'proof must fail closed'],
    [manualName, manual.replace("github.ref == 'refs/heads/main'", "github.ref == 'refs/heads/other'"), false, 'wrong manual job branch'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert AST fixture\n        run: GHOST_ADMIN_API_KEY\n      - name: Check out exact merged main source"), false, 'unexpected Ghost reference in scalar'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert AST fixture\n        with:\n          fixture: GHOST_ADMIN_API_KEY\n      - name: Check out exact merged main source"), false, 'unexpected nested Ghost reference'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        env:\n          FIXTURE: " + '$' + "{{ toJSON(secrets) }}\n      - name: Check out exact merged main source"), false, 'unreviewed whole secret context'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        env:\n          FIXTURE: " + '$' + "{{ secrets[inputs.fixture] }}\n      - name: Check out exact merged main source"), false, 'unreviewed dynamic secret binding'],
    [autoName, auto.replace("      - name: Check out exact merged main source", "      - name: Inert context fixture\n        if: secrets.fixture != ''\n        run: echo inert\n      - name: Check out exact merged main source"), false, 'unreviewed implicit secret context'],
    [autoName, auto.replace("      - name: Trigger profile Publications refresh", "      - name: Trigger profile Publications refresh\n        continue-on-error: true"), false, 'profile operation additional execution field'],
    [manualName, manual.replace('PROFILE_REPO_DISPATCH_TOKEN: ', 'UNREVIEWED_PROFILE_TOKEN: '), false, 'profile credential binding drift'],
    [manualName, manual.replace("if: inputs.operation == 'publish'", "if: always()"), false, 'profile operation guard drift'],
    [manualName, manual.replace("echo '::notice::Profile Publications refresh dispatch accepted.'", "echo 'inert changed command'"), false, 'profile exact command drift'],
    ['other.yml', 'jobs:\n  fixture:\n    steps:\n      - env:\n          FIXTURE: ' + '$' + '{{ secrets.fixture }}\n        run: echo inert\n', false, 'secret context outside reviewed workflows'],
    ['other.yml', 'jobs:\n  fixture:\n    steps:\n      - env:\n          VALUE: &ref ' + '$' + '{{ toJSON(secrets) }}\n      - env:\n          VALUE: *ref\n', false, 'secret context through alias'],
    [autoName, auto.replace('GHOST_ADMIN_API_KEY: ', 'OTHER_FIXTURE_KEY: '), false, 'credential shape drift'],
    [autoName, auto.replace('          set -eu\n          merged_match=', '          set -u\n          merged_match='), false, 'reviewed proof executable body drift'],
    [autoName, auto.replace('node scripts/main-push-article.mjs "$manifest" plan-publish', 'node scripts/main-push-article.mjs "$manifest" unrelated'), false, 'reviewed execution step drift'],
    [manualName, manual.replace('name: Reverify current main immediately before operation', 'name: unrelated verification'), false, 'manual authority ordering drift'],
    [manualName, changeRecheck((step) => step.replace('          set -eu\n', '          set -e\n')), false, 'manual recheck executable body drift'],
    [manualName, changeRecheck(() => recheckLabel + '        uses: fixture/action@' + 'a'.repeat(40) + '\n\n'), false, 'manual recheck must be an executable run step'],
    [manualName, changeRecheck((step) => step.replace('GITHUB_TOKEN: ', 'OTHER_FIXTURE_KEY: ')), false, 'manual recheck credential binding drift'],
    [manualName, changeRecheck((step) => step.replace(recheckLabel, recheckLabel + '        if: false\n')), false, 'manual recheck must run unconditionally'],
    [manualName, changeRecheck((step) => step.replace(recheckLabel, recheckLabel + '        continue-on-error: true\n')), false, 'manual recheck must fail closed'],
    [manualName, changeRecheck((step) => step + step), false, 'manual recheck must be unique'],
    ['other.yml', 'jobs:\n  fixture:\n    steps:\n      - run: GHOST_ADMIN_API_KEY\n', false, 'Ghost authority outside reviewed workflows'],
  ];
  for (const [file, source, pass, label] of cases) {
    const violations = structuredWorkflowViolations({[file]: source});
    if ((violations.length === 0) !== pass) {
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

for (const publicationWorkflow of ['article-publication-lifecycle.yml', 'article-ghost.yml', 'page-ghost.yml']) {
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
