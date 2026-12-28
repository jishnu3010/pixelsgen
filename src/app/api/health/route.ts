import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health — simple health check */
export async function GET() {
  return NextResponse.json({ ok: true });
}