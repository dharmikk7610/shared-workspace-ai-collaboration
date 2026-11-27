import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Loader2, ShieldCheck, Sparkles, X, XCircle } from 'lucide-react';
import { Avatar, Badge, Button, cx } from '../components/ui';
import { diffWords } from '../utils/diff';
import { timeAgo } from '../utils/format';

const STATUS = {
  PROCESSING: { label: 'AI working', tone: 'brand' },
  PENDING: { label: 'Ready to review', tone: 'green' },
  CONFLICT: { label: 'Conflict', tone: 'amber' },
  APPLIED: { label: 'Applied', tone: 'zinc' },
  REJECTED: { label: 'Rejected', tone: 'zinc' },
  FAILED: { label: 'Failed', tone: 'red' },
};

const DECISION = {
  'apply-ai': { label: 'Safe — will apply', tone: 'green' },
  merged: { label: 'Safe merge with human edit', tone: 'green' },
  'ai-unchanged': { label: 'No AI change', tone: 'zinc' },
  same: { label: 'Already identical', tone: 'zinc' },
  conflict: { label: 'Conflict — human edit kept', tone: 'amber' },
  deleted: { label: 'Deleted by collaborator', tone: 'amber' },
};

function Diff({ from, to }) {
  return (
    <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-zinc-700">
      {diffWords(from, to).map((p, i) =>
        p.type === 'same' ? (
          <span key={i}>{p.text}</span>
        ) : p.type === 'add' ? (
          <ins key={i} className="rounded bg-emerald-100 px-0.5 text-emerald-900 no-underline">
            {p.text}
          </ins>
        ) : (
          <del key={i} className="rounded bg-red-100 px-0.5 text-red-800/80">
            {p.text}
          </del>
        ),
      )}
    </p>
  );
}

function Version({ label, children, tone = 'zinc' }) {
  const tones = { zinc: 'border-zinc-200 bg-zinc-50/70', brand: 'border-brand-200 bg-brand-50/40', amber: 'border-amber-200 bg-amber-50/50' };
  return (
    <div className={cx('rounded-lg border px-3 py-2', tones[tone])}>
      <p className="mb-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">{label}</p>
      {children}
    </div>
  );
}

function BlockReview({ block, open: isOpen, accept, onToggleAccept, interactive }) {
  const [open, setOpen] = useState(isOpen);
  const meta = DECISION[block.decision] || { label: block.decision, tone: 'zinc' };
  const showDetails = open || block.conflict;
  return (
    <div className={cx('rounded-xl border bg-white', block.conflict ? 'border-amber-200' : 'border-zinc-200')}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {block.humanEdited && !block.conflict && block.current !== null && <span className="text-[11px] text-zinc-400">edited by a human</span>}
        {block.applied && (
          <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-emerald-600">
            <Check className="h-3 w-3" /> applied
          </span>
        )}
        <ChevronDown className={cx('h-3.5 w-3.5 text-zinc-400 transition-transform', !block.applied && 'ml-auto', showDetails && 'rotate-180')} />
      </button>
      {!showDetails ? (
        <div className="px-3 pb-3">
          <Diff from={block.current ?? block.base} to={block.result ?? block.current ?? ''} />
        </div>
      ) : (
        <div className="space-y-2 px-3 pb-3">
          <Version label="Original (when AI started)">
            <p className="text-[13px] leading-relaxed text-zinc-600">{block.base}</p>
          </Version>
          <Version label="AI suggestion" tone="brand">
            <Diff from={block.base} to={block.ai} />
          </Version>
          <Version label="Current document" tone={block.conflict ? 'amber' : 'zinc'}>
            {block.current === null ? (
              <p className="text-[13px] text-zinc-500 italic">This block was deleted by a collaborator.</p>
            ) : (
              <Diff from={block.base} to={block.current} />
            )}
          </Version>
          {block.conflict && (
            <div className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              <div>
                <p>{block.reason}. The human version is kept unless you explicitly choose the AI text.</p>
                {interactive && block.current !== null && (
                  <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 font-medium">
                    <input type="checkbox" checked={accept} onChange={onToggleAccept} className="rounded border-amber-300 text-amber-600 focus:ring-amber-500" />
                    Replace with the AI version for this block
                  </label>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ProposalCard({ proposal: p, canEdit, onApply, onReject, busy }) {
  const [accept, setAccept] = useState(() => new Set());
  const statusKey = p.processing ? 'PROCESSING' : p.status;
  const meta = STATUS[statusKey];
  const a = p.analysis;
  const open = ['PENDING', 'CONFLICT'].includes(p.status) && !p.processing;
  const final = ['APPLIED', 'REJECTED', 'FAILED'].includes(p.status);
  const blocks = a?.blocks?.filter((b) => b.changesDocument || b.conflict || b.applied) ?? [];

  const toggle = (id) =>
    setAccept((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={cx('rounded-2xl border bg-white shadow-xs', p.status === 'CONFLICT' ? 'border-amber-200' : 'border-zinc-200', final && 'opacity-80')}>
      <div className="flex items-start gap-2.5 px-4 pt-3.5">
        <Avatar name={p.requester?.name} id={p.requester?.id} size="xs" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug font-medium text-zinc-900">“{p.instruction}”</p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-500">
            {p.sectionLabel} · {p.requester?.name} · {timeAgo(p.createdAt)}
          </p>
        </div>
        <Badge tone={meta.tone}>
          {statusKey === 'PROCESSING' && <Loader2 className="h-3 w-3 animate-spin" />}
          {meta.label}
        </Badge>
      </div>

      <div className="space-y-2.5 px-4 pt-3 pb-4">
        {p.processing && (
          <div className="flex items-start gap-2 rounded-lg bg-brand-50/60 px-3 py-2.5 text-xs text-brand-900">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" />
            <span>
              The AI is rewriting {p.original.length} block{p.original.length === 1 ? '' : 's'} (base version v{p.baseVersion}). Keep editing — your changes are protected by a
              three-way merge when the answer arrives.
            </span>
          </div>
        )}

        {p.status === 'FAILED' && (
          <div className="flex gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-xs text-red-800">
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {p.error}
          </div>
        )}

        {p.error && p.status !== 'FAILED' && (
          <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] text-zinc-500">
            <b>Note:</b> {p.error}
          </p>
        )}

        {a?.structural && (
          <div className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
            {a.reason}
          </div>
        )}

        {a && !a.structural && (
          <>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                <ShieldCheck className="h-3 w-3" /> {a.stats.safeChanges} safe
              </span>
              <span className={cx('flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium', a.stats.conflicts ? 'bg-amber-50 text-amber-800' : 'bg-zinc-100 text-zinc-500')}>
                <AlertTriangle className="h-3 w-3" /> {a.stats.conflicts} conflict{a.stats.conflicts === 1 ? '' : 's'}
              </span>
              <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-500">{a.stats.humanEdited} edited by humans meanwhile</span>
              {p.provider && (
                <span className={cx('rounded-md px-1.5 py-0.5 font-medium', p.provider.startsWith('mock') ? 'bg-fuchsia-50 text-fuchsia-700' : 'bg-zinc-100 text-zinc-500')}>
                  {p.provider.startsWith('mock') ? `${p.provider} AI` : p.model}
                </span>
              )}
            </div>

            {open && a.stats.conflicts > 0 && (
              <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  <b>Conflict warning:</b> collaborators changed text the AI also rewrote. Those blocks keep the human version. Applying will only merge the safe, non-overlapping
                  changes.
                </span>
              </div>
            )}

            {p.status === 'APPLIED' && (
              <p className="flex items-center gap-1.5 text-xs text-zinc-600">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                {a.appliedCount ?? 0} block{a.appliedCount === 1 ? '' : 's'} updated{a.automatic ? ' automatically' : ''}
                {a.stats.conflicts ? ` · ${a.stats.conflicts} human edit${a.stats.conflicts === 1 ? '' : 's'} preserved` : ''}.
              </p>
            )}

            {(open || p.status === 'APPLIED') && blocks.length > 0 && (
              <div className="space-y-2">
                {blocks.map((b) => (
                  <BlockReview key={b.id} block={b} open={false} interactive={open && canEdit} accept={accept.has(b.id)} onToggleAccept={() => toggle(b.id)} />
                ))}
              </div>
            )}
            {open && blocks.length === 0 && <p className="text-xs text-zinc-500">The document already matches this proposal.</p>}
          </>
        )}

        {canEdit && (open || (p.status === 'FAILED' && !final) || p.processing) && (
          <div className="flex gap-2 pt-1">
            {open && (
              <Button
                size="sm"
                icon={Check}
                className="flex-1 justify-center"
                loading={busy === 'apply'}
                disabled={!!busy || a?.structural || (a?.stats.safeChanges === 0 && accept.size === 0)}
                onClick={() => onApply(p, [...accept])}
              >
                {accept.size ? `Apply safe + ${accept.size} chosen` : 'Apply safe changes'}
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={X} className={cx(!open && 'flex-1 justify-center')} loading={busy === 'reject'} disabled={!!busy} onClick={() => onReject(p)}>
              {p.processing ? 'Cancel' : 'Reject'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
