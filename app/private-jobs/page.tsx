"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  BriefcaseBusiness,
  ExternalLink,
  MapPin,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { PrivateJob } from "@/types/physiopath";

const ALL_LOCATIONS = "All locations";
const ALL_TYPES = "All employment types";
const ALL_STATUSES = "ALL";

function jobLocation(job: PrivateJob): string {
  return job.location || [job.city, job.state].filter(Boolean).join(", ") || "Location not listed";
}

function companyName(job: PrivateJob): string {
  return job.company || job.hospital_name || "Company not listed";
}

function formatSalary(job: PrivateJob): string {
  const min = job.salary_min;
  const max = job.salary_max;
  if (min == null && max == null) return "Salary not listed";
  const format = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
  if (min != null && max != null) {
    return min === max ? format(min) : `${format(min)} – ${format(max)}`;
  }
  return format(min ?? max!);
}

function displayEmploymentType(value: string | null): string {
  if (!value) return "Employment type not listed";
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayStatus(value: string): string {
  return value.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function PrivateJobsPage() {
  const supabase = createClient();
  const [jobs, setJobs] = useState<PrivateJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState(ALL_LOCATIONS);
  const [employmentFilter, setEmploymentFilter] = useState(ALL_TYPES);
  const [statusFilter, setStatusFilter] = useState(ALL_STATUSES);
  const [minSalary, setMinSalary] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadJobs() {
      setLoading(true);
      const { data, error: queryError } = await supabase
        .from("private_jobs")
        .select("*")
        .eq("verification_status", "VERIFIED")
        .order("created_at", { ascending: false });

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setJobs([]);
      } else {
        setError(null);
        setJobs((data ?? []) as PrivateJob[]);
      }
      setLoading(false);
    }

    void loadJobs();
    return () => {
      active = false;
    };
  }, [supabase]);

  const locations = useMemo(
    () => Array.from(new Set(jobs.map(jobLocation).filter((value) => value !== "Location not listed"))).sort(),
    [jobs]
  );
  const employmentTypes = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.employment_type).filter((value): value is string => Boolean(value)))).sort(),
    [jobs]
  );
  const statuses = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.status).filter(Boolean))).sort(),
    [jobs]
  );

  const filteredJobs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return jobs.filter((job) => {
      const searchable = [
        job.designation,
        companyName(job),
        jobLocation(job),
        job.qualification,
        job.specialization,
        job.source_platform,
      ].filter(Boolean).join(" ").toLowerCase();

      return (
        (!term || searchable.includes(term)) &&
        (locationFilter === ALL_LOCATIONS || jobLocation(job) === locationFilter) &&
        (employmentFilter === ALL_TYPES || job.employment_type === employmentFilter) &&
        (statusFilter === ALL_STATUSES || job.status === statusFilter) &&
        (minSalary <= 0 || (job.salary_min != null && job.salary_min >= minSalary))
      );
    });
  }, [jobs, search, locationFilter, employmentFilter, statusFilter, minSalary]);

  return (
    <AppShell>
      <div className="space-y-5">
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-teal">
              <BriefcaseBusiness className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Verified opportunities</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-navy">Private Physiotherapy Jobs</h2>
            <p className="mt-1 text-sm text-slate-600">
              Search private hospital, clinic, rehabilitation, and sports-career listings.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="font-semibold text-navy">{filteredJobs.length}</span>
            <span className="ml-1 text-slate-500">verified jobs</span>
          </div>
        </section>

        <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="relative sm:col-span-2 xl:col-span-2">
            <span className="sr-only">Search private jobs</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search role, company, qualification…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal focus:ring-2 focus:ring-teal/15"
            />
          </label>

          <label>
            <span className="sr-only">Filter by location</span>
            <select
              value={locationFilter}
              onChange={(event) => setLocationFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>{ALL_LOCATIONS}</option>
              {locations.map((location) => <option key={location}>{location}</option>)}
            </select>
          </label>

          <label>
            <span className="sr-only">Filter by employment type</span>
            <select
              value={employmentFilter}
              onChange={(event) => setEmploymentFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>{ALL_TYPES}</option>
              {employmentTypes.map((type) => <option key={type} value={type}>{displayEmploymentType(type)}</option>)}
            </select>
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
            <label className="sr-only" htmlFor="private-job-status">Status</label>
            <select
              id="private-job-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="max-w-32 rounded-lg border border-slate-300 px-2 py-2 text-sm"
            >
              <option value={ALL_STATUSES}>All status</option>
              {statuses.map((status) => <option key={status} value={status}>{displayStatus(status)}</option>)}
            </select>
          </div>
        </section>

        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading verified private-sector jobs…
          </p>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            Could not load private jobs: {error}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-semibold text-navy">No verified private jobs found</p>
            <p className="mt-1 text-sm text-slate-600">
              {jobs.length === 0
                ? "New listings will appear here after an admin verifies them."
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
                    <p className="mt-1 text-sm text-slate-600">{companyName(job)}</p>
                  </div>
                  <span className="rounded-full bg-teal/10 px-2.5 py-1 text-xs font-semibold text-teal-dark">
                    {displayStatus(job.status || "OPEN")}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    {jobLocation(job)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <BriefcaseBusiness className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    {displayEmploymentType(job.employment_type)}
                  </span>
                  {job.source_platform && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 uppercase tracking-wide text-slate-500">
                      {job.source_platform}
                    </span>
                  )}
                </div>

                <div className="mt-4 rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Salary as listed</p>
                  <p className="mt-1 font-semibold text-navy">{formatSalary(job)}</p>
                  {job.salary_min != null || job.salary_max != null ? (
                    <p className="mt-1 text-xs text-slate-500">
                      {job.is_salary_verified
                        ? <span className="inline-flex items-center gap-1 text-teal-dark"><BadgeCheck className="h-3.5 w-3.5" /> Salary verified</span>
                        : "Salary has not been independently verified"}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <p className="text-slate-600">
                    <span className="font-medium text-navy">Qualification: </span>
                    {job.qualification || "See original job listing"}
                  </p>
                  {job.specialization && (
                    <p className="text-slate-600">
                      <span className="font-medium text-navy">Specialization: </span>
                      {job.specialization}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <span className="text-xs text-slate-400">
                    {job.last_date ? `Apply by ${new Date(job.last_date).toLocaleDateString("en-IN")}` : "Check the listing for application details"}
                  </span>
                  {job.apply_url ? (
                    <a
                      href={job.apply_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal px-3 py-2 text-xs font-semibold text-white hover:bg-teal-dark"
                    >
                      View & apply <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-xs text-slate-400">Application link unavailable</span>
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
