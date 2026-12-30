"""Select Article manifests from an exact local Git tree, without credentials."""
import hashlib
import json
import re
import subprocess
import sys

SHA = re.compile(r"[a-f0-9]{40}")
EDITORIAL_RELEASE_BASE = "7c942f1052bf16c98fd2381e06ab7fcae9a6549b"
EDITORIAL_RELEASE_EVIDENCE = "editorial-release-evidence.json"
EDITORIAL_RELEASE_SHA = "95cbea88b6c1d94098a27447b4e849a600df28aac500abb21fc9be26db8bdcb4"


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
    for row in nul_records(git("ls-tree", "-r", "-z", "--end-of-options", source, "--", "posts/")):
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
    checked_out = git("rev-parse", "--verify", "HEAD^{commit}").decode("ascii").strip()
    if checked_out != source:
        raise ValueError("Article discovery source is not the exact checkout")
    # Use the actual Git-derived commit in downstream revision arguments,
    # never the caller's original string.
    return checked_out


def resolve_exact_base(base):
    # The caller already required a complete lowercase SHA. The option
    # terminator adds defense in depth; ^{commit} proves object type, and
    # equality rejects an annotated tag object that merely peels to a commit.
    commit = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").decode("ascii").strip()
    if commit != base:
        raise ValueError("Article discovery base is not an exact commit")
    return commit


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
    source = require_exact_checkout(before, source)
    before = resolve_exact_base(before)
    if before == source:
        raise ValueError("publication discovery requires distinct source commits")
    git("merge-base", "--is-ancestor", "--end-of-options", before, source)
    refs = current_manifest_refs(source)
    changed = nul_records(git("diff", "--name-only", "--no-renames", "-z", "--end-of-options", before, source, "--", "posts/", "host/"))
    selected = refs if any(ref.startswith(b"host/") for ref in changed) else affected_manifests(refs, changed)
    editorial_delta = nul_records(git("diff", "--name-only", "--no-renames", "-z", "--end-of-options",
                                      before, source, "--", EDITORIAL_RELEASE_EVIDENCE))
    if editorial_delta:
        # This one reviewed editorial merge is source-only; its entire fixed
        # batch uses the existing explicitly confirmed manual control. Never
        # suppress unrelated Articles or let a changed/unpinned plan publish.
        if before != EDITORIAL_RELEASE_BASE:
            raise ValueError("editorial release base is not exact")
        entry = git("ls-tree", "-z", source, "--", EDITORIAL_RELEASE_EVIDENCE)
        if not re.fullmatch(rb"100644 blob [a-f0-9]{40}\t" + EDITORIAL_RELEASE_EVIDENCE.encode() + rb"\0", entry):
            raise ValueError("editorial release scope is not a regular blob")
        blob = git("show", source + ":" + EDITORIAL_RELEASE_EVIDENCE)
        if hashlib.sha256(blob).hexdigest() != EDITORIAL_RELEASE_SHA:
            raise ValueError("editorial release scope is not exact")
        scope = json.loads(blob)
        expected = [ref.encode("utf-8") for ref in scope["manifestRefs"]]
        if len(expected) != 9 or sorted(selected) != sorted(expected):
            raise ValueError("editorial release cannot defer unrelated or missing Articles")
        return []
    return selected


def discover_preview(base, source):
    # Unlike a protected-main push, a PR's base can advance independently.
    # Compare exact HEAD to the actual merge base, not to the divergent base
    # tip. Preview has no publication authority and uses its own shared-change
    # triggers (the HTML compiler does not load the production host runtime).
    source = require_exact_checkout(base, source)
    base = resolve_exact_base(base)
    merge_base = git("merge-base", "--end-of-options", base, source).decode("ascii").strip()
    if not SHA.fullmatch(merge_base) or merge_base == "0" * 40:
        raise ValueError("Article discovery merge base is not an exact commit")
    refs = current_manifest_refs(source)
    changed = nul_records(git("diff", "--name-only", "--no-renames", "-z", "--end-of-options", merge_base, source, "--"))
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
