import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function assertLocalPageConfirmation({ operation, manifestRef, confirmation, repoRoot = process.cwd() }) {
  const git = (args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  const head = git(['rev-parse', 'HEAD']);
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error('local Page operation requires a full Git HEAD SHA');
  if (confirmation !== `${operation}:${manifestRef}@${head}`) {
    throw new Error(`${operation} requires confirmation ${operation}:<manifest>@<exact HEAD SHA>`);
  }
  if (git(['status', '--porcelain', '--untracked-files=all']) !== '') {
    throw new Error('local Page operation requires a clean working tree at the confirmed HEAD');
  }
  const normalizedManifest = path.relative(path.resolve(repoRoot), path.resolve(repoRoot, manifestRef)).split(path.sep).join('/');
  const bundleDir = normalizedManifest.replace(/\/page\.json$/, '');
  const tracked = new Set(git(['ls-tree', '-z', '-r', '--name-only', head, '--', bundleDir]).split('\0').filter(Boolean));
  for (const required of [normalizedManifest, `${bundleDir}/ko-KR.md`, `${bundleDir}/en.md`]) {
    if (!tracked.has(required)) {
      throw new Error(`local Page operation requires ${required} in confirmed HEAD`);
    }
  }
  return head;
}
