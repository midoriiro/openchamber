export const CODE_INTELLIGENCE_PATH = '/code-intelligence/definition';
export const CODE_INTELLIGENCE_TEXT_MAX = 100_000;
const LOCATIONS_MAX = 20;

export type CodePosition = { line: number; character: number };
export type CodeRange = { start: CodePosition; end: CodePosition };
export type CodeLocation = { path: string; range: CodeRange };

export type CodeDefinitionRequest = {
  v: 1;
  requestId: string;
  method: 'definition';
  document: { path: string; languageId: string; text: string };
  position: CodePosition;
};

export type CodeDefinitionServiceRequest = CodeDefinitionRequest & { directory: string };

export type CodeDefinitionResult =
  | { requestId: string; ok: true; data: { locations: CodeLocation[] } }
  | { requestId: string; ok: false; error: { code: string; message: string } };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;
const index = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export const isCodeIntelligencePath = (value: unknown): value is string =>
  boundedText(value, 4096) && !value.startsWith('~') && !/[:\\\u0000]/.test(value)
  && value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

const readPosition = (value: unknown): CodePosition | null =>
  record(value) && index(value.line) && index(value.character)
    ? { line: value.line, character: value.character }
    : null;

const ordered = (start: CodePosition, end: CodePosition): boolean =>
  start.line < end.line || (start.line === end.line && start.character <= end.character);

export const isCodePositionInText = (position: CodePosition, text: string): boolean => {
  const lines = text.split(/\r\n|\r|\n/);
  const line = lines[position.line];
  return line !== undefined && position.character <= line.length;
};

export const readCodeDefinitionRequest = (value: unknown): CodeDefinitionRequest | null => {
  if (!record(value) || value.v !== 1 || value.method !== 'definition' || !boundedText(value.requestId, 128)) return null;
  const document = value.document;
  const position = readPosition(value.position);
  if (!record(document) || !isCodeIntelligencePath(document.path)
    || !boundedText(document.languageId, 128) || typeof document.text !== 'string'
    || document.text.length > CODE_INTELLIGENCE_TEXT_MAX
    || !position || !isCodePositionInText(position, document.text)) return null;
  return {
    v: 1, method: 'definition', requestId: value.requestId,
    document: { path: document.path, languageId: document.languageId, text: document.text }, position,
  };
};

export const readCodeDefinitionResult = (value: unknown): CodeDefinitionResult | null => {
  if (!record(value) || !boundedText(value.requestId, 128)) return null;
  if (value.ok === false && record(value.error)
    && boundedText(value.error.code, 128) && boundedText(value.error.message, 1024)) {
    return { requestId: value.requestId, ok: false, error: { code: value.error.code, message: value.error.message } };
  }
  if (value.ok !== true || !record(value.data)
    || !Array.isArray(value.data.locations) || value.data.locations.length > LOCATIONS_MAX) return null;
  const locations: CodeLocation[] = [];
  for (const location of value.data.locations) {
    if (!record(location) || !isCodeIntelligencePath(location.path) || !record(location.range)) return null;
    const start = readPosition(location.range.start);
    const end = readPosition(location.range.end);
    if (!start || !end || !ordered(start, end)) return null;
    locations.push({ path: location.path, range: { start, end } });
  }
  return { requestId: value.requestId, ok: true, data: { locations } };
};
