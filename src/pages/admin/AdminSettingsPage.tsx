
// =========================================================
// SMART CAFE - ADMIN SETTINGS PAGE
// Phase 32.4 - Payment Configuration + UPI QR Upload
// =========================================================

import { useEffect, useState, type ChangeEvent } from "react";

import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import {
  DEFAULT_ADMIN_SECURITY_CONFIG,
  recordSecurityAuditLog,
  saveAdminSecurityConfigInFirestore,
  subscribeToAdminSecurityConfig,
} from "../../services/securityFirestore";
import type { AdminSecurityConfig } from "../../types/Security";
import type { CafeSettings } from "../../types/Settings";
import AdminPromoBannersCard from "../../components/admin/AdminPromoBannersCard";

import "./AdminSettingsPage.css";

type NumericSettingKey =
  | "gstRate"
  | "gamingDurationMinutes"
  | "gamingClosingCountdownMinutes"
  | "cleaningDurationMinutes"
  | "queueWaitTimePerPositionMinutes"
  | "queueProjectedUsageMinutes"
  | "reservationTurnoverBufferMinutes"
  | "reservationAmount"
  | "reservationPartialPaymentAmount"
  | "reservationBookingWindowDays"
  | "defaultReservationDurationMinutes"
  | "reservationSlotIntervalMinutes"
  | "reservationExpiryGraceMinutes";

type MealTimeKey =
  | "lunchStartTime"
  | "lunchEndTime"
  | "dinnerStartTime"
  | "dinnerEndTime";

export default function AdminSettingsPage() {
  const { user, role } = useAuth();
  const { settings, updateSettings, resetSettings } = useSettings();

  const [draftSettings, setDraftSettings] =
    useState<CafeSettings>(() => ({ ...settings }));

  const [numberInputs, setNumberInputs] =
    useState<Partial<Record<NumericSettingKey, string>>>({});

  const [saved, setSaved] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [newSettlementInput, setNewSettlementInput] = useState("");
  const [settlementSaveMsg, setSettlementSaveMsg] = useState("");

  async function applyCustomSettlementModesUpdate(nextModes: string[]) {
    const existingChannels = draftSettings.customOrderChannels ?? [];
    const mergedChannels = Array.from(
      new Set([...existingChannels, ...nextModes]),
    );
    setDraftSettings((current) => ({
      ...current,
      customSettlementModes: nextModes,
      customOrderChannels: mergedChannels,
    }));
    const ok = await updateSettings({
      customSettlementModes: nextModes,
      customOrderChannels: mergedChannels,
    });
    setSettlementSaveMsg(
      ok
        ? "Saved! Updated buttons are live inside Counter Settlement & Sales Reports."
        : "Could not save Counter Settlement options right now.",
    );
  }

  async function applyPromoSettingsUpdate(updates: Partial<CafeSettings>) {
    setDraftSettings((current) => ({
      ...current,
      ...updates,
    }));
    return updateSettings(updates);
  }

  // Staff Accounting Controls (Blind Cash Closing, NO Admin PIN)
  const [securityConfig, setSecurityConfig] = useState<AdminSecurityConfig>(
    DEFAULT_ADMIN_SECURITY_CONFIG,
  );
  const [securitySaving, setSecuritySaving] = useState(false);
  const [securitySavedMsg, setSecuritySavedMsg] = useState("");
  const [securityErrorMsg, setSecurityErrorMsg] = useState("");

  useEffect(() => {
    if (!user?.uid || user.uid.startsWith("local-") || role !== "admin") {
      return undefined;
    }
    const unsub = subscribeToAdminSecurityConfig((cfg) => {
      setSecurityConfig(cfg);
    });
    return unsub;
  }, [user?.uid, role]);

  async function handleSaveSecurityConfig() {
    setSecurityErrorMsg("");
    setSecuritySavedMsg("");
    if (!user?.uid) {
      setSecurityErrorMsg("Sign in as Admin to save staff accounting controls.");
      return;
    }

    setSecuritySaving(true);
    try {
      const savedCfg = await saveAdminSecurityConfigInFirestore(
        {
          requireAdminPinForSubmittedBillEdit: false,
          requireAdminPinForOrderReversal: false,
          requireAdminPinForPriceOrDiscountOverride: false,
          maxStaffDiscountPercentWithoutPin: 100,
          blindCashClosingForStaff: securityConfig.blindCashClosingForStaff,
          currentConfig: securityConfig,
        },
        { uid: user.uid, email: user.email },
      );

      await recordSecurityAuditLog({
        actionType: "security-config-updated",
        severity: "info",
        summary: "Updated Staff Accounting Controls",
        reason: `BlindCash=${savedCfg.blindCashClosingForStaff} (Admin PIN verification disabled)`,
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: "admin",
        verifiedByAdmin: true,
        adminVerifierLabel: user.email || "Admin",
      });

      setSecurityConfig(savedCfg);
      setSecuritySavedMsg("Staff accounting controls saved.");
    } catch (err) {
      setSecurityErrorMsg(
        err instanceof Error ? err.message : "Could not save accounting controls.",
      );
    } finally {
      setSecuritySaving(false);
    }
  }

  // ============================================================
  // UPDATE DRAFT SETTINGS
  // ============================================================

  function updateDraft(updates: Partial<CafeSettings>) {
    setDraftSettings((current) => ({ ...current, ...updates }));
    setHasChanges(true);
    setSaved(false);
    setValidationError("");
  }

  // ============================================================
  // UPI QR IMAGE UPLOAD
  // Resize and compress before saving in browser storage.
  // ============================================================

  function handleUpiQrUpload(
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];

    input.value = "";

    if (!file) return;

    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type)
    ) {
      setValidationError(
        "Please upload a PNG, JPG, or WebP QR image.",
      );
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setValidationError(
        "QR image must be smaller than 5 MB.",
      );
      return;
    }

    const imageUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(imageUrl);

      const maxDimension = 600;

      const scale = Math.min(
        1,
        maxDimension / Math.max(image.width, image.height),
      );

      const canvas = document.createElement("canvas");

      canvas.width = Math.max(
        1,
        Math.round(image.width * scale),
      );

      canvas.height = Math.max(
        1,
        Math.round(image.height * scale),
      );

      const context = canvas.getContext("2d");

      if (!context) {
        setValidationError(
          "Could not process this QR image.",
        );
        return;
      }

      context.fillStyle = "#ffffff";

      context.fillRect(
        0,
        0,
        canvas.width,
        canvas.height,
      );

      context.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height,
      );

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setValidationError(
              "Could not compress the QR image.",
            );
            return;
          }

          if (blob.size > 260 * 1024) {
            setValidationError(
              "This QR image is too large after compression. Please choose a simpler image.",
            );
            return;
          }

          const reader = new FileReader();

          reader.onload = () => {
            if (typeof reader.result !== "string") {
              setValidationError(
                "Could not read the QR image.",
              );
              return;
            }

            updateDraft({
              upiQrImage: reader.result,
            });
          };

          reader.onerror = () => {
            setValidationError(
              "Could not read the QR image.",
            );
          };

          reader.readAsDataURL(blob);
        },
        "image/jpeg",
        0.82,
      );
    };

    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);

      setValidationError(
        "This image could not be opened.",
      );
    };

    image.src = imageUrl;
  }

  // ============================================================
  // NUMERIC INPUT HELPERS
  // ============================================================

  function getNumberInputValue(key: NumericSettingKey) {
    return numberInputs[key] !== undefined
      ? numberInputs[key]!
      : String(draftSettings[key]);
  }

  function handleNumberChange(
    key: NumericSettingKey,
    value: string,
  ) {
    if (value !== "" && !/^\d*\.?\d*$/.test(value)) {
      return;
    }

    setNumberInputs((current) => ({
      ...current,
      [key]: value,
    }));

    setHasChanges(true);
    setSaved(false);
    setValidationError("");
  }

  // ============================================================
  // TIME VALIDATION
  // ============================================================

  function timeToMinutes(value: string): number | null {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      return null;
    }

    const [hours, minutes] = value.split(":").map(Number);

    return hours * 60 + minutes;
  }

  // ============================================================
  // SETTINGS VALIDATION
  // ============================================================

  function validateSettings(values: CafeSettings): string {
    if (!values.restaurantName.trim()) {
      return "Restaurant name is required.";
    }

    if (
      !Number.isFinite(values.gstRate) ||
      values.gstRate < 0 ||
      values.gstRate > 100
    ) {
      return "GST rate must be between 0% and 100%.";
    }

    const opening = timeToMinutes(
      values.restaurantOpeningTime,
    );

    const closing = timeToMinutes(
      values.restaurantClosingTime,
    );

    if (opening === null || closing === null) {
      return "Enter valid restaurant opening and closing times.";
    }

    if (opening === closing) {
      return "Restaurant opening and closing time cannot be the same.";
    }

    const lunchStart = timeToMinutes(values.lunchStartTime);
    const lunchEnd = timeToMinutes(values.lunchEndTime);
    const dinnerStart = timeToMinutes(values.dinnerStartTime);
    const dinnerEnd = timeToMinutes(values.dinnerEndTime);

    if (
      lunchStart === null ||
      lunchEnd === null ||
      dinnerStart === null ||
      dinnerEnd === null
    ) {
      return "Enter valid lunch and dinner times.";
    }

    if (lunchStart >= lunchEnd) {
      return "Lunch end time must be later than lunch start time.";
    }

    if (dinnerStart >= dinnerEnd) {
      return "Dinner end time must be later than dinner start time.";
    }

    if (lunchEnd > dinnerStart) {
      return "Lunch must finish before or when dinner starts.";
    }

    if (
      lunchStart < opening ||
      lunchEnd > closing ||
      dinnerStart < opening ||
      dinnerEnd > closing
    ) {
      return "Lunch and dinner timings must fall within restaurant operating hours.";
    }

    if (
      !Number.isInteger(values.reservationSlotIntervalMinutes) ||
      values.reservationSlotIntervalMinutes < 5 ||
      values.reservationSlotIntervalMinutes > 120
    ) {
      return "Slot interval must be a whole number between 5 and 120 minutes.";
    }

    if (
      values.gamingDurationMinutes < 5 ||
      values.gamingDurationMinutes > 1440
    ) {
      return "Gaming duration must be between 5 and 1440 minutes.";
    }

    if (
      values.gamingClosingCountdownMinutes < 0 ||
      values.gamingClosingCountdownMinutes > 60 ||
      values.gamingClosingCountdownMinutes >
        values.gamingDurationMinutes
    ) {
      return "Gaming countdown must be between 0 and 60 minutes and cannot exceed gaming duration.";
    }

    if (
      !Number.isInteger(values.cleaningDurationMinutes) ||
      values.cleaningDurationMinutes < 1 ||
      values.cleaningDurationMinutes > 60
    ) {
      return "Table cleaning duration must be a whole number between 1 and 60 minutes.";
    }

    if (
      values.queueWaitTimePerPositionMinutes < 1 ||
      values.queueWaitTimePerPositionMinutes > 120
    ) {
      return "Queue wait time must be between 1 and 120 minutes.";
    }

    if (
      values.queueProjectedUsageMinutes < 5 ||
      values.queueProjectedUsageMinutes > 1440
    ) {
      return "Queue projected usage must be between 5 and 1440 minutes.";
    }

    if (
      values.reservationTurnoverBufferMinutes < 0 ||
      values.reservationTurnoverBufferMinutes > 120
    ) {
      return "Turnover buffer must be between 0 and 120 minutes.";
    }

    if (
      !Number.isInteger(values.reservationBookingWindowDays) ||
      values.reservationBookingWindowDays < 1 ||
      values.reservationBookingWindowDays > 365
    ) {
      return "Booking window must be a whole number between 1 and 365 days.";
    }

    if (
      !Number.isInteger(values.defaultReservationDurationMinutes) ||
      values.defaultReservationDurationMinutes < 15 ||
      values.defaultReservationDurationMinutes > 480
    ) {
      return "Reservation duration must be a whole number between 15 and 480 minutes.";
    }

    if (
      !Number.isInteger(values.reservationExpiryGraceMinutes) ||
      values.reservationExpiryGraceMinutes < 1 ||
      values.reservationExpiryGraceMinutes > 120
    ) {
      return "Reservation expiry grace period must be a whole number between 1 and 120 minutes.";
    }

    if (
      values.reservationAmount < 0 ||
      values.reservationPartialPaymentAmount < 0
    ) {
      return "Reservation amounts cannot be negative.";
    }

    if (
      values.reservationPartialPaymentAmount >
      values.reservationAmount
    ) {
      return "Partial payment cannot exceed the reservation amount.";
    }

    // ========================================================
    // UPI CONFIGURATION VALIDATION
    // ========================================================

    const upiId = values.upiId.trim();

    if (upiId) {
      const upiPattern =
        /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/;

      if (!upiPattern.test(upiId)) {
        return "Enter a valid UPI ID. Example: restaurant@bank.";
      }
    }

    if (values.upiPaymentsEnabled) {
      if (!upiId) {
        return "Enter a UPI ID before enabling UPI payments.";
      }

      if (!values.upiPayeeName.trim()) {
        return "UPI payee name is required when UPI payments are enabled.";
      }
    }

    if (!values.upiPayeeName.trim()) {
      return "UPI payee name cannot be empty.";
    }

    if (!values.paymentDisplayName.trim()) {
      return "Payment display name is required.";
    }

    return "";
  }


  // ============================================================
  // SAVE SETTINGS
  // ============================================================
  async function handleSave() {
    const cleanedSettings: CafeSettings = {
      ...draftSettings,
    };

    const numericKeys: NumericSettingKey[] = [
      "gstRate",
      "gamingDurationMinutes",
      "gamingClosingCountdownMinutes",
      "cleaningDurationMinutes",
      "queueWaitTimePerPositionMinutes",
      "queueProjectedUsageMinutes",
      "reservationTurnoverBufferMinutes",
      "reservationAmount",
      "reservationPartialPaymentAmount",
      "reservationBookingWindowDays",
      "defaultReservationDurationMinutes",
      "reservationSlotIntervalMinutes",
      "reservationExpiryGraceMinutes",
    ];

    for (const key of numericKeys) {
      const rawValue = numberInputs[key];

      if (rawValue === "") {
        setValidationError(
          "Please fill in every numeric field.",
        );

        setSaved(false);
        return;
      }

      if (rawValue !== undefined) {
        const numberValue = Number(rawValue);

        if (!Number.isFinite(numberValue)) {
          setValidationError(
            "Please enter valid numeric values.",
          );

          setSaved(false);
          return;
        }

        cleanedSettings[key] = numberValue;
      }
    }

    const error = validateSettings(cleanedSettings);

    if (error) {
      setValidationError(error);
      setSaved(false);
      return;
    }

    setValidationError("");
    setSaved(false);

    const savedSuccessfully = await updateSettings(
      cleanedSettings,
    );

    if (!savedSuccessfully) {
      setValidationError(
        "Settings could not be saved. Check your Firebase Admin access or browser storage, then try again.",
      );

      setSaved(false);
      return;
    }

    setDraftSettings(cleanedSettings);
    setNumberInputs({});
    setHasChanges(false);
    setValidationError("");
    setSaved(true);
  }



  // ============================================================
  // RESET SETTINGS
  // ============================================================
  async function handleReset() {
    if (
      !window.confirm(
        "Reset all Smart Cafe settings to their default values?",
      )
    ) {
      return;
    }

    setValidationError("");
    setSaved(false);

    const resetSuccessfully = await resetSettings();

    if (!resetSuccessfully) {
      setValidationError(
        "Settings could not be reset. Check your Firebase Admin access or browser storage, then try again.",
      );

      setSaved(false);
      return;
    }

    window.location.reload();
  }


  // ============================================================
  // NUMERIC FIELD
  // ============================================================

  function numberField(
    key: NumericSettingKey,
    label: string,
    min: number,
    max?: number,
    help?: string,
  ) {
    const isDecimal =
      key === "gstRate" ||
      key === "reservationAmount" ||
      key === "reservationPartialPaymentAmount";

    return (
      <label className="admin-settings-field" key={key}>
        <span>{label}</span>

        <input
          type="number"
          min={min}
          max={max}
          step={isDecimal ? "0.01" : "1"}
          value={getNumberInputValue(key)}
          onChange={(event) =>
            handleNumberChange(key, event.target.value)
          }
          onBlur={() => {
            const raw = numberInputs[key];

            if (
              raw !== undefined &&
              raw !== "" &&
              Number.isFinite(Number(raw))
            ) {
              updateDraft({
                [key]: Number(raw),
              });

              setNumberInputs((current) => {
                const next = { ...current };
                delete next[key];
                return next;
              });
            }
          }}
        />

        {help && <small>{help}</small>}
      </label>
    );
  }

  // ============================================================
  // TIME FIELD
  // ============================================================

  function timeField(
    key: MealTimeKey,
    label: string,
    help: string,
  ) {
    return (
      <label className="admin-settings-field" key={key}>
        <span>{label}</span>

        <input
          type="time"
          value={draftSettings[key]}
          onChange={(event) =>
            updateDraft({
              [key]: event.target.value,
            })
          }
          required
        />

        <small>{help}</small>
      </label>
    );
  }

  // ============================================================
  // TEXT FIELD
  // ============================================================

  function textField(
    key:
      | "upiId"
      | "upiPayeeName"
      | "paymentDisplayName"
      | "paymentInstructions",
    label: string,
    help: string,
    placeholder: string,
    multiline = false,
  ) {
    return (
      <label
        className={`admin-settings-field ${
          multiline ? "admin-settings-full" : ""
        }`}
        key={key}
      >
        <span>{label}</span>

        {multiline ? (
          <textarea
            rows={3}
            value={draftSettings[key]}
            placeholder={placeholder}
            maxLength={500}
            onChange={(event) =>
              updateDraft({
                [key]: event.target.value,
              })
            }
          />
        ) : (
          <input
            type="text"
            value={draftSettings[key]}
            placeholder={placeholder}
            maxLength={key === "upiId" ? 120 : 100}
            onChange={(event) =>
              updateDraft({
                [key]: event.target.value,
              })
            }
          />
        )}

        <small>{help}</small>
      </label>
    );
  }

  // ============================================================
  // TOGGLE FIELD
  // ============================================================

  function toggleField(
    title: string,
    description: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
    ariaLabel: string,
  ) {
    return (
      <div className="admin-settings-toggle">
        <div className="admin-settings-toggle-copy">
          <strong>{title}</strong>
          <p>{description}</p>
        </div>

        <input
          type="checkbox"
          checked={checked}
          onChange={(event) =>
            onChange(event.target.checked)
          }
          aria-label={ariaLabel}
        />
      </div>
    );
  }

  // ============================================================
  // PAGE UI
  // ============================================================

  return (
    <main className="admin-settings-page">
      <header className="admin-settings-page-header">
        <div>
          <span className="admin-settings-eyebrow">
            CONTROL PANEL
          </span>

          <h1>Admin Settings</h1>

          <p>
            Configure restaurant operations, reservations,
            payments and gaming.
          </p>
        </div>

        <div className="admin-settings-header-actions">
          {saved && (
            <span
              className="admin-settings-success"
              role="status"
            >
              ✓ Settings saved
            </span>
          )}

          <button
            className="admin-settings-button admin-settings-button-primary"
            type="button"
            onClick={handleSave}
            disabled={!hasChanges}
          >
            Save Changes
          </button>
        </div>
      </header>

      {hasChanges && (
        <div className="admin-settings-notice">
          You have unsaved changes. Save your settings to apply them.
        </div>
      )}

      {validationError && (
        <div className="admin-settings-error" role="alert">
          <strong>Unable to save settings</strong>
          <p>{validationError}</p>
        </div>
      )}

      {/* RESTAURANT INFORMATION */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Restaurant Information</h2>
          <p>Restaurant details and opening hours.</p>
        </div>

        <div className="admin-settings-grid">
          <label className="admin-settings-field">
            <span>Restaurant Name</span>
            <input
              value={draftSettings.restaurantName}
              onChange={(event) =>
                updateDraft({
                  restaurantName: event.target.value,
                })
              }
            />
          </label>

          <label className="admin-settings-field">
            <span>Phone Number</span>
            <input
              value={draftSettings.restaurantPhone}
              onChange={(event) =>
                updateDraft({
                  restaurantPhone: event.target.value,
                })
              }
            />
          </label>

          <label className="admin-settings-field admin-settings-full">
            <span>Address</span>
            <textarea
              rows={3}
              value={draftSettings.restaurantAddress}
              onChange={(event) =>
                updateDraft({
                  restaurantAddress: event.target.value,
                })
              }
            />
          </label>

          <label className="admin-settings-field">
            <span>Restaurant Opening Time</span>
            <input
              type="time"
              value={draftSettings.restaurantOpeningTime}
              onChange={(event) =>
                updateDraft({
                  restaurantOpeningTime: event.target.value,
                })
              }
            />
          </label>

          <label className="admin-settings-field">
            <span>Restaurant Closing Time</span>
            <input
              type="time"
              value={draftSettings.restaurantClosingTime}
              onChange={(event) =>
                updateDraft({
                  restaurantClosingTime: event.target.value,
                })
              }
            />
          </label>
        </div>

        {toggleField(
          "Restaurant Open",
          draftSettings.restaurantOpen
            ? "The restaurant is marked open."
            : "The restaurant is marked closed (customers & room guests see Closed screen).",
          draftSettings.restaurantOpen,
          (checked) =>
            updateDraft({ restaurantOpen: checked }),
          "Restaurant open",
        )}

        {toggleField(
          "Enforce Closing Time Automatically",
          draftSettings.enforceOperatingHours !== false
            ? `Automatically blocks online & room orders outside ${draftSettings.restaurantOpeningTime} – ${draftSettings.restaurantClosingTime}.`
            : "Only the manual Restaurant Open toggle controls ordering.",
          draftSettings.enforceOperatingHours !== false,
          (checked) =>
            updateDraft({ enforceOperatingHours: checked }),
          "Auto-close outside opening and closing time",
        )}

        {toggleField(
          "Enable Dine-In Ordering",
          draftSettings.dineInEnabled
            ? "Customers & billing staff can place Dine-In table orders."
            : "Dine-In ordering is disabled across customer checkout & billing.",
          draftSettings.dineInEnabled,
          (checked) =>
            updateDraft({ dineInEnabled: checked }),
          "Enable dine-in ordering",
        )}

        {toggleField(
          "Enable Waiting Lounge",
          draftSettings.waitingLoungeEnabled
            ? "Customers & billing staff can place Waiting Lounge queue orders."
            : "Waiting Lounge ordering is disabled.",
          draftSettings.waitingLoungeEnabled,
          (checked) =>
            updateDraft({ waitingLoungeEnabled: checked }),
          "Enable waiting lounge ordering",
        )}

        {toggleField(
          "Enable Takeaway Ordering",
          draftSettings.takeawayEnabled
            ? "Customers & billing staff can place Takeaway / Pick Up orders."
            : "Takeaway ordering is disabled.",
          draftSettings.takeawayEnabled,
          (checked) =>
            updateDraft({ takeawayEnabled: checked }),
          "Enable takeaway ordering",
        )}
      </section>

      {/* COUNTER SETTLEMENT OPTIONS & FEATURES */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Counter Settlement Modes &amp; Features</h2>
          <p>
            Configure the payment &amp; platform buttons shown inside the Counter Settlement popup on Admin Billing &amp; Staff Billing.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <span
              style={{
                padding: "7px 12px",
                borderRadius: "10px",
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                fontSize: "0.82rem",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              💵 Cash Payment (Built-in)
            </span>
            <span
              style={{
                padding: "7px 12px",
                borderRadius: "10px",
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                fontSize: "0.82rem",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              📱 Store UPI QR (Built-in)
            </span>
            <span
              style={{
                padding: "7px 12px",
                borderRadius: "10px",
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                fontSize: "0.82rem",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              🔀 Split (Cash + UPI) (Built-in)
            </span>

            {(draftSettings.customSettlementModes ?? ["Zomato", "Paytm"]).map(
              (modeName) => {
                const icon =
                  modeName.toLowerCase().includes("zomato") ||
                  modeName.toLowerCase().includes("swiggy")
                    ? "🍽️"
                    : "💳";
                return (
                  <span
                    key={`settle-cfg-${modeName}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                      padding: "7px 12px",
                      borderRadius: "10px",
                      background: "#f0fdfa",
                      border: "1px solid #99f6e4",
                      color: "#0f766e",
                      fontSize: "0.82rem",
                      fontWeight: 800,
                    }}
                  >
                    {icon} {modeName}
                    <button
                      type="button"
                      aria-label={`Remove ${modeName}`}
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "#991b1b",
                        cursor: "pointer",
                        fontWeight: 800,
                        padding: 0,
                        lineHeight: 1,
                      }}
                      onClick={() => {
                        const nextModes = (
                          draftSettings.customSettlementModes ?? ["Zomato", "Paytm"]
                        ).filter((m) => m !== modeName);
                        void applyCustomSettlementModesUpdate(nextModes);
                      }}
                    >
                      ×
                    </button>
                  </span>
                );
              },
            )}
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              type="text"
              className="admin-settings-input"
              style={{ flex: "1 1 220px", maxWidth: "340px" }}
              placeholder="Add button (e.g. Zomato, Paytm, Swiggy, Card)"
              value={newSettlementInput}
              onChange={(event) => {
                setNewSettlementInput(event.target.value);
                setSettlementSaveMsg("");
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const cleaned = newSettlementInput.trim().slice(0, 32);
                if (!cleaned) return;
                const existing =
                  draftSettings.customSettlementModes ?? ["Zomato", "Paytm"];
                if (existing.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
                  setNewSettlementInput("");
                  return;
                }
                void applyCustomSettlementModesUpdate([...existing, cleaned]);
                setNewSettlementInput("");
              }}
            />
            <button
              type="button"
              className="admin-settings-button admin-settings-button-primary"
              onClick={() => {
                const cleaned = newSettlementInput.trim().slice(0, 32);
                if (!cleaned) return;
                const existing =
                  draftSettings.customSettlementModes ?? ["Zomato", "Paytm"];
                if (existing.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
                  setNewSettlementInput("");
                  return;
                }
                void applyCustomSettlementModesUpdate([...existing, cleaned]);
                setNewSettlementInput("");
              }}
            >
              + Add Settlement Button
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: "0.78rem", color: "#6b7280", fontWeight: 600 }}>
              Quick Add:
            </span>
            {["Zomato", "Paytm", "Swiggy", "PhonePe", "Card / POS"].map((preset) => {
              const alreadyAdded = (
                draftSettings.customSettlementModes ?? ["Zomato", "Paytm"]
              ).some((m) => m.toLowerCase() === preset.toLowerCase());
              return (
                <button
                  key={`preset-settle-${preset}`}
                  type="button"
                  disabled={alreadyAdded}
                  className="admin-settings-button"
                  style={{
                    padding: "5px 11px",
                    fontSize: "0.78rem",
                    opacity: alreadyAdded ? 0.55 : 1,
                  }}
                  onClick={() => {
                    const existing =
                      draftSettings.customSettlementModes ?? ["Zomato", "Paytm"];
                    if (alreadyAdded) return;
                    void applyCustomSettlementModesUpdate([...existing, preset]);
                  }}
                >
                  {alreadyAdded ? `✓ ${preset}` : `+ ${preset}`}
                </button>
              );
            })}
          </div>

          {toggleField(
            "Enable Extra Settlement Discount Box",
            "Allow cashiers/admin to enter a quick discount adjustment (₹) inside the Counter Settlement popup.",
            draftSettings.settlementFeatures?.enableExtraDiscount ?? true,
            (checked) => {
              const nextFeatures = {
                ...draftSettings.settlementFeatures,
                enableExtraDiscount: checked,
              };
              updateDraft({ settlementFeatures: nextFeatures });
              void updateSettings({ settlementFeatures: nextFeatures });
            },
            "Enable extra settlement discount box",
          )}

          {toggleField(
            "Enable Parcel / Packing Charge Box",
            "Allow adding a Parcel / Packaging Charge (₹) inside the Counter Settlement popup for Quick Bills.",
            draftSettings.settlementFeatures?.enableParcelCharge ?? false,
            (checked) => {
              const nextFeatures = {
                ...draftSettings.settlementFeatures,
                enableParcelCharge: checked,
              };
              updateDraft({ settlementFeatures: nextFeatures });
              void updateSettings({ settlementFeatures: nextFeatures });
            },
            "Enable parcel charge box",
          )}

          {settlementSaveMsg && (
            <p style={{ margin: 0, fontSize: "0.82rem", fontWeight: 700, color: "#0f766e" }}>
              ✓ {settlementSaveMsg}
            </p>
          )}
        </div>
      </section>

      {/* GST CONFIGURATION */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>GST & Billing</h2>
          <p>
            Configure the GST percentage applied to new customer orders.
          </p>
        </div>

        <div className="admin-settings-grid">
          {numberField(
            "gstRate",
            "GST Rate (%)",
            0,
            100,
            "Enter GST % between 0 and 100 (e.g., 0 or 5). Decimals are supported.",
          )}
        </div>

        <div className="admin-settings-notice">
          Current configured GST: {draftSettings.gstRate}%
        </div>
      </section>

      {/* PAYMENT CONFIGURATION */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Payment Configuration</h2>
          <p>
            Manage the payment details displayed to customers.
            You can change these details without editing source code.
          </p>
        </div>

        <div className="admin-settings-notice">
          Smart Cafe supports a restaurant UPI QR image or a
          generated UPI payment QR. These QR codes provide payment
          instructions only. They do not verify or confirm payment.
        </div>

        <h3>UPI Payment Details</h3>

        <div className="admin-settings-grid">
          {textField(
            "upiId",
            "UPI ID",
            "Example: smartcafe@bank. Enter the restaurant's UPI ID.",
            "restaurant@bank",
          )}

          {textField(
            "upiPayeeName",
            "UPI Payee / Restaurant Name",
            "The name customers should see as the payment recipient.",
            "Smart Cafe",
          )}

          {textField(
            "paymentDisplayName",
            "Payment Display Name",
            "The heading shown in the customer payment section.",
            "Smart Cafe Payments",
          )}

          {textField(
            "paymentInstructions",
            "Customer Payment Instructions",
            "Instructions displayed to customers during checkout.",
            "Follow the instructions shown on the payment screen.",
            true,
          )}
        </div>

        {/* UPI QR IMAGE UPLOAD */}

        <div className="admin-upi-qr-upload">
          <div>
            <h4>Restaurant UPI QR Image</h4>

            <p>
              Upload your restaurant's payment QR. Customers
              will see this image when they select UPI at checkout.
            </p>
          </div>

          <label className="admin-upi-qr-upload-button">
            <span>
              {draftSettings.upiQrImage
                ? "Replace QR Image"
                : "Upload QR Image"}
            </span>

            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUpiQrUpload}
            />
          </label>

          {draftSettings.upiQrImage && (
            <div className="admin-upi-qr-preview">
              <img
                src={draftSettings.upiQrImage}
                alt="Restaurant UPI QR preview"
              />

              <button
                type="button"
                className="admin-settings-button admin-settings-button-danger"
                onClick={() =>
                  updateDraft({ upiQrImage: "" })
                }
              >
                Remove QR Image
              </button>
            </div>
          )}

          <small>
            PNG, JPG, or WebP. Maximum original image size:
            5 MB. The image is compressed before saving.
          </small>
        </div>

        {toggleField(
          "Enable UPI Payments",
          "Allow UPI as a configured payment option. Payment must still be verified by staff.",
          draftSettings.upiPaymentsEnabled,
          (checked) =>
            updateDraft({
              upiPaymentsEnabled: checked,
            }),
          "Enable UPI payments",
        )}

        <div className="admin-settings-divider" />

        <h3>Other Payment Methods</h3>

        {toggleField(
          "Enable Card Payments",
          "Configure card payments for future payment gateway integration.",
          draftSettings.cardPaymentsEnabled,
          (checked) =>
            updateDraft({
              cardPaymentsEnabled: checked,
            }),
          "Enable card payments",
        )}

        {toggleField(
          "Enable Counter Payments",
          "Allow customers to choose payment at the restaurant counter. Staff must confirm receipt.",
          draftSettings.counterPaymentsEnabled,
          (checked) =>
            updateDraft({
              counterPaymentsEnabled: checked,
            }),
          "Enable counter payments",
        )}

        <div className="admin-settings-notice">
          <strong>Payment security:</strong> Never enter a payment
          gateway secret key here. Secret credentials must be stored
          securely on the server. A payment screenshot or QR scan
          alone does not confirm that an order has been paid.
        </div>
      </section>

      {/* RESERVATION MEAL TIMINGS */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Reservation Meal Timings</h2>
          <p>
            These times are editable. Change them here, then select
            Save Changes.
          </p>
        </div>

        <div className="admin-settings-grid">
          {timeField(
            "lunchStartTime",
            "Lunch Start Time",
            "Initial default: 12:00 PM",
          )}

          {timeField(
            "lunchEndTime",
            "Lunch End Time",
            "Initial default: 3:00 PM",
          )}

          {timeField(
            "dinnerStartTime",
            "Dinner Start Time",
            "Initial default: 6:00 PM",
          )}

          {timeField(
            "dinnerEndTime",
            "Dinner End Time",
            "Initial default: 10:00 PM",
          )}

          {numberField(
            "reservationSlotIntervalMinutes",
            "Time Between Slots (minutes)",
            5,
            120,
            "Choose 5–120 minutes. Example: 12:00, 12:30, 1:00.",
          )}
        </div>
      </section>

      {/* GAMING */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Gaming</h2>
          <p>Session duration and closing countdown.</p>
        </div>

        <div className="admin-settings-grid">
          {numberField(
            "gamingDurationMinutes",
            "Gaming Duration (minutes)",
            5,
            1440,
            "Default: 60 minutes.",
          )}

          {numberField(
            "gamingClosingCountdownMinutes",
            "Closing Countdown (minutes)",
            0,
            60,
            "Default: 5 minutes.",
          )}
        </div>
      </section>

      {/* TABLE CLEANING */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Table Cleaning</h2>
          <p>
            Configure how long tables remain in cleaning before
            becoming available automatically.
          </p>
        </div>

        <div className="admin-settings-grid">
          {numberField(
            "cleaningDurationMinutes",
            "Cleaning Duration (minutes)",
            1,
            60,
            "Default: 5 minutes. Choose between 1 and 60 minutes.",
          )}
        </div>
      </section>

      {/* WAITING LOUNGE AND QUEUE */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Waiting Lounge & Queue</h2>
          <p>Configure queue waiting estimates.</p>
        </div>

        <div className="admin-settings-grid">
          {numberField(
            "queueWaitTimePerPositionMinutes",
            "Wait Time Per Position (minutes)",
            1,
            120,
            "Default: 10 minutes.",
          )}

          {numberField(
            "queueProjectedUsageMinutes",
            "Projected Table Usage (minutes)",
            5,
            1440,
          )}
        </div>

        {toggleField(
          "Queue Notifications",
          "Enable queue notifications.",
          draftSettings.queueNotificationsEnabled,
          (checked) =>
            updateDraft({
              queueNotificationsEnabled: checked,
            }),
          "Enable queue notifications",
        )}
      </section>

      {/* RESERVATIONS */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Reservations</h2>
          <p>Booking rules, duration and payment settings.</p>
        </div>

        {toggleField(
          "Accept New Reservations",
          draftSettings.reservationsEnabled
            ? "Customers can create new reservations."
            : "New reservations are disabled.",
          draftSettings.reservationsEnabled,
          (checked) =>
            updateDraft({
              reservationsEnabled: checked,
            }),
          "Accept new reservations",
        )}

        <div className="admin-settings-grid">
          {numberField(
            "reservationBookingWindowDays",
            "Booking Window (days)",
            1,
            365,
            "Default: 30 days ahead.",
          )}

          {numberField(
            "defaultReservationDurationMinutes",
            "Reservation Duration (minutes)",
            15,
            480,
            "Default: 60 minutes.",
          )}

          {numberField(
            "reservationTurnoverBufferMinutes",
            "Turnover Buffer (minutes)",
            0,
            120,
            "Default: 10 minutes.",
          )}

          {numberField(
            "reservationAmount",
            "Reservation Amount (₹)",
            0,
          )}

          {numberField(
            "reservationPartialPaymentAmount",
            "Partial Payment Amount (₹)",
            0,
          )}
        </div>

        {toggleField(
          "Require Reservation Payment",
          "Require payment according to the configured reservation workflow.",
          draftSettings.reservationPaymentRequired,
          (checked) =>
            updateDraft({
              reservationPaymentRequired: checked,
            }),
          "Require reservation payment",
        )}

        {toggleField(
          "Reservation Notifications",
          "Enable reservation notifications.",
          draftSettings.reservationNotificationsEnabled,
          (checked) =>
            updateDraft({
              reservationNotificationsEnabled: checked,
            }),
          "Enable reservation notifications",
        )}
      </section>

      {/* AUTOMATIC RESERVATION EXPIRY */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Automatic Reservation Expiry</h2>

          <p>
            Configure when unchecked-in reservations should expire
            automatically after their booked slot ends.
          </p>
        </div>

        {toggleField(
          "Enable Automatic Expiry",
          draftSettings.reservationAutoExpiryEnabled
            ? "Unattended reservations can expire automatically."
            : "Automatic reservation expiry is disabled.",
          draftSettings.reservationAutoExpiryEnabled,
          (checked) =>
            updateDraft({
              reservationAutoExpiryEnabled: checked,
            }),
          "Enable automatic reservation expiry",
        )}

        <div className="admin-settings-grid">
          {numberField(
            "reservationExpiryGraceMinutes",
            "Expiry Grace Period (minutes)",
            1,
            120,
            "Default: 5 minutes. Range: 1–120 minutes after the reservation end time.",
          )}
        </div>

        <div className="admin-settings-notice">
          Example: A reservation ending at 6:00 PM with a 5-minute
          grace period becomes eligible for expiry at 6:05 PM.
          Checked-in reservations must be protected from this rule.
        </div>
      </section>

      {/* LUCKY DRAW */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Lucky Draw</h2>
          <p>
            Control whether Lucky Draw is available to customers.
          </p>
        </div>

        {toggleField(
          "Enable Lucky Draw",
          "Enable or disable Lucky Draw.",
          draftSettings.luckyDrawEnabled,
          (checked) =>
            updateDraft({ luckyDrawEnabled: checked }),
          "Enable Lucky Draw",
        )}
      </section>

      {/* GOOGLE REVIEWS */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Google Reviews</h2>
          <p>
            Configure your Google Maps review link and display Admin-verified Google Reviews to customers after order completion.
          </p>
        </div>

        {toggleField(
          "Enable Google Reviews",
          "Show post-order Google Review submission and the Admin-verified Google Reviews section.",
          draftSettings.googleReviewEnabled ?? true,
          (checked) => updateDraft({ googleReviewEnabled: checked }),
          "Enable Google Reviews",
        )}

        <label className="admin-settings-field" style={{ marginTop: "12px" }}>
          <span>Google Business / Maps Review URL</span>
          <input
            type="url"
            value={draftSettings.googleReviewUrl ?? ""}
            placeholder="https://g.page/r/.../review"
            onChange={(event) =>
              updateDraft({ googleReviewUrl: event.target.value })
            }
          />
          <small>
            Paste your official Google review URL. Only reviews verified by Admin in Reviews Moderation appear in the Google Reviews showcase.
          </small>
        </label>

        {(draftSettings.googleReviewEnabled ?? true) &&
          !draftSettings.googleReviewUrl?.trim() && (
            <div className="admin-settings-error" role="status" style={{ marginTop: "10px" }}>
              <strong>Google Review link missing:</strong> Google Reviews are enabled, but the Google Business / Maps Review URL above is blank. Add your review link and Save Changes so guests can open Google Reviews after completing an order.
            </div>
          )}
      </section>

      {/* PROMOTIONAL BANNERS & SLIDING CAROUSEL */}

      <AdminPromoBannersCard
        settings={draftSettings}
        onSavePromoSettings={applyPromoSettingsUpdate}
      />

      {/* STAFF ACCOUNTING CONTROLS */}

      <section className="admin-settings-card">
        <div className="admin-settings-card-header">
          <h2>Staff Accounting Controls</h2>
          <p>
            Staff edits and reversals log mandatory Staff Name &amp; Reason directly for Admin accounting without requiring an Admin PIN. Use blind cash closing below to prevent till manipulation.
          </p>
        </div>

        {toggleField(
          "Blind Cash Drawer Closing for Staff",
          "Hide expected system cash & variance from Staff while they enter physical drawer cash at shift close; only Admin sees variance.",
          securityConfig.blindCashClosingForStaff,
          (checked) =>
            setSecurityConfig((prev) => ({
              ...prev,
              blindCashClosingForStaff: checked,
            })),
          "Enable blind cash drawer closing for staff",
        )}

        {securityErrorMsg && (
          <div className="admin-settings-error" role="alert">
            {securityErrorMsg}
          </div>
        )}
        {securitySavedMsg && (
          <div className="admin-settings-success" role="status">
            {securitySavedMsg}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "10px" }}>
          <button
            className="admin-settings-button admin-settings-button-primary"
            type="button"
            disabled={securitySaving}
            onClick={() => void handleSaveSecurityConfig()}
          >
            {securitySaving ? "Saving Controls..." : "Save Accounting Controls"}
          </button>
        </div>
      </section>

      {/* SAVE SETTINGS */}

      <footer className="admin-settings-footer">
        <div>
          <h2>Save Settings</h2>
          <p>Changes apply after validation and saving.</p>
        </div>

        <button
          className="admin-settings-button admin-settings-button-primary"
          type="button"
          onClick={handleSave}
          disabled={!hasChanges}
        >
          Save Changes
        </button>
      </footer>

      {/* RESET SETTINGS */}

      <section className="admin-settings-card admin-settings-reset-card">
        <div>
          <h2>Reset Settings</h2>
          <p>
            Restore all settings to their original default values.
          </p>
        </div>

        <button
          className="admin-settings-button admin-settings-button-danger"
          type="button"
          onClick={handleReset}
        >
          Reset to Defaults
        </button>
      </section>
    </main>
  );
}
