import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '../../supabase-server';

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (supabase) await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/', request.url), 303);
}
