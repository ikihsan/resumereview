# Resume Reviewer — Firebase Cloud Functions Backend

A serverless resume review API built with **Firebase Cloud Functions (v2)**.  
Upload a PDF or DOCX resume → get a professional AI-powered review.

## Quick Start

### Prerequisites
- Node.js 20+
- Firebase CLI: `npm i -g firebase-tools`
- A Firebase project on the **Blaze** plan (pay-as-you-go; the free-tier quota is generous)

### Setup

```bash
cd functions
npm install
```

### Set your Hugging Face API key (optional but recommended)

```bash
firebase functions:secrets:set HF_API_KEY
# paste your free token from https://huggingface.co/settings/tokens
```

Without it, the function returns a heuristic fallback review.

### Run locally

```bash
npm run serve
# Function URL shown in terminal, e.g. http://127.0.0.1:5001/<project>/us-central1/reviewResumeFunction
```

### Deploy

```bash
firebase login
firebase use --add        # select your project
npm run deploy
```

## API

**POST** `<function-url>/reviewResumeFunction`

| Field        | Type   | Required | Description                     |
|------------- |--------|----------|---------------------------------|
| `file`       | File   | Yes      | PDF or DOCX resume (max 8 MB)   |
| `targetRole` | String | No       | e.g. "Senior Backend Engineer"  |

### Response

```json
{
  "model": "mistralai/Mixtral-8x7B-Instruct-v0.1 (Hugging Face Inference)",
  "review": "...",
  "summary": "Parsed resume for Senior Backend Engineer. Extracted ~420 words. AI review produced above.",
  "stats": { "wordCount": 420, "characterCount": 2540 },
  "extractedTextPreview": "First 3000 chars of extracted text..."
}
```

### Example call

```bash
curl -X POST <function-url>/reviewResumeFunction \
  -F "file=@resume.pdf" \
  -F "targetRole=Senior Backend Engineer"
```
