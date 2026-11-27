import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bot, Check, CloudOff, Copy, Eye, FilePlus2, FileText, Loader2, Menu, Share2, UserPlus, Wifi } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { documentApi, errorMessage } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { useCollaboration } from '../hooks/useCollaboration';
import { EditorSurface, useCollaborativeEditor } from '../editor/CollaborativeEditor';
import Toolbar from '../editor/Toolbar';
import AISidebar from '../editor/AISidebar';
import { CreateDocumentModal, InviteMemberModal } from '../components/Modals';
import { AvatarStack, Button, cx, ErrorState, Input, Modal, PageLoader, RoleBadge, Spinner } from '../components/ui';
import { colorFor, timeAgo } from '../utils/format';
import { LogoMark } from '../components/Logo';

function SyncStatus({ status, synced, unsynced, readOnly }) {
  let icon = Check;
  let label = 'Saved';
  let cls = 'text-emerald-600';
  if (status === 'disconnected') {
    icon = CloudOff;
    label = 'Offline — reconnecting…';
    cls = 'text-amber-600';
  } else if (status === 'connecting' || !synced) {
    icon = Loader2;
    label = 'Connecting…';
    cls = 'text-zinc-500';
  } else if (unsynced > 0) {
    icon = Loader2;
    label = 'Syncing…';
    cls = 'text-zinc-500';
  } else if (readOnly) {
    icon = Eye;
    label = 'Live · read-only';
    cls = 'text-zinc-500';
  }
  const Icon = icon;
  return (
    <span className={cx('flex items-center gap-1.5 text-xs font-medium whitespace-nowrap', cls)} role="status" aria-live="polite" data-testid="sync-status">
      <Icon className={cx('h-3.5 w-3.5', Icon === Loader2 && 'animate-spin')} />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

function DocSidebar({ doc, docs, canEdit, onNew }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 px-3">
        <Link to="/" title="Dashboard">
          <LogoMark className="h-7 w-7" />
        </Link>
        <Link to={`/workspaces/${doc.workspace.id}`} className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60">
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span className="truncate">{doc.workspace.name}</span>
        </Link>
      </div>
      <div className="flex items-center justify-between px-5 pt-2 pb-1.5">
        <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Documents</span>
        {canEdit && (
          <button onClick={onNew} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700" title="New document" aria-label="New document">
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4 scrollbar-thin">
        {!docs ? (
          <div className="p-2">
            <Spinner className="h-4 w-4" />
          </div>
        ) : (
          docs.map((d) => (
            <NavLink
              key={d.id}
              to={`/documents/${d.id}`}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors',
                  isActive ? 'bg-white font-medium text-zinc-900 shadow-xs ring-1 ring-zinc-200/70' : 'text-zinc-600 hover:bg-zinc-200/50',
                )
              }
            >
              <FileText className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">{d.title}</span>
            </NavLink>
          ))
        )}
      </nav>
      {canEdit && (
        <div className="border-t border-zinc-200/70 p-3">
          <Button variant="secondary" size="sm" icon={FilePlus2} className="w-full justify-center" onClick={onNew}>
            New document
          </Button>
        </div>
      )}
    </div>
  );
}

function ShareModal({ open, onClose, doc, isOwner, onInvite }) {
  const url = window.location.href;
  return (
    <Modal open={open} onClose={onClose} title="Share document" description={`Anyone who is a member of “${doc.workspace.name}” can open this document.`}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <Input readOnly value={url} onFocus={(e) => e.target.select()} />
          <Button
            variant="secondary"
            icon={Copy}
            onClick={async () => {
              await navigator.clipboard?.writeText(url);
              toast.success('Link copied');
            }}
          >
            Copy
          </Button>
        </div>
        {isOwner ? (
          <Button icon={UserPlus} onClick={onInvite}>
            Invite people to the workspace
          </Button>
        ) : (
          <p className="text-sm text-zinc-500">Ask the workspace owner to invite new collaborators.</p>
        )}
      </div>
    </Modal>
  );
}

function TitleInput({ doc, canEdit, onSaved }) {
  const [title, setTitle] = useState(doc.title);
  useEffect(() => setTitle(doc.title), [doc.title]);
  const save = async () => {
    const t = title.trim();
    if (!t) return setTitle(doc.title);
    if (t === doc.title) return;
    try {
      onSaved(await documentApi.update(doc.id, { title: t }));
    } catch (err) {
      toast.error(errorMessage(err));
      setTitle(doc.title);
    }
  };
  return (
    <input
      value={title}
      disabled={!canEdit}
      maxLength={200}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      aria-label="Document title"
      className="w-full min-w-0 truncate rounded-md border-0 bg-transparent px-1.5 py-1 text-[15px] font-semibold text-zinc-900 hover:bg-zinc-100 focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none disabled:hover:bg-transparent"
    />
  );
}

export default function DocumentEditor() {
  const { id } = useParams();
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const { data: doc, error, loading, setData: setDoc } = useFetch(() => documentApi.get(id), [id]);
  const workspaceId = doc?.workspace?.id;
  const { data: docs, reload: reloadDocs } = useFetch(() => (workspaceId ? documentApi.list(workspaceId) : Promise.resolve(null)), [workspaceId]);

  const collab = useCollaboration(doc ? id : null, token);
  const me = useMemo(() => ({ id: user.id, name: user.name, color: colorFor(user.id) }), [user.id, user.name]);

  const [aiOpen, setAiOpen] = useState(() => window.innerWidth >= 1280);
  const [mobileNav, setMobileNav] = useState(false);
  const [modal, setModal] = useState(null);

  useEffect(() => setMobileNav(false), [id]);

  if (loading && !doc) return <PageLoader label="Opening document…" />;
  if (error) return <ErrorState message={error} onRetry={() => navigate('/')} />;
  if (collab.authError) return <ErrorState message={`Collaboration access denied: ${collab.authError}`} onRetry={() => navigate('/')} />;

  // Server-side role is authoritative; the socket also reports read-only scope.
  const canEdit = doc.role !== 'VIEWER' && !collab.readOnly;

  return (
    <div className="flex h-full bg-white">
      {/* Left sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200/70 bg-zinc-50 md:block">
        <DocSidebar doc={doc} docs={docs} canEdit={doc.role !== 'VIEWER'} onNew={() => setModal('new')} />
      </aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-zinc-900/30" onClick={() => setMobileNav(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-zinc-50 shadow-xl">
            <DocSidebar doc={doc} docs={docs} canEdit={doc.role !== 'VIEWER'} onNew={() => setModal('new')} />
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-200/70 px-3 sm:px-4">
          <button className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 md:hidden" onClick={() => setMobileNav(true)} aria-label="Open documents">
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <TitleInput doc={doc} canEdit={doc.role !== 'VIEWER'} onSaved={(d) => { setDoc({ ...doc, ...d }); reloadDocs({ silent: true }); }} />
            {doc.role === 'VIEWER' && <RoleBadge role="VIEWER" className="hidden sm:inline-flex" />}
          </div>
          <SyncStatus status={collab.status} synced={collab.synced} unsynced={collab.unsynced} readOnly={!canEdit} />
          <div className="hidden items-center gap-2 border-l border-zinc-200 pl-3 sm:flex" data-testid="presence">
            <Wifi className="h-3.5 w-3.5 text-zinc-300" />
            <AvatarStack users={collab.peers.map((p) => ({ ...p, title: p.self ? `${p.name} (you)` : p.name }))} />
          </div>
          <Button variant="secondary" size="sm" icon={Share2} onClick={() => setModal('share')}>
            <span className="hidden sm:inline">Share</span>
          </Button>
          <Button size="sm" variant={aiOpen ? 'primary' : 'secondary'} icon={Bot} onClick={() => setAiOpen((o) => !o)} aria-pressed={aiOpen}>
            <span className="hidden sm:inline">AI assistant</span>
          </Button>
        </header>

        <div className="min-h-0 flex-1">
          {collab.doc && collab.provider ? (
            <EditorPane key={id} collab={collab} me={me} canEdit={canEdit} doc={doc} aiOpen={aiOpen} setAiOpen={setAiOpen} />
          ) : (
            <PageLoader label="Connecting to collaboration server…" />
          )}
        </div>
      </div>

      <CreateDocumentModal open={modal === 'new'} onClose={() => setModal(null)} workspaceId={workspaceId} onCreated={() => reloadDocs({ silent: true })} />
      <ShareModal open={modal === 'share'} onClose={() => setModal(null)} doc={doc} isOwner={doc.role === 'OWNER'} onInvite={() => setModal('invite')} />
      <InviteMemberModal open={modal === 'invite'} onClose={() => setModal(null)} workspaceId={workspaceId} />
    </div>
  );
}

function EditorPane({ collab, me, canEdit, doc, aiOpen, setAiOpen }) {
  const editor = useCollaborativeEditor({ doc: collab.doc, provider: collab.provider, user: me, readOnly: !canEdit });

  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="sticky top-0 z-10 border-b border-zinc-100 bg-white/90 px-3 py-1.5 backdrop-blur sm:px-6">
          <Toolbar editor={editor} disabled={!canEdit} />
        </div>
        <div className="mx-auto max-w-3xl px-5 pt-10 pb-32 sm:px-10">
          {!canEdit && (
            <div className="mb-6 flex items-center gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-xs text-zinc-600">
              <Eye className="h-3.5 w-3.5" /> You are viewing this document in read-only mode. Changes from editors appear live.
            </div>
          )}
          {!collab.synced && <p className="mb-4 text-xs text-zinc-400">Loading latest content…</p>}
          <EditorSurface editor={editor} />
          <p className="mt-16 text-xs text-zinc-400">Last updated {timeAgo(doc.updatedAt)} · version {doc.version}</p>
        </div>
      </div>
      {aiOpen && (
        <aside className="fixed inset-y-0 right-0 z-30 w-full max-w-[400px] border-l border-zinc-200/70 bg-zinc-50/95 shadow-xl backdrop-blur xl:static xl:w-[380px] xl:shadow-none" aria-label="AI assistant">
          <AISidebar editor={editor} ydoc={collab.doc} documentId={doc.id} canEdit={canEdit} onMessage={collab.onMessage} onClose={() => setAiOpen(false)} />
        </aside>
      )}
    </div>
  );
}
