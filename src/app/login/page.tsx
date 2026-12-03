import { eventReturnPath } from "@/domain/event-flow";
import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { GoogleSignIn } from "@/components/auth-controls";
import { authConfigured } from "@/lib/auth";
import { OnboardingSignIn } from "@/components/onboarding-auth";
import { PasswordSignIn } from "@/components/password-controls";
import { currentActor } from "@/lib/actor";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth-layout";
import styles from "@/components/auth-layout.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const returnTo = eventReturnPath(query.returnTo);
  const admin = query.portal === "admin";
  const switching = query.switch === "1";
  const requestedEmail =
    typeof query.email === "string" && query.email.length <= 254
      ? query.email
      : "";
  const memberQuery = new URLSearchParams();
  if (returnTo) memberQuery.set("returnTo", returnTo);
  if (switching) memberQuery.set("switch", "1");
  if (requestedEmail) memberQuery.set("email", requestedEmail);
  const adminQuery = new URLSearchParams(memberQuery);
  adminQuery.set("portal", "admin");
  const memberLogin = memberQuery.size ? `/login?${memberQuery}` : "/login";
  const actor = await currentActor();
  if (actor && !switching) redirect((admin ? undefined : returnTo) ?? (actor.roles.length ? "/admin" : "/member"));
  const enabled =
    authConfigured() &&
    Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return (
    <SiteShell>
      <AuthLayout
        portalReview
        hideEyebrow
        title={actor && switching ? "Switch accounts" : admin ? "Admin login" : "Welcome back"}
        description={admin ? "Sign in with your staff account to access the TPA admin workspace." : "Sign in to manage your profile, documents, and TPA activities."}
      >
          <nav className={styles.loginTabs} aria-label="Sign-in options">
            <Link href={memberLogin} aria-current={admin ? undefined : "page"}>
              Member login
            </Link>
            <Link href={`/login?${adminQuery}`} aria-current={admin ? "page" : undefined}>
              Admin login
            </Link>
          </nav>
          {actor && switching && (
            <p className="notice">
              You are currently signed in as <strong>{actor.email}</strong>.
              Enter the other account’s email and password to change the active
              account in this browser.{" "}
              <Link href={actor.roles.length ? "/admin" : "/member"}>
                Keep using your current account
              </Link>
              .
            </p>
          )}
          {process.env.ONBOARDING_ENABLED === "true" ? (
            <OnboardingSignIn key={String(admin)} admin={admin} initialEmail={requestedEmail} returnTo={returnTo} />
          ) : (
            <PasswordSignIn key={String(admin)} admin={admin} enabled={authConfigured()} returnTo={returnTo} />
          )}
          {enabled && <>
            <div className="auth-divider">or</div>
            <GoogleSignIn key={String(admin)} admin={admin} enabled={enabled} returnTo={returnTo} />
          </>}
          {!authConfigured() && process.env.ONBOARDING_ENABLED !== "true" && (
            <p className="notice">
              Sign-in is temporarily unavailable. Please try again later.
            </p>
          )}
          {!admin && process.env.ONBOARDING_ENABLED === "true" && (
            <p className="auth-switch">New to TPA?{" "}<Link href={returnTo ? "/signup?returnTo="+encodeURIComponent(returnTo) : "/signup"}>Create an account</Link></p>
          )}
          {!admin && <p className="auth-policy auth-membership-note">A TPA account is separate from approved membership.</p>}
      </AuthLayout>
    </SiteShell>
  );
}
