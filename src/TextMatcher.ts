import { performance } from 'node:perf_hooks';
import type { MatchResult, TextMatcherOptions } from './types';

const DEFAULT_STOP_WORDS: ReadonlySet<string> = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'was',
  'were',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'and',
  'or',
  'but',
  'it',
  'this',
  'that',
]);

const DEFAULT_SHORT_EXACT_THRESHOLD = 1000;
const DEFAULT_SHINGLE_SIZE = 5;

/**
 * Compares two strings and returns a similarity MatchResult.
 *
 * Score is the average of two strategies:
 *   - exact:        character-level similarity on normalized text.
 *                   Levenshtein ratio for short inputs (<= shortExactThreshold);
 *                   character n-gram (shingle) Jaccard for longer inputs so we
 *                   stay linear in input size. Both are character-level.
 *   - tokenOverlap: Jaccard similarity over stop-word-filtered token sets.
 */
export class TextMatcher {
  readonly #stopWords: ReadonlySet<string>;
  readonly #shortExactThreshold: number;
  readonly #shingleSize: number;

  constructor(options: TextMatcherOptions = {}) {
    this.#stopWords = options.stopWords ? new Set(options.stopWords) : DEFAULT_STOP_WORDS;
    this.#shortExactThreshold = options.shortExactThreshold ?? DEFAULT_SHORT_EXACT_THRESHOLD;
    this.#shingleSize = options.shingleSize ?? DEFAULT_SHINGLE_SIZE;
  }

  compare(source: string, candidate: string): MatchResult {
    const start = performance.now();

    if (typeof source !== 'string' || typeof candidate !== 'string') {
      return this.#emptyResult(start);
    }

    const normSource = this.#normalize(source);
    const normCandidate = this.#normalize(candidate);

    // Spec: empty inputs must not throw and must return score 0.
    if (normSource.length === 0 || normCandidate.length === 0) {
      return this.#emptyResult(start);
    }

    // Spec: identical strings (after normalization) produce score 1.0.
    if (normSource === normCandidate) {
      const tokens = this.#tokenize(normSource);
      const deduped = Array.from(new Set(tokens));
      return {
        score: 1.0,
        strategies: { exact: 1.0, tokenOverlap: 1.0 },
        matchedTokens: deduped,
        processingMs: performance.now() - start,
      };
    }

    const exact = this.#exactSimilarity(normSource, normCandidate);

    const sourceTokens = this.#tokenize(normSource);
    const candidateTokens = this.#tokenize(normCandidate);
    const sourceSet = new Set(sourceTokens);
    const candidateSet = new Set(candidateTokens);

    const tokenOverlap = this.#jaccard(sourceSet, candidateSet);
    const matchedTokens = this.#intersection(sourceSet, candidateSet);

    const score = (exact + tokenOverlap) / 2;

    return {
      score,
      strategies: { exact, tokenOverlap },
      matchedTokens,
      processingMs: performance.now() - start,
    };
  }

  #emptyResult(start: number): MatchResult {
    return {
      score: 0,
      strategies: { exact: 0, tokenOverlap: 0 },
      matchedTokens: [],
      processingMs: performance.now() - start,
    };
  }

  #normalize(s: string): string {
    return s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  #tokenize(normalized: string): string[] {
    if (normalized.length === 0) return [];
    const out: string[] = [];
    for (const tok of normalized.split(' ')) {
      if (tok.length === 0) continue;
      if (this.#stopWords.has(tok)) continue;
      out.push(tok);
    }
    return out;
  }

  #intersection(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    const out: string[] = [];
    for (const tok of small) {
      if (large.has(tok)) out.push(tok);
    }
    return out;
  }

  #jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    if (a.size === 0 && b.size === 0) return 0;
    let intersection = 0;
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    for (const item of small) {
      if (large.has(item)) intersection += 1;
    }
    const union = a.size + b.size - intersection;
    return union === 0 ? 0 : intersection / union;
  }

  #exactSimilarity(a: string, b: string): number {
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 0;

    if (maxLen <= this.#shortExactThreshold) {
      const dist = this.#levenshtein(a, b);
      return 1 - dist / maxLen;
    }

    return this.#shingleJaccard(a, b, this.#shingleSize);
  }

  /**
   * Two-row Levenshtein DP. O(n*m) time, O(min(n,m)) space.
   * Only used for inputs at or below shortExactThreshold.
   */
  #levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;

    // Ensure b is the shorter string so the row arrays stay small.
    if (a.length < b.length) {
      const tmp = a;
      a = b;
      b = tmp;
    }

    const n = a.length;
    const m = b.length;
    let prev = new Uint32Array(m + 1);
    let curr = new Uint32Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;

    for (let i = 1; i <= n; i++) {
      curr[0] = i;
      const ai = a.charCodeAt(i - 1);
      for (let j = 1; j <= m; j++) {
        const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
        // prev[j-1], prev[j], curr[j-1] are all defined for j in [1,m].
        const del = (prev[j] as number) + 1;
        const ins = (curr[j - 1] as number) + 1;
        const sub = (prev[j - 1] as number) + cost;
        let min = del < ins ? del : ins;
        if (sub < min) min = sub;
        curr[j] = min;
      }
      const swap = prev;
      prev = curr;
      curr = swap;
    }

    return prev[m] as number;
  }

  /**
   * Character n-gram (shingle) Jaccard similarity. O(n+m) time/space.
   * Used for longer inputs where Levenshtein O(n*m) is too expensive.
   */
  #shingleJaccard(a: string, b: string, k: number): number {
    const shinglesA = this.#shingles(a, k);
    const shinglesB = this.#shingles(b, k);
    if (shinglesA.size === 0 && shinglesB.size === 0) return 0;

    let intersection = 0;
    const [small, large] =
      shinglesA.size <= shinglesB.size ? [shinglesA, shinglesB] : [shinglesB, shinglesA];
    for (const s of small) {
      if (large.has(s)) intersection += 1;
    }
    const union = shinglesA.size + shinglesB.size - intersection;
    return union === 0 ? 0 : intersection / union;
  }

  #shingles(s: string, k: number): Set<string> {
    const out = new Set<string>();
    if (s.length < k) {
      if (s.length > 0) out.add(s);
      return out;
    }
    for (let i = 0; i <= s.length - k; i++) {
      out.add(s.slice(i, i + k));
    }
    return out;
  }
}

export default TextMatcher;

// CJS interop: support `const TextMatcher = require('./TextMatcher')`
// alongside the ES `import TextMatcher from './TextMatcher'`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(module.exports as any) = TextMatcher;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(module.exports as any).default = TextMatcher;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(module.exports as any).TextMatcher = TextMatcher;
