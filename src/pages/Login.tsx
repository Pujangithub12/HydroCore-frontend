import { useState, type FormEvent } from "react";
import { login, type AuthResponse } from "../api";
import AuthLayout from "./AuthLayout";

type Props = {
  onSuccess: (data: AuthResponse) => void;
  onSwitch: () => void;
};

export default function Login({ onSuccess, onSwitch }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      onSuccess(await login(email, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Sign in</h1>
        <p className="muted">Welcome back to HydroCore.</p>

        {error && <p className="form-error">{error}</p>}

        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>

        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <button type="submit" className="btn primary block" disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </button>

        <p className="auth-switch">
          New to HydroCore?{" "}
          <button type="button" className="link" onClick={onSwitch}>
            Create an account
          </button>
        </p>
      </form>
    </AuthLayout>
  );
}
