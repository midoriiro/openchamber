import { describe, expect, test } from 'bun:test';

import { CODE_INTELLIGENCE_TEXT_MAX, readCodeDefinitionRequest, readCodeDefinitionResult } from './code-intelligence.ts';
import { parseManifest } from './parse.ts';
import { requestedGuestCapabilities } from './manifest.ts';

const request = {
  v: 1, requestId: 'r1', method: 'definition',
  document: { path: 'src/main.ts', languageId: 'typescript', text: 'const x = "😀";\nrun();' },
  position: { line: 1, character: 2 },
};
const target = { path: 'src/run.ts', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } } };

describe('code intelligence provider', () => {
  test('accepts a service-only extension and requests project file access', () => {
    const result = parseManifest({ apiVersion: 1, contributes: {
      panel: { id: 'definition-provider', name: 'Definition Provider', icon: 'window' },
      service: { runtime: 'host', entry: 'service/main.js', provides: ['code-intelligence'] },
    } });
    expect(result.ok).toBe(true);
    if (result.ok) expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(expect.arrayContaining(['service', 'files']));
  });
  test('preserves the current editor buffer and rejects invalid positions and paths', () => {
    expect(readCodeDefinitionRequest(request)).toEqual(request);
    for (const path of ['../main.ts', '/main.ts', 'C:/main.ts', 'src/../main.ts', 'src\\main.ts']) {
      expect(readCodeDefinitionRequest({ ...request, document: { ...request.document, path } })).toBeNull();
    }
    expect(readCodeDefinitionRequest({ ...request, position: { line: 1, character: 99 } })).toBeNull();
    expect(readCodeDefinitionRequest({ ...request, position: { line: 9, character: 0 } })).toBeNull();
    expect(readCodeDefinitionRequest({ ...request, document: { ...request.document, text: 'x'.repeat(CODE_INTELLIGENCE_TEXT_MAX + 1) } })).toBeNull();
  });
  test('keeps empty success distinct from provider failure and rejects invalid targets', () => {
    const result = { requestId: 'r1', ok: true, data: { locations: [target] } };
    expect(readCodeDefinitionResult(result)).toEqual(result);
    expect(readCodeDefinitionResult({ ...result, data: { locations: [] } })).toEqual({ ...result, data: { locations: [] } });
    const error = { requestId: 'r1', ok: false, error: { code: 'FAILED', message: 'Unavailable' } };
    expect(readCodeDefinitionResult(error)).toEqual(error);
    expect(readCodeDefinitionResult({ ...result, data: { locations: [{ ...target, path: '../secret' }] } })).toBeNull();
    expect(readCodeDefinitionResult({ ...result, data: { locations: [{ ...target, range: { start: target.range.end, end: target.range.start } }] } })).toBeNull();
    expect(readCodeDefinitionResult({ ...result, data: { locations: Array.from({ length: 21 }, () => target) } })).toBeNull();
  });
});
