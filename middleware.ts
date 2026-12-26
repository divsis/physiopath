import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const IDLE_MS = 30 * 60 * 1000;

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/signin";
    return NextResponse.redirect(url);
  }

  const isAuthRoute = pathname.startsWith("/signin") || pathname.startsWith("/auth");

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/signin";
    return NextResponse.redirect(url);
  }

  if (user && !isAuthRoute) {
    const lastActive = Number(request.cookies.get("pp_last_active")?.value ?? "0");
    const expired = !lastActive || Date.now() - lastActive > IDLE_MS;

    if (expired) {
      await supabase.auth.signOut();
      const url = request.nextUrl.clone();
      url.pathname = "/signin";
      url.searchParams.set("reason", "session_expired");
      const redirectRes = NextResponse.redirect(url);
      redirectRes.cookies.delete("pp_last_active");
      return redirectRes;
    }

    response.cookies.set("pp_last_active", String(Date.now()), {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 30,
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)"],
};
