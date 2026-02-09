import Busboy from "busboy";
import { onRequest, Request } from "firebase-functions/v2/https";
import { reviewResume } from "./resume.service";

// ──────────────────────────────────────────────
//  Helper: parse multipart/form-data manually
//  (Firebase Cloud Functions don't have Multer)
// ──────────────────────────────────────────────

interface ParsedUpload {
  buffer: Buffer;
  filename: string;
  mimetype: string;
  fields: Record<string, string>;
}

function parseMultipart(req: Request): Promise<ParsedUpload> {
  return new Promise((resolve, reject) => {
    const bb = Busboy({ headers: req.headers as Record<string, string> });

    let fileBuffer: Buffer | null = null;
    let filename = "";
    let mimetype = "";
    const fields: Record<string, string> = {};

    bb.on("file", (_fieldname: string, stream: NodeJS.ReadableStream, info: Busboy.FileInfo) => {
      const chunks: Buffer[] = [];
      filename = info.filename;
      mimetype = info.mimeType;

      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("end", () => {
        fileBuffer = Buffer.concat(chunks);
      });
    });

    bb.on("field", (name: string, value: string) => {
      fields[name] = value;
    });

    bb.on("finish", () => {
      if (!fileBuffer) {
        reject(new Error("No file uploaded"));
        return;
      }
      resolve({ buffer: fileBuffer, filename, mimetype, fields });
    });

    bb.on("error", reject);

    // Feed the raw body into busboy
    bb.end(req.rawBody);
  });
}

// ──────────────────────────────────────────────
//  Cloud Function: POST /reviewResume
// ──────────────────────────────────────────────

export const reviewResumeFunction = onRequest(
  {
    cors: true,                  // allow all origins (frontend can call freely)
    maxInstances: 10,            // keep within free-tier budget
    timeoutSeconds: 120,         // AI call can take time
    memory: "256MiB",            // enough for PDF/DOCX parsing
  },
  async (req, res) => {
    // Only accept POST
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed. Use POST." });
      return;
    }

    try {
      // 1. Parse the multipart upload
      const { buffer, filename, mimetype, fields } = await parseMultipart(req);
      const targetRole = fields["targetRole"] || undefined;

      // 2. Validate file size (8 MB max)
      const MAX_SIZE = 8 * 1024 * 1024;
      if (buffer.length > MAX_SIZE) {
        res.status(400).json({ error: "File exceeds 8 MB limit." });
        return;
      }

      // 3. Run the review
      const result = await reviewResume(buffer, filename, mimetype, targetRole);

      // 4. Return the structured response
      res.status(200).json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("reviewResume error:", message);
      res.status(500).json({ error: message });
    }
  },
);
