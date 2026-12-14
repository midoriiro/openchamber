import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { findDefinitions } from './definition.js';

const require = createRequire(import.meta.url);

test('resolves a real cross-file definition from the unsaved editor buffer', () => {
  const typescriptPackage = process.env.POC_TYPESCRIPT_PACKAGE
    ?? path.dirname(require.resolve('typescript/package.json'));
  const directory = mkdtempSync(path.join(os.tmpdir(), 'openchamber-code-intelligence-'));
  try {
    mkdirSync(path.join(directory, 'node_modules'));
    symlinkSync(typescriptPackage, path.join(directory, 'node_modules', 'typescript'), 'junction');
    writeFileSync(path.join(directory, 'package.json'), '{"type":"module"}');
    writeFileSync(path.join(directory, 'run.ts'), 'export function run() { return 42; }\n');
    writeFileSync(path.join(directory, 'main.ts'), 'export const original = 1;\n');

    const request = {
      directory,
      document: { path: 'main.ts', languageId: 'typescript', text: "import { run } from './run.js';\nrun();\n" },
      position: { line: 1, character: 1 },
    };
    assert.deepEqual(findDefinitions(request), [{
      path: 'run.ts',
      range: { start: { line: 0, character: 16 }, end: { line: 0, character: 19 } },
    }]);
    assert.deepEqual(findDefinitions({
      ...request, document: { ...request.document, text: 'unknown();' }, position: { line: 0, character: 2 },
    }), []);
    assert.deepEqual(findDefinitions({ ...request, document: { ...request.document, languageId: 'rust' } }), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
