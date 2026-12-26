"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Landmark,
  Building2,
  GraduationCap,
  ClipboardCheck,
  FileQuestion,
  Bookmark,
  Bell,
  LogOut,
  ArrowRight,
  Clock,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { GovtJob, MptCollege } from "@/types/physiopath";

interface PrivateJobPreview {
  id: string;
  designation: string;
  company: string | null;
  location: string | null;
  salary_min: number | null;
  salary_max: number | null;
}

interface UpdatePreview {
  id: string;
  title: string;
  category: string;
  source_name: string | null;
  published_at: string | null;
}

const QUICK_ACCESS = [
  { label: "Government Jobs", href: "/govt-jobs", icon: Landmark, desc: "AIIMS, ESIC, NHM & state portals" },
  { label: "Private Jobs", href: "/private-jobs", icon: Building2, desc: "Hospitals, rehab & sports clinics" },
  { label: "MPT Admissions", href: "/mpt-admissions", icon: GraduationCap, desc: "Seats, fees & city living costs" },
  { label: "Quiz Preparation", href: "/quiz", icon: ClipboardCheck, desc: "Subject-wise MCQs & mock tests" },
  { label: "PYQ Bank", href: "/pyqs", icon: FileQuestion, desc: "Actual & reconstructed papers" },
];

export default function DashboardPage() {
  const supabase = createClient();
  const router = useRouter();

  const [displayName, setDisplayName] = useState("Physiotherapist");
  const [isAdmin, setIsAdmin] = useState(false);
  const [preferredState, setPreferredState] = useState<string | null>(null);
  const [preferredSpec, setPreferredSpec] = useState<string | null>(null);

  const [govtJobs, setGovtJobs] = useState<GovtJob[]>([]);
  const [verifiedGovtJobCount, setVerifiedGovtJobCount] = useState(0);
  const [privateJobs, setPrivateJobs] = useState<PrivateJobPreview[]>([]);
  const [colleges, setColleges] = useState<MptCollege[]>([]);
  const [updates, setUpdates] = useState<UpdatePreview[]>([]);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [quizCount, setQuizCount] = useState(0);
  const [verifiedUpdateCount, setVerifiedUpdateCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!active) return;

      if (user) {
        const [{ data: profile }, { data: isAdmin }] = await Promise.all([
          supabase
            .from("profiles")
            .select("full_name, preferred_state, preferred_specialization")
            .eq("id", user.id)
            .single(),
          supabase.rpc("is_current_user_admin"),
        ]);

        if (active) {
          setDisplayName(profile?.full_name?.trim() || user.email?.split("@")[0] || "Physiotherapist");
          setIsAdmin(isAdmin === true);
          setPreferredState(profile?.preferred_state ?? null);
          setPreferredSpec(profile?.preferred_specialization ?? null);
        }

        const [{ count: savedTotal }, { count: attemptsTotal }] = await Promise.all([
          supabase.from("bookmarks").select("*", { count: "exact", head: true }).eq("user_id", user.id),
          supabase
            .from("user_quiz_attempts")
            .select("*", { count: "exact", head: true })
            .eq("user_id", user.id),
        ]);

        if (active) {
          setBookmarkCount(savedTotal ?? 0);
          setQuizCount(attemptsTotal ?? 0);
        }
      }

      const [govtRes, privRes, collegeRes, updatesRes, govtCountRes, updatesCountRes] = await Promise.all([
        supabase
          .from("govt_jobs")
          .select("*")
          .eq("verification_status", "VERIFIED")
          .order("last_date", { ascending: true })
          .limit(4),
        supabase
          .from("private_jobs")
          .select("id, designation, company, location, salary_min, salary_max")
          .eq("verification_status", "VERIFIED")
          .order("created_at", { ascending: false })
          .limit(4),
        supabase
          .from("mpt_colleges")
          .select("*")
          .eq("verification_status", "VERIFIED")
          .order("name")
          .limit(4),
        supabase
          .from("physio_updates")
          .select("id, title, category, source_name, published_at")
          .eq("verification_status", "VERIFIED")
          .order("published_at", { ascending: false })
          .limit(5),
        supabase
          .from("govt_jobs")
          .select("id", { count: "exact", head: true })
          .eq("verification_status", "VERIFIED"),
        supabase
          .from("physio_updates")
          .select("id", { count: "exact", head: true })
          .eq("verification_status", "VERIFIED"),
      ]);

      if (!active) return;
      if (govtRes.data) setGovtJobs(govtRes.data as GovtJob[]);
      setVerifiedGovtJobCount(govtCountRes.count ?? 0);
      if (privRes.data) setPrivateJobs(privRes.data as PrivateJobPreview[]);
      if (collegeRes.data) setColleges(collegeRes.data as MptCollege[]);
      if (updatesRes.data) setUpdates(updatesRes.data as UpdatePreview[]);
      setVerifiedUpdateCount(updatesCountRes.count ?? 0);
      setLoading(false);
    }

    loadDashboard();
    return () => {
      active = false;
    };
  }, [supabase]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    document.cookie = "pp_last_active=; Path=/; Max-Age=0; SameSite=Lax";
    router.replace("/signin");
    router.refresh();
  }

  return (
    <AppShell isAdmin={isAdmin} unreadCount={updates.length}>
      <div className="space-y-6">
        {/* Welcome Banner */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-navy p-6 text-white">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
              Your Physiotherapy Career Companion
            </p>
            <h2 className="text-2xl font-bold">Welcome back, {displayName}</h2>
            <p className="text-sm text-slate-300">
              {preferredState ? ` · State focus: ${preferredState}` : ""}
              {preferredSpec ? ` · MPT track: ${preferredSpec}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* <Link
              href="/profile"
              className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              Preferences
            </Link> */}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-dark"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </section>

        {/* Summary Metrics */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Saved Opportunities</span>
              <Bookmark className="h-4 w-4 text-teal" />
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{bookmarkCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>MCQs / PYQs Attempted</span>
              <ClipboardCheck className="h-4 w-4 text-teal" />
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{quizCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Verified Govt Listings</span>
              <Landmark className="h-4 w-4 text-teal" />
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{verifiedGovtJobCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Latest Notifications</span>
              <Bell className="h-4 w-4 text-teal" />
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{verifiedUpdateCount}</p>
          </div>
        </section>

        {/* Quick-Access Cards */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {QUICK_ACCESS.map(({ label, href, icon: Icon, desc }) => (
            <Link
              key={href}
              href={href}
              className="group rounded-xl border border-slate-200 bg-white p-4 transition hover:border-teal"
            >
              <Icon className="h-5 w-5 text-teal" />
              <p className="mt-3 text-sm font-semibold text-navy group-hover:text-teal-dark">
                {label}
              </p>
              <p className="mt-1 text-xs text-slate-500">{desc}</p>
            </Link>
          ))}
        </section>

        {/* Live Feeds */}
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading your dashboard feeds…
          </div>
        ) : (
          <section className="grid gap-6 lg:grid-cols-2">
            {/* Latest Govt Jobs & Deadlines */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy">Latest Government Vacancies</h3>
                <Link href="/govt-jobs" className="inline-flex items-center gap-1 text-xs font-semibold text-teal">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {govtJobs.length === 0 ? (
                <p className="text-xs text-slate-500">No verified government jobs published yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {govtJobs.map((job) => (
                    <li key={job.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-navy">{job.designation}</p>
                        <p className="text-xs text-slate-500">
                          {job.organization} · {job.state}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">
                        <Clock className="h-3 w-3" />
                        {job.last_date ?? "Check notice"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Latest Updates */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy">Recent Updates & Notices</h3>
                <Link href="/updates" className="inline-flex items-center gap-1 text-xs font-semibold text-teal">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {updates.length === 0 ? (
                <p className="text-xs text-slate-500">No recent updates published yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {updates.map((u) => (
                    <li key={u.id} className="py-2.5">
                      <p className="text-sm font-medium text-navy">{u.title}</p>
                      <p className="text-xs text-slate-500">
                        {u.category}
                        {u.source_name ? ` · ${u.source_name}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Private Jobs */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy">Private Sector Openings</h3>
                <Link href="/private-jobs" className="inline-flex items-center gap-1 text-xs font-semibold text-teal">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {privateJobs.length === 0 ? (
                <p className="text-xs text-slate-500">No verified private listings yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {privateJobs.map((job) => (
                    <li key={job.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-navy">{job.designation}</p>
                        <p className="text-xs text-slate-500">
                          {job.company || "Company not listed"} · {job.location || "Location not listed"}
                        </p>
                      </div>
                      <span className="rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-medium text-teal-dark">
                        {job.salary_min != null
                          ? `₹${job.salary_min.toLocaleString("en-IN")}${job.salary_max != null ? `–₹${job.salary_max.toLocaleString("en-IN")}` : ""}`
                          : "Salary not listed"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* MPT Admissions Preview */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy">MPT Colleges</h3>
                <Link href="/mpt-admissions" className="inline-flex items-center gap-1 text-xs font-semibold text-teal">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {colleges.length === 0 ? (
                <p className="text-xs text-slate-500">No verified MPT colleges published yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {colleges.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-navy">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {c.type} · {c.state}
                        </p>
                      </div>
                      <span className="text-xs text-slate-600">
                        {c.total_seats ? `${c.total_seats} seats` : "Information Not Available"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
