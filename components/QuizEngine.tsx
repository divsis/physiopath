"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { createClient } from "@/lib/supabase/client";
import type { QuestionRow } from "@/types/physiopath";

interface AttemptRecord {
  subject: string;
  is_correct: boolean;
}

export function QuizEngine({ mode }: { mode: "quiz" | "pyq" }) {
  const supabase = createClient();
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);

  useEffect(() => {
    const timer = setInterval(() => setSecondsElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    async function load() {
      let query = supabase.from("questions").select("*").limit(25);
      if (mode === "pyq") {
        // Strict separation: never mix AI_PRACTICE into PYQs
        query = query.neq("source_type", "AI_PRACTICE");
      }
      const { data } = await query;
      if (data) setQuestions(data as QuestionRow[]);
    }
    load();
  }, [mode, supabase]);

  const current = questions[index];

  async function handleAnswer(option: string) {
    if (!current || selected) return;
    setSelected(option);
    const isCorrect = option === current.correct_option;

    setAttempts((prev) => [...prev, { subject: current.subject, is_correct: isCorrect }]);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      await supabase.from("user_quiz_attempts").insert({
        user_id: user.id,
        question_id: current.id,
        selected_option: option,
        is_correct: isCorrect,
      });
    }
  }

  const accuracyBySubject = useMemo(() => {
    const map = new Map<string, { total: number; correct: number }>();
    for (const a of attempts) {
      const entry = map.get(a.subject) ?? { total: 0, correct: 0 };
      entry.total += 1;
      if (a.is_correct) entry.correct += 1;
      map.set(a.subject, entry);
    }
    return Array.from(map.entries()).map(([subject, stats]) => ({
      subject,
      accuracy: Math.round((stats.correct / stats.total) * 100),
    }));
  }, [attempts]);

  const mins = String(Math.floor(secondsElapsed / 60)).padStart(2, "0");
  const secs = String(secondsElapsed % 60).padStart(2, "0");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="text-sm font-semibold text-navy">
          {mode === "pyq" ? "PYQ Bank (Actual / Reconstructed Only)" : "Practice Quiz Engine"}
        </span>
        <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs text-navy">
          Timer: {mins}:{secs}
        </span>
      </div>

      {current ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded bg-navy/10 px-2 py-0.5 font-medium text-navy">
              {current.subject}
            </span>
            <span className="rounded bg-teal/10 px-2 py-0.5 font-medium text-teal-dark">
              {current.source_type}
            </span>
            {current.exam_name && (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                {current.exam_name} {current.exam_year ?? ""}
              </span>
            )}
          </div>

          <p className="text-base font-medium text-ink">{current.question_text}</p>

          <div className="grid gap-2">
            {(current.options ?? []).map((opt) => {
              const isChosen = selected === opt;
              const isRight = opt === current.correct_option;
              const style = !selected
                ? "border-slate-200 hover:border-teal"
                : isRight
                  ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                  : isChosen
                    ? "border-rose-600 bg-rose-50 text-rose-900"
                    : "border-slate-200 opacity-70";
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleAnswer(opt)}
                  className={`rounded-lg border p-3 text-left text-sm transition ${style}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-4 text-sm">
              <p className="font-semibold text-navy">
                Correct Answer: {current.correct_option}
              </p>
              <p className="text-slate-700">{current.explanation ?? "No explanation stored."}</p>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setIndex((i) => (i + 1) % questions.length);
                }}
                className="rounded-lg bg-teal px-4 py-2 text-xs font-semibold text-white"
              >
                Next Question
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No questions found for this mode yet.
        </div>
      )}

      {accuracyBySubject.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-navy">Subject-Wise Accuracy (%)</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={accuracyBySubject}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="subject" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Bar dataKey="accuracy" fill="#0D9488" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
