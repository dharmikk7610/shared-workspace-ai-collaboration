import { Bot, GitMerge, Users } from 'lucide-react';
import { Logo } from '../components/Logo';

const FEATURES = [
  { icon: Users, title: 'Real-time co-editing', text: 'Yjs CRDTs keep every editor in sync, with live cursors and presence.' },
  { icon: Bot, title: 'AI agents as teammates', text: 'Ask the AI to rewrite a section while everyone keeps typing.' },
  { icon: GitMerge, title: 'Human edits always win', text: 'A version-aware three-way merge never lets a stale AI answer overwrite people.' },
];

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(0,560px)]">
      <div className="relative hidden overflow-hidden bg-zinc-950 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-40 -left-40 h-[520px] w-[520px] rounded-full bg-brand-600/30 blur-3xl" />
        <div className="pointer-events-none absolute right-0 bottom-0 h-[420px] w-[420px] rounded-full bg-fuchsia-500/10 blur-3xl" />
        <div className="relative [&_span]:text-white">
          <Logo />
        </div>
        <div className="relative max-w-lg">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight text-white">
            One document.
            <br />
            Humans and AI agents,
            <br />
            <span className="text-brand-200">writing together.</span>
          </h2>
          <div className="mt-10 space-y-6">
            {FEATURES.map(({ icon: Icon, title: t, text }) => (
              <div key={t} className="flex gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-200 ring-1 ring-white/10">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium text-white">{t}</p>
                  <p className="mt-0.5 text-sm text-zinc-400">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-zinc-500">Shared Workspace for Humans and AI Agents</p>
      </div>

      <div className="flex flex-col justify-center bg-white px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
          <p className="mt-1.5 text-sm text-zinc-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-center text-sm text-zinc-500">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
