import { BackLink } from "@/components/back-link";
import { AuthLayout } from "@/components/auth-layout";
import { SiteShell } from "@/components/site-shell";
import { RecoveryRequest } from "@/components/password-controls";
import { recoveryConfigured } from "@/lib/auth-email";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Password recovery",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <SiteShell>
      <AuthLayout portalReview title="Reset your password" description="Request a private, single-use link that expires in 15 minutes.">
          <RecoveryRequest enabled={recoveryConfigured()} />
          <p>
            <BackLink href="/login">Back to sign-in</BackLink>
          </p>
      </AuthLayout>
    </SiteShell>
  );
}
