"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, GraduationCap, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { MptCollege } from "@/types/physiopath";

const UNKNOWN_FILTER = "Unknown";

function formatRupees(amount: number | null | undefined): string {
  return amount == null ? "Information Not Available" : `₹${amount.toLocaleString("en-IN")}`;
}

export default function MptAdmissionsPage() {
  const supabase = createClient();
  const [colleges, setColleges] = useState<MptCollege[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("All states");
  const [typeFilter, setTypeFilter] = useState("All types");
  const [examFilter, setExamFilter] = useState("All exams");

  useEffect(() => {
    let active = true;

    async function loadColleges() {
      setLoading(true);
      const { data, error: queryError } = await supabase
        .from("mpt_colleges")
        .select("*")
        .eq("verification_status", "VERIFIED")
        .order("name", { ascending: true });

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setColleges([]);
      } else {
        setError(null);
        setColleges((data ?? []) as MptCollege[]);
      }
      setLoading(false);
    }

    void loadColleges();
    return () => {
      active = false;
    };
  }, [supabase]);

  const states = useMemo(
    () => Array.from(new Set(colleges.map((college) => college.state).filter(Boolean))).sort(),
    [colleges]
  );
  const types = useMemo(
    () => Array.from(new Set(colleges.map((college) => college.type).filter(Boolean))).sort(),
    [colleges]
  );
  const exams = useMemo(
    () => Array.from(new Set(colleges.map((college) => college.entrance_exam).filter(Boolean))).sort(),
    [colleges]
  );

  const filteredColleges = useMemo(() => {
    const term = search.trim().toLowerCase();
    return colleges.filter((college) => {
      const matchesSearch = !term || [
        college.name,
        college.state,
        college.type,
        college.entrance_exam,
        college.academic_session,
      ].some((value) => value?.toLowerCase().includes(term));
      const matchesState = stateFilter === "All states" || college.state === stateFilter;
      const matchesType = typeFilter === "All types" || college.type === typeFilter;
      const matchesExam = examFilter === "All exams" || college.entrance_exam === examFilter;
      return matchesSearch && matchesState && matchesType && matchesExam;
    });
  }, [colleges, search, stateFilter, typeFilter, examFilter]);

  return (
    <AppShell>
      <div className="space-y-5">
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-teal">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Admissions directory</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-navy">MPT Admissions & Colleges</h2>
            <p className="mt-1 text-sm text-slate-600">
              Browse verified Master of Physiotherapy colleges, seats, entrance exams, and fee details.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="font-semibold text-navy">{filteredColleges.length}</span>
            <span className="ml-1 text-slate-500">verified colleges</span>
          </div>
        </section>

        <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative sm:col-span-2 xl:col-span-1">
            <span className="sr-only">Search colleges</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search college, state, exam…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal focus:ring-2 focus:ring-teal/15"
            />
          </label>

          <label>
            <span className="sr-only">Filter by state</span>
            <select
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>All states</option>
              {states.map((state) => <option key={state}>{state}</option>)}
            </select>
          </label>

          <label>
            <span className="sr-only">Filter by college type</span>
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>All types</option>
              {types.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>

          <label>
            <span className="sr-only">Filter by entrance exam</span>
            <select
              value={examFilter}
              onChange={(event) => setExamFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>All exams</option>
              {exams.map((exam) => <option key={exam}>{exam}</option>)}
            </select>
          </label>
        </section>

        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading verified MPT colleges…
          </p>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            Could not load colleges: {error}
          </div>
        ) : filteredColleges.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-semibold text-navy">No verified colleges found</p>
            <p className="mt-1 text-sm text-slate-600">
              {colleges.length === 0
                ? "Verified MPT college listings will appear here once they are approved."
                : "Try changing or clearing your filters."}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {filteredColleges.map((college) => (
              <article key={college.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-navy">{college.name}</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {[college.state, college.type].filter(Boolean).join(" · ") || UNKNOWN_FILTER}
                    </p>
                  </div>
                  {college.academic_session && (
                    <span className="rounded-full bg-teal/10 px-2.5 py-1 text-xs font-semibold text-teal-dark">
                      {college.academic_session}
                    </span>
                  )}
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Total seats</dt>
                    <dd className="mt-1 font-semibold text-navy">
                      {college.total_seats ?? "Information Not Available"}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Entrance exam</dt>
                    <dd className="mt-1 font-semibold text-navy">
                      {college.entrance_exam || "Information Not Available"}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Tuition fee</dt>
                    <dd className="mt-1 font-semibold text-navy">{formatRupees(college.tuition_fee)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Hostel fee</dt>
                    <dd className="mt-1 font-semibold text-navy">{formatRupees(college.hostel_fee)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Mess fee</dt>
                    <dd className="mt-1 font-semibold text-navy">{formatRupees(college.mess_fee)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Est. living cost</dt>
                    <dd className="mt-1 font-semibold text-navy">
                      {formatRupees(college.living_cost_estimate)}
                      {college.living_cost_estimate != null && <span className="text-xs font-normal text-slate-500"> / month</span>}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  {college.official_website ? (
                    <a
                      href={college.official_website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-semibold text-teal-dark hover:underline"
                    >
                      Official website <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-xs text-slate-400">Official website unavailable</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
