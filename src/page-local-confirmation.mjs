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
  return head;
}
