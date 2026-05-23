export interface MatchStrategies {
  exact: number;
  tokenOverlap: number;
}

export interface MatchResult {
  score: number;
  strategies: MatchStrategies;
  matchedTokens: readonly string[];
  processingMs: number;
}

export interface TextMatcherOptions {
  stopWords?: Iterable<string>;
  shortExactThreshold?: number;
  shingleSize?: number;
}
