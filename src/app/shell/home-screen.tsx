/**
 * The home screen: what the centre of the app shows with nothing open. It is
 * the first thing a new user sees, so it explains itself – the three ways in,
 * the jobs a litigator came to do, and the recent files one click away – and
 * the whole of it is still a drop target (the viewer slot around it).
 *
 * Two columns when there is room, one when there is not: the layout follows
 * the width of the centre itself (a container query), so an open tools pane
 * narrows it the same way a small window does. On a large monitor it is laid
 * out for the whole window, not floated in the middle of it: it starts near the
 * top, the recent files are a list that runs the full height with the folder
 * beside each name, and everything grows a little (`.home-scale`).
 */

import { AlertCircle } from 'lucide-react';
import { useScopedError } from '../store';
import { HOME_JOBS, HOME_STARTS, startJob, type HomeStart } from './home-jobs';
import { RecentFiles } from './recent-files';

function SectionHeading({ children }: { children: string }) {
  return (
    <h2 className="mb-2 flex h-5 items-center text-ui font-semibold text-text-primary">
      {children}
    </h2>
  );
}

function StartButton({ start, primary }: { start: HomeStart; primary: boolean }) {
  const Icon = start.icon;
  return (
    <button
      type="button"
      onClick={start.run}
      className="group flex w-full items-center gap-3 rounded-lg border border-armory-border bg-armory-elevated p-3 text-left shadow-glow-sm transition-colors duration-150 hover:border-armory-border-strong hover:bg-armory-interactive"
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${
          primary ? 'bg-brand-700 text-text-on-brand' : 'bg-armory-interactive text-brand-400'
        }`}
      >
        <Icon size={18} aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-text-primary">{start.title}</span>
        <span className="block truncate text-xs text-text-muted">{start.detail}</span>
      </span>
    </button>
  );
}

function CommonJobs() {
  return (
    <section aria-label="Common jobs">
      <SectionHeading>Common jobs</SectionHeading>
      <p className="mb-3 text-xs text-text-muted">Pick a job, then choose the file to do it on.</p>
      <div className="flex flex-wrap gap-2">
        {HOME_JOBS.map((job) => {
          const Icon = job.icon;
          return (
            <button
              key={job.id}
              type="button"
              onClick={() => void startJob(job)}
              className="flex items-center gap-2 rounded-full border border-armory-border-strong bg-armory-elevated px-3 py-1.5 text-sm text-text-primary transition-colors duration-150 hover:border-brand-400 hover:bg-armory-interactive"
            >
              <Icon size={14} className="shrink-0 text-brand-400" aria-hidden />
              {job.title}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function OpenProblem({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-danger/40 bg-armory-elevated px-3 py-2 text-sm text-danger"
    >
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
      {message}
    </p>
  );
}

export function HomeScreen() {
  const error = useScopedError();

  return (
    <div className="@container h-full w-full overflow-y-auto">
      <div className="home-scale mx-auto flex min-h-full w-full max-w-5xl flex-col justify-center gap-6 px-6 py-8 @3xl:px-10 @min-[94rem]:max-w-[104rem] @min-[94rem]:justify-start @min-[94rem]:py-14">
        {error !== null && <OpenProblem message={error} />}
        <div className="grid gap-8 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] @3xl:gap-10 @min-[94rem]:flex-1 @min-[94rem]:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] @min-[94rem]:gap-14">
          <div className="flex flex-col gap-8">
            <section aria-label="Start">
              <SectionHeading>Start</SectionHeading>
              <div className="flex flex-col gap-2">
                {HOME_STARTS.map((start, index) => (
                  <StartButton key={start.id} start={start} primary={index === 0} />
                ))}
              </div>
            </section>
            <CommonJobs />
          </div>
          <RecentFiles />
        </div>
      </div>
    </div>
  );
}
