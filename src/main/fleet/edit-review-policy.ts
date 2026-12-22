export type CriticalEditReason = 'automation' | 'package' | 'build' | 'script';

const packageFiles = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml',
  'pnpm-workspace.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb',
  '.npmrc', '.yarnrc', '.yarnrc.yml', '.pnpmfile.cjs',
  'pyproject.toml', 'poetry.lock', 'uv.lock', 'cargo.toml', 'cargo.lock',
  'go.mod', 'go.sum', 'go.work',
  'pipfile', 'pipfile.lock', 'setup.py', 'setup.cfg', 'pip.conf', 'pip.ini',
  'gemfile', 'gemfile.lock', 'composer.json', 'composer.lock', 'pom.xml',
  'deno.json', 'deno.jsonc', 'deno.lock', 'bunfig.toml', 'nuget.config', 'packages.config', 'packages.lock.json',
  'libs.versions.toml', '.pnpmfile.js', '.pnpmfile.mjs', '.yarnrc.js',
]);

const automationFiles = new Set([
  '.gitlab-ci.yml', 'jenkinsfile', '.travis.yml', 'azure-pipelines.yml', 'azure-pipelines.yaml', 'bitbucket-pipelines.yml',
  'appveyor.yml', '.appveyor.yml', '.drone.yml', '.woodpecker.yml', 'lefthook.yml', '.lefthook.yml',
  '.pre-commit-config.yaml', '.lintstagedrc', '.lintstagedrc.json',
]);

const buildFiles = new Set([
  'gnumakefile', 'justfile', 'rakefile', 'taskfile.yml', 'taskfile.yaml', 'meson.build', 'build.rs', 'build.xml', 'build.zig',
  'workspace.bazel', 'module.bazel', 'build.bazel', 'containerfile', 'global.json', 'directory.build.props', 'directory.build.targets',
  'directory.packages.props', 'mvnw', 'mvnw.cmd',
]);

/**
 * Extra review reasons only. Feed workspace-validated relative file paths, not
 * paths supplied by a model. An absent reason is not permission to edit and
 * never overrides existing always-review rules or workspace checks.
 */
export function criticalEditReason(path: string): CriticalEditReason | undefined {
  if (typeof path !== 'string' || /[\u0000-\u001f:<>|"*?]/.test(path)) return;
  const parts = path.replaceAll('\\', '/').toLowerCase().split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[ .]$/.test(part))) return;
  const name = parts[parts.length - 1];
  const folders = parts.slice(0, -1);

  if (folders.some((part, index) =>
    (part === '.github' && ['workflows', 'actions', 'scripts'].includes(folders[index + 1])) ||
    ['.buildkite', '.circleci', '.husky', '.devcontainer', '.woodpecker'].includes(part)) ||
    automationFiles.has(name)) return 'automation';

  if (packageFiles.has(name) || /^requirements(?:[-_.][\w.-]+)?\.(?:txt|in)$/.test(name) || /\.gemspec$/.test(name)) return 'package';

  if (buildFiles.has(name) || /\.(?:mk|(?:cs|fs|vb|vcx)proj|props|targets|sln|slnx|cmake|gradle(?:\.kts)?)$/.test(name) ||
      /^(?:docker-)?compose(?:\.[\w-]+)*\.ya?ml$/.test(name) || folders.includes('buildsrc') || /^(?:dockerfile(?:\..+)?|makefile|cmakelists\.txt|gradlew(?:\.bat)?|gradle-wrapper\.(?:jar|properties)|(?:build|settings)\.gradle(?:\.kts)?|gradle\.properties)$/.test(name) ||
      /^(?:(?:[^.]+\.)?tsconfig(?:\.[\w-]+)*\.json|(?:vite|vitest|webpack|rollup|esbuild|electron\.vite|rspack|tsup|next|nuxt|svelte|astro|metro|babel|postcss|tailwind|eslint|prettier|jest|playwright|cypress|lint-staged)\.config\.(?:[cm]?[jt]s|json)|electron-builder\.(?:ya?ml|json|json5|toml|[cm]?js))$/.test(name)) return 'build';

  if (folders.includes('scripts') || /\.(?:sh|bash|zsh|fish|cmd|bat|ps1|psm1)$/.test(name)) return 'script';
}
