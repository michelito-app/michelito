import { describe, expect, it, vi } from "vitest";
import {
  captureInstallPrompt,
  currentInstallPrompt,
  install,
  installView,
  isAndroid,
} from "./install";

function offer(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt", {
    cancelable: true,
  }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: typeof outcome }>;
  };
  event.prompt = vi.fn(() => Promise.resolve());
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

describe("install prompt", () => {
  it("keeps the browser offer for the button, uses it once and forgets it once installed", async () => {
    const target = new EventTarget();
    captureInstallPrompt(target as unknown as Window);
    expect(currentInstallPrompt()).toBeNull();

    const first = offer("accepted");
    target.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true); // no browser banner: the button offers it
    expect(currentInstallPrompt()).toBe(first);

    expect(await install()).toBe(true);
    expect(first.prompt).toHaveBeenCalledOnce();
    expect(currentInstallPrompt()).toBeNull();
    expect(await install()).toBe(false);

    target.dispatchEvent(offer("dismissed"));
    expect(currentInstallPrompt()).not.toBeNull();
    target.dispatchEvent(new Event("appinstalled"));
    expect(currentInstallPrompt()).toBeNull();
  });
});

describe("install view", () => {
  const none = {
    standalone: false,
    offered: false,
    accepted: false,
    installed: false,
    android: false,
  };

  it("says nothing inside the installed app", () => {
    expect(
      installView({ ...none, standalone: true, offered: true, android: true }),
    ).toBe("none");
  });

  it("offers the button while the browser has an offer, and says so once accepted", () => {
    expect(installView({ ...none, offered: true })).toBe("offer");
    expect(installView({ ...none, accepted: true })).toBe("done");
  });

  it("says the app is already on this phone when the browser knows it", () => {
    expect(installView({ ...none, installed: true, android: true })).toBe(
      "installed",
    );
  });

  it("explains the Chrome menu on Android when there is no offer (Chrome holds it back)", () => {
    expect(installView({ ...none, android: true })).toBe("manual");
    expect(installView(none)).toBe("none");
  });

  it("knows Android from its user agent", () => {
    expect(
      isAndroid(
        "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro XL) Chrome/143.0 Mobile",
      ),
    ).toBe(true);
    expect(
      isAndroid("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)"),
    ).toBe(false);
  });
});

describe("installed here", () => {
  it("trusts the browser list and is false where the browser cannot tell", async () => {
    const { installedHere } = await import("./install");
    expect(
      await installedHere({
        getInstalledRelatedApps: () =>
          Promise.resolve([{ platform: "webapp" }]),
      }),
    ).toBe(true);
    expect(
      await installedHere({
        getInstalledRelatedApps: () => Promise.resolve([]),
      }),
    ).toBe(false);
    expect(
      await installedHere({
        getInstalledRelatedApps: () => Promise.reject(new Error("no")),
      }),
    ).toBe(false);
    expect(await installedHere({})).toBe(false);
  });
});
