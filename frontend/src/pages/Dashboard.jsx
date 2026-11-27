import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, FilePlus2, FileText, FolderKanban, FolderPlus, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspaces } from '../context/WorkspacesContext';
import { documentApi } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { CreateDocumentModal, CreateWorkspaceModal } from '../components/Modals';
import { Button, Card, EmptyState, ErrorState, RoleBadge, Spinner } from '../components/ui';
import { timeAgo } from '../utils/format';

function Stat({ icon: Icon, label, value, tone }) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-2xl font-semibold tracking-tight text-zinc-900">{value ?? '—'}</p>
        <p className="text-sm text-zinc-500">{label}</p>
      </div>
    </Card>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Dashboard() {
  const { user } = useAuth();
  const { workspaces, loading: wsLoading } = useWorkspaces();
  const { data, loading, error, reload } = useFetch(() => documentApi.dashboard(), [workspaces.length]);
  const [newWs, setNewWs] = useState(false);
  const [newDoc, setNewDoc] = useState(false);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 lg:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            {greeting()}, {user?.name?.split(' ')[0]} 👋
          </h1>
          <p className="mt-1 text-sm text-zinc-500">Here is what is happening across your workspaces.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={FolderPlus} onClick={() => setNewWs(true)}>
            New workspace
          </Button>
          <Button icon={FilePlus2} onClick={() => setNewDoc(true)} disabled={!workspaces.some((w) => w.role !== 'VIEWER')}>
            New document
          </Button>
        </div>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Stat icon={FolderKanban} label="Workspaces" value={data?.workspaceCount} tone="bg-brand-50 text-brand-600" />
        <Stat icon={FileText} label="Documents" value={data?.documentCount} tone="bg-emerald-50 text-emerald-600" />
        <Stat icon={Bot} label="AI edits requested" value={data?.aiEditCount} tone="bg-fuchsia-50 text-fuchsia-600" />
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-900">Recent documents</h2>
          {loading && !data ? (
            <Card className="flex justify-center p-10">
              <Spinner />
            </Card>
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : data.recentDocuments.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents yet"
              description={workspaces.length ? 'Create your first document and invite collaborators to write with you in real time.' : 'Start by creating a workspace, then add documents to it.'}
              action={
                workspaces.length ? (
                  <Button icon={FilePlus2} onClick={() => setNewDoc(true)}>
                    New document
                  </Button>
                ) : (
                  <Button icon={FolderPlus} onClick={() => setNewWs(true)}>
                    Create workspace
                  </Button>
                )
              }
            />
          ) : (
            <Card className="divide-y divide-zinc-100 overflow-hidden">
              {data.recentDocuments.map((d) => (
                <Link key={d.id} to={`/documents/${d.id}`} className="group flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-zinc-50">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500 group-hover:bg-brand-50 group-hover:text-brand-600">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900">{d.title}</p>
                    <p className="truncate text-xs text-zinc-500">
                      {d.workspace.name} · edited {timeAgo(d.updatedAt)}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-zinc-300 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-500" />
                </Link>
              ))}
            </Card>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-900">Your workspaces</h2>
          {wsLoading && !workspaces.length ? (
            <Card className="flex justify-center p-10">
              <Spinner />
            </Card>
          ) : workspaces.length === 0 ? (
            <EmptyState icon={FolderKanban} title="No workspaces" description="Workspaces group documents and collaborators." />
          ) : (
            <div className="space-y-2.5">
              {workspaces.map((w) => (
                <Link key={w.id} to={`/workspaces/${w.id}`}>
                  <Card className="mb-2.5 p-4 transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate font-medium text-zinc-900">{w.name}</p>
                      <RoleBadge role={w.role} />
                    </div>
                    {w.description && <p className="mt-1 line-clamp-2 text-xs text-zinc-500">{w.description}</p>}
                    <div className="mt-3 flex gap-4 text-xs text-zinc-500">
                      <span className="flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5" /> {w.documentCount}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" /> {w.memberCount}
                      </span>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <CreateWorkspaceModal open={newWs} onClose={() => setNewWs(false)} />
      <CreateDocumentModal open={newDoc} onClose={() => setNewDoc(false)} />
    </div>
  );
}
