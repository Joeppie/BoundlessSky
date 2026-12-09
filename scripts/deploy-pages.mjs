// Publish the production site to the `release` branch GitHub Pages serves.
//
// The release branch holds only the built site — one orphan commit per deploy,
// never the source history — so the repo stays light and the branch can be
// rebuilt at any time with `npm run deploy:pages`.
//
// Content comes from the pinned reference at runtime: the build bakes
// VITE_CONTENT_BASE (jsDelivr serving endless-sky/endless-sky at the same tag
// as the submodule), so the Pages site ships no vendored images or data.
//
// Usage:
//   node scripts/deploy-pages.mjs            build, commit, push
//   node scripts/deploy-pages.mjs --no-push  build and commit, push nothing

import { execSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CONTENT_BASE = 'https://cdn.jsdelivr.net/gh/endless-sky/endless-sky@v0.11.4';
const BRANCH = 'release';
const push = !process.argv.includes('--no-push');

const sh = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const git = (cmd, opts = {}) => execSync(`git ${cmd}`, { encoding: 'utf8', ...opts }).trim();

// 1. The build, with the content base baked in.
sh(`VITE_CONTENT_BASE=${CONTENT_BASE} npm run build`);
if (!existsSync('dist/index.html')) {
  throw new Error('build produced no dist/index.html');
}

// 2. The source commit the site was built from, for the commit message.
const source = git('rev-parse --short HEAD');

// 3. An orphan commit holding the built site at the branch root — Pages serves
//    the branch root, so the dist/ prefix must never appear. Staged with
//    plumbing through a temporary index: the working tree and main's history
//    are never touched.
writeFileSync('dist/.nojekyll', ''); // belt-and-braces: no Jekyll processing
const emptyTree = git('hash-object -t tree /dev/null');
// The index path comes from `git rev-parse --absolute-git-dir`, a directory
// in a regular checkout and in a linked worktree alike — there `.git` is a
// gitdir pointer file, not a directory, so a hardcoded `.git/deploy-index`
// cannot be written there.
const deployIndex = join(git('rev-parse --absolute-git-dir'), 'deploy-index');
const env = { ...process.env, GIT_INDEX_FILE: deployIndex };
const run = (cmd) => execSync(cmd, { stdio: 'inherit', env, encoding: 'utf8' });
run(`git read-tree ${emptyTree}`);
const files = execSync('find dist -type f', { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
if (files.length === 0) throw new Error('dist/ is empty — nothing to deploy');
for (const file of files) {
  const rel = file.slice('dist/'.length);
  const blob = git(`hash-object -w -- "${file}"`);
  run(`git update-index --add --cacheinfo 100644,${blob},"${rel}"`);
}
const tree = git('write-tree', { env });
const message = `Pages release build of ${source}`;
const commit = git(`commit-tree ${tree} -m ${JSON.stringify(message)}`, { env });
git(`update-ref refs/heads/${BRANCH} ${commit}`);
rmSync(deployIndex, { force: true });
console.log(`release branch now at ${commit.slice(0, 7)} (${message})`);

// 4. Publish. The branch is rewritten each deploy, so the push is forced.
if (push) {
  sh(`git push --force origin ${BRANCH}`);
  console.log('pushed; GitHub Pages serves it at https://joeppie.github.io/BoundlessSky/');
} else {
  console.log('--no-push: the release branch is updated locally only');
}