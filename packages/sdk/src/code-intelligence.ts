/** Zero-based line and UTF-16 character offset. */
export type CodePosition = {
  line: number;
  character: number;
};

export type CodeLocation = {
  /** Absolute path to the file. */
  filePath: string;
  position: CodePosition;
};

export type CodeIntelligenceContext = {
  /** Absolute path to the file. */
  filePath: string;
  position: CodePosition;
};

export interface CodeIntelligenceProvider {
  supportedFileExtensions(): readonly string[];
  definition(context: CodeIntelligenceContext): Promise<CodeLocation[]>;
}
