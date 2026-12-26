"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { GovtJob } from "@/types/physiopath";

export default function AdminVerificationPage() {
  const supabase = createClient();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [queue, setQueue] = useState<GovtJob[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDesignation, setEditDesignation] = useState("");

  async function loadQueue() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setAuthorized(false);
      return;
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "admin") {
      setAuthorized(false);
      return;
    }

    setAuthorized(true);
    const { data: pending } = await supabase
      .from("govt_jobs")
      .select("*")
      .eq("verification_status", "AWAITING_VERIFICATION")
      .order("created_at", { ascending: false });

    if (pending) setQueue(pending as GovtJob[]);
  }

  useEffect(() => {
    loadQueue();
  }, []);

  async function setStatus(id: string, verification_status: "VERIFIED" | "ARCHIVED") {
    await supabase.from("govt_jobs").update({ verification_status }).eq("id", id);
    setQueue((prev) => prev.filter((row) => row.id !== id));
  }

  async function saveEdit(id: string) {
    await supabase
      .from("govt_jobs")
      .update({ designation: editDesignation })
      .eq("id", id);
    setEditingId(null);
    await loadQueue();
  }

  if (authorized === null) {
    return (
      <AppShell isAdmin>
        <p className="text-sm text-slate-500">Checking admin permissions…</p>
      </AppShell>
    );
  }

  if (!authorized) {
    return (
      <AppShell>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          Access denied. This verification queue requires an <code>admin</code> profile role.
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell isAdmin>
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-navy">Admin Verification Queue</h2>
        <p className="text-sm text-slate-600">
          Review scraped or submitted listings before publishing them to students.
        </p>
      </div>

      {queue.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No listings awaiting verification.
        </div>
      ) : (
        <div className="space-y-3">
          {queue.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
            >
              <div>
                {editingId === item.id ? (
                  <input
                    value={editDesignation}
                    onChange={(e) => setEditDesignation(e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1 text-sm"
                  />
                ) : (
                  <p className="font-semibold text-navy">{item.designation}</p>
                )}
                <p className="text-xs text-slate-500">
                  {item.organization} · {item.state} · {item.qualification}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {editingId === item.id ? (
                  <button
                    type="button"
                    onClick={() => saveEdit(item.id)}
                    className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditDesignation(item.designation);
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStatus(item.id, "VERIFIED")}
                  className="rounded-lg bg-teal px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => setStatus(item.id, "ARCHIVED")}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    </AppShell>
  );
}
