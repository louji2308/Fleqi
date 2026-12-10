import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@fleqi/ui";
import type { SessionInfo, WorkspaceClient } from "./data/client";

/**
 * Sign-in / create-account gate.
 *
 * Renders before any workspace data exists. The first account creates the
 * workspace; later accounts are refused by the API until invitations ship, and
 * that refusal is shown verbatim rather than hidden.
 */
export function AuthScreen({
  client,
  signupOpen,
  onSignedIn
}: {
  client: WorkspaceClient;
  signupOpen: boolean;
  onSignedIn: (session: SessionInfo) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">(signupOpen ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The sign-up status arrives after the first render; open the first-account
  // form once it is known, unless the visitor already chose to sign in.
  useEffect(() => {
    if (signupOpen) setMode((current) => (current === "signin" ? "signup" : current));
  }, [signupOpen]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const session =
        mode === "signup"
          ? await client.signup!({ email, name, password, workspaceName: workspaceName || undefined })
          : await client.signin!({ email, password });
      onSignedIn(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="fq-auth">
      <div className="fq-auth__panel">
        <span className="fq-auth__brand">fleqi.</span>
        <p className="fq-eyebrow">{mode === "signup" ? "Create the first account" : "Sign in"}</p>
        <form className="fq-stack" onSubmit={submit}>
          {mode === "signup" ? (
            <>
              <label className="fq-field">
                <span className="fq-label">Your name</span>
                <input
                  className="fq-input"
                  name="name"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </label>
              <label className="fq-field">
                <span className="fq-label">Workspace name</span>
                <input
                  className="fq-input"
                  name="workspaceName"
                  placeholder="Optional"
                  value={workspaceName}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                />
              </label>
            </>
          ) : null}
          <label className="fq-field">
            <span className="fq-label">Email</span>
            <input
              className="fq-input"
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="fq-field">
            <span className="fq-label">Password</span>
            <input
              className="fq-input"
              type="password"
              name="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={mode === "signup" ? 10 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {mode === "signup" ? (
            <p className="fq-form-note">At least 10 characters. Stored as a salted scrypt hash.</p>
          ) : null}
          {error ? (
            <p className="fq-form-note" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Working…" : mode === "signup" ? "Create account" : "Sign in"}
          </Button>
        </form>
        {signupOpen ? (
          <Button
            variant="link"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setError(null);
            }}
          >
            {mode === "signup" ? "I already have an account" : "Create the first account"}
          </Button>
        ) : (
          <p className="fq-form-note">
            Sign-up is closed: invitations are not implemented yet. Ask the workspace owner to add you.
          </p>
        )}
      </div>
    </main>
  );
}
