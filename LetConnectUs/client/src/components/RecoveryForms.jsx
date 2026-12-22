import { useState } from "react";
import { requestPasswordReset, resendVerificationEmail, resetPassword } from "../services/auth.service.js";

const COPY = {
  forgot: {
    title: "Forgot your password?",
    text: "Enter your email and we will send you a reset link.",
    button: "Send reset link",
    send: requestPasswordReset,
  },
  resend: {
    title: "Resend verification email",
    text: "Enter the email you signed up with.",
    button: "Send new link",
    send: resendVerificationEmail,
  },
};

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function submit(work) {
    setBusy(true);
    setError("");
    try {
      const response = await work();
      setDone(response.message);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, done, submit };
}

export function EmailRequestForm({ type, onBack }) {
  const [email, setEmail] = useState("");
  const { busy, error, done, submit } = useSubmit();
  const copy = COPY[type];

  return (
    <div className="auth-form">
      <h2>{copy.title}</h2>
      {done ? <p className="auth-success">{done}</p> : (
        <>
          <p>{copy.text}</p>
          <form onSubmit={(event) => {
            event.preventDefault();
            submit(() => copy.send(email));
          }}>
            <label htmlFor="recovery-email">Email address</label>
            <input
              id="recovery-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button type="submit" className="auth-submit-btn" disabled={busy}>
              {busy ? "Sending..." : copy.button}
            </button>
          </form>
        </>
      )}
      <button type="button" className="link-button" onClick={onBack}>Back to login</button>
    </div>
  );
}

export function ResetPasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { busy, error, setError, done, submit } = useSubmit();
  const token = new URLSearchParams(window.location.search).get("token") || "";

  function handleSubmit(event) {
    event.preventDefault();
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    submit(() => resetPassword(token, password));
  }

  return (
    <div className="auth-form">
      <h2>Choose a new password</h2>
      {done ? <p className="auth-success">{done}</p> : (
        <form onSubmit={handleSubmit}>
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
            required
          />
          <label htmlFor="new-password-confirm">Confirm password</label>
          <input
            id="new-password-confirm"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            required
          />
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" className="auth-submit-btn" disabled={busy}>
            {busy ? "Saving..." : "Change password"}
          </button>
        </form>
      )}
      <button type="button" className="link-button" onClick={() => window.location.assign("/")}>
        Back to login
      </button>
    </div>
  );
}
