import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { documentApi, errorMessage, workspaceApi } from '../services/api';
import { useWorkspaces } from '../context/WorkspacesContext';
import { Button, FieldError, Input, Label, Modal, Select, Textarea } from './ui';

export function CreateWorkspaceModal({ open, onClose }) {
  const { reload } = useWorkspaces();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ name: '', description: '' });
      setError('');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) return setError('Workspace name must be at least 2 characters');
    setSaving(true);
    try {
      const ws = await workspaceApi.create(form);
      await reload({ silent: true });
      toast.success(`Workspace “${ws.name}” created`);
      onClose();
      navigate(`/workspaces/${ws.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create workspace"
      description="A workspace groups documents and the people (and AI agents) who work on them."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-ws" loading={saving}>
            Create workspace
          </Button>
        </>
      }
    >
      <form id="create-ws" onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="ws-name">Name</Label>
          <Input id="ws-name" autoFocus placeholder="e.g. Product Launch" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="ws-desc" hint="Optional">
            Description
          </Label>
          <Textarea id="ws-desc" rows={3} maxLength={500} placeholder="What is this workspace for?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <FieldError>{error}</FieldError>
      </form>
    </Modal>
  );
}

export function EditWorkspaceModal({ open, onClose, workspace, onSaved }) {
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { reload } = useWorkspaces();

  useEffect(() => {
    if (open && workspace) {
      setForm({ name: workspace.name, description: workspace.description || '' });
      setError('');
    }
  }, [open, workspace]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await workspaceApi.update(workspace.id, form);
      await reload({ silent: true });
      toast.success('Workspace updated');
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Workspace settings"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-ws" loading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-ws" onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="ews-name">Name</Label>
          <Input id="ews-name" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="ews-desc">Description</Label>
          <Textarea id="ews-desc" rows={3} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <FieldError>{error}</FieldError>
      </form>
    </Modal>
  );
}

/** Create a document; if no workspaceId is given, the user picks one they can edit. */
export function CreateDocumentModal({ open, onClose, workspaceId: fixedWorkspaceId, onCreated }) {
  const { workspaces, reload } = useWorkspaces();
  const navigate = useNavigate();
  const editable = workspaces.filter((w) => w.role !== 'VIEWER');
  const [title, setTitle] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle('');
      setError('');
      setWorkspaceId(fixedWorkspaceId || editable[0]?.id || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fixedWorkspaceId]);

  const submit = async (e) => {
    e.preventDefault();
    if (!workspaceId) return setError('Create a workspace first');
    setSaving(true);
    try {
      const doc = await documentApi.create({ workspaceId, title: title.trim() || 'Untitled document' });
      reload({ silent: true });
      onCreated?.(doc);
      onClose();
      navigate(`/documents/${doc.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New document"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-doc" loading={saving} disabled={!workspaceId}>
            Create & open
          </Button>
        </>
      }
    >
      <form id="create-doc" onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="doc-title">Title</Label>
          <Input id="doc-title" autoFocus placeholder="Untitled document" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        {!fixedWorkspaceId && (
          <div>
            <Label htmlFor="doc-ws">Workspace</Label>
            {editable.length ? (
              <Select id="doc-ws" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                {editable.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="text-sm text-zinc-500">You need a workspace where you are an owner or editor.</p>
            )}
          </div>
        )}
        <FieldError>{error}</FieldError>
      </form>
    </Modal>
  );
}

export function InviteMemberModal({ open, onClose, workspaceId, onInvited }) {
  const [form, setForm] = useState({ email: '', role: 'EDITOR' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ email: '', role: 'EDITOR' });
      setError('');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const member = await workspaceApi.addMember(workspaceId, form);
      toast.success(`${member.user.name} added as ${member.role.toLowerCase()}`);
      onInvited?.(member);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite a member"
      description="Add someone who already has an account. Editors can write; viewers have read-only access."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="invite" loading={saving}>
            Send invite
          </Button>
        </>
      }
    >
      <form id="invite" onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="inv-email">Email address</Label>
          <Input id="inv-email" type="email" autoFocus required placeholder="teammate@company.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="inv-role">Role</Label>
          <Select id="inv-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="EDITOR">Editor — can edit documents and use the AI agent</option>
            <option value="VIEWER">Viewer — read-only access</option>
          </Select>
        </div>
        <FieldError>{error}</FieldError>
      </form>
    </Modal>
  );
}
