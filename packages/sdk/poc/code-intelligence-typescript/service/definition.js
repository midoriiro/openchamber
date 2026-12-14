import path from 'node:path';
import { createRequire } from 'node:module';

const supported = new Set(['typescript', 'tsx', 'javascript', 'jsx']);
const inside = (directory, file) => {
  const relative = path.relative(directory, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

// Resolve TypeScript from the selected project. The installed extension runs with
// the user's privileges; use it only in projects whose dependencies are trusted.
export function findDefinitions(request) {
  const { directory, document, position } = request;
  if (!supported.has(document.languageId)) return [];
  const file = path.resolve(directory, document.path);
  if (!inside(directory, file)) throw new Error('Source path leaves the project.');
  const require = createRequire(path.join(directory, 'package.json'));
  let ts;
  try { ts = require('typescript'); }
  catch { throw new Error('Install TypeScript with the JavaScript LanguageService API in the project (for example TypeScript 5.x).'); }
  if (typeof ts.createLanguageService !== 'function') throw new Error('The project TypeScript package does not expose the JavaScript LanguageService API.');

  const nearest = ts.findConfigFile(path.dirname(file), ts.sys.fileExists, 'tsconfig.json')
    ?? ts.findConfigFile(path.dirname(file), ts.sys.fileExists, 'jsconfig.json');
  const config = nearest && inside(directory, nearest) ? nearest : null;
  const configDirectory = config ? path.dirname(config) : directory;
  let options = { allowJs: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ESNext };
  let fileNames = [file];
  if (config) {
    const loaded = ts.readConfigFile(config, ts.sys.readFile);
    if (loaded.error) throw new Error('Cannot read the TypeScript project configuration.');
    const parsed = ts.parseJsonConfigFileContent(loaded.config, ts.sys, configDirectory);
    options = parsed.options;
    fileNames = [...new Set([...parsed.fileNames, file])];
  }
  const host = {
    getScriptFileNames: () => fileNames,
    getScriptVersion: () => '0',
    getScriptSnapshot: (name) => {
      const content = path.resolve(name) === file ? document.text : ts.sys.readFile(name);
      return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
    },
    getCurrentDirectory: () => configDirectory,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
  };
  const service = ts.createLanguageService(host);
  try {
    const source = ts.createSourceFile(file, document.text, ts.ScriptTarget.Latest, true);
    const offset = source.getPositionOfLineAndCharacter(position.line, position.character);
    const definitions = service.getDefinitionAtPosition(file, offset) ?? [];
    const locations = [];
    const seen = new Set();
    for (const definition of definitions) {
      const target = path.resolve(definition.fileName);
      if (!inside(directory, target)) continue;
      const targetSource = service.getProgram()?.getSourceFile(definition.fileName);
      if (!targetSource) continue;
      const start = targetSource.getLineAndCharacterOfPosition(definition.textSpan.start);
      const end = targetSource.getLineAndCharacterOfPosition(definition.textSpan.start + definition.textSpan.length);
      const location = { path: path.relative(directory, target).split(path.sep).join('/'), range: { start, end } };
      const key = JSON.stringify(location);
      if (!seen.has(key)) {
        seen.add(key);
        locations.push(location);
      }
    }
    if (locations.length > 20) throw new Error('Too many definition targets.');
    return locations;
  } finally {
    service.dispose();
  }
}
