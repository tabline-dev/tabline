import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import { bundledPackages, bundlePty, refuseUnreleasablePty } from './bundled-pty.ts';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));

const programEntries = ['packages/cli/src/main.ts', 'packages/server/src/tour-session.ts'];

const packagesWithRuntimeDependencies = ['cli', 'core', 'server', 'relay'];

const repositoryOnlyFields = ['private', 'workspaces', 'scripts', 'devDependencies'];

const copiedAsIs = [
  'LICENSE',
  'README.md',
  'plugin',
  '.claude-plugin',
  'packages/relay/package.json',
  'packages/relay/src',
  'packages/server/src/relay-deploy/templates',
];

const relaySource = /^packages\/relay\/src\//;

export interface ReleaseFolders {
  readonly output: string;
  readonly webBuild: string;
}

type Manifest = Record<string, unknown>;

export async function buildRelease({ output, webBuild }: ReleaseFolders): Promise<void> {
  if (!existsSync(join(webBuild, 'index.html'))) {
    throw new Error(`No board build in ${webBuild}; run npm run build first`);
  }
  rmSync(output, { recursive: true, force: true });
  await bundlePrograms(output);
  for (const path of copiedAsIs) {
    cpSync(join(repositoryRoot, path), join(output, path), { recursive: true });
  }
  cpSync(webBuild, join(output, 'packages/web/dist'), { recursive: true });
  bundlePty(repositoryRoot, output);
  writeFileSync(join(output, 'package.json'), `${JSON.stringify(releaseManifest(), null, 2)}\n`);
}

async function bundlePrograms(output: string): Promise<void> {
  await build({
    cwd: repositoryRoot,
    input: programEntries.map((entry) => join(repositoryRoot, entry)),
    platform: 'node',
    external: isOutsidePackage,
    output: {
      dir: output,
      format: 'esm',
      preserveModules: true,
      preserveModulesRoot: repositoryRoot,
      entryFileNames: (chunk) => `${chunk.name.replace(relaySource, 'packages/relay/bundled/')}.js`,
    },
  });
}

function isOutsidePackage(id: string): boolean {
  if (id.startsWith('.') || id.startsWith('/') || id.startsWith('@tracker/')) return false;
  return isBuiltin(id) || /^[@a-z]/.test(id);
}

function releaseManifest(): Manifest {
  const manifest = readManifest(repositoryRoot);
  const released = Object.fromEntries(
    Object.entries(manifest).filter(([field]) => !repositoryOnlyFields.includes(field)),
  );
  return {
    ...released,
    dependencies: runtimeDependencies(),
    bundleDependencies: [...bundledPackages],
  };
}

function runtimeDependencies(): Record<string, string> {
  const dependencies: Record<string, string> = {};
  for (const name of packagesWithRuntimeDependencies) {
    const declared = readManifest(join(repositoryRoot, 'packages', name))['dependencies'] ?? {};
    for (const [dependency, version] of Object.entries(declared as Record<string, string>)) {
      if (dependency.startsWith('@tracker/')) continue;
      const earlier = dependencies[dependency];
      if (earlier !== undefined && earlier !== version) {
        throw new Error(`${dependency} is wanted at both ${earlier} and ${version}`);
      }
      dependencies[dependency] = version;
    }
  }
  return Object.fromEntries(
    Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function readManifest(folder: string): Manifest {
  return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Manifest;
}

if (import.meta.main) {
  const output = join(repositoryRoot, 'dist/tabline');
  await buildRelease({ output, webBuild: join(repositoryRoot, 'packages/web/dist') });
  refuseUnreleasablePty(output);
}
