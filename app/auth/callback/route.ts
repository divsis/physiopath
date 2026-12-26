import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";

  if (!code) {
    return NextResponse.redirect(`${origin}/signin?error=missing_code`);
  }

  const cookieStore = await cookies();
  const response = NextResponse.redirect(`${origin}${next}`);

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return NextResponse.redirect(`${origin}/signin?error=oauth_failed`);
  }

  await supabase.from("login_events").insert({
    user_id: data.user.id,
    email: data.user.email,
    provider: data.user.app_metadata?.provider ?? "google",
    user_agent: request.headers.get("user-agent") ?? null,
  });

  response.cookies.set("pp_last_active", String(Date.now()), {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 30, // 30 minutes
  });

  return response;
}
