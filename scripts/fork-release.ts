/**
 * Publish a fork build: pack the current tree, refresh `registry/` metadata, create the
 * GitHub release and upload the tarball.
 *
 *   GITHUB_TOKEN=... pnpm release:fork [--dry-run] [--notes "..."]
 *
 * The updater reads `registry/covro` plus `registry/tags/<channel>` from the main branch and
 * installs `covro-<version>.tgz` from the matching GitHub release. Nothing is published to npm.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repository = 'IKUNHEIHIE/covro';
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
const dryRun = process.argv.includes('--dry-run');
/** Point at a local relay (e.g. gh-proxy) without changing the default GitHub endpoint. */
const apiBase = process.env.GITHUB_API_BASE ?? 'https://api.github.com';
const uploadBase = process.env.GITHUB_UPLOAD_BASE ?? 'https://uploads.github.com';
const notesIndex = process.argv.indexOf('--notes');
const notes = notesIndex > 0 ? process.argv[notesIndex + 1] : undefined;

interface PackageJson {
  name: string;
  version: string;
  covroCodex?: unknown;
  covroCommit?: string;
  covroChannel?: string;
  [key: string]: unknown;
}
interface RegistryEntry {
  name: string;
  version: string;
  covroCommit: string;
  covroCodex?: unknown;
  covroChannel: string;
}
interface RegistryFile {
  name: string;
  versions: Record<string, RegistryEntry>;
  'dist-tags': Record<string, string>;
}

const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;
const write = (path: string, value: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);
};
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();

async function github(path: string, init: RequestInit = {}) {
  if (!token) throw new Error('缺少 GITHUB_TOKEN');
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'covro-fork-release',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok && response.status !== 404)
    throw new Error(
      `${init.method ?? 'GET'} ${path} failed: ${response.status} ${await response.text()}`,
    );
  return response;
}

const channelOf = (version: string) => {
  if (version.includes('-beta.')) return 'beta';
  if (version.includes('-dev.')) return 'dev';
  return 'latest';
};

const pkg = read<PackageJson>('package.json');
const version = pkg.version;
const channel = channelOf(version);
const tag = `v${version}`;
const commit = run('git', ['rev-parse', 'HEAD']);
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('无法确定当前提交');
if (run('git', ['status', '--porcelain', '--', 'src', 'package.json']))
  throw new Error('工作区有未提交的改动，请先提交再发布');

console.log(`发布 ${tag}（commit ${commit.slice(0, 7)}，渠道 ${channel}）`);

// The web bundle embeds its version and reloads whenever it disagrees with the server, so a
// build made before a version bump would ship a self-reloading page. Refuse that build.
const bundleDirectory = join(root, 'dist/web/assets');
const bundleVersion = existsSync(bundleDirectory)
  ? readdirSync(bundleDirectory)
      .filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(bundleDirectory, name), 'utf8'))
      .find((text) => /0\.\d+\.\d+-[a-z]+\.[0-9]+/.test(text))
  : undefined;
if (!bundleVersion?.includes(version))
  throw new Error(`dist 未包含版本 ${version}，请先运行 pnpm build 再发布`);

// The installed package must expose its own commit so the updater can bind release identity.
const originalPackage = readFileSync(join(root, 'package.json'), 'utf8');
const dist = mkdtempSync(join(tmpdir(), 'covro-release-'));
let tarball: string;
try {
  write('package.json', {
    ...pkg,
    covroCommit: commit,
    covroChannel: channel === 'latest' ? 'stable' : channel,
  });
  run('npm', ['pack', '--pack-destination', dist, '--silent']);
  // npm names scoped packages `covro-covro-<version>.tgz`; release assets use the short name.
  const packed = readdirSync(dist).find((name) => name.endsWith('.tgz'));
  if (!packed) throw new Error('npm pack 未生成压缩包');
  tarball = join(dist, `covro-${version}.tgz`);
  renameSync(join(dist, packed), tarball);
} finally {
  writeFileSync(join(root, 'package.json'), originalPackage);
}

const metadata = read<RegistryFile>('registry/covro');
const entry: RegistryEntry = {
  name: pkg.name,
  version,
  covroCommit: commit,
  covroCodex: pkg.covroCodex,
  covroChannel: channel === 'latest' ? 'stable' : channel,
};
metadata.versions[version] = entry;
metadata['dist-tags'][channel] = version;
write('registry/covro', metadata);
write(`registry/tags/${channel}`, entry);

if (dryRun) {
  console.log('dry run：已更新 registry，未创建 release');
  process.exit(0);
}

// Tag, release and asset.
const ref = await github(`/repos/${repository}/git/ref/tags/${tag}`);
if (ref.status === 404) {
  await github(`/repos/${repository}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/tags/${tag}`, sha: commit }),
  });
  console.log(`创建 tag ${tag}`);
} else {
  const existing = (await ref.json()) as { object?: { sha?: string } };
  if (existing.object?.sha && existing.object.sha !== commit)
    throw new Error(`${tag} 已存在但指向 ${existing.object.sha}，拒绝覆盖`);
}

let release = await github(`/repos/${repository}/releases/tags/${tag}`);
if (release.status === 404) {
  release = await github(`/repos/${repository}/releases`, {
    method: 'POST',
    body: JSON.stringify({
      tag_name: tag,
      name: tag,
      body: notes ?? `Covro fork build ${tag}\n\n- 源码提交 ${commit}\n- 分发渠道 ${channel}`,
      draft: false,
    }),
  });
}
const releaseData = (await release.json()) as { id: number };
const assetName = `covro-${version}.tgz`;
const assets = await github(`/repos/${repository}/releases/${releaseData.id}/assets`);
const existingAssets = (await assets.json()) as { id: number; name: string }[];
for (const asset of existingAssets) {
  if (asset.name === assetName)
    await github(`/repos/${repository}/releases/assets/${asset.id}`, { method: 'DELETE' });
}
const upload = await fetch(
  `${uploadBase}/repos/${repository}/releases/${releaseData.id}/assets?name=${encodeURIComponent(assetName)}`,
  {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/gzip',
      'user-agent': 'covro-fork-release',
    },
    body: readFileSync(tarball),
  },
);
if (!upload.ok) throw new Error(`附件上传失败：${upload.status} ${await upload.text()}`);
console.log(`已上传 ${assetName}`);

run('git', ['add', 'registry']);
if (run('git', ['status', '--porcelain', '--', 'registry'])) {
  run('git', ['commit', '-m', `chore(release): publish ${tag}`]);
  run('git', ['push', 'origin', 'HEAD:main']);
  console.log('已推送 registry 元数据');
}
rmSync(dist, { recursive: true, force: true });
console.log(`完成：https://github.com/${repository}/releases/tag/${tag}`);
