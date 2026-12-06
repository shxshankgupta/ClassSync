'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { ShieldCheck, ArrowLeft } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      if (isSignUp) {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              display_name: name || email.split('@')[0],
            },
          },
        });

        if (signUpError) throw signUpError;

        setMessage('Registration successful! Please check your email to confirm your account (or log in directly if verification is disabled).');
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (signInError) throw signInError;

        router.push('/');
        router.refresh();
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred during authentication.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#1E3A2F] text-[#F7F3E8] px-4 py-12">
      <div className="w-full max-w-md space-y-6 bg-[#2A4A3B] p-8 rounded-2xl border border-white/10 shadow-xl">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#1E3A2F] border border-white/10 flex items-center justify-center text-[#E8B84B] font-serif font-bold text-2xl shadow-inner">
            C
          </div>
          <h2 className="text-3xl font-serif font-bold text-[#F7F3E8]">
            {isSignUp ? 'Create Host Account' : 'Host Sign In'}
          </h2>
          <p className="text-xs font-mono text-[#F7F3E8]/60">
            Or{' '}
            <button
              onClick={() => {
                setIsSignUp(!isSignUp);
                setError(null);
                setMessage(null);
              }}
              className="text-[#E8B84B] hover:underline font-semibold"
            >
              {isSignUp ? 'sign in to existing account' : 'register new host account'}
            </button>
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-[#1E3A2F] p-4 border border-[#E86A4F]/30 text-xs font-semibold text-[#E86A4F]">
            {error}
          </div>
        )}

        {message && (
          <div className="rounded-xl bg-[#1E3A2F] p-4 border border-[#22c55e]/30 text-xs font-semibold text-[#22c55e]">
            {message}
          </div>
        )}

        <form className="space-y-4" onSubmit={handleAuth}>
          {isSignUp && (
            <div>
              <label htmlFor="name" className="block text-xs font-mono font-semibold uppercase tracking-wider text-[#F7F3E8]/60 mb-1">
                Display Name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required={isSignUp}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl bg-[#1E3A2F] border border-white/10 px-4 py-3 text-sm text-[#F7F3E8] placeholder-[#F7F3E8]/30 focus:border-[#E8B84B] focus:outline-none"
                placeholder="Display Name"
              />
            </div>
          )}

          <div>
            <label htmlFor="email-address" className="block text-xs font-mono font-semibold uppercase tracking-wider text-[#F7F3E8]/60 mb-1">
              Email Address
            </label>
            <input
              id="email-address"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl bg-[#1E3A2F] border border-white/10 px-4 py-3 text-sm text-[#F7F3E8] placeholder-[#F7F3E8]/30 focus:border-[#E8B84B] focus:outline-none"
              placeholder="Email address"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-mono font-semibold uppercase tracking-wider text-[#F7F3E8]/60 mb-1">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl bg-[#1E3A2F] border border-white/10 px-4 py-3 text-sm text-[#F7F3E8] placeholder-[#F7F3E8]/30 focus:border-[#E8B84B] focus:outline-none"
              placeholder="Password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#E8B84B] px-5 py-3.5 text-sm font-bold text-[#1E3A2F] hover:bg-[#F2C866] transition disabled:opacity-50 shadow-md"
          >
            {loading ? 'Processing…' : isSignUp ? 'Sign Up' : 'Sign In'}
          </button>
        </form>

        <div className="text-center pt-2">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-mono text-[#F7F3E8]/60 hover:text-[#F7F3E8]">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
