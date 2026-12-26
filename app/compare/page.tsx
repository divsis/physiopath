"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { MptCollege } from "@/types/physiopath";

interface CollegeWithSpecs extends MptCollege {
  college_specializations?: { specialization_name: string; seats: number | null }[];
}

export default function CompareCollegesPage() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const selectedIds = useMemo(() => {
    const raw = searchParams.get("ids") ?? "";
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
  }, [searchParams]);

  const [allColleges, setAllColleges] = useState<CollegeWithSpecs[]>([]);

  useEffect(() => {
    async function fetchColleges() {
      const { data } = await supabase
        .from("mpt_colleges")
        .select("*, college_specializations(specialization_name, seats)")
        .eq("verification_status", "VERIFIED")
        .order("name");
      if (data) setAllColleges(data as CollegeWithSpecs[]);
    }
    fetchColleges();
  }, [supabase]);

  function toggleCollege(id: string) {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : selectedIds.length < 4
        ? [...selectedIds, id]
        : selectedIds;

    const query = next.length ? `?ids=${next.join(",")}` : "";
    router.replace(`/compare${query}`);
  }

  const compared = allColleges.filter((c) => selectedIds.includes(c.id));

  return (
    <AppShell>
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-navy">MPT College Comparison (Up to 4)</h2>
        <p className="text-sm text-slate-600">
          Shareable URL state: <code className="text-xs">/compare?ids=...</code>
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {allColleges.map((college) => {
          const active = selectedIds.includes(college.id);
          return (
            <button
              key={college.id}
              type="button"
              onClick={() => toggleCollege(college.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "border-teal bg-teal text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:border-navy"
              }`}
            >
              {active ? "✓ " : "+ "}
              {college.name}
            </button>
          );
        })}
      </div>

      {compared.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          Select up to 4 colleges above to compare fees, seats, specialisations, and living costs.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-4 py-3 font-semibold text-navy">Metric</th>
                {compared.map((c) => (
                  <th key={c.id} className="px-4 py-3 font-semibold text-navy">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-3 font-medium">Type & State</td>
                {compared.map((c) => (
                  <td key={c.id} className="px-4 py-3">
                    {c.type} · {c.state}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Total Seats</td>
                {compared.map((c) => (
                  <td key={c.id} className="px-4 py-3">
                    {c.total_seats ?? "Information Not Available"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Tuition / Hostel / Mess</td>
                {compared.map((c) => (
                  <td key={c.id} className="px-4 py-3">
                    ₹{(c.tuition_fee ?? 0).toLocaleString("en-IN")} / ₹
                    {(c.hostel_fee ?? 0).toLocaleString("en-IN")} / ₹
                    {(c.mess_fee ?? 0).toLocaleString("en-IN")}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Est. Living Cost</td>
                {compared.map((c) => (
                  <td key={c.id} className="px-4 py-3">
                    {c.living_cost_estimate
                      ? `₹${c.living_cost_estimate.toLocaleString("en-IN")}/mo`
                      : "Information Not Available"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Specialisations</td>
                {compared.map((c) => (
                  <td key={c.id} className="px-4 py-3">
                    {c.college_specializations?.length
                      ? c.college_specializations
                          .map((s) => `${s.specialization_name} (${s.seats ?? "—"})`)
                          .join(", ")
                      : "Information Not Available"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
    </AppShell>
  );
}
