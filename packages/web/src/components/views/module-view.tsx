import { Check } from "lucide-react";
import type { WorkspaceViewMeta } from "../../lib/navigation";

export function ModuleView({ meta }: { meta: WorkspaceViewMeta }) {
  const Icon = meta.icon;
  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/35 via-fuchsia-100/20 to-transparent blur-3xl dark:from-violet-700/12 dark:via-fuchsia-800/8" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-3xl px-5 pb-12 pt-10 sm:px-8 sm:pt-16">
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-200/80 bg-white text-zinc-700 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200">
          <Icon className="h-5 w-5" strokeWidth={1.9} />
        </span>
        <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
          Workspace
        </p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[38px] dark:text-white">
          {meta.title}
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-7 text-zinc-500 dark:text-zinc-400">
          {meta.description}
        </p>

        <div className="mt-9 grid gap-3 sm:grid-cols-3">
          {meta.features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-2xl border border-zinc-200/80 bg-white/70 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
                  <Check className="h-3 w-3" strokeWidth={2.6} />
                </span>
                <h2 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {feature.title}
                </h2>
              </div>
              <p className="mt-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                {feature.description}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-8 rounded-2xl border border-dashed border-zinc-300/80 bg-zinc-50/60 px-5 py-4 dark:border-white/10 dark:bg-white/[0.02]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-zinc-400 dark:text-zinc-500">
            Foundation milestone
          </p>
          <p className="mt-1.5 text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            The {meta.title} workspace shell is in place. Its live runtime,
            data views and controls are connected in a later milestone.
          </p>
        </div>
      </div>
    </div>
  );
}
