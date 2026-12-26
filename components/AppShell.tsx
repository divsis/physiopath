"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  LayoutDashboard,
  Landmark,
  Building2,
  GraduationCap,
  ClipboardCheck,
  FileQuestion,
  Bell,
  BookOpen,
  UserCircle,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Govt Jobs", href: "/govt-jobs", icon: Landmark },
  { label: "Private Jobs", href: "/private-jobs", icon: Building2 },
  { label: "MPT Admissions", href: "/mpt-admissions", icon: GraduationCap },
  { label: "Quiz Prep", href: "/quiz", icon: ClipboardCheck },
  { label: "PYQs", href: "/pyqs", icon: FileQuestion },
  { label: "Latest Updates", href: "/updates", icon: Bell },
  { label: "Study Resources", href: "/resources", icon: BookOpen },
  { label: "Profile", href: "/profile", icon: UserCircle },
];

export function AppShell({
  children,
  isAdmin = false,
  unreadCount = 0,
}: {
  children: React.ReactNode;
  isAdmin?: boolean;
  unreadCount?: number;
}) {
  const pathname = usePathname();
  const supabase = createClient();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [detectedAdmin, setDetectedAdmin] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkAdmin() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!active) return;
      if (!user) {
        setDetectedAdmin(false);
        return;
      }

      const { data, error } = await supabase.rpc("is_current_user_admin");
      if (active) setDetectedAdmin(!error && data === true);
    }

    void checkAdmin();
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "INITIAL_SESSION") return;
      setTimeout(() => void checkAdmin(), 0);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [supabase]);

  const showAdminLink = isAdmin || detectedAdmin;

  const SidebarContent = (
    <div className="flex h-full flex-col bg-navy text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        {!collapsed && (
          <div>
            <p className="text-base font-bold tracking-wide">PHYSIOPATH</p>
            <p className="text-[11px] text-teal-300">Career Companion</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:inline-flex"
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
        {NAV_ITEMS.map(({ label, href, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-teal text-white shadow-sm"
                  : "text-slate-200 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
              {!collapsed && label === "Latest Updates" && unreadCount > 0 && (
                <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-navy">
                  {unreadCount}
                </span>
              )}
            </Link>
          );
        })}

        {showAdminLink && (
          <Link
            href="/admin"
            onClick={() => setMobileOpen(false)}
            className={`mt-4 flex items-center gap-3 rounded-lg border border-teal/40 px-3 py-2.5 text-sm font-medium ${
              pathname === "/admin" ? "bg-teal text-white" : "text-teal-200 hover:bg-white/10"
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Admin Queue</span>}
          </Link>
        )}
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface text-ink">
      {/* Desktop sidebar */}
      <aside className={`hidden shrink-0 lg:block ${collapsed ? "w-16" : "w-64"} transition-all`}>
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64">{SidebarContent}</div>
          <button
            type="button"
            className="flex-1 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-label="Backdrop"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-navy lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-sm font-semibold text-navy sm:text-base">
              PHYSIOPATH Portal
            </h1>
          </div>
          <Link
            href="/profile"
            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-200"
          >
            Account & Alerts
          </Link>
        </header>

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
