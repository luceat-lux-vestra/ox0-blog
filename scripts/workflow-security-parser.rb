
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
      if ["article-binding-migration.yml", "article-projection-diagnostics.yml", "article-binding-recovery.yml"].include?(name)
        # One-time manual operation is a distinct reviewed trust boundary, not
        # an exception that grants credential authority to a step name. Pin
        # the entire YAML AST; no other events, jobs, inputs, command, env,
        # inherited defaults, ordering, optional error handling, or alias may
        # alter the fixed reviewed authority. Established publication authority
        # below remains separate.
        canonical_migration = lambda do |node|
          raise "#{name}: unsupported migration anchor or alias" if node.is_a?(Psych::Nodes::Alias) || (node.respond_to?(:anchor) && node.anchor)
          case node
          when Psych::Nodes::Scalar
            ["scalar", node.value, node.tag, node.plain, node.quoted]
          when Psych::Nodes::Sequence
            ["sequence", node.tag, node.children.map { |child| canonical_migration.call(child) }]
          when Psych::Nodes::Mapping
            pairs = node.children.each_slice(2).map do |key, value|
              raise "#{name}: unsupported migration key" unless key.is_a?(Psych::Nodes::Scalar) && key.value != "<<"
              [key.value, canonical_migration.call(key), canonical_migration.call(value)]
            end
            raise "#{name}: duplicate migration key" unless pairs.map(&:first).uniq.size == pairs.size
            ["mapping", node.tag, pairs.sort_by(&:first)]
          else
            raise "#{name}: unsupported migration node"
          end
        end
        approved_migration_digest = {"article-binding-migration.yml" => "a471e26302cce6ee5407e9f58bb53e7f416793b6d0d8c333faf6e14d3b0daecd", "article-projection-diagnostics.yml" => "4cae310620200716ecefb0e3b6ecea65383a309cdc310be06d7e185bf0016483", "article-binding-recovery.yml" => "0751fcb74fb68c70ce80d5b624a2f861c268beb3d76a39f8cd65ee9f71743f12"}.fetch(name)
        if Digest::SHA256.hexdigest(JSON.generate(canonical_migration.call(root))) != approved_migration_digest
          operation = {"article-binding-migration.yml" => "one-time approved binding migration", "article-projection-diagnostics.yml" => "approved read-only projection diagnostics", "article-binding-recovery.yml" => "one-time approved remaining-eleven recovery"}.fetch(name)
          violations << "#{name}: #{operation} must retain its exact reviewed workflow structure"
        end
      elsif ["article-publication-lifecycle.yml", "article-ghost.yml", "page-ghost.yml"].include?(name)
        sequence = lambda do |node|
          node = resolve.call(node)
          raise "#{name}: expected sequence" unless node.is_a?(Psych::Nodes::Sequence)
          node.children
        end
        scalar_list = ->(node) { sequence.call(node).map { |child| scalar.call(child) } }
        auto = name == "article-publication-lifecycle.yml"
        page = name == "page-ghost.yml"
        event, job_id = if auto
          ["push", "main-publish"]
        elsif page
          ["workflow_dispatch", "page"]
        else
          ["workflow_dispatch", "article"]
        end
        events = mapping.call(workflow.fetch("on"))
        if events.keys != [event]
          violations << "#{name} must declare exactly the #{event} event"
        end
        expected_jobs = auto || page ? [job_id] : [job_id, "inspect-prior"]
        if jobs.keys != expected_jobs
          violations << "#{name} must declare only its reviewed jobs"
        end
        unless auto || page
          # #143 is an independently reviewed, already executed read-only
          # protected operation. Pin its entire executable YAML structure,
          # not a label-based exemption from credential-boundary validation.
          # Mapping order is immaterial; sequence order and scalar typing are
          # part of the attestation. No aliases, anchors or custom tags may
          # smuggle inherited credential/execution fields into this job.
          canonical = lambda do |node|
            raise "#{name}: unsupported inspection anchor or alias" if node.is_a?(Psych::Nodes::Alias) || (node.respond_to?(:anchor) && node.anchor)
            case node
            when Psych::Nodes::Scalar
              ["scalar", node.value, node.tag, node.plain, node.quoted]
            when Psych::Nodes::Sequence
              ["sequence", node.tag, node.children.map { |child| canonical.call(child) }]
            when Psych::Nodes::Mapping
              pairs = node.children.each_slice(2).map do |key, value|
                raise "#{name}: unsupported inspection key" unless key.is_a?(Psych::Nodes::Scalar) && key.value != "<<"
                [key.value, canonical.call(key), canonical.call(value)]
              end
              raise "#{name}: duplicate inspection key" unless pairs.map(&:first).uniq.size == pairs.size
              ["mapping", node.tag, pairs.sort_by(&:first)]
            else
              raise "#{name}: unsupported inspection YAML node"
            end
          end
          approved_inspection_digest = "7c7b60e0b08f582a3fa98482055b620bca68b05d4fa88346295b6c72f01ca846"
          if !jobs.key?("inspect-prior") || Digest::SHA256.hexdigest(JSON.generate(canonical.call(jobs.fetch("inspect-prior")))) != approved_inspection_digest
            violations << "#{name}: read-only prior inspection must retain its exact reviewed job structure"
          end
        end
        job = mapping.call(jobs.fetch(job_id))
        # Container-level environment and entrypoint can override reviewed
        # execution before individual credential-bearing steps start. No
        # publication job currently runs in a job container.
        if job.key?("container")
          violations << "#{name}: publication job must not declare an unreviewed container"
        end
        # Reviewed publication steps have no inherited execution overrides.
        # A future workflow or job default requires separate policy review.
        # Credential-bearing steps must not inherit a startup/preload
        # environment from workflow scope (e.g. BASH_ENV or NODE_OPTIONS).
        # All three reviewed workflows have no workflow-level env.
        if workflow.key?("env")
          violations << "#{name}: publication workflow must not declare inherited environment"
        end
        {"workflow" => workflow, "job" => job}.each do |scope, fields|
          if fields.key?("defaults")
            violations << "#{name}: publication #{scope} must not declare inherited defaults"
          end
        end
        # The approved job-level env is itself an execution boundary. Permit
        # only the exact reviewed scalar bindings, not startup/preload/loader
        # overrides or missing/replaced inputs. The read-only inspection job
        # already has an exact AST attestation above.
        expression = ->(text) { '$' + '{{ ' + text + ' }}' }
        expected_job_env = if auto
          {
            "BEFORE_SHA" => expression.call("github.event.before"),
            "SOURCE_SHA" => expression.call("github.sha"),
            "OX0_ARTICLE_PREVIOUS_SHA" => expression.call("github.event.before"),
            "OX0_ARTICLE_SOURCE_SHA" => expression.call("github.sha"),
            "OX0_HOST_RUNTIME_MODULE" => expression.call("vars.OX0_HOST_RUNTIME_MODULE")
          }
        elsif page
          {
            "MANIFEST_PATH" => expression.call("inputs.manifest_path"),
            "OX0_PAGE_SOURCE_SHA" => expression.call("inputs.source_sha"),
            "OX0_PAGE_OPERATION" => expression.call("inputs.operation"),
            "OX0_PAGE_CONFIRMATION" => expression.call("inputs.publish_confirmation")
          }
        else
          {
            "MANIFEST_PATH" => expression.call("inputs.manifest_path"),
            "OX0_ARTICLE_SOURCE_SHA" => expression.call("inputs.source_sha"),
            "OX0_ARTICLE_PREVIOUS_SHA" => expression.call("inputs.previous_source_sha"),
            "OX0_ARTICLE_OPERATION" => expression.call("inputs.operation"),
            "OX0_ARTICLE_PUBLISH_CONFIRMATION" => expression.call("inputs.publish_confirmation"),
            "OX0_HOST_RUNTIME_MODULE" => expression.call("vars.OX0_HOST_RUNTIME_MODULE")
          }
        end
        unless job.key?("env") && mapping.call(job["env"]).transform_values { |value| scalar.call(value) } == expected_job_env
          violations << "#{name}: publication job must retain its exact reviewed environment"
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
        if page
          # The existing Page test suite now includes historical migration
          # fixtures. Preserve full Git history without expanding checkout
          # credentials or any Page operation authority.
          checkouts = steps.select { |step| step_name.call(step) == "Check out exact authorized source" }
          page_checkout = checkouts.first
          if checkouts.length != 1 || !page_checkout.key?("with") ||
             mapping.call(page_checkout["with"]).transform_values { |value| scalar.call(value) } != {
               "persist-credentials" => "false", "fetch-depth" => "0", "ref" => expression.call("inputs.source_sha")
             }
            violations << "#{name}: Page checkout must retain full history without persisted credentials"
          end
        end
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
        credential_steps = if auto
          {
            "Preflight every selected production transition" => "plan-publish",
            "Publish exact merged Articles" => "publish"
          }
        elsif page
          {"Execute guarded Page operation" => nil}
        else
          {"Execute guarded Article operation" => nil}
        end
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
        profile_digest = if auto
          "c6a34993c854387bbe654a19bf9021165338daa5cdf1229f0f623f18cfb91427"
        else
          "3a404370460087db14026b6df061909d3478ed2cd44d80628040129ea2e612c9"
        end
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

        # Pin the exact Article current-main authority check (automatic and
        # manual) before any Ghost-bearing operation. Transport must complete
        # successfully before parsing; a valid-looking partial body is not
        # proof of a successful GitHub API read. The separate Page/inspection
        # guards keep their existing reviewed contracts.
        article_main_ref_prefix = <<~'ARTICLE_MAIN_REF'
          set -eu
          CURRENT_MAIN_RESPONSE="$(curl --fail --silent --show-error --proto '=https' --max-time 15 --write-out '\n%{http_code}' \
            --header "Authorization: Bearer $GITHUB_TOKEN" \
            --header 'Accept: application/vnd.github+json' \
            --header 'X-GitHub-Api-Version: 2022-11-28' \
            "https://api.github.com/repos/$GITHUB_REPOSITORY/git/ref/heads/main")"
          test "${CURRENT_MAIN_RESPONSE##*$'\n'}" = 200 || { echo 'main ref read did not return HTTP 200' >&2; exit 1; }
          CURRENT_MAIN_JSON="${CURRENT_MAIN_RESPONSE%$'\n'*}"
          CURRENT_MAIN_SHA="$(/usr/bin/python3 -I -c '
          import json, re, sys
          payload = json.load(sys.stdin)
          obj = payload["object"]
          sha = obj["sha"]
          if payload["ref"] != "refs/heads/main" or obj["type"] != "commit" or not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{40}", sha) or sha == "0" * 40:
              raise SystemExit("invalid exact main commit ref")
          print(sha)
          ' <<< "$CURRENT_MAIN_JSON")"
        ARTICLE_MAIN_REF
        article_main_check = lambda do |source_variable, message|
          article_main_ref_prefix.strip + "\n" + [
            'test "$CURRENT_MAIN_SHA" = "$' + source_variable + '" || {',
            "  echo '" + message + "' >&2",
            '  exit 1',
            '}'
          ].join("\n")
        end
        github_only_env = {"GITHUB_TOKEN" => expression.call("github.token")}

        if auto
          proof_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Prove source is a reviewed PR merge to main" }
          proof_index = proof_indexes.first
          proof = proof_index && steps[proof_index]
          # Bind the actual executable step, not merely labels or the
          # presence of substrings that resemble the required predicate.
          expected_proof = <<~'PROOF'
            set -eu
            MERGED_PRS_RESPONSE="$(curl --fail --silent --show-error --proto '=https' --max-time 15 --write-out '\n%{http_code}' \
              --header "Authorization: Bearer $GITHUB_TOKEN" \
              --header 'Accept: application/vnd.github+json' \
              --header 'X-GitHub-Api-Version: 2022-11-28' \
              "https://api.github.com/repos/$GITHUB_REPOSITORY/commits/$SOURCE_SHA/pulls")"
            test "${MERGED_PRS_RESPONSE##*$'\n'}" = 200 || { echo 'reviewed-merge proof did not return HTTP 200' >&2; exit 1; }
            MERGED_PRS_JSON="${MERGED_PRS_RESPONSE%$'\n'*}"
            merged_match="$(/usr/bin/python3 -I -c 'import json, os, sys; sha=os.environ["SOURCE_SHA"]; prs=json.load(sys.stdin); print(sum(1 for pr in prs if pr.get("merged_at") and pr.get("base", {}).get("ref") == "main" and pr.get("merge_commit_sha") == sha))' <<< "$MERGED_PRS_JSON")"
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
          discovery_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Discover Articles affected by this main push" }
          discovery_index = discovery_indexes.first
          discovery = discovery_index && steps[discovery_index]
          # Preserve exact selection before any credential-bearing production
          # operation. A failed, redirected or skipped discovery must not
          # authorize a stale/partial manifest inventory.
          expected_discovery = <<~'DISCOVERY'
            set -eu
            output="$RUNNER_TEMP/publish-article-manifests.txt"
            /usr/bin/python3 -I scripts/discover-article-publication.py "$BEFORE_SHA" "$SOURCE_SHA" > "$output"
            if [ -s "$output" ]; then
              echo 'has_articles=true' >> "$GITHUB_OUTPUT"
              cat "$output"
            else
              echo 'has_articles=false' >> "$GITHUB_OUTPUT"
              echo 'No current Article manifests require publication.'
            fi
          DISCOVERY
          if discovery_indexes.length != 1 || proof_indexes.length != 1 ||
             authority_indexes.empty? || discovery_index <= proof_index || discovery_index >= authority_indexes.first ||
             discovery.keys.sort != %w[id name run] || scalar.call(discovery["id"]) != "discover" ||
             scalar.call(discovery["run"]).strip != expected_discovery.strip
            violations << "#{name}: exact unconditional Article discovery must precede Ghost authority"
          end
          auto_recheck_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Reverify exact current main before Ghost operations" }
          auto_recheck_index = auto_recheck_indexes.first
          auto_recheck = auto_recheck_index && steps[auto_recheck_index]
          if auto_recheck_indexes.length != 1 || discovery_indexes.length != 1 || authority_indexes.empty? ||
             auto_recheck_index <= discovery_index || auto_recheck_index + 1 != authority_indexes.first ||
             auto_recheck.keys.sort != %w[env if name run] ||
             scalar.call(auto_recheck["if"]) != "steps.discover.outputs.has_articles == 'true'" ||
             mapping.call(auto_recheck["env"]).transform_values { |value| scalar.call(value) } != github_only_env ||
             scalar.call(auto_recheck["run"]).strip != article_main_check.call("SOURCE_SHA", "main advanced during workflow; refusing stale Article publication before Ghost operations")
            violations << "#{name}: exact-main publication recheck must precede the first Ghost operation"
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
          else
            expected_recheck = article_main_check.call("OX0_ARTICLE_SOURCE_SHA", "main advanced during workflow; refusing stale Article operation")
            # The fixed editorial batch validates its exact nine ready sources
            # without credentials; ordinary manifest validation is unchanged.
            validation_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Validate repository and selected Article" }
            validation_index = validation_indexes.first
            validation = validation_index && steps[validation_index]
            validation_run = <<~'VALIDATE_ARTICLE'
              set -eu
              npm run validate
              if [ "$MANIFEST_PATH" = approved-editorial-release ]; then
                node scripts/validate-editorial-release.mjs
              elif [ "$MANIFEST_PATH" = approved-guide-recovery ]; then
                node scripts/validate-guide-recovery.mjs
              else
                npm run validate:articles -- --ready "$MANIFEST_PATH"
              fi
            VALIDATE_ARTICLE
            if validation_indexes.length != 1 || recheck_indexes.length != 1 ||
               validation_index + 1 != recheck_index || validation.keys.sort != %w[name run] ||
               scalar.call(validation["run"]).strip != validation_run.strip
              violations << "#{name}: exact credential-free Article or editorial batch validation must precede current-main recheck"
            end
            early_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Verify dispatch source is still current main" }
            checkout_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Check out exact authorized source" }
            bind_indexes = steps.each_index.select { |i| step_name.call(steps[i]) == "Verify dispatch source binding before checkout" }
            early_index = early_indexes.first
            early = early_index && steps[early_index]
            if early_indexes.length != 1 || checkout_indexes.length != 1 || bind_indexes.length != 1 ||
               early_index != bind_indexes.first + 1 || early_index + 1 != checkout_indexes.first ||
               early.keys.sort != %w[env name run] ||
               mapping.call(early["env"]).transform_values { |value| scalar.call(value) } != github_only_env ||
               scalar.call(early["run"]).strip != article_main_check.call("OX0_ARTICLE_SOURCE_SHA", "source_sha is no longer current main; dispatch a fresh operation")
              violations << "#{name}: manual Article checkout must follow its exact-main preflight"
            end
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
      jobs.each do |codeql_job_id, job_node|
        job = mapping.call(job_node)
        next unless job.key?("steps")
        steps = resolve.call(job.fetch("steps"))
        raise "#{name}: invalid steps" unless steps.is_a?(Psych::Nodes::Sequence)
        steps.children.each do |step_node|
          step = mapping.call(step_node)
          next unless step.key?("uses")
          ref = scalar.call(step.fetch("uses"))
          next unless ref.match?(%r{\Agithub/codeql-action/}i)
          unless codeql_job_id == allowed_job
            violations << "#{name} introduces CodeQL outside its reviewed job: #{codeql_job_id}"
          end
        end
      end
    end
    puts JSON.generate(violations)
