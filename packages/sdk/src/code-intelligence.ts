/** Zero-based line and UTF-16 character offset. */
export interface CodePosition {
  line: number;
  character: number;
}

export interface CodeLocation {
  path: string;
  position: CodePosition;
}

export interface CodeIntelligenceContext {
  directory: string;
  path: string;
  text: string;
  position: CodePosition;
}

export interface CodeIntelligenceProvider {
  supportedFileExtensions(): readonly string[];
  definition(context: CodeIntelligenceContext): Promise<CodeLocation[]>;
}
