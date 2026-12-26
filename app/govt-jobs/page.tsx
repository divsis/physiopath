"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { GovtJob, JobStatus } from "@/types/physiopath";

const STATES = ["All", "Delhi", "Maharashtra", "Karnataka", "Madhya Pradesh", "Tamil Nadu", "Uttar Pradesh"];
const STATUSES: Array<"ALL" | JobStatus> = ["ALL", "OPEN", "CLOSING_SOON", "UPCOMING", "CLOSED"];

export default function GovtJobsPage() {
  const supabase = createClient();
  const [jobs, setJobs] = useState<GovtJob[]>([]);
  const [loading, setLoading] = useState(true);

  const [stateFilter, setStateFilter] = useState("All");
  const [qualification, setQualification] = useState("");
  const [minSalary, setMinSalary] = useState<number>(0);
  const [status, setStatus] = useState<"ALL" | JobStatus>("ALL");

  useEffect(() => {
    let active = true;
    async function loadJobs() {
      setLoading(true);
      let query = supabase
        .from("govt_jobs")
        .select("*")
        .eq("verification_status", "VERIFIED")
        .order("last_date", { ascending: true });

      if (stateFilter !== "All") {
        query = query.eq("state", stateFilter);
      }
      if (status !== "ALL") {
        query = query.eq("status", status);
      }
      if (qualification.trim()) {
        query = query.ilike("qualification", `%${qualification.trim()}%`);
      }
      if (minSalary > 0) {
        query = query.gte("salary_min", minSalary);
      }

      const { data, error } = await query;
      if (!active) return;
      if (!error && data) setJobs(data as GovtJob[]);
      setLoading(false);
    }

    loadJobs();
    return () => {
      active = false;
    };
  }, [stateFilter, qualification, minSalary, status, supabase]);

  return (
    <AppShell>
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-navy">Government Physiotherapy Jobs</h2>
        {/* <p className="text-sm text-slate-600">
          Verified notifications only. Filtered live via Supabase.
        </p> */}
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          {STATES.map((s) => (
            <option key={s} value={s}>
              State: {s}
            </option>
          ))}
        </select>

        <input
          type="text"
          placeholder="Qualification (e.g. MPT, BPT)"
          value={qualification}
          onChange={(e) => setQualification(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        <input
          type="number"
          min={0}
          step={5000}
          placeholder="Min monthly salary (₹)"
          value={minSalary || ""}
          onChange={(e) => setMinSalary(Number(e.target.value) || 0)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "ALL" | JobStatus)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          {STATUSES.map((st) => (
            <option key={st} value={st}>
              Status: {st.replace("_", " ")}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading verified vacancies…</p>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No verified vacancies match these filters.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Designation & Org</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Qualification</th>
                <th className="px-4 py-3">Salary (Min)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Apply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-navy">{job.designation}</div>
                    <div className="text-xs text-slate-500">{job.organization}</div>
                  </td>
                  <td className="px-4 py-3">{job.state}</td>
                  <td className="px-4 py-3">{job.qualification}</td>
                  <td className="px-4 py-3">
                    {job.salary_min ? `₹${job.salary_min.toLocaleString("en-IN")}` : "Information Not Available"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-teal/10 px-2.5 py-1 text-xs font-semibold text-teal-dark">
                      {job.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {job.apply_url ? (
                      <a
                        href={job.apply_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-teal underline"
                      >
                        Official Link
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </AppShell>
  );
}
