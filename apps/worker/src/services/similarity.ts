/**
 * Tokenizes Latin words (length >= 2) and CJK character bigrams so overlap detection works
 * reliably across English, Chinese, and mixed queries without external embedding dependencies.
 */
export function tokenizeForSimilarity(text: string): Set<string> {
  const normalized = text.toLowerCase();
  const tokens = new Set<string>();

  // Latin/numeric words
  const latinMatches = normalized.match(/[a-z0-9_@#.-]{2,}/g) ?? [];
  for (const w of latinMatches) {
    tokens.add(w);
  }

  // CJK unigrams (for short proper nouns) & bigrams
  const cjkChunks = normalized.match(/[\u4e00-\u9fff]+/g) ?? [];
  for (const chunk of cjkChunks) {
    if (chunk.length === 1) {
      tokens.add(chunk);
      continue;
    }
    for (let i = 0; i < chunk.length - 1; i++) {
      tokens.add(chunk.slice(i, i + 2));
    }
  }

  return tokens;
}

export interface SimilarityCandidate {
  title: string;
  summary: string;
  entities?: string[];
  keywords?: string[];
}

export function scoreTopicSimilarity(
  query: string,
  candidate: SimilarityCandidate,
): { score: number; matchedTerms: string[] } {
  const queryTokens = tokenizeForSimilarity(query);
  if (queryTokens.size === 0) {
    return { score: 0, matchedTerms: [] };
  }

  const corpusText = [
    candidate.title,
    candidate.summary,
    ...(candidate.entities ?? []),
    ...(candidate.keywords ?? []),
  ].join(" ");
  const candidateTokens = tokenizeForSimilarity(corpusText);

  const matchedTerms: string[] = [];
  for (const token of queryTokens) {
    if (candidateTokens.has(token)) {
      matchedTerms.push(token);
    }
  }

  if (matchedTerms.length === 0) {
    return { score: 0, matchedTerms: [] };
  }

  // Blend query coverage (recall) and Jaccard similarity so specific sub-queries still match broader topics
  const recall = matchedTerms.length / queryTokens.size;
  const unionSize = new Set([...queryTokens, ...candidateTokens]).size;
  const jaccard = unionSize > 0 ? matchedTerms.length / unionSize : 0;
  const score = Math.round((recall * 0.7 + jaccard * 0.3) * 1000) / 1000;

  return { score, matchedTerms: matchedTerms.slice(0, 10) };
}
