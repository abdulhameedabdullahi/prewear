import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

/** Magic-link landing: exchange the code for a session, then go to the dashboard. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/dashboard";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // The sign-up trigger creates the designers row, but only for accounts created after it
      // existed. Make sure the row is there, or creating a campaign fails on its foreign key.
      // Designers can't insert their own row (RLS), hence the admin client.
      const { id, email } = data.user;
      await adminClient().from("designers").upsert({ id, email } as never, { onConflict: "id", ignoreDuplicates: true });
      return NextResponse.redirect(new URL(safeNext, url.origin));
    }
  }
  return NextResponse.redirect(new URL("/signin?error=link", url.origin));
}
