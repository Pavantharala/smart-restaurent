
// =========================================================
// SMART CAFE - ADMIN SETTINGS PAGE
// =========================================================

import { useState } from "react";

import { useSettings } from "../../context/SettingsContext";
import type { CafeSettings } from "../../types/Settings";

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
  const { settings, updateSettings, resetSettings } = useSettings();

  const [draftSettings, setDraftSettings] =
    useState<CafeSettings>(() => ({ ...settings }));

  const [numberInputs, setNumberInputs] =
    useState<Partial<Record<NumericSettingKey, string>>>({});

  const [saved, setSaved] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [validationError, setValidationError] = useState("");

  function updateDraft(updates: Partial<CafeSettings>) {
    setDraftSettings((current) => ({ ...current, ...updates }));
    setHasChanges(true);
    setSaved(false);
    setValidationError("");
  }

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

  function timeToMinutes(value: string): number | null {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      return null;
    }

    const [hours, minutes] = value.split(":").map(Number);

    return hours * 60 + minutes;
  }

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

    const opening = timeToMinutes(values.restaurantOpeningTime);
    const closing = timeToMinutes(values.restaurantClosingTime);

    if (opening === null || closing === null) {
      return "Enter valid restaurant opening and closing times.";
    }

    if (opening >= closing) {
      return "Restaurant closing time must be later than opening time.";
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
      values.gamingClosingCountdownMinutes > values.gamingDurationMinutes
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

    return "";
  }

  function handleSave() {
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
        setValidationError("Please fill in every numeric field.");
        setSaved(false);
        return;
      }

      if (rawValue !== undefined) {
        const numberValue = Number(rawValue);

        if (!Number.isFinite(numberValue)) {
          setValidationError("Please enter valid numeric values.");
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

    updateSettings(cleanedSettings);
    setDraftSettings(cleanedSettings);
    setNumberInputs({});
    setHasChanges(false);
    setValidationError("");
    setSaved(true);
  }

  function handleReset() {
    if (
      !window.confirm(
        "Reset all Smart Cafe settings to their default values?",
      )
    ) {
      return;
    }

    resetSettings();
    window.location.reload();
  }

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

  return (
    <main className="admin-settings-page">
      <header className="admin-settings-page-header">
        <div>
          <span className="admin-settings-eyebrow">
            CONTROL PANEL
          </span>

          <h1>Admin Settings</h1>

          <p>
            Configure restaurant operations, reservations and gaming.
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
            : "The restaurant is marked closed.",
          draftSettings.restaurantOpen,
          (checked) =>
            updateDraft({ restaurantOpen: checked }),
          "Restaurant open",
        )}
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
            "Default: 5%. Enter a value between 0 and 100. Decimals are supported.",
          )}
        </div>

        <div className="admin-settings-notice">
          Current configured GST: {draftSettings.gstRate}%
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
            "Initial default: 6:00 PM",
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
