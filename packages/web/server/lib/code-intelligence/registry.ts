import type { CodeIntelligenceProvider } from '@openchamber/sdk';

export function createCodeIntelligenceRegistry() {
  const providers = new Set<CodeIntelligenceProvider>();

  return {
    register(provider: CodeIntelligenceProvider): void {
      providers.add(provider);
    },
    unregister(provider: CodeIntelligenceProvider): void {
      providers.delete(provider);
    },
    resolve(path: string): CodeIntelligenceProvider[] {
      const fileName = (path.split(/[\\/]/).pop() ?? '').toLowerCase();
      return [...providers].filter((provider) => provider.supportedFileExtensions().some(
        (extension) => extension.length > 1 && extension.startsWith('.') && fileName.endsWith(extension.toLowerCase()),
      ));
    },
  };
}
