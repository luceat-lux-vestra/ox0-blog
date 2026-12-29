"""Select Article manifests from an exact local Git tree, without credentials."""
import re
import subprocess
import sys

SHA = re.compile(r"[a-f0-9]{40}")


def git(*args):
    # Local read-only Git operations; never inherit credential or Git loader
    # configuration from the publication environment.
    return subprocess.check_output(
        ["/usr/bin/git", *args],
        env={"PATH": "/usr/bin:/bin", "LC_ALL": "C", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"},
    )


def nul_records(payload):
    if not payload:
        return []
    if not payload.endswith(b"\0"):
        raise ValueError("invalid NUL-delimited Git output")
    return payload[:-1].split(b"\0")


def validate_manifest_ref(ref):
    text = ref.decode("utf-8", errors="strict")
    parts = text.split("/")
    if (len(parts) < 3 or parts[0] != "posts" or parts[-1] != "article.json"
            or any(part in ("", ".", "..") for part in parts)
            or "\\" in text or any(ord(char) < 32 or ord(char) == 127 for char in text)):
        raise ValueError("invalid Article manifest path in current source")
    return text


def current_manifest_refs(source):
    refs = []
    for row in nul_records(git("ls-tree", "-r", "-z", source, "--", "posts/")):
        header, ref = row.split(b"\t", 1)
        parts = ref.split(b"/")
        # Reject a noncanonical manifest filename or directory rather than
        # silently omitting a malformed current Article from publication.
        if not any(part.lower() == b"article.json" for part in parts):
            continue
        if parts[-1] != b"article.json" or any(part.lower() == b"article.json" for part in parts[:-1]):
            raise ValueError("noncanonical Article manifest filename or directory")
        mode, kind, _ = header.split(b" ")
        if mode != b"100644" or kind != b"blob":
            raise ValueError("Article manifest is not a regular source blob")
        validate_manifest_ref(ref)
        refs.append(ref)
    owners = {ref.rsplit(b"/", 1)[0] for ref in refs}
    if len(owners) != len(refs):
        raise ValueError("duplicate Article manifest directory")
    for owner in owners:
        parent = owner
        while b"/" in parent:
            parent = parent.rsplit(b"/", 1)[0]
            if parent in owners:
                raise ValueError("nested Article bundles are not allowed")
    return sorted(refs)


def require_exact_checkout(base, source):
    for ref in (base, source):
        if not SHA.fullmatch(ref) or ref == "0" * 40:
            raise ValueError("Article discovery requires exact source commits")
    if git("rev-parse", "HEAD").decode("ascii").strip() != source:
        raise ValueError("Article discovery source is not the exact checkout")


def affected_manifests(refs, changed):
    # NUL records preserve Unicode and whitespace. No-renames exposes both
    # old and new paths; selecting only current bundle owners handles moves,
    # deletions and deduplication without considering a vanished manifest.
    changed_dirs = set()
    for ref in changed:
        parent = ref
        while b"/" in parent:
            parent = parent.rsplit(b"/", 1)[0]
            changed_dirs.add(parent)
    return [ref for ref in refs if ref.rsplit(b"/", 1)[0] in changed_dirs]


def discover(before, source):
    require_exact_checkout(before, source)
    if before == source:
        raise ValueError("publication discovery requires distinct source commits")
    git("merge-base", "--is-ancestor", before, source)
    refs = current_manifest_refs(source)
    changed = nul_records(git("diff", "--name-only", "--no-renames", "-z", before, source, "--", "posts/", "host/"))
    if any(ref.startswith(b"host/") for ref in changed):
        return refs
    return affected_manifests(refs, changed)


def discover_preview(base, source):
    # Unlike a protected-main push, a PR's base can advance independently.
    # Compare exact HEAD to the actual merge base, not to the divergent base
    # tip. Preview has no publication authority and uses its own shared-change
    # triggers (the HTML compiler does not load the production host runtime).
    require_exact_checkout(base, source)
    merge_base = git("merge-base", base, source).decode("ascii").strip()
    refs = current_manifest_refs(source)
    changed = nul_records(git("diff", "--name-only", "--no-renames", "-z", merge_base, source, "--"))
    shared = {
        b"scripts/build-article-preview.mjs", b"scripts/discover-article-publication.py",
        b"package.json", b"package-lock.json", b".github/workflows/validate.yml",
    }
    if any(ref.startswith((b"assets/", b"src/")) or ref in shared for ref in changed):
        return refs
    return affected_manifests(refs, changed)


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--preview":
        refs = discover_preview(*sys.argv[2:])
    elif len(sys.argv) == 3:
        refs = discover(*sys.argv[1:])
    else:
        raise ValueError("Article discovery requires before and source, or --preview base and source")
    # Each ref is UTF-8 and control-free, safe for the workflow's line-based
    # loops. Construct the complete inventory before emitting any bytes.
    # The workflow owns the fixed runner-temporary output path; this helper
    # cannot write to a caller-selected filesystem destination.
    sys.stdout.buffer.write(b"".join(ref + b"\n" for ref in refs))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Article discovery stopped: {type(error).__name__}")
