import { createECDH, randomBytes } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { codeIn, emailsTo, invite, syntheticPdfs } from "./hostedServer";
import { t } from "./text";

// Hosted mode, Settings → notifications → where they go: the email channel and push on this device.
// A headless browser has no push service, so the page's PushManager is a stand-in that hands out
// a subscription with real P-256 keys on a known push host: the server checks and stores it like
// a real one (sending is covered by tests/test_hosted_push.py). On the iPhone project (Safari,
// not added to the Home Screen) the page explains how to install instead.
const PDFS = syntheticPdfs();
const b64url = (bytes: Buffer) => bytes.toString("base64url");

async function signInPastTheGate(page: Page, info: TestInfo): Promise<void> {
  const email = `${info.project.name}-push-${Date.now()}@example.com`;
  invite(email);
  await page.goto("/");
  await page.getByRole("button", { name: t("auth.landing.enter") }).click();
  await page.getByLabel(t("auth.signIn.email")).fill(email);
  await page.getByRole("button", { name: t("auth.signIn.sendCode") }).click();
  await expect
    .poll(() => emailsTo(email).length, { timeout: 10_000 })
    .toBeGreaterThan(0);
  await page
    .getByLabel(t("auth.signIn.code"))
    .fill(codeIn(emailsTo(email).at(-1)!));
  await page
    .getByRole("button", { name: t("auth.signIn.verify"), exact: true })
    .click();
  await page
    .locator('input[type="file"]')
    .setInputFiles([PDFS["popular-card"]]);
  await page.getByRole("button", { name: t("onboarding.result.open") }).click();
  await expect(
    page.getByRole("navigation", { name: t("shell.nav.label") }).first(),
  ).toBeAttached();
}

/** A PushManager that subscribes without a push service (remembering the subscription across
 * reloads), and a person who allows notifications. */
async function fakePushManager(page: Page): Promise<void> {
  const keys = {
    p256dh: b64url(createECDH("prime256v1").generateKeys()),
    auth: b64url(randomBytes(16)),
  };
  await page.addInitScript((keys) => {
    const STORE = "e2e-push-subscription";
    const make = (endpoint: string) => ({
      endpoint,
      toJSON: () => ({ endpoint, keys }),
      unsubscribe: async () => {
        localStorage.removeItem(STORE);
        return true;
      },
    });
    const manager = {
      getSubscription: async () => {
        const endpoint = localStorage.getItem(STORE);
        return endpoint ? make(endpoint) : null;
      },
      subscribe: async () => {
        const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem(STORE, endpoint);
        return make(endpoint);
      },
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", {
      get: () => manager,
    });
    // Headless Chromium reports notifications as denied whatever was granted: the person says yes.
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    if (!("PushManager" in window))
      Object.assign(window, { PushManager: function PushManager() {} });
  }, keys);
}

// The service worker shows the notifications: it has to be running (Playwright blocks it by default).
test.use({ serviceWorkers: "allow" });

function settingsSection(page: Page) {
  return page.getByRole("region", { name: t("notifications.channels.title") });
}

test("the email channel can be turned off and stays off", async ({
  page,
}, info) => {
  test.skip(
    info.project.name === "hosted-iphone",
    "the switch is the same on every device",
  );
  await signInPastTheGate(page, info);
  await page.goto("/settings");
  const email = page.getByRole("switch", {
    name: t("notifications.channels.email.title"),
  });
  await expect(email).toBeChecked();
  await email.uncheck();
  await expect(email).not.toBeChecked();
  await page.reload();
  await expect(email).not.toBeChecked();
});

test("this device subscribes, and unsubscribes, from Settings", async ({
  page,
}, info) => {
  test.skip(
    info.project.name === "hosted-iphone",
    "Safari without the Home Screen app has no push",
  );
  await fakePushManager(page);
  await signInPastTheGate(page, info);
  await page.goto("/settings");
  const device = page.getByTestId("notification-device");
  await expect(device).toContainText(t("notifications.channels.device.hint"));

  const stored = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/notifications/push/subscriptions") &&
      r.request().method() === "POST",
  );
  await device
    .getByRole("button", { name: t("notifications.channels.device.enable") })
    .click();
  expect((await stored).status()).toBe(204);
  await expect(device.getByRole("status")).toHaveText(
    t("notifications.channels.device.enabled"),
  );
  await page.reload();
  await expect(device).toContainText(t("notifications.channels.device.on"));
  await expect(
    device.getByRole("button", {
      name: t("notifications.channels.device.test"),
    }),
  ).toBeVisible();

  const forgotten = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/notifications/push/subscriptions") &&
      r.request().method() === "DELETE",
  );
  await device
    .getByRole("button", { name: t("notifications.channels.device.disable") })
    .click();
  expect((await forgotten).status()).toBe(204);
  await expect(
    device.getByRole("button", {
      name: t("notifications.channels.device.enable"),
    }),
  ).toBeVisible();
});

test("an iPhone in Safari is told to add Michelito to the Home Screen", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "hosted-iphone",
    "only Safari on an iPhone needs the app installed",
  );
  await signInPastTheGate(page, info);
  await page.goto("/settings");
  const device = page.getByTestId("notification-device");
  await expect(device).toContainText(
    t("notifications.channels.device.install"),
  );
  await expect(device.getByRole("button")).toHaveCount(0);
  await expect(settingsSection(page)).toBeVisible();
});

test("Chrome offers installing the app from Settings", async ({
  page,
}, info) => {
  test.skip(
    info.project.name === "hosted-iphone",
    "Safari has no install offer",
  );
  await signInPastTheGate(page, info);
  await page.goto("/settings");
  await expect(
    settingsSection(page).getByTestId("notification-device"),
  ).toBeVisible();
  await expect(page.getByTestId("notification-install")).toHaveCount(0);
  // The browser's offer, as Chrome sends it once the page qualifies, with a person who accepts.
  await page.evaluate(() => {
    const offer = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(offer, {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    window.dispatchEvent(offer);
  });
  const row = page.getByTestId("notification-install");
  await row
    .getByRole("button", { name: t("notifications.channels.install.action") })
    .click();
  await expect(row).toContainText(t("notifications.channels.install.done"));
  await expect(row.getByRole("button")).toHaveCount(0);
});

test.describe("Chrome on Android", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
  });

  test("without an offer, Settings explains the menu; once Chrome offers it, the button", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "hosted-mobile", "an Android phone");
    await signInPastTheGate(page, info);
    await page.goto("/settings");
    const row = page.getByTestId("notification-install");
    // Chrome holds its offer back at first (and never sends it once the app is installed).
    await expect(row).toContainText(t("notifications.channels.install.manual"));
    await expect(row.getByRole("button")).toHaveCount(0);
    await page.evaluate(() => {
      const offer = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(offer, {
        prompt: async () => {},
        userChoice: Promise.resolve({ outcome: "accepted" }),
      });
      window.dispatchEvent(offer);
    });
    await expect(
      row.getByRole("button", {
        name: t("notifications.channels.install.action"),
      }),
    ).toBeVisible();
  });
});
