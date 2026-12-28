import { repo } from '@/db/repository';
import { getStorageDriver } from '@/lib/storage';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health — liveness plus non-sensitive runtime configuration modes. */
export async function GET() {
  return NextResponse.json({
    ok: true,
    storage: getStorageDriver(),
    repository: repo.mode(),
    authSecret: Boolean(process.env.AUTH_SECRET?.trim()),
    inferenceProvider: Boolean(
      process.env.INFERENCE_URL?.trim() || process.env.HF_SPACE_URL?.trim() || process.env.OPENAI_API_KEY?.trim(),
    ),
  });
}