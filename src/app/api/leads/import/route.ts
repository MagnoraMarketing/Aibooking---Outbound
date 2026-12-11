import { NextResponse } from 'next/server'
import { createRouteHandlerClient } from '@/lib/supabase/server'

// Uses the signed-in user's session, so the leads table's RLS policies for
// authenticated users apply.
export async function POST(request: Request) {
  const leads = await request.json()
  const supabase = await createRouteHandlerClient()
  const { data, error } = await supabase.from('leads').insert(leads)
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json(data)
}
