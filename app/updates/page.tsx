"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Newspaper, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import type { PhysioUpdate } from "@/types/physiopath";

const ALL_CATEGORIES = "All categories";

function formatPublishedAt(value: string | null): string {
  if (!value) return "Publication date unavailable";
  const normalized = value
    .replace(" ", "T")
    .replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "Publication date unavailable";
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function displayCategory(value: string): string {
  return value.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function UpdatesPage() {
  const supabase = createClient();
  const [updates, setUpdates] = useState<PhysioUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);

  useEffect(() => {
    let active = true;

    async function loadUpdates() {
      setLoading(true);
      const { data, error: queryError } = await supabase
        .from("physio_updates")
        .select("*")
        .eq("verification_status", "VERIFIED")
        .order("published_at", { ascending: false });

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setUpdates([]);
      } else {
        setError(null);
        setUpdates((data ?? []) as PhysioUpdate[]);
      }
      setLoading(false);
    }

    void loadUpdates();
    return () => {
      active = false;
    };
  }, [supabase]);

  const categories = useMemo(
    () => Array.from(new Set(updates.map((update) => update.category).filter(Boolean))).sort(),
    [updates]
  );

  const filteredUpdates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return updates.filter((update) => {
      const searchable = [update.title, update.summary, update.source_name, update.category]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return (
        (!term || searchable.includes(term)) &&
        (categoryFilter === ALL_CATEGORIES || update.category === categoryFilter)
      );
    });
  }, [updates, search, categoryFilter]);

  return (
    <AppShell>
      <div className="space-y-5">
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-teal">
              <Newspaper className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">News & research</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-navy">Latest Physiotherapy Updates</h2>
            <p className="mt-1 text-sm text-slate-600">
              Verified physiotherapy, rehabilitation, policy, and clinical research updates.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="font-semibold text-navy">{filteredUpdates.length}</span>
            <span className="ml-1 text-slate-500">verified updates</span>
          </div>
        </section>

        <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative sm:col-span-2 xl:col-span-3">
            <span className="sr-only">Search updates</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, summary, or source…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal focus:ring-2 focus:ring-teal/15"
            />
          </label>
          <label>
            <span className="sr-only">Filter by update category</span>
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option>{ALL_CATEGORIES}</option>
              {categories.map((category) => (
                <option key={category} value={category}>{displayCategory(category)}</option>
              ))}
            </select>
          </label>
        </section>

        {loading ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading verified updates…
          </p>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            Could not load latest updates: {error}
          </div>
        ) : filteredUpdates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-semibold text-navy">No verified updates found</p>
            <p className="mt-1 text-sm text-slate-600">
              {updates.length === 0
                ? "New articles will appear here after an admin verifies them."
                : "Try changing or clearing your filters."}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {filteredUpdates.map((update) => (
              <article key={update.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="min-w-0 flex-1 font-semibold leading-6 text-navy">{update.title}</h3>
                  <span className="rounded-full bg-teal/10 px-2.5 py-1 text-xs font-semibold text-teal-dark">
                    {displayCategory(update.category)}
                  </span>
                </div>

                {update.summary && (
                  <p className="mt-3 text-sm leading-6 text-slate-600">{update.summary}</p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="text-xs text-slate-500">
                    <p className="font-medium text-navy">{update.source_name || "Source not listed"}</p>
                    <p className="mt-1">{formatPublishedAt(update.published_at)}</p>
                  </div>
                  <a
                    href={update.article_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal px-3 py-2 text-xs font-semibold text-white hover:bg-teal-dark"
                  >
                    Read article <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
