// eslint-disable-next-line @typescript-eslint/no-require-imports
const fileType = require("file-type");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mammoth = require("mammoth");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require("pdf-parse");
import { ReviewResponse } from "./types";

const MODEL_NAME =
  "mistralai/Mixtral-8x7B-Instruct-v0.1 (Hugging Face Inference)";
const MAX_PROMPT_CHARS = 18_000;

// ──────────────────────────────────────────────
//  Public entry point
// ──────────────────────────────────────────────

export async function reviewResume(
  buffer: Buffer,
  originalName: string,
  mimetype: string,
  targetRole?: string,
): Promise<ReviewResponse> {
  const extracted = await extractText(buffer, originalName, mimetype);
  const trimmedForPrompt = extracted.slice(0, MAX_PROMPT_CHARS);
  const review = await generateReview(trimmedForPrompt, targetRole);

  return {
    model: review.model,
    review: review.text,
    summary: buildLocalSummary(extracted, targetRole),
    stats: {
      wordCount: countWords(extracted),
      characterCount: extracted.length,
    },
    extractedTextPreview: extracted.slice(0, 3000),
  };
}

// ──────────────────────────────────────────────
//  Text extraction
// ──────────────────────────────────────────────

async function extractText(
  buffer: Buffer,
  originalName: string,
  mimetype: string,
): Promise<string> {
  if (!buffer?.length) {
    throw new Error("No file buffer provided");
  }

  const detected = await fileType.fileTypeFromBuffer(buffer);
  const mime = detected?.mime ?? mimetype;

  if (mime?.includes("pdf")) {
    return parsePdf(buffer);
  }

  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime?.includes("msword") ||
    originalName.toLowerCase().endsWith(".docx")
  ) {
    return parseDocx(buffer);
  }

  throw new Error("Only PDF or DOCX files are supported");
}

async function parsePdf(buffer: Buffer): Promise<string> {
  try {
    const { text } = await pdfParse(buffer);
    return text.trim();
  } catch {
    throw new Error("Could not read PDF content");
  }
}

async function parseDocx(buffer: Buffer): Promise<string> {
  try {
    const { value } = await mammoth.extractRawText({ buffer });
    return value.trim();
  } catch {
    throw new Error("Could not read DOCX content");
  }
}

// ──────────────────────────────────────────────
//  AI review generation
// ──────────────────────────────────────────────

async function generateReview(
  resumeText: string,
  targetRole?: string,
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.HF_API_KEY;

  if (!apiKey) {
    return {
      model: "local-heuristic (set HF_API_KEY for AI review)",
      text: fallbackReview(resumeText, targetRole),
    };
  }

  const prompt = buildPrompt(resumeText, targetRole);

  const response = await fetch(
    "https://api-inference.huggingface.co/models/mistralai/Mixtral-8x7B-Instruct-v0.1",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: prompt,
        parameters: {
          max_new_tokens: 800,
          temperature: 0.3,
          return_full_text: false,
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`AI model request failed (${response.status})`);
  }

  const body = (await response.json()) as
    | { generated_text?: string }
    | Array<{ generated_text?: string }>;

  const generatedText = Array.isArray(body)
    ? body[0]?.generated_text
    : body?.generated_text;

  if (!generatedText) {
    throw new Error("AI model returned empty result");
  }

  return { model: MODEL_NAME, text: generatedText.trim() };
}

// ──────────────────────────────────────────────
//  Prompt building & helpers
// ──────────────────────────────────────────────

function buildPrompt(resumeText: string, targetRole?: string): string {
  const goal = targetRole
    ? ` for a ${targetRole} role`
    : " for a professional role";

  return [
    "You are a senior technical recruiter and hiring manager.",
    `Review the following resume${goal}.`,
    "Respond with a concise, professional review including:",
    "- 5 bullet professional summary statements.",
    "- Top strengths with evidence.",
    "- Gaps or risks and how to address them.",
    "- ATS keywords to add.",
    "- 3–5 actionable edits with examples.",
    "Resume text:",
    '"""',
    resumeText,
    '"""',
  ].join("\n");
}

function fallbackReview(resumeText: string, targetRole?: string): string {
  const wc = countWords(resumeText);
  const headline = targetRole
    ? `Manual quick-take for ${targetRole}`
    : "Manual quick-take";

  return [
    `${headline} (set HF_API_KEY for AI-generated review)`,
    `Detected length: ~${wc} words.`,
    "Suggested prompt to use with your preferred LLM:",
    buildPrompt(resumeText.slice(0, MAX_PROMPT_CHARS), targetRole),
  ].join("\n\n");
}

function buildLocalSummary(text: string, targetRole?: string): string {
  const wc = countWords(text);
  return [
    `Parsed resume for ${targetRole ?? "unspecified role"}.`,
    `Extracted ~${wc} words.`,
    "AI review produced above.",
  ].join(" ");
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
