"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  ExternalLink,
  Landmark,
  MapPin,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { GovtJob, JobStatus } from "@/types/physiopath";

const ALL_STATES = "All states";
const ALL_STATUSES = "ALL";

function formatSalary(job: GovtJob): string {
  const min = job.salary_min;
  const max = job.salary_max;
  const format = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

  if (min != null && max != null) {
    return min === max ? format(min) : `${format(min)} – ${format(max)}`;
  }
  if (min != null) return `From ${format(min)}`;
  if (max != null) return `Up to ${format(max)}`;
  return job.pay_level || "Salary not listed";
}

function displayStatus(status: JobStatus): string {
  return status.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusStyle(status: JobStatus): string {
  if (status === "CLOSED") return "bg-slate-100 text-slate-600";
  if (status === "CLOSING_SOON") return "bg-amber-50 text-amber-800";
  if (status === "UPCOMING") return "bg-blue-50 text-blue-800";
  return "bg-teal/10 text-teal-dark";
}

function formatDate(value: string | null): string {
  if (!value) return "Check the official notice for deadlines";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? `Last date: ${value}`
    : `Apply by ${date.toLocaleDateString("en-IN")}`;
}

export default function GovtJobsPage() {
  const supabase = createClient();
  const [jobs, setJobs] = useState<GovtJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState(ALL_STATES);
  const [qualification, setQualification] = useState("");
  const [minSalary, setMinSalary] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"ALL" | JobStatus>(ALL_STATUSES);

  useEffect(() => {
    let active = true;

    async function loadJobs() {
      setLoading(true);
      const { data, error: queryError } = await supabase
        .from("govt_jobs")
        .select("*")
        .eq("verification_status", "VERIFIED")
        .order("last_date", { ascending: true });

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setJobs([]);
      } else {
        setError(null);
        setJobs((data ?? []) as GovtJob[]);
      }
      setLoading(false);
    }

    void loadJobs();
    return () => {
      active = false;
    };
  }, [supabase]);

  const states = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.state).filter(Boolean))).sort(),
    [jobs]
  );
  const statuses = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.status).filter(Boolean))).sort(),
    [jobs]
  );

  const filteredJobs = useMemo(() => {
    const term = search.trim().toLowerCase();
    const qualificationTerm = qualification.trim().toLowerCase();

    return jobs.filter((job) => {
      const searchable = [
        job.designation,
        job.organization,
        job.state,
        job.qualification,
        job.pay_level,
      ].filter(Boolean).join(" ").toLowerCase();

      return (
        (!term || searchable.includes(term)) &&
        (stateFilter === ALL_STATES || job.state === stateFilter) &&
        (!qualificationTerm || job.qualification.toLowerCase().includes(qualificationTerm)) &&
        (statusFilter === ALL_STATUSES || job.status === statusFilter) &&
        (minSalary <= 0 || (job.salary_min != null && job.salary_min >= minSalary))
      );
    });
  }, [jobs, search, stateFilter, qualification, minSalary, statusFilter]);

  return (
    <AppShell>
      <div className="space-y-5">
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-teal">
              <Landmark className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Verified opportunities</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-navy">Government Physiotherapy Jobs</h2>
            <p className="mt-1 text-sm text-slate-600">
              Browse verified government and public-sector physiotherapy vacancies.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="font-semibold text-navy">{filteredJobs.length}</span>
            <span className="ml-1 text-slate-500">verified jobs</span>
          </div>
        </section>

        <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="relative sm:col-span-2 xl:col-span-2">
            <span className="sr-only">Search government jobs</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search role, organization, qualification…"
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
              <option>{ALL_STATES}</option>
              {states.map((state) => <option key={state}>{state}</option>)}
            </select>
          </label>

          <label>
            <span className="sr-only">Filter by qualification</span>
            <input
              type="search"
              value={qualification}
              onChange={(event) => setQualification(event.target.value)}
              placeholder="Qualification (BPT, MPT…)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Minimum salary in rupees</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={minSalary || ""}
                onChange={(event) => setMinSalary(Number(event.target.value) || 0)}
                placeholder="Min salary ₹"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="sr-only" htmlFor="govt-job-status">Status</label>
            <select
              id="govt-job-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "ALL" | JobStatus)}
              className="max-w-32 rounded-lg border border-slate-300 px-2 py-2 text-sm"
            >
              <option value={ALL_STATUSES}>All status</option>
              {statuses.map((status) => (
                <option key={status} value={status}>{displayStatus(status)}</option>
              ))}
            </select>
          </div>
        </section>

        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading verified government jobs…
          </p>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            Could not load government jobs: {error}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-semibold text-navy">No verified government jobs found</p>
            <p className="mt-1 text-sm text-slate-600">
              {jobs.length === 0
                ? "Verified vacancies will appear here once an admin approves them."
                : "Try changing or clearing your filters."}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {filteredJobs.map((job) => (
              <article key={job.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold leading-6 text-navy">{job.designation}</h3>
                    <p className="mt-1 text-sm text-slate-600">{job.organization}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(job.status)}`}>
                    {displayStatus(job.status)}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    {job.state || "Location not listed"}
                  </span>
                  {job.vacancies != null && (
                    <span>{job.vacancies} {job.vacancies === 1 ? "vacancy" : "vacancies"}</span>
                  )}
                  {job.pay_level && <span className="rounded bg-slate-100 px-2 py-0.5">{job.pay_level}</span>}
                </div>

                <div className="mt-4 rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Salary as listed</p>
                  <p className="mt-1 font-semibold text-navy">{formatSalary(job)}</p>
                  {(job.salary_min != null || job.salary_max != null) && (
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-teal-dark">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Verified listing
                    </p>
                  )}
                </div>

                <p className="mt-3 text-sm text-slate-600">
                  <span className="font-medium text-navy">Qualification: </span>
                  {job.qualification || "See official notice"}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <span className="text-xs text-slate-400">{formatDate(job.last_date)}</span>
                  <div className="flex items-center gap-4">
                    {job.notification_pdf_url && (
                      <a
                        href={job.notification_pdf_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-teal-dark hover:underline"
                      >
                        View notice
                      </a>
                    )}
                    {job.apply_url ? (
                      <a
                        href={job.apply_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-3 py-2 text-xs font-semibold text-white hover:bg-teal-dark"
                      >
                        Apply <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="text-xs text-slate-400">Application link unavailable</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
