import {
	BadRequestException,
	Injectable,
	InternalServerErrorException,
} from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import { ReviewResponse } from './dto/review-response.dto';

@Injectable()
export class PdfService {
	private readonly modelName =
		'mistralai/Mixtral-8x7B-Instruct-v0.1 (Hugging Face Inference)';
	private readonly maxPromptCharacters = 18000;

	async reviewResume(
		file: Express.Multer.File,
		targetRole?: string,
	): Promise<ReviewResponse> {
		const extracted = await this.extractText(file);
		const trimmedForPrompt = extracted.slice(0, this.maxPromptCharacters);
		const review = await this.generateReview(trimmedForPrompt, targetRole);

		return {
			model: review.model,
			review: review.text,
			summary: this.buildLocalSummary(extracted, targetRole),
			stats: {
				wordCount: this.countWords(extracted),
				characterCount: extracted.length,
			},
			extractedTextPreview: extracted.slice(0, 3000),
		};
	}

	private async extractText(file: Express.Multer.File): Promise<string> {
		if (!file?.buffer?.length) {
			throw new BadRequestException('No file buffer provided');
		}

		const detected = await fileTypeFromBuffer(file.buffer);
		const mime = detected?.mime ?? file.mimetype;

		if (mime?.includes('pdf')) {
			return this.parsePdf(file.buffer);
		}

		if (
			mime ===
				'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
			mime?.includes('msword') ||
			file.originalname.toLowerCase().endsWith('.docx')
		) {
			return this.parseDocx(file.buffer);
		}

		throw new BadRequestException('Only PDF or DOCX files are supported');
	}

	private async parsePdf(buffer: Buffer): Promise<string> {
		try {
			const { text } = await pdfParse(buffer);
			return text.trim();
		} catch (error) {
			throw new BadRequestException('Could not read PDF content');
		}
	}

	private async parseDocx(buffer: Buffer): Promise<string> {
		try {
			const { value } = await mammoth.extractRawText({ buffer });
			return value.trim();
		} catch (error) {
			throw new BadRequestException('Could not read DOCX content');
		}
	}

	private async generateReview(
		resumeText: string,
		targetRole?: string,
	): Promise<{ text: string; model: string }> {
		const apiKey = process.env.HF_API_KEY;

		if (!apiKey) {
			return {
				model: 'local-heuristic (set HF_API_KEY for AI review)',
				text: this.fallbackReview(resumeText, targetRole),
			};
		}

		const prompt = this.buildPrompt(resumeText, targetRole);
		const response = await fetch(
			'https://api-inference.huggingface.co/models/mistralai/Mixtral-8x7B-Instruct-v0.1',
			{
				method: 'POST',
				headers: {
					Authorization: `Bearer ${apiKey}`,
					'Content-Type': 'application/json',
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
			throw new InternalServerErrorException('AI model request failed');
		}

		const body = (await response.json()) as
			| { generated_text?: string }
			| Array<{ generated_text?: string }>;

		const generatedText = Array.isArray(body)
			? body[0]?.generated_text
			: body?.generated_text;

		if (!generatedText) {
			throw new InternalServerErrorException('AI model returned empty result');
		}

		return {
			model: this.modelName,
			text: generatedText.trim(),
		};
	}

	private buildPrompt(resumeText: string, targetRole?: string): string {
		const goal = targetRole
			? ` for a ${targetRole} role`
			: ' for a professional role';

		return [
			'You are a senior technical recruiter and hiring manager.',
			`Review the following resume${goal}.`,
			'Respond with a concise, professional review including:',
			'- 5 bullet professional summary statements.',
			'- Top strengths with evidence.',
			'- Gaps or risks and how to address them.',
			'- ATS keywords to add.',
			'- 3–5 actionable edits with examples.',
			'Resume text:',
			'"""',
			resumeText,
			'"""',
		].join('\n');
	}

	private fallbackReview(resumeText: string, targetRole?: string): string {
		const wordCount = this.countWords(resumeText);
		const headline = targetRole
			? `Manual quick-take for ${targetRole}`
			: 'Manual quick-take';

		return [
			`${headline} (set HF_API_KEY for AI-generated review)`,
			`Detected length: ~${wordCount} words.`,
			'Suggested prompt to use with your preferred LLM:',
			this.buildPrompt(resumeText.slice(0, this.maxPromptCharacters), targetRole),
		].join('\n\n');
	}

	private buildLocalSummary(text: string, targetRole?: string): string {
		const wordCount = this.countWords(text);
		const lines = [
			`Parsed resume for ${targetRole ?? 'unspecified role'}.`,
			`Extracted ~${wordCount} words.`,
			'AI review produced above.',
		];

		return lines.join(' ');
	}

	private countWords(text: string): number {
		const trimmed = text.trim();
		if (!trimmed) return 0;
		return trimmed.split(/\s+/).length;
	}
}
