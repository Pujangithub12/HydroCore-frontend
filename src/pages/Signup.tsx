import { useState, type FormEvent } from "react";
import { signup, type AuthResponse } from "../api";
import AuthLayout from "./AuthLayout";

type Props = {
  onSuccess: (data: AuthResponse) => void;
  onSwitch: () => void;
};

export default function Signup({ onSuccess, onSwitch }: Props) {
  const [name, setName] = useState("");
  const [organization, setOrganization] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError("Passwords do not match");
    setError("");
    setLoading(true);
    try {
      onSuccess(await signup(name, email, password, organization));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign up failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Create account</h1>
        <p className="muted">Start tracking your hydropower projects.</p>

        {error && <p className="form-error">{error}</p>}

        <label>
          Full name
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
        </label>

        <label>
          Company / organization
          <input type="text" value={organization} onChange={(e) => setOrganization(e.target.value)} autoComplete="organization" />
        </label>

        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>

        <div className="two-col">
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </label>
        </div>
        <small className="muted">At least 6 characters.</small>

        <button type="submit" className="btn primary block" disabled={loading}>
          {loading ? "Creating account…" : "Sign up"}
        </button>

        <p className="auth-switch">
          Already have an account?{" "}
          <button type="button" className="link" onClick={onSwitch}>
            Sign in
          </button>
        </p>
      </form>
    </AuthLayout>
  );
}
