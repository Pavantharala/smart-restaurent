export type NotificationChimeKind = "order" | "urgent" | "ready";

export const OPS_SOUND_STORAGE_KEY = "smart-cafe-ops-sound-enabled";

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockBound = false;

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  );
}

function getOrCreateSharedAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Registers one-time passive user-gesture listeners so Chrome/Safari/Android
 * unlock the shared AudioContext before the first hands-free live alert arrives.
 */
export function ensureAudioUnlocked(): void {
  if (typeof window === "undefined" || audioUnlockBound) return;
  audioUnlockBound = true;

  const unlockHandler = () => {
    try {
      const ctx = getOrCreateSharedAudioContext();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      if (!ctx || ctx.state === "running") {
        window.removeEventListener("pointerdown", unlockHandler);
        window.removeEventListener("keydown", unlockHandler);
        window.removeEventListener("touchstart", unlockHandler);
      }
    } catch {
      // ignore unlock errors
    }
  };

  window.addEventListener("pointerdown", unlockHandler, { passive: true });
  window.addEventListener("keydown", unlockHandler, { passive: true });
  window.addEventListener("touchstart", unlockHandler, { passive: true });
}

export function loadOpsSoundEnabled(): boolean {
  try {
    const saved = localStorage.getItem(OPS_SOUND_STORAGE_KEY);
    return saved === null ? true : saved === "1";
  } catch {
    return true;
  }
}

export function saveOpsSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(OPS_SOUND_STORAGE_KEY, enabled ? "1" : "0");
    window.dispatchEvent(
      new CustomEvent("smart-cafe-ops-sound-change", { detail: enabled }),
    );
  } catch {
    // ignore storage errors
  }
}

export function playOperationsChime(kind: NotificationChimeKind = "order"): void {
  try {
    const ctx = getOrCreateSharedAudioContext();
    if (!ctx) return;

    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    const pattern: {
      freq: number;
      delay: number;
      duration: number;
      type: OscillatorType;
    }[] =
      kind === "urgent"
        ? [
            { freq: 987.77, delay: 0, duration: 0.22, type: "triangle" },
            { freq: 1318.51, delay: 0.14, duration: 0.26, type: "triangle" },
            { freq: 1567.98, delay: 0.28, duration: 0.3, type: "sine" },
          ]
        : kind === "ready"
          ? [
              { freq: 783.99, delay: 0, duration: 0.22, type: "sine" },
              { freq: 1046.5, delay: 0.14, duration: 0.32, type: "sine" },
            ]
          : [
              { freq: 880, delay: 0, duration: 0.24, type: "sine" },
              { freq: 1174.66, delay: 0.14, duration: 0.28, type: "sine" },
            ];

    pattern.forEach(({ freq, delay, duration, type }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.16, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // ignore node cleanup
        }
      };
      osc.start(now + delay);
      osc.stop(now + delay + duration + 0.02);
    });
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function triggerDesktopBrowserNotification(
  title: string,
  body: string,
  tag?: string,
): void {
  try {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }
    if (document.visibilityState === "visible") {
      return;
    }
    const n = new Notification(title, {
      body,
      tag,
      icon: "/favicon.svg",
    });
    window.setTimeout(() => n.close(), 7000);
  } catch {
    // Ignore unsupported Notification API environments
  }
}
