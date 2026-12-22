import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseOptions } from "../../src/lib/database-options";
import { openMail } from "../../src/lib/onboarding-mail";
import { invitationDefaults } from "../../src/domain/invitation-template";
import { createEmailVerificationToken } from "better-auth/api";
test.beforeEach(async () => {
  test.skip(
    !process.env.TPA_DATABASE_NAME?.startsWith("tpa_onboarding_test_"),
    "Requires an isolated database and mail sink.",
  );
  // Each journey models a different visitor. Keep the production limiter active,
  // but do not share its synthetic loopback bucket between isolated test cases.
  const db = new Pool(databaseOptions());
  try {
    const actual = (await db.query("SELECT current_database() AS name")).rows[0]
      .name;
    expect(actual).toBe(process.env.TPA_DATABASE_NAME);
    await db.query('DELETE FROM public."rateLimit"');
  } finally {
    await db.end();
  }
});
test("verification links show their own account for signed-out visitors and an unrelated staff session", async ({
  browser,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Session boundaries are independent of viewport.",
  );
  const db = new Pool(databaseOptions());
  const target = await browser.newContext(),
    staff = await browser.newContext();
  const origin = process.env.TPA_TEST_URL!;
  const targetEmail = randomUUID() + "@example.invalid",
    staffEmail = randomUUID() + "@example.invalid";
  try {
    for (const [context, email] of [
      [target, targetEmail],
      [staff, staffEmail],
    ] as const) {
      const response = await context.request.post(
        origin + "/api/auth/sign-up/email",
        {
          headers: { origin },
          data: {
            name: "Verification link test",
            requestedMembershipPlan: "Life",
            email,
            password: "Browser!1234",
          },
        },
      );
      expect(response.ok()).toBeTruthy();
    }
    const staffId = (
      await db.query('SELECT id FROM public."user" WHERE email=$1', [
        staffEmail,
      ])
    ).rows[0].id;
    await db.query(
      'UPDATE public."user" SET "emailVerified"=true WHERE id=$1',
      [staffId],
    );
    await db.query(
      "INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,'administrator')",
      [staffId],
    );
    const payload = (
      await db.query(
        "SELECT payload FROM tpa.onboarding_mail WHERE recipient=$1 AND kind='verification' ORDER BY created_at DESC LIMIT 1",
        [targetEmail],
      )
    ).rows[0].payload;
    const link = openMail(payload)
      .text.split("\n")
      .find((line: string) => line.startsWith("http"))!;
    await target.clearCookies();
    const anonymousPage = await target.newPage();
    await anonymousPage.goto(link);
    await expect(
      anonymousPage.getByRole("heading", {
        name: "Email verified.",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      anonymousPage.getByRole("link", {
        name: "Sign in to your verified account",
        exact: true,
      }),
    ).toBeVisible();
    const staffPage = await staff.newPage();
    await staffPage.goto(link);
    await expect(
      staffPage.getByRole("heading", { name: "Email verified.", exact: true }),
    ).toBeVisible();
    await expect(
      staffPage.getByText("You are currently signed in as", { exact: false }),
    ).toContainText(staffEmail);
    const session = await staff.request.get(origin + "/api/auth/get-session");
    expect((await session.json()).user.id).toBe(staffId);
    await staffPage
      .getByRole("link", { name: "Continue current account", exact: true })
      .click();
    await expect(staffPage).toHaveURL(/\/admin$/);
    await staffPage.goto(
      origin + "/login?switch=1&email=" + encodeURIComponent(targetEmail),
    );
    await expect(
      staffPage.getByRole("heading", {
        name: "Switch accounts",
        exact: true,
      }),
    ).toBeVisible();
    await expect(staffPage.getByLabel("Email", { exact: true })).toHaveValue(
      targetEmail,
    );
    expect(
      (await (await staff.request.get(origin + "/api/auth/get-session")).json())
        .user.id,
    ).toBe(staffId);
    const recovery = await staff.request.post(
      origin + "/api/auth/request-password-reset",
      {
        headers: { origin },
        data: { email: targetEmail, redirectTo: origin + "/reset-password" },
      },
    );
    expect(recovery.ok()).toBeTruthy();
    const resetPayload = (
      await db.query(
        "SELECT payload FROM tpa.onboarding_mail WHERE recipient=$1 AND kind='recovery' ORDER BY created_at DESC LIMIT 1",
        [targetEmail],
      )
    ).rows[0].payload;
    const resetLink = openMail(resetPayload)
      .text.split("\n")
      .find((line: string) => line.startsWith("http"))!;
    await staffPage.goto(resetLink);
    await staffPage
      .getByLabel("New password", { exact: true })
      .fill("Recover!1234");
    await staffPage
      .getByLabel("Confirm new password", { exact: true })
      .fill("Recover!1234");
    await staffPage
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await expect(
      staffPage.getByRole("heading", { name: "Password saved.", exact: true }),
    ).toBeVisible();
    expect(
      (await (await staff.request.get(origin + "/api/auth/get-session")).json())
        .user.id,
    ).toBe(staffId);
    await staffPage
      .getByRole("link", {
        name: "Sign in with your new password",
        exact: true,
      })
      .click();
    await expect(
      staffPage.getByRole("heading", {
        name: "Switch accounts",
        exact: true,
      }),
    ).toBeVisible();
    await staffPage.getByLabel("Email", { exact: true }).fill(targetEmail);
    await staffPage
      .getByLabel("Password", { exact: true })
      .fill("Recover!1234");
    await staffPage
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await expect(staffPage).toHaveURL(/\/member\/application$/);
    expect(
      (await (await staff.request.get(origin + "/api/auth/get-session")).json())
        .user.email,
    ).toBe(targetEmail);
    const expired = await createEmailVerificationToken(
      process.env.BETTER_AUTH_SECRET!,
      targetEmail,
      undefined,
      -60,
    );
    await anonymousPage.goto(
      origin +
        "/api/auth/verify-email?token=" +
        expired +
        "&callbackURL=%2Fmember",
    );
    await expect(
      anonymousPage.getByRole("heading", {
        name: "Verification link expired.",
        exact: true,
      }),
    ).toBeVisible();
    await anonymousPage.goto(
      origin + "/api/auth/verify-email?token=invalid&callbackURL=%2Fmember",
    );
    await expect(
      anonymousPage.getByRole("heading", {
        name: "Check your verification link.",
        exact: true,
      }),
    ).toBeVisible();
    await anonymousPage.goto(
      origin + "/email-verification?status=verified&email=fake@example.invalid",
    );
    await expect(
      anonymousPage.getByRole("heading", {
        name: "Email verified.",
        exact: true,
      }),
    ).toHaveCount(0);
  } finally {
    await target.close();
    await staff.close();
    await db.end();
  }
});
for (const cacheState of ["cold", "warm"] as const) {
test(`invitation activation offers explicit sign-in when another staff account is active (${cacheState} cache)`, async ({
  context,
}, info) => {
  const db = new Pool(databaseOptions());
  const origin = process.env.TPA_TEST_URL!,
    staffEmail = randomUUID() + "@example.invalid",
    email = randomUUID() + "@example.invalid";
  const activationNetwork: { path: string; status: number; elapsedMs: number }[] = [];
  let activationStarted = Date.now();
  try {
    expect(
      (
        await context.request.post(origin + "/api/auth/sign-up/email", {
          headers: { origin },
          data: {
            name: "Invitation test staff",
            requestedMembershipPlan: "Life",
            email: staffEmail,
            password: "Browser!1234",
          },
        })
      ).ok(),
    ).toBeTruthy();
    const staffId = (
      await db.query('SELECT id FROM public."user" WHERE email=$1', [
        staffEmail,
      ])
    ).rows[0].id;
    await db.query(
      'UPDATE public."user" SET "emailVerified"=true WHERE id=$1',
      [staffId],
    );
    await db.query(
      "INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,'administrator')",
      [staffId],
    );
    const preview = await context.request.post(
      origin + "/api/staff/onboarding-import",
      {
        headers: { origin },
        multipart: {
          file: {
            name: "invite.csv",
            mimeType: "text/csv",
            buffer: Buffer.from("name,email\nInvited browser member," + email),
          },
          mapping: JSON.stringify({ name: "name", email: "email" }),
        },
      },
    );
    expect(preview.ok()).toBeTruthy();
    const id = (await preview.json()).id;
    expect(
      (
        await context.request.post(origin + "/api/staff/onboarding-import", {
          headers: { origin },
          data: { action: "commit", id },
        })
      ).ok(),
    ).toBeTruthy();
    // Imports remain held. Release this synthetic fixture through the supported
    // template approval, recipient review and explicit confirmation workflow.
    const currentTemplate = await (await context.request.get(origin + "/api/staff/invitation-templates")).json();
    const savedTemplate = await context.request.post(origin + "/api/staff/invitation-templates", {
      headers: { origin }, data: { action: "save", revision: currentTemplate.revision, ...invitationDefaults },
    });
    expect(savedTemplate.ok()).toBeTruthy();
    const template = await savedTemplate.json();
    expect((await context.request.post(origin + "/api/staff/invitation-templates", {
      headers: { origin }, data: { action: "approve", id: template.latest_id, revision: template.revision },
    })).ok()).toBeTruthy();
    const { rows: people } = await db.query(
      'SELECT p.id FROM tpa.people p JOIN public."user" u ON u.id=p.user_id WHERE u.email=$1',
      [email],
    );
    expect(people).toHaveLength(1);
    const personId = people[0].id;
    const reviewed = await context.request.post(origin + "/api/staff/invitation-releases", {
      headers: { origin }, data: { action: "review", personIds: [personId] },
    });
    expect(reviewed.ok()).toBeTruthy();
    const review = await reviewed.json();
    expect(review.recipients).toHaveLength(1);
    expect((await context.request.post(origin + "/api/staff/invitation-releases", {
      headers: { origin }, data: { action: "confirm", id: review.id, idempotencyKey: review.idempotency_key },
    })).ok()).toBeTruthy();
    const payload = (
      await db.query(
        "SELECT payload FROM tpa.onboarding_mail WHERE recipient=$1 AND kind='invitation' ORDER BY created_at DESC LIMIT 1",
        [email],
      )
    ).rows[0].payload;
    const link = openMail(payload)
      .text.split("\n")
      .find((line: string) => line.startsWith("http"))!;
    const page = await context.newPage();
    activationStarted = Date.now();
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith("/api/onboarding/") || path.startsWith("/api/auth/"))
        activationNetwork.push({ path, status: response.status(), elapsedMs: Date.now() - activationStarted });
    });
    await page.goto(link);
    if (cacheState === "warm") {
      // Reading the fragment deliberately scrubs it from the address bar.
      // Reloading that redacted URL must explain how to recover; it cannot
      // reactivate a secret that the browser no longer has.
      await expect(page.getByRole("button", { name: "Set password", exact: true })).toBeEnabled();
      await expect(page).toHaveURL(origin + "/invitation");
      await page.reload();
      await expect(page.getByRole("status")).toContainText("Open the full invitation link from your email.");
      await expect(page.getByRole("button", { name: "Set password", exact: true })).toBeDisabled();
      // Leave the document before reopening the original link, so this is a
      // full navigation with warm assets rather than a same-document hash jump.
      await page.goto("about:blank");
      await page.goto(link);
    }
    await expect(page.getByRole("button", { name: "Set password", exact: true })).toBeEnabled();
    await page
      .getByLabel("New password", { exact: true })
      .fill("Invited!1234");
    await page
      .getByRole("button", { name: "Set password", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Account activated.", exact: true }),
    ).toBeVisible();
    expect(activationNetwork.filter((entry) => entry.path === "/api/onboarding/invitation")).toHaveLength(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy();
    await page.screenshot({ path: info.outputPath("invitation-activated.png"), fullPage: true });
    expect(
      (
        await (
          await context.request.get(origin + "/api/auth/get-session")
        ).json()
      ).user.id,
    ).toBe(staffId);
    await page
      .getByRole("link", { name: "Sign in to your account", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Switch accounts",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page
      .getByLabel("Password", { exact: true })
      .fill("Invited!1234");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/member\/application$/);
    expect(
      (
        await (
          await context.request.get(origin + "/api/auth/get-session")
        ).json()
      ).user.email,
    ).toBe(email);
  } finally {
    await info.attach("activation-network", {
      body: JSON.stringify({ cacheState, activationNetwork }),
      contentType: "application/json",
    });
    await context.close();
    await db.end();
  }
});
}
test(
  "new account resumes details, verifies email, recovers password and stays signed in",
  { tag: "@onboarding" },
  async ({ page, context }, info) => {
    test.setTimeout(360000); // Full remote-database auth and recovery journey.
    const db = new Pool(databaseOptions()),
      email = randomUUID() + "@example.invalid",
      password = "Browser!1234";
    try {
      await page.goto("/signup");
      await expect(page.getByText("Member & staff access", { exact: false })).toHaveCount(0);
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page.locator("input[name=email] + .native-field-error")).toBeVisible();
      await page.getByLabel("Full name", { exact: true }).fill("Browser test");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Membership plan").selectOption("Life");
      await page
        .getByRole("button", { name: "Create account", exact: true })
        .click();
      await expect(page).toHaveURL(/\/member\/application$/);
      await expect(page.getByRole("heading",{name:"Edit person",exact:true})).toHaveCount(0);
      await page.goto("/member/application?step=0");
      await expect(page.getByRole("navigation",{name:"Application steps"}).getByRole("button")).toHaveCount(3);
      // The dashboard link pins its requested step. Test saved-step restoration
      // through the normal resume URL, without that explicit step override.
      await page.goto("/member/application");
      await page.getByRole("button", {
        name: "Membership & professional details",
        exact: true,
      }).click();
      await page.getByLabel("Qualification *").selectOption("Other");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByText("Specify your qualification.", { exact: true })).toBeVisible();
      await page.getByLabel("Specify qualification *").fill("Test qualification");
      await expect(page.getByRole("status").last()).toHaveText("Saved");
      await page.reload();
      await expect(page.getByLabel("Specify qualification *")).toHaveValue(
        "Test qualification",
      );
      await page
        .getByRole("button", { name: "Personal details, contact & preferences", exact: true })
        .click();
      await page.getByText("Family & health details", { exact: false }).click();
      await page.getByLabel("Father’s name").fill("Test parent");
      await expect(page.getByRole("status").last()).toHaveText("Saved");
      await page.reload();
      await expect(page.getByLabel("Father’s name")).toHaveValue(
        "Test parent",
      );
      await page
        .getByRole("button", { name: "Personal details, contact & preferences", exact: true })
        .click();
      await expect(page.getByText(/of \d+ required items/)).toHaveCount(0);
      await expect(page.getByLabel("Locality", { exact: true })).toHaveCount(0);
      await page.getByRole("region", { name: "Correspondence address" }).getByLabel("Landmark").fill("Near the station");
      await page.getByLabel("Mobile number *").fill("+919876543210");
      await page.getByRole("checkbox",{name:"Permanent address is the same as correspondence",exact:true}).uncheck();
      const residence = page.getByRole("region", {
        name: "Permanent address",
        exact: true,
      });
      await residence
        .getByRole("combobox", { name: "Country", exact: true })
        .selectOption("GB");
      await residence
        .getByLabel("State / region", { exact: true })
        .fill("England");
      await residence
        .getByLabel("City", { exact: true })
        .fill("London");
      await residence
        .getByLabel("Postal code", { exact: true })
        .fill("SW1A 1AA");
      await residence
        .getByLabel("Address Line 1", { exact: true })
        .fill("Test correspondence address");
      await expect(page.getByRole("status").last()).toHaveText("Saved");
      await page.reload();
      await expect(page.getByLabel("Mobile number *")).toHaveValue(
        "+919876543210",
      );
      await page
        .getByRole("button", { name: "Membership & professional details", exact: true })
        .click();
      await expect(page.getByLabel("Proposer name")).toHaveCount(0);
      await page.getByLabel("Organisation", { exact: true }).fill("Synthetic Research Office");
      await expect(page.getByRole("status").last()).toHaveText("Saved");
      const savedDraft = await (await page.request.get("/api/member/application")).json();
      const savedPreferences = await page.request.post("/api/member/application", {
        headers: { Origin: process.env.TPA_TEST_URL! },
        data: {
          ...savedDraft,
          details: {
            ...savedDraft.details,
            contributions: JSON.stringify(["Journal articles", "Research"]),
            deliveryPreference: "Courier",
          },
        },
      });
      expect(savedPreferences.ok(), await savedPreferences.text()).toBeTruthy();
      await page.reload();
      await page.getByRole("button", {
        name: "Personal details, contact & preferences",
        exact: true,
      }).click();
      await page.getByLabel(/Recent photograph/).setInputFiles({
        name: "test.png",
        mimeType: "image/png",
        buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      });
      await expect(page.getByText("Private uploads are being configured.", { exact: true })).toBeVisible();
      await page
        .getByRole("button", { name: "Review & declaration", exact: true })
        .click();
      await expect(page.getByRole("region", {
        name: "Applicant signature",
        exact: true,
      }).getByLabel(/Upload signature or signed form/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Complete Recent photograph" })).toBeVisible();
      const personal = page.getByRole("region", { name: "Personal details", exact: true });
      await personal.getByRole("button", { name: "Edit Personal details" }).click();
      await expect(personal.getByLabel("Full name *")).toBeEditable();
      await expect(personal.getByLabel("Gender")).toBeEditable();
      await personal.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("Test parent", { exact: true })).toBeVisible();
      await expect(page.getByText("Synthetic Research Office", { exact: true })).toBeVisible();
      await expect(page.getByText("Journal articles, Research", { exact: true })).toBeVisible();
      await expect(page.getByText("Courier", { exact: true })).toBeVisible();
      await page.getByLabel("Place", { exact: true }).fill("Kolkata");
      await page.getByRole("button", { name: "Preview form to sign", exact: true }).click();
      await expect(page.getByRole("link", { name: "Download PDF", exact: true })).toBeVisible();
      // Headless Chromium may download the iframe's blob as well. Capture the
      // explicit named download, rather than that PDF-viewer fallback.
      const download = page.waitForEvent("download", { predicate: file => file.suggestedFilename() === "tpa-membership-declaration.pdf" });
      await page.getByRole("link", { name: "Download PDF", exact: true }).click();
      const declaration = await download;
      expect(declaration.suggestedFilename()).toBe("tpa-membership-declaration.pdf");
      await page.getByRole("button", { name: "Close details", exact: true }).click();
      await declaration.saveAs(info.outputPath("membership-declaration.pdf"));
      await page.getByRole("button", { name: "Submit for profile verification", exact: true }).click();
      await expect(page.getByText("Draw and save your signature or upload a signed form.")).toBeVisible();
      await page.screenshot({
        path: info.outputPath("application-review.png"),
        fullPage: true,
      });
      await expect(page.locator("body")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBeTruthy();
      const user = (
        await db.query('SELECT id FROM public."user" WHERE email=$1', [email])
      ).rows[0];
      const verification = (
        await db.query(
          "SELECT payload FROM tpa.onboarding_mail WHERE user_id=$1 AND kind='verification' ORDER BY created_at DESC LIMIT 1",
          [user.id],
        )
      ).rows[0];
      const link = openMail(verification.payload)
        .text.split("\n")
        .find((x: string) => x.startsWith("http"));
      await page.goto(link);
      await expect(
        page.getByRole("heading", { name: "Email verified.", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(email, { exact: true })).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await db.query(
                'SELECT "emailVerified" FROM public."user" WHERE id=$1',
                [user.id],
              )
            ).rows[0].emailVerified,
        )
        .toBeTruthy();
      await page.goto("/member/application");
      const verified = await (await page.request.get("/api/member/verification")).json();
      expect(verified.emailVerified).toBe(true);
      const header = await page.locator(".portal-topbar").boundingBox(),
        main = await page.locator("main").boundingBox();
      expect(header!.y + header!.height).toBeLessThanOrEqual(main!.y + 1);
      await page.screenshot({
        path: info.outputPath("member-dashboard.png"),
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "Account menu", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Sign out", exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(/\/login$/);
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Keep me signed in").check();
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/member\/application$/);
      const storage = await context.storageState();
      expect(
        storage.cookies.some(
          (c) =>
            c.name.includes("session_token") &&
            c.expires > Date.now() / 1000 + 29 * 86400,
        ),
      ).toBeTruthy();
      const resumed = await context
        .browser()!
        .newContext({ storageState: storage });
      const tab = await resumed.newPage();
      await tab.goto(process.env.TPA_TEST_URL + "/member");
      await expect(tab).toHaveURL(/\/member\/application$/);
      await expect(tab.getByRole("navigation",{name:"Application steps"})).toBeVisible();
      await resumed.close();
      await page.goto("/forgot-password");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page
        .getByRole("button", { name: "Send reset link", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (
              await db.query(
                "SELECT count(*)::int AS n FROM tpa.onboarding_mail WHERE user_id=$1 AND kind='recovery'",
                [user.id],
              )
            ).rows[0].n,
        )
        .toBeGreaterThan(0);
      const reset = (
        await db.query(
          "SELECT payload FROM tpa.onboarding_mail WHERE user_id=$1 AND kind='recovery' ORDER BY created_at DESC LIMIT 1",
          [user.id],
        )
      ).rows[0];
      const resetLink = openMail(reset.payload)
        .text.split("\n")
        .find((x: string) => x.startsWith("http"));
      await page.goto(resetLink);
      await page
        .getByLabel("New password", { exact: true })
        .fill("Replace!1234");
      await page
        .getByLabel("Confirm new password", { exact: true })
        .fill("Replace!1234");
      await page
        .getByRole("button", { name: "Reset password", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Password saved.", exact: true }),
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await db.query(
                'SELECT count(*)::int AS n FROM public."session" WHERE "userId"=$1',
                [user.id],
              )
            ).rows[0].n,
        )
        .toBe(0);
      await page
        .getByRole("link", {
          name: "Sign in with your new password",
          exact: true,
        })
        .click();
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page
        .getByLabel("Password", { exact: true })
        .fill("Replace!1234");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/member\/application$/);
    } finally {
      await db.end();
    }
  },
);

test("failed saves recover locally, reconnect saves, and stale tabs cannot overwrite", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop" ||
      !process.env.TPA_DATABASE_NAME?.startsWith("tpa_onboarding_test_"),
    "Isolated desktop persistence check",
  );
  await page.goto("/signup");
  await page.getByLabel("Full name", { exact: true }).fill("Persistence test");
  await page
    .getByLabel("Email", { exact: true })
    .fill(randomUUID() + "@example.invalid");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Persist!1234");
  await page.getByLabel("Membership plan").selectOption("Life");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/member\/application$/);
  await page.goto("/member/application?step=0");
  await page.getByLabel("Qualification *").selectOption("Other");
  const qualification = page.getByLabel("Specify qualification *");
  await qualification.fill("Server baseline");
  await expect(page.getByRole("status").last()).toHaveText("Saved");
  await page.route("**/api/member/application", async (route) => {
    if (route.request().method() === "POST") await route.abort();
    else await route.continue();
  });
  await qualification.fill("Recovered local change");
  await expect(page.getByRole("status").last()).not.toHaveText("Saved");
  await expect(page.getByRole("status").last()).toContainText(
    /fetch|failed|unavailable|unable to connect/i,
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Recover details", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/member/application");
  await page
    .getByRole("button", { name: "Recover details", exact: true })
    .click();
  await expect(qualification).toHaveValue("Recovered local change");
  await expect(page.getByRole("status").last()).toHaveText("Saved");
  await context.setOffline(true);
  await qualification.fill("Offline change");
  await expect(page.getByRole("status").last()).toContainText("Offline");
  await context.setOffline(false);
  await expect(page.getByRole("status").last()).toHaveText("Saved");
  const stale = await context.newPage();
  await stale.goto("/member/application");
  await expect(stale.getByLabel("Specify qualification *")).toHaveValue(
    "Offline change",
  );
  await qualification.fill("Winning tab");
  await expect(page.getByRole("status").last()).toHaveText("Saved");
  await stale.getByLabel("Specify qualification *").fill("Stale tab");
  await expect(stale.getByRole("status").last()).toContainText("another tab");
  await expect(
    stale.getByRole("button", {
      name: "Reload latest form (recovery retained)",
    }),
  ).toBeVisible();
  await page.reload();
  await expect(qualification).toHaveValue("Winning tab");
  await stale.close();
  await page.screenshot({
    path: info.outputPath("persistence-desktop.png"),
    fullPage: true,
  });
});

test("member landing keeps verification review and editing in the application",async({page},info)=>{
 const origin=process.env.TPA_TEST_URL!,email=randomUUID()+"@example.invalid";
 expect((await page.request.post(origin+"/api/auth/sign-up/email",{headers:{origin},data:{name:"Portal state test",email,requestedMembershipPlan:"Life",password:"Browser!1234"}})).ok()).toBeTruthy();
 const baseline=await (await page.request.get("/api/member/verification")).json();
 for(const state of [
  {label:"Not verified",verified:false,updateRequested:false,reviews:[]},
  {label:"Under review",verified:false,updateRequested:false,reviews:[{status:"pending",reason:""}]},
  {label:"Corrections requested",verified:false,updateRequested:false,reviews:[{status:"corrections",reason:"Please upload a clearer certificate."}]},
  {label:"Verified",verified:true,updateRequested:false,reviews:[]},
  {label:"Verified · Update requested",verified:true,updateRequested:true,reviews:[]},
 ]){
  await page.route("**/api/member/verification",route=>route.fulfill({json:{...baseline,...state,membershipStatus:state.verified?"active":"inactive"}}));
  await page.goto("/member");await expect(page).toHaveURL(/\/member\/application$/);
  await expect(page.getByRole("navigation", { name: "Application steps" })).toBeVisible();
  await expect(page.getByText("Not active", { exact: true })).toHaveCount(0);
  if (state.reviews[0]) await expect(page.getByText("Latest review: " + state.reviews[0].status, { exact: false })).toBeVisible();
  if(state.reviews[0]?.reason)await expect(page.getByText(state.reviews[0].reason,{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  await page.screenshot({path:info.outputPath(`verification-${state.label.split(' ')[0]}.png`),fullPage:true});
  await page.unroute("**/api/member/verification");
 }
});
