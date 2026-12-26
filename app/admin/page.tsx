"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";

type VerificationTable = "govt_jobs" | "private_jobs" | "mpt_colleges" | "physio_updates";

interface PendingRecord {
  id: string;
  [key: string]: unknown;
}

const QUEUE_SECTIONS: Array<{ table: VerificationTable; title: string }> = [
  { table: "govt_jobs", title: "Government jobs" },
  { table: "private_jobs", title: "Private jobs" },
  { table: "mpt_colleges", title: "MPT colleges" },
  { table: "physio_updates", title: "Physiotherapy updates" },
];

const EMPTY_QUEUES: Record<VerificationTable, PendingRecord[]> = {
  govt_jobs: [],
  private_jobs: [],
  mpt_colleges: [],
  physio_updates: [],
};

function textValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "";
}

function recordTitle(table: VerificationTable, row: PendingRecord): string {
  const title = table === "mpt_colleges"
    ? row.name
    : table === "physio_updates"
      ? row.title
      : row.designation;
  return textValue(title) || "Untitled listing";
}

function recordDetails(table: VerificationTable, row: PendingRecord): string {
  const fields = table === "govt_jobs"
    ? [row.organization, row.state, row.qualification]
    : table === "private_jobs"
      ? [row.company, row.location, row.employment_type, row.qualification]
      : table === "mpt_colleges"
        ? [
          row.state,
          row.type,
          row.total_seats === null || row.total_seats === undefined
            ? null
            : `${textValue(row.total_seats)} seats`,
          row.entrance_exam,
        ]
        : [row.source_name, row.category, row.published_at];

  return fields.map(textValue).filter(Boolean).join(" · ") || "No additional details";
}

export default function AdminVerificationPage() {
  const supabase = createClient();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [authorizationMessage, setAuthorizationMessage] = useState<string | null>(null);
  const [queues, setQueues] = useState<Record<VerificationTable, PendingRecord[]>>(EMPTY_QUEUES);
  const [loadErrors, setLoadErrors] = useState<Partial<Record<VerificationTable, string>>>({});
  const [loading, setLoading] = useState(true);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function loadQueues() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setAuthorized(false);
      setLoading(false);
      return;
    }

    const { data: isAdmin, error: adminCheckError } = await supabase.rpc(
      "is_current_user_admin"
    );

    if (adminCheckError) {
      setAuthorizationMessage(
        `Could not check admin access: ${adminCheckError.message}. Apply the admin verification migration in the same Supabase project used by this app.`
      );
      setAuthorized(false);
      setLoading(false);
      return;
    }

    if (isAdmin !== true) {
      setAuthorizationMessage(
        `The signed-in account (${user.email ?? user.id}) is not recognized as an admin. Confirm that its matching public.profiles row has role = 'admin' in this Supabase project, then reload this page.`
      );
      setAuthorized(false);
      setLoading(false);
      return;
    }

    setAuthorized(true);
    setLoading(true);
    setLoadErrors({});

    const results = await Promise.all(
      QUEUE_SECTIONS.map(async ({ table }) => ({
        table,
        result: await supabase
          .from(table)
          .select("*")
          .eq("verification_status", "AWAITING_VERIFICATION"),
      }))
    );

    const nextQueues: Record<VerificationTable, PendingRecord[]> = {
      govt_jobs: [],
      private_jobs: [],
      mpt_colleges: [],
      physio_updates: [],
    };
    const nextErrors: Partial<Record<VerificationTable, string>> = {};

    for (const { table, result } of results) {
      if (result.error) {
        nextErrors[table] = result.error.message;
      } else {
        nextQueues[table] = (result.data ?? []) as PendingRecord[];
      }
    }

    setQueues(nextQueues);
    setLoadErrors(nextErrors);
    setLoading(false);
  }

  useEffect(() => {
    void loadQueues();
  }, []);

  async function verifyRecord(table: VerificationTable, id: string) {
    const key = `${table}:${id}`;
    setUpdatingKey(key);
    setActionError(null);

    const { error } = await supabase
      .from(table)
      .update({ verification_status: "VERIFIED" })
      .eq("id", id);

    if (error) {
      setActionError(`Could not verify record: ${error.message}`);
    } else {
      setQueues((current) => ({
        ...current,
        [table]: current[table].filter((row) => row.id !== id),
      }));
    }

    setUpdatingKey(null);
  }

  if (authorized === null) {
    return (
      <AppShell>
        <p className="text-sm text-slate-500">Checking admin permissions…</p>
      </AppShell>
    );
  }

  if (!authorized) {
    return (
      <AppShell>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          Access denied. {authorizationMessage ?? "Verification tools require an admin account."}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-navy">Admin Verification Queue</h2>
          <p className="mt-1 text-sm text-slate-600">
            Review pending government jobs, private jobs, and MPT college listings. Mark a
            checkbox to publish a verified record.
          </p>
        </div>

        {actionError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            {actionError}
          </p>
        )}

        {loading ? (
          <p className="text-sm text-slate-500">Loading pending verification records…</p>
        ) : (
          <div className="space-y-6">
            {QUEUE_SECTIONS.map(({ table, title }) => {
              const records = queues[table];
              const loadError = loadErrors[table];

              return (
                <section key={table} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-navy">{title}</h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                      {records.length} pending
                    </span>
                  </div>

                  {loadError ? (
                    <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                      Could not load {title.toLowerCase()}: {loadError}
                    </p>
                  ) : records.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                      No {title.toLowerCase()} awaiting verification.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {records.map((record) => {
                        const key = `${table}:${record.id}`;
                        const checkboxId = `verify-${table}-${record.id}`;

                        return (
                          <article
                            key={record.id}
                            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
                          >
                            <div className="min-w-0 flex-1">
                              <h4 className="font-semibold text-navy">
                                {recordTitle(table, record)}
                              </h4>
                              <p className="mt-1 text-xs text-slate-500">
                                {recordDetails(table, record)}
                              </p>
                              {textValue(record.official_website || record.apply_url || record.source_url || record.article_url) && (
                                <a
                                  href={textValue(record.official_website || record.apply_url || record.source_url || record.article_url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-2 inline-block text-xs font-medium text-teal underline"
                                >
                                  Open source / official link
                                </a>
                              )}
                            </div>

                            <label
                              htmlFor={checkboxId}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${
                                updatingKey === key
                                  ? "cursor-wait border-slate-200 text-slate-400"
                                  : "border-teal/30 text-teal-dark hover:bg-teal/5"
                              }`}
                            >
                              <input
                                id={checkboxId}
                                type="checkbox"
                                checked={false}
                                disabled={updatingKey !== null}
                                onChange={() => void verifyRecord(table, record.id)}
                                className="h-4 w-4 accent-teal"
                              />
                              {updatingKey === key ? "Verifying…" : "Mark verified"}
                            </label>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
