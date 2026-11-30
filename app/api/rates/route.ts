import { NextRequest, NextResponse } from 'next/server';
import { getExchangeRates } from '@/lib/currencyRates';

export async function GET(request: NextRequest) {
  const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
  const payload = await getExchangeRates({ forceRefresh });

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': forceRefresh
        ? 'no-store'
        : 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
}
