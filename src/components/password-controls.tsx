"use client";
import { createAuthClient } from "better-auth/react";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { NewPasswordField, PasswordInput } from "./new-password-field";
import { eventReturnPath } from "@/domain/event-flow";
import { passwordPolicy, passwordError, existingPasswordMaximum } from "@/domain/password-policy";
import { FallbackPanel } from "./fallback-screen";
import { LoadingScreen } from "./loading-screen";
import { PortalIcon } from "./portal-icon";
const client = createAuthClient();

export function PasswordResetLanding() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value =
        new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
      setToken(value);
      window.history.replaceState(null, "", "/reset-password");
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (token === null) return <LoadingScreen />;
  return token ? (
    <PasswordUpdate token={token} />
  ) : (
    <FallbackPanel compact kind="expiredLink" />
  );
}

export function PasswordSignIn({ enabled, returnTo, admin = false }: { enabled: boolean; returnTo?: string; admin?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [showPassword, setShowPassword] = useState(false);
  return (
    <form
      className="member-settings"
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setMessage("");
        const data = new FormData(event.currentTarget);
        try {
          const result = await client.signIn.email({
            email: String(data.get("email")),
            password: String(data.get("password")),
          });
          if (result.error) {
            setMessage(
              "Unable to sign in. Check your email and password, or reset your password.",
            );
            return;
          }
          router.replace(admin ? "/admin" : (eventReturnPath(returnTo) ?? "/account"));
          router.refresh();
        } catch {
          setMessage("Unable to connect. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <div className="auth-password-wrapper">
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            maxLength={existingPasswordMaximum}
            required
          />
          <button
            type="button"
            className="auth-password-toggle"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            <PortalIcon name={showPassword ? "eyeOff" : "eye"} />
          </button>
        </div>
      </label>
      <Link href="/forgot-password" className="auth-recovery">
        Forgot password?
      </Link>
      <button className="button" disabled={!enabled || busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="auth-message" role="alert">{message}</p>
    </form>
  );
}

export function RecoveryRequest({ enabled }: { enabled: boolean }) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <form
      className="member-settings"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        const email = String(new FormData(event.currentTarget).get("email"));
        try {
          const result = await client.requestPasswordReset({
            email,
            redirectTo: "/reset-password",
          });
          setMessage(
            result.error
              ? "Recovery is unavailable. Please try again later."
              : "If an account exists for this email, a reset link will arrive shortly.",
          );
        } catch {
          setMessage("Unable to connect. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Email
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <button className="button" disabled={!enabled || busy}>
        {busy ? "Requesting…" : "Send reset link"}
      </button>
      {!enabled && (
        <p className="notice">
          Email recovery is awaiting sender configuration. You can change your
          password while signed in.
        </p>
      )}
      <p role="status">{message}</p>
    </form>
  );
}

export function PasswordUpdate({
  token,
  signedIn = false,
}: {
  token?: string;
  signedIn?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [complete, setComplete] = useState(false);
  const [passwordValue, setPasswordValue] = useState(""),
    [confirmation, setConfirmation] = useState("");
  if (complete)
    return (
      <div>
        <h2>Password saved.</h2>
        <p role="status">
          Your password has been updated. Sign in using the email address that
          received the recovery message. Recovery does not switch an account
          already signed in on this browser.
        </p>
        <Link className="button" href="/login?switch=1">
          Sign in with your new password
        </Link>
      </div>
    );
  return (
    <form
      className="member-settings"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget,
          data = new FormData(form);
        const password = String(data.get("password"));
        if (passwordError(password)) {
          setMessage(passwordError(password));
          return;
        }
        if (password !== data.get("confirm")) {
          setMessage("Passwords must match.");
          return;
        }
        setBusy(true);
        setMessage("");
        try {
          const result = signedIn
            ? await client.changePassword({
                currentPassword: String(data.get("current")),
                newPassword: password,
                revokeOtherSessions: true,
              })
            : await client.resetPassword({
                newPassword: password,
                token: token!,
              });
          if (result.error) {
            setMessage(
              signedIn
                ? "Password could not be changed. Check your current password."
                : "This reset link is invalid or expired. Request a new link.",
            );
            return;
          }
          form.reset();
          setConfirmation("");
          if (signedIn)
            setMessage(
              "Password changed. Other sessions have been signed out.",
            );
          else {
            setComplete(true);
          }
        } catch {
          setMessage("Unable to connect. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {signedIn && (
        <label>
          Current password
          <PasswordInput
            aria-label="Current password"
            name="current"
            autoComplete="current-password"
            required
            maxLength={existingPasswordMaximum}
          />
        </label>
      )}
      <NewPasswordField onChange={setPasswordValue} />
      <label>
        Confirm new password
        <PasswordInput
          aria-label="Confirm new password"
          name="confirm"
          onChange={(e) => setConfirmation(e.target.value)}
          aria-describedby="password-match"
          aria-invalid={!!confirmation && confirmation !== passwordValue}
          autoComplete="new-password"
          required
          minLength={passwordPolicy.minimum}
          maxLength={passwordPolicy.maximum}
        />
      </label>
      <small
        id="password-match"
        className={
          confirmation && confirmation !== passwordValue
            ? "field-error"
            : "field-help"
        }
        aria-live="polite"
      >
        {confirmation
          ? confirmation === passwordValue
            ? "Passwords match."
            : "Passwords must match."
          : "Enter the same password again."}
      </small>
      <button className="button" disabled={busy || (!signedIn && !token)}>
        {busy ? "Saving…" : signedIn ? "Change password" : "Reset password"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
