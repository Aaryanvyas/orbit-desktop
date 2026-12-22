import { expect, it } from 'vitest';
import { checkFiles } from '../src/main/fleet/lead-check';

// No repository here, so package scripts can't be read and only names and commands count.
const found = (changed: string[], commands: string[] = []) => checkFiles('Z:/missing', 'HEAD', commands, changed);

it('finds tests, build and package files and named scripts, and leaves ordinary source alone', async () => {
  const relied = ['test/a.md', 'src/view.test.tsx', 'pkg/server_test.go', 'tests/test_api.py', 'app/src/androidTest/A.kt', 'src/ReceiptTest.java', 'src/__snapshots__/a.snap',
    'package.json', 'pnpm-lock.yaml', 'vitest.config.ts', 'app/build.gradle.kts', 'scripts/check.mjs', '.github/workflows/ci.yml', '.eslintrc.json', 'pytest.ini'];
  const plain = ['src/view.tsx', 'src/latest.ts', 'src/contest.js', 'src/Latest.java', 'docs/testing.md', 'src/inspector.ts'];
  expect(await found([...relied, ...plain])).toEqual(relied);
  expect(await found(['tools/run.js', 'tools/other.js'], ['node .\\tools\\run.js'])).toEqual(['tools/run.js']);
});
