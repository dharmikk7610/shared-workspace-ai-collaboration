import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import AuthLayout from '../layouts/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../services/api';
import { Button, cx, FieldError, Input, Label } from '../components/ui';

const RULES = [
  { test: (p) => p.length >= 8, label: '8+ characters' },
  { test: (p) => /[A-Za-z]/.test(p), label: 'a letter' },
  { test: (p) => /\d/.test(p), label: 'a number' },
];

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const validate = () => {
    const e = {};
    if (form.name.trim().length < 2) e.name = 'Enter your full name';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email address';
    if (!RULES.every((r) => r.test(form.password))) e.password = 'Password does not meet the requirements';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      await register(form);
      toast.success('Account created — welcome to Cowrite!');
      navigate('/', { replace: true });
    } catch (err) {
      setErrors({ form: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start a workspace and invite your team in under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div>
          <Label htmlFor="name">Full name</Label>
          <Input id="name" autoComplete="name" autoFocus placeholder="Ada Lovelace" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <FieldError>{errors.name}</FieldError>
        </div>
        <div>
          <Label htmlFor="email">Work email</Label>
          <Input id="email" type="email" autoComplete="email" placeholder="you@company.com" value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <FieldError>{errors.email}</FieldError>
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" autoComplete="new-password" placeholder="Create a password" value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {RULES.map((r) => {
              const ok = r.test(form.password);
              return (
                <li key={r.label} className={cx('flex items-center gap-1 text-xs', ok ? 'text-emerald-600' : 'text-zinc-400')}>
                  <Check className="h-3 w-3" />
                  {r.label}
                </li>
              );
            })}
          </ul>
        </div>
        {errors.form && <div className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700 ring-1 ring-red-100">{errors.form}</div>}
        <Button type="submit" size="lg" className="w-full justify-center" loading={loading}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
