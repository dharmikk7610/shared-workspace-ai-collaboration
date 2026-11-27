import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Info, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { aiApi, errorMessage } from '../services/api';
import { Button, cx, EmptyState, Select, Spinner, Textarea } from '../components/ui';
import ProposalCard from './ProposalCard';
import { getSections, getSelectionBlocks } from './CollaborativeEditor';

const QUICK = ['Rewrite in professional language', 'Make it more concise', 'Fix grammar and spelling', 'Make the tone friendlier'];

export default function AISidebar({ editor, documentId, canEdit, onMessage, ydoc, onClose }) {
  const [instruction, setInstruction] = useState('');
  const [target, setTarget] = useState('selection'); // 'selection' | 'section:N' | 'all'
  const [autoApply, setAutoApply] = useState(false);
  const [sending, setSending] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState({}); // proposalId -> 'apply' | 'reject'
  const [sections, setSections] = useState([]);
  const [selection, setSelection] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await aiApi.proposals(documentId));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    load();
  }, [load]);

  // Server push: an AI proposal changed state (created / ready / applied / rejected).
  useEffect(() => onMessage((msg) => msg.type === 'ai-proposal' && load()), [onMessage, load]);

  // Keep the "current document" side of open proposals live while people type.
  const hasOpen = data?.proposals?.some((p) => ['PENDING', 'CONFLICT'].includes(p.status) && !p.processing);
  const timer = useRef();
  useEffect(() => {
    if (!ydoc || !hasOpen) return undefined;
    const onUpdate = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(load, 1200);
    };
    ydoc.on('update', onUpdate);
    return () => {
      ydoc.off('update', onUpdate);
      clearTimeout(timer.current);
    };
  }, [ydoc, hasOpen, load]);

  // Track headings and the selection to offer targets.
  useEffect(() => {
    if (!editor) return undefined;
    const refresh = () => {
      setSections(getSections(editor));
      setSelection(getSelectionBlocks(editor));
    };
    refresh();
    editor.on('update', refresh);
    editor.on('selectionUpdate', refresh);
    return () => {
      editor.off('update', refresh);
      editor.off('selectionUpdate', refresh);
    };
  }, [editor]);

  // "section 3" mentioned in the instruction picks that section automatically.
  const mentioned = /\bsection\s*#?\s*(\d+)\b/i.exec(instruction)?.[1];
  let sectionIdentifier = target === 'selection' ? selection?.id : target;
  if (mentioned && target === 'selection' && !selection) sectionIdentifier = `section:${mentioned}`;

  const submit = async (e) => {
    e?.preventDefault();
    if (!sectionIdentifier) return toast.error('Select some text in the document, or choose a section');
    setSending(true);
    try {
      await aiApi.rewrite({ documentId, instruction: instruction.trim(), sectionIdentifier, autoApply });
      setInstruction('');
      toast.success('AI agent is working — keep editing');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const act = async (p, kind, acceptAi) => {
    setBusy((b) => ({ ...b, [p.id]: kind }));
    try {
      if (kind === 'apply') {
        const r = await aiApi.apply(p.id, { acceptAi });
        const kept = r.analysis?.stats?.conflicts || 0;
        toast.success(`Applied ${r.analysis?.appliedCount ?? ''} change(s)${kept ? ` · ${kept} human edit(s) preserved` : ''}`);
      } else {
        await aiApi.reject(p.id);
        toast('Proposal rejected');
      }
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    } finally {
      setBusy((b) => ({ ...b, [p.id]: undefined }));
    }
  };

  const provider = data?.provider;
  const proposals = data?.proposals ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-zinc-200/70 px-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white">
          <Bot className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-900">AI agent</p>
          {provider && (
            <p className="truncate text-[11px] text-zinc-500">
              {provider.name === 'mock' ? 'Mock AI provider (demo mode — no API key)' : `${provider.name} · ${provider.model}`}
            </p>
          )}
        </div>
        <button onClick={onClose} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close AI panel">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {canEdit ? (
          <form onSubmit={submit} className="space-y-3 border-b border-zinc-100 p-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-600" htmlFor="ai-target">
                Target
              </label>
              <Select id="ai-target" value={target} onChange={(e) => setTarget(e.target.value)} className="h-9 text-[13px]">
                <option value="selection">
                  {selection ? `Current selection (block${selection.start === selection.end ? ` ${selection.start + 1}` : `s ${selection.start + 1}–${selection.end + 1}`})` : 'Current selection (select text first)'}
                </option>
                {sections.map((s) => (
                  <option key={s.number} value={`section:${s.number}`}>
                    {`Section ${s.number}: ${'  '.repeat(s.level - 1)}${s.title.slice(0, 48)}`}
                  </option>
                ))}
                <option value="all">Entire document</option>
              </Select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-600" htmlFor="ai-instruction">
                Instruction
              </label>
              <Textarea
                id="ai-instruction"
                rows={3}
                maxLength={1000}
                placeholder='e.g. "Rewrite section 3 in professional language."'
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e);
                }}
                className="text-[13px]"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK.map((q) => (
                  <button
                    type="button"
                    key={q}
                    onClick={() => setInstruction(q)}
                    className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] text-zinc-600 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-600">
              <input type="checkbox" className="mt-0.5 rounded border-zinc-300 text-brand-600 focus:ring-brand-500" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} />
              <span>Auto-apply safe changes when ready (conflicts always wait for review)</span>
            </label>
            <Button type="submit" icon={Sparkles} className="w-full justify-center" loading={sending} disabled={instruction.trim().length < 3 || !sectionIdentifier}>
              Rewrite {sectionIdentifier?.startsWith('section') ? `section ${sectionIdentifier.split(':')[1]}` : sectionIdentifier === 'all' ? 'document' : 'selection'}
            </Button>
          </form>
        ) : (
          <div className="m-4 flex gap-2 rounded-xl bg-zinc-100 px-3 py-2.5 text-xs text-zinc-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            You have view-only access. Editors can ask the AI agent to rewrite sections.
          </div>
        )}

        <div className="space-y-3 p-4">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Proposals</p>
          {loading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : proposals.length === 0 ? (
            <EmptyState
              className="py-8"
              icon={Sparkles}
              title="No AI proposals yet"
              description="Pick a section, describe the change, and the agent will propose a rewrite you can review."
            />
          ) : (
            proposals.map((p) => (
              <ProposalCard
                key={p.id}
                proposal={p}
                canEdit={canEdit}
                busy={busy[p.id]}
                onApply={(prop, acceptAi) => act(prop, 'apply', acceptAi)}
                onReject={(prop) => act(prop, 'reject')}
              />
            ))
          )}
        </div>
      </div>
      <div className={cx('shrink-0 border-t border-zinc-100 px-4 py-2.5 text-[11px] leading-relaxed text-zinc-400')}>
        Proposals are merged with a version-aware three-way merge. Human edits are never silently overwritten.
      </div>
    </div>
  );
}
