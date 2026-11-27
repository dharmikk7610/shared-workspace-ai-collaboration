import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FilePlus2, FileText, LogOut, Settings2, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useWorkspaces } from '../context/WorkspacesContext';
import { documentApi, errorMessage, workspaceApi } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { CreateDocumentModal, EditWorkspaceModal, InviteMemberModal } from '../components/Modals';
import { Avatar, Button, Card, ConfirmDialog, EmptyState, ErrorState, PageLoader, RoleBadge, Select } from '../components/ui';
import { formatDate, timeAgo } from '../utils/format';

export default function Workspace() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { reload: reloadWorkspaces } = useWorkspaces();
  const { data: ws, loading, error, reload } = useFetch(() => workspaceApi.get(id), [id]);
  const [modal, setModal] = useState(null); // 'doc' | 'invite' | 'edit' | 'delete' | {type:'deleteDoc', doc} | {type:'remove', member}
  const [busy, setBusy] = useState(false);

  if (loading && !ws) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const isOwner = ws.role === 'OWNER';
  const canEdit = ws.role !== 'VIEWER';
  const close = () => setModal(null);

  const changeRole = async (member, role) => {
    try {
      await workspaceApi.updateMember(id, member.id, { role });
      toast.success(`${member.user.name} is now ${role.toLowerCase()}`);
      reload({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const runDanger = async (fn, success, after) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      close();
      after?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const me = ws.members.find((m) => m.user.id === user.id);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 lg:py-10">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-900">{ws.name}</h1>
            <RoleBadge role={ws.role} />
          </div>
          <p className="mt-1 text-sm text-zinc-500">{ws.description || 'No description'}</p>
          <p className="mt-1 text-xs text-zinc-400">
            Owned by {ws.owner.name} · created {formatDate(ws.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isOwner && (
            <>
              <Button variant="secondary" icon={Settings2} onClick={() => setModal('edit')}>
                Settings
              </Button>
              <Button variant="secondary" icon={UserPlus} onClick={() => setModal('invite')}>
                Invite
              </Button>
            </>
          )}
          {canEdit && (
            <Button icon={FilePlus2} onClick={() => setModal('doc')}>
              New document
            </Button>
          )}
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Documents */}
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            Documents <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-500">{ws.documents.length}</span>
          </h2>
          {ws.documents.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents in this workspace"
              description={canEdit ? 'Create a document and start writing together.' : 'Editors have not created any documents yet.'}
              action={
                canEdit && (
                  <Button icon={FilePlus2} onClick={() => setModal('doc')}>
                    New document
                  </Button>
                )
              }
            />
          ) : (
            <Card className="divide-y divide-zinc-100 overflow-hidden">
              {ws.documents.map((d) => (
                <div key={d.id} className="group flex items-center gap-3.5 px-5 py-3.5 hover:bg-zinc-50">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500">
                    <FileText className="h-4 w-4" />
                  </div>
                  <Link to={`/documents/${d.id}`} className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900 group-hover:text-brand-700">{d.title}</p>
                    <p className="truncate text-xs text-zinc-500">
                      Updated {timeAgo(d.updatedAt)} · by {d.creator.name}
                    </p>
                  </Link>
                  {(isOwner || (canEdit && d.creator.id === user.id)) && (
                    <Button
                      variant="danger-ghost"
                      size="icon"
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                      aria-label={`Delete ${d.title}`}
                      onClick={() => setModal({ type: 'deleteDoc', doc: d })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          )}
        </section>

        {/* Members */}
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <Users className="h-4 w-4 text-zinc-400" /> Members
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-500">{ws.members.length}</span>
          </h2>
          <Card className="divide-y divide-zinc-100">
            {ws.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={m.user.name} id={m.user.id} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900">
                    {m.user.name} {m.user.id === user.id && <span className="text-zinc-400">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-zinc-500">{m.user.email}</p>
                </div>
                {isOwner && m.role !== 'OWNER' ? (
                  <div className="flex items-center gap-1">
                    <Select className="h-8 w-[92px] text-xs" value={m.role} onChange={(e) => changeRole(m, e.target.value)} aria-label="Role">
                      <option value="EDITOR">Editor</option>
                      <option value="VIEWER">Viewer</option>
                    </Select>
                    <Button variant="danger-ghost" size="icon" aria-label={`Remove ${m.user.name}`} onClick={() => setModal({ type: 'remove', member: m })}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <RoleBadge role={m.role} />
                )}
              </div>
            ))}
          </Card>
          <div className="mt-4 rounded-xl bg-zinc-100/70 p-4 text-xs leading-relaxed text-zinc-500">
            <p>
              <b className="text-zinc-700">Owner</b> manages the workspace and members. <b className="text-zinc-700">Editors</b> write and use the AI agent.{' '}
              <b className="text-zinc-700">Viewers</b> have read-only access, enforced by the server.
            </p>
          </div>
          {isOwner ? (
            <Button variant="danger-ghost" size="sm" icon={Trash2} className="mt-3" onClick={() => setModal('delete')}>
              Delete workspace
            </Button>
          ) : (
            me && (
              <Button variant="danger-ghost" size="sm" icon={LogOut} className="mt-3" onClick={() => setModal({ type: 'remove', member: me, leave: true })}>
                Leave workspace
              </Button>
            )
          )}
        </section>
      </div>

      <CreateDocumentModal open={modal === 'doc'} onClose={close} workspaceId={id} />
      <InviteMemberModal open={modal === 'invite'} onClose={close} workspaceId={id} onInvited={() => reload({ silent: true })} />
      <EditWorkspaceModal open={modal === 'edit'} onClose={close} workspace={ws} onSaved={() => reload({ silent: true })} />
      <ConfirmDialog
        open={modal === 'delete'}
        onClose={close}
        loading={busy}
        title={`Delete “${ws.name}”?`}
        description="All documents, history and AI proposals in this workspace will be permanently deleted. This cannot be undone."
        confirmLabel="Delete workspace"
        onConfirm={() =>
          runDanger(() => workspaceApi.remove(id), 'Workspace deleted', () => {
            reloadWorkspaces({ silent: true });
            navigate('/');
          })
        }
      />
      <ConfirmDialog
        open={modal?.type === 'deleteDoc'}
        onClose={close}
        loading={busy}
        title={`Delete “${modal?.doc?.title}”?`}
        description="The document and its history will be permanently deleted for everyone."
        confirmLabel="Delete document"
        onConfirm={() => runDanger(() => documentApi.remove(modal.doc.id), 'Document deleted', () => reload({ silent: true }))}
      />
      <ConfirmDialog
        open={modal?.type === 'remove'}
        onClose={close}
        loading={busy}
        title={modal?.leave ? 'Leave this workspace?' : `Remove ${modal?.member?.user?.name}?`}
        description={modal?.leave ? 'You will lose access to all of its documents.' : 'They will immediately lose access, including open editor sessions.'}
        confirmLabel={modal?.leave ? 'Leave' : 'Remove'}
        onConfirm={() =>
          runDanger(
            () => workspaceApi.removeMember(id, modal.member.id),
            modal.leave ? 'You left the workspace' : 'Member removed',
            () => {
              if (modal.leave) {
                reloadWorkspaces({ silent: true });
                navigate('/');
              } else reload({ silent: true });
            },
          )
        }
      />
    </div>
  );
}
