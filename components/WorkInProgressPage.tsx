import { Clock3, Wrench } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export function WorkInProgressPage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <AppShell>
      <section className="mx-auto flex min-h-[60vh] max-w-3xl items-center justify-center">
        <div className="w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal/10 text-teal">
            <Wrench className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="mt-6 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            Work in progress
          </p>
          <h2 className="mt-4 text-2xl font-bold text-navy">{title}</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-600">
            {description}
          </p>
          <p className="mt-6 text-xs text-slate-500">
            This section will be available once its data and features are ready.
          </p>
        </div>
      </section>
    </AppShell>
  );
}
