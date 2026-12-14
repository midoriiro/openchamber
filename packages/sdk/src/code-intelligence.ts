/** Zero-based line and UTF-16 character offset. */
export type CodePosition = {
  line: number;
  character: number;
};

export type CodeLocation = {
  path: string;
  position: CodePosition;
};

export type CodeIntelligenceContext = {
  directory: string;
  path: string;
  position: CodePosition;
};

export interface CodeIntelligenceProvider {
  supportedFileExtensions(): readonly string[];
  definition(context: CodeIntelligenceContext): Promise<CodeLocation[]>;
}
