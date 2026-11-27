import { Link } from 'react-router-dom';

export function LogoMark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <path d="M9 10h9M9 16h14M9 22h7" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="23" cy="10" r="3" fill="#a5b4fc" />
    </svg>
  );
}

export function Logo({ to = '/' }) {
  return (
    <Link to={to} className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight text-zinc-900">
        Cowrite<span className="ml-1.5 rounded bg-brand-50 px-1 py-0.5 text-[10px] font-semibold text-brand-700 align-middle">AI</span>
      </span>
    </Link>
  );
}
