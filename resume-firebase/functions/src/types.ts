export interface ReviewResponse {
  model: string;
  review: string;
  summary: string;
  stats: {
    wordCount: number;
    characterCount: number;
  };
  extractedTextPreview: string;
}
