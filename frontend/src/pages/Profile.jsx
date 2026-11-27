import { useState } from 'react';
import { KeyRound, LogOut, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { authApi, errorMessage } from '../services/api';
import { Avatar, Button, Card, FieldError, Input, Label } from '../components/ui';
import { formatDate } from '../utils/format';

export default function Profile() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const saveName = async (e) => {
    e.preventDefault();
    setSavingName(true);
    try {
      setUser(await authApi.updateMe({ name }));
      toast.success('Profile updated');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingName(false);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    if (pw.newPassword !== pw.confirm) return setPwError('New passwords do not match');
    setSavingPw(true);
    try {
      await authApi.changePassword({ currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      toast.success('Password changed');
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      setPwError(errorMessage(err));
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-8 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Profile & settings</h1>
      <p className="mt-1 text-sm text-zinc-500">Manage your account details and security.</p>

      <Card className="mt-8 flex items-center gap-4 p-6">
        <Avatar name={user.name} id={user.id} size="lg" />
        <div>
          <p className="font-semibold text-zinc-900">{user.name}</p>
          <p className="text-sm text-zinc-500">{user.email}</p>
          <p className="mt-0.5 text-xs text-zinc-400">Member since {formatDate(user.createdAt)}</p>
        </div>
      </Card>

      <Card className="mt-6 p-6">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <UserRound className="h-4 w-4 text-zinc-400" /> Profile
        </h2>
        <form onSubmit={saveName} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="p-name">Display name</Label>
            <Input id="p-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            <p className="mt-1.5 text-xs text-zinc-400">Shown to collaborators on live cursors.</p>
          </div>
          <div>
            <Label htmlFor="p-email">Email</Label>
            <Input id="p-email" value={user.email} disabled />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" loading={savingName} disabled={name.trim().length < 2 || name === user.name}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card className="mt-6 p-6">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <KeyRound className="h-4 w-4 text-zinc-400" /> Change password
        </h2>
        <form onSubmit={savePassword} className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="cur">Current</Label>
            <Input id="cur" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="new">New</Label>
            <Input id="new" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="conf">Confirm</Label>
            <Input id="conf" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
          </div>
          <div className="sm:col-span-3">
            <FieldError>{pwError}</FieldError>
            <Button type="submit" className="mt-1" loading={savingPw} disabled={!pw.currentPassword || !pw.newPassword}>
              Update password
            </Button>
          </div>
        </form>
      </Card>

      <Card className="mt-6 flex items-center justify-between p-6">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Sign out</h2>
          <p className="text-sm text-zinc-500">End your session on this device.</p>
        </div>
        <Button
          variant="secondary"
          icon={LogOut}
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          Log out
        </Button>
      </Card>
    </div>
  );
}
