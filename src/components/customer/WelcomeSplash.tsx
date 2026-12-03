import { useCallback, useEffect, useRef, useState } from "react";
import { Coffee, Sparkles } from "lucide-react";

import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";

import "./WelcomeSplash.css";

const SPLASH_FADE_START_MS = 1750;
const SPLASH_UNMOUNT_MS = 2300;
const DISMISS_DURATION_MS = 400;

interface WelcomeSplashProps {
  skip?: boolean;
}

export default function WelcomeSplash({ skip = false }: WelcomeSplashProps) {
  const { settings } = useSettings();
  const { selectedTable, isQrTableLocked } = useTable();

  const [visible, setVisible] = useState(() => !skip);
  const [exiting, setExiting] = useState(false);

  const fadeTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);

  const restaurantName = settings.restaurantName?.trim() || "Smart Cafe";

  const clearTimers = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }

    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    setExiting(true);

    unmountTimerRef.current = window.setTimeout(() => {
      setVisible(false);
    }, DISMISS_DURATION_MS);
  }, [clearTimers]);

  useEffect(() => {
    if (!visible) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const fadeDelay = prefersReducedMotion ? 450 : SPLASH_FADE_START_MS;
    const unmountDelay = prefersReducedMotion ? 750 : SPLASH_UNMOUNT_MS;

    fadeTimerRef.current = window.setTimeout(() => {
      setExiting(true);
    }, fadeDelay);

    unmountTimerRef.current = window.setTimeout(() => {
      setVisible(false);
    }, unmountDelay);

    return clearTimers;
  }, [visible, clearTimers]);

  useEffect(() => {
    if (!visible) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [visible, dismiss]);

  if (!visible) {
    return null;
  }

  return (
    <div
      className={`welcome-splash ${exiting ? "is-exiting" : ""}`}
      role="dialog"
      aria-label={`Welcome to ${restaurantName}`}
      onClick={dismiss}
    >
      <div className="welcome-splash-backdrop" aria-hidden="true" />

      <div className="welcome-splash-content">
        <div className="welcome-splash-emblem" aria-hidden="true">
          <span className="welcome-splash-ring welcome-splash-ring-outer" />
          <span className="welcome-splash-ring welcome-splash-ring-inner" />
          <div className="welcome-splash-icon">
            <Coffee size={40} strokeWidth={1.6} />
          </div>
        </div>

        <div className="welcome-splash-eyebrow">
          <Sparkles size={13} />
          <span>WELCOME TO</span>
          <Sparkles size={13} />
        </div>

        <h1 className="welcome-splash-title">{restaurantName}</h1>

        <div className="welcome-splash-divider" aria-hidden="true" />

        <p className="welcome-splash-tagline">
          Food &bull; Games &bull; Experience
        </p>

        {isQrTableLocked && selectedTable && (
          <div className="welcome-splash-table-badge">
            Assigned to Table {selectedTable.number}
          </div>
        )}

        <div className="welcome-splash-loader" aria-hidden="true">
          <span className="welcome-splash-loader-bar" />
        </div>
      </div>
    </div>
  );
}
