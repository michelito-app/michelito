// Installing the app from a button (Chrome and Edge on Android and desktops): the browser fires
// `beforeinstallprompt` once the page qualifies, usually right after start-up, so it is caught
// then (`captureInstallPrompt`, from main.tsx) and kept until Settings offers it. Safari has no
// such event: on an iPhone the page explains the Share menu instead.
import { useSyncExternalStore } from "react";

export interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

function changed(next: InstallPrompt | null): void {
  deferred = next;
  for (const listener of listeners) listener();
}

/** Keep the browser's install offer for the button (and leave its own banner out). */
export function captureInstallPrompt(
  target: Pick<Window, "addEventListener"> = window,
): void {
  target.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    changed(event as InstallPrompt);
  });
  target.addEventListener("appinstalled", () => changed(null));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The install offer, while the browser has one for this page. */
export function currentInstallPrompt(): InstallPrompt | null {
  return deferred;
}

export function useInstallPrompt(): InstallPrompt | null {
  return useSyncExternalStore(subscribe, currentInstallPrompt, () => null);
}

/** Open the browser's install dialog; whether the person accepted. An offer is used once. */
export async function install(): Promise<boolean> {
  const offer = deferred;
  if (!offer) return false;
  changed(null);
  await offer.prompt();
  return (await offer.userChoice).outcome === "accepted";
}

/** What Settings shows about installing: the button, that it worked, that the app is already on
 * this device, how to do it from Chrome's menu, or nothing. Chrome on Android holds its offer
 * back until the page has had some use, and never fires it once the app is installed: without
 * the last two the row stayed empty there. */
export type InstallView = "offer" | "done" | "installed" | "manual" | "none";

export interface InstallFacts {
  /** Running as the installed app. */
  standalone: boolean;
  /** The browser has an install offer right now. */
  offered: boolean;
  /** The person accepted the offer on this page. */
  accepted: boolean;
  /** The browser says the app is already installed (`getInstalledRelatedApps`). */
  installed: boolean;
  android: boolean;
}

export function installView(facts: InstallFacts): InstallView {
  if (facts.standalone) return "none";
  if (facts.accepted) return "done";
  if (facts.offered) return "offer";
  if (facts.installed) return "installed";
  return facts.android ? "manual" : "none";
}

export function isAndroid(userAgent: string): boolean {
  return /Android/.test(userAgent);
}

interface RelatedApps {
  getInstalledRelatedApps?: () => Promise<unknown[]>;
}

/** Whether Chrome says this app is installed (the manifest lists itself in
 * `related_applications`); false where the browser cannot tell. */
export async function installedHere(
  nav: RelatedApps = navigator as RelatedApps,
): Promise<boolean> {
  try {
    return ((await nav.getInstalledRelatedApps?.()) ?? []).length > 0;
  } catch {
    return false; // not allowed here (an iframe, a private window): the menu steps still work
  }
}
