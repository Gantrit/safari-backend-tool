import { NextResponse } from 'next/server';
import { getTeamMember } from '@/lib/auth';
import { getFanNotes } from '@/lib/om';

// Notizen eines Fans aus OnlyMonsters, nur für Team-Mitglieder, nur lesend.
export async function GET(request: Request) {
  const member = await getTeamMember();
  if ('error' in member) return NextResponse.json({ error: member.error }, { status: member.status });
  const url = new URL(request.url);
  const account = Number(url.searchParams.get('account'));
  const fan = url.searchParams.get('fan') ?? '';
  if (!Number.isInteger(account) || account <= 0 || !/^\d{1,19}$/.test(fan)) {
    return NextResponse.json({ error: 'account und fan erforderlich' }, { status: 400 });
  }
  try {
    const notes = await getFanNotes(account, fan);
    return NextResponse.json({ notes });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Notizen nicht abrufbar' }, { status: 502 });
  }
}
