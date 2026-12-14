import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { createCodeIntelligenceRegistry } from './registry.js';

const provider = (...extensions) => ({
  supportedFileExtensions: () => extensions,
  definition: async () => [],
});

describe('createCodeIntelligenceRegistry', () => {
  it('returns all matching providers without choosing a priority', () => {
    const registry = createCodeIntelligenceRegistry();
    const rust = provider('.rs');
    const typescript = provider('.ts', '.tsx');
    const declarations = provider('.d.ts');
    registry.register(rust);
    registry.register(typescript);
    registry.register(declarations);
    assert.deepEqual(registry.resolve('src/main.rs'), [rust]);
    assert.deepEqual(registry.resolve('src/main.TSX'), [typescript]);
    assert.deepEqual(registry.resolve('src/types.d.ts'), [typescript, declarations]);
    assert.deepEqual(registry.resolve('C:\\src\\main.rs'), [rust]);
    assert.deepEqual(registry.resolve('src.ts/README'), []);
    assert.deepEqual(registry.resolve('main.py'), []);
  });

  it('registers each instance once and stops returning removed providers', () => {
    const registry = createCodeIntelligenceRegistry();
    const rust = provider('.rs');
    registry.register(rust);
    registry.register(rust);
    assert.deepEqual(registry.resolve('main.rs'), [rust]);
    registry.unregister(rust);
    registry.unregister(rust);
    assert.deepEqual(registry.resolve('main.rs'), []);
  });

  it('ignores empty or malformed extensions', () => {
    const registry = createCodeIntelligenceRegistry();
    registry.register(provider('', '.', 'rs'));
    assert.deepEqual(registry.resolve('main.rs'), []);
  });
});
