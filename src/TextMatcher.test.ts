import { TextMatcher } from './TextMatcher';

describe('TextMatcher', () => {
  const matcher = new TextMatcher();

  describe('identical inputs', () => {
    it('produces score 1.0 for identical strings', () => {
      const result = matcher.compare('Hello world', 'Hello world');
      expect(result.score).toBe(1.0);
      expect(result.strategies.exact).toBe(1.0);
      expect(result.strategies.tokenOverlap).toBe(1.0);
    });

    it('produces score 1.0 when only punctuation/case differs', () => {
      const result = matcher.compare('Hello, World!', 'hello world');
      expect(result.score).toBe(1.0);
    });
  });

  describe('unrelated inputs', () => {
    it('produces score below 0.3 for completely unrelated strings', () => {
      const result = matcher.compare(
        'quantum mechanics describes subatomic particles',
        'baking bread requires flour yeast water salt',
      );
      expect(result.score).toBeLessThan(0.3);
    });
  });

  describe('near-duplicate inputs', () => {
    it('produces score above 0.7 when one word changes in a sentence', () => {
      const source = 'The quick brown fox jumps over the lazy dog every morning';
      const candidate = 'The quick brown fox leaps over the lazy dog every morning';
      const result = matcher.compare(source, candidate);
      expect(result.score).toBeGreaterThan(0.7);
    });
  });

  describe('empty inputs', () => {
    it('does not throw on empty source', () => {
      expect(() => matcher.compare('', 'hello')).not.toThrow();
      expect(matcher.compare('', 'hello').score).toBe(0);
    });

    it('does not throw on empty candidate', () => {
      expect(() => matcher.compare('hello', '')).not.toThrow();
      expect(matcher.compare('hello', '').score).toBe(0);
    });

    it('does not throw on both empty', () => {
      expect(() => matcher.compare('', '')).not.toThrow();
      expect(matcher.compare('', '').score).toBe(0);
    });

    it('does not throw on whitespace-only inputs', () => {
      expect(() => matcher.compare('   ', '\t\n')).not.toThrow();
      expect(matcher.compare('   ', '\t\n').score).toBe(0);
    });
  });

  describe('stop words', () => {
    it('excludes stop words from matchedTokens', () => {
      const result = matcher.compare(
        'the cat is on the mat',
        'the dog is on the mat',
      );
      for (const stop of ['the', 'is', 'on', 'a', 'an']) {
        expect(result.matchedTokens).not.toContain(stop);
      }
      expect(result.matchedTokens).toEqual(expect.arrayContaining(['mat']));
    });

    it('supports a custom stop word list', () => {
      const custom = new TextMatcher({ stopWords: ['cat'] });
      const result = custom.compare('cat sits here', 'cat sits there');
      expect(result.matchedTokens).not.toContain('cat');
      expect(result.matchedTokens).toContain('sits');
    });
  });

  describe('MatchResult shape', () => {
    it('returns the expected shape with correct types', () => {
      const result = matcher.compare('apple banana cherry', 'apple banana date');
      expect(typeof result.score).toBe('number');
      expect(typeof result.strategies.exact).toBe('number');
      expect(typeof result.strategies.tokenOverlap).toBe('number');
      expect(Array.isArray(result.matchedTokens)).toBe(true);
      expect(typeof result.processingMs).toBe('number');
      expect(result.processingMs).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(result.processingMs)).toBe(true);
    });

    it('deduplicates matchedTokens', () => {
      const result = matcher.compare('apple apple banana', 'apple banana banana');
      const unique = new Set(result.matchedTokens);
      expect(unique.size).toBe(result.matchedTokens.length);
    });
  });

  describe('tiered exact strategy', () => {
    it('handles inputs just under the short threshold', () => {
      const matcherSmall = new TextMatcher({ shortExactThreshold: 100, shingleSize: 5 });
      const s = 'a'.repeat(80);
      const result = matcherSmall.compare(s, s);
      expect(result.score).toBe(1.0);
    });

    it('handles inputs just over the short threshold using shingles', () => {
      const matcherSmall = new TextMatcher({ shortExactThreshold: 100, shingleSize: 5 });
      const s = ('lorem ipsum dolor sit amet '.repeat(20)).trim();
      expect(s.length).toBeGreaterThan(100);
      const result = matcherSmall.compare(s, s);
      expect(result.score).toBe(1.0);
    });

    it('produces high score for near-duplicate long inputs', () => {
      const matcherSmall = new TextMatcher({ shortExactThreshold: 100, shingleSize: 5 });
      const base = 'lorem ipsum dolor sit amet consectetur adipiscing elit '.repeat(20);
      const modified = base.replace('lorem', 'xxxxx');
      const result = matcherSmall.compare(base, modified);
      expect(result.score).toBeGreaterThan(0.7);
    });

    it('produces low score for unrelated long inputs', () => {
      const matcherSmall = new TextMatcher({ shortExactThreshold: 100, shingleSize: 5 });
      const a = 'lorem ipsum dolor sit amet consectetur adipiscing elit '.repeat(20);
      const b = 'completely different words appear here nothing in common between texts '.repeat(20);
      const result = matcherSmall.compare(a, b);
      expect(result.score).toBeLessThan(0.3);
    });

    it('handles very large near-duplicate inputs in reasonable time', () => {
      const base = 'the quick brown fox jumps over the lazy dog '.repeat(2500); // ~110k chars
      const modified = base.replace('quick', 'sleepy');
      const start = Date.now();
      const result = matcher.compare(base, modified);
      const elapsed = Date.now() - start;
      expect(result.score).toBeGreaterThan(0.7);
      expect(elapsed).toBeLessThan(1000);
    });
  });

  describe('score bounds', () => {
    it('produces scores in [0, 1]', () => {
      const cases: Array<[string, string]> = [
        ['', ''],
        ['a', ''],
        ['a', 'b'],
        ['hello world', 'world hello'],
        ['one two three', 'four five six'],
      ];
      for (const [a, b] of cases) {
        const r = matcher.compare(a, b);
        expect(r.score).toBeGreaterThanOrEqual(0);
        expect(r.score).toBeLessThanOrEqual(1);
        expect(r.strategies.exact).toBeGreaterThanOrEqual(0);
        expect(r.strategies.exact).toBeLessThanOrEqual(1);
        expect(r.strategies.tokenOverlap).toBeGreaterThanOrEqual(0);
        expect(r.strategies.tokenOverlap).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('non-string inputs', () => {
    it('returns score 0 for null source', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(matcher.compare(null as any, 'hello').score).toBe(0);
    });

    it('returns score 0 for undefined candidate', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(matcher.compare('hello', undefined as any).score).toBe(0);
    });

    it('returns score 0 for numeric inputs', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(matcher.compare(42 as any, 42 as any).score).toBe(0);
    });
  });

  describe('custom shingle size', () => {
    it('accepts a custom shingle size and still scores identical inputs as 1.0', () => {
      const m = new TextMatcher({ shingleSize: 3, shortExactThreshold: 0 });
      const s = 'the quick brown fox';
      expect(m.compare(s, s).score).toBe(1.0);
    });
  });
});
