
// =========================================================
// SMART CAFE - CUSTOMER TABLE RESERVATION
// Meal hours and slot intervals come from Admin Settings.
// Customer details are prefilled from CustomerContext.
// Payment is never marked as paid without verification.
// =========================================================

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";

import { useCustomer } from "../../context/CustomerContext";
import { useReservation } from "../../context/ReservationContext";
import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";

import type { ReservationPayment } from "../../types/Table";
import { useAuth } from "../../context/AuthContext";

import "./TableReservationPage.css";

type MealPeriod = "lunch" | "dinner";

type MealConfiguration = {
  label: string;
  startTime: string;
  endTime: string;
};

// =========================================================
// TIME AND DATE HELPERS
// =========================================================

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);

  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${String(displayHour).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;
}

function getTodayDate(): string {
  const today = new Date();

  return [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
}

function getDateAfterDays(days: number): string {
  const date = new Date();

  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function generateStartTimes(
  meal: MealConfiguration,
  duration: number,
  interval: number,
): string[] {
  const starts: string[] = [];
  const mealStart = timeToMinutes(meal.startTime);
  const mealEnd = timeToMinutes(meal.endTime);

  if (mealStart >= mealEnd || interval <= 0 || duration <= 0) {
    return starts;
  }

  for (
    let start = mealStart;
    start + duration <= mealEnd;
    start += interval
  ) {
    starts.push(minutesToTime(start));
  }

  return starts;
}

// =========================================================
// PAGE
// =========================================================

export default function TableReservationPage() {
  const navigate = useNavigate();

  const { profile } = useCustomer();

  const {
    createReservation,
    getAvailableTablesForReservation,
  } = useReservation();

  const { tables } = useTable();

  const {
  loading: authLoading,
  continueAsGuest,
} = useAuth();

  const { settings } = useSettings();

  // =======================================================
  // ADMIN CONFIGURATION
  // =======================================================

  const duration = Math.max(
    15,
    Math.min(
      480,
      Math.floor(Number(settings.defaultReservationDurationMinutes) || 60),
    ),
  );

  const slotInterval = Math.max(
    5,
    Math.min(
      120,
      Math.floor(Number(settings.reservationSlotIntervalMinutes) || 30),
    ),
  );

  const bookingWindowDays = Math.max(
    1,
    Math.min(
      365,
      Math.floor(Number(settings.reservationBookingWindowDays) || 30),
    ),
  );

  const minimumDate = getTodayDate();
  const tomorrowDate = getDateAfterDays(1);
  const maximumDate = getDateAfterDays(bookingWindowDays);

  const meals = useMemo<Record<MealPeriod, MealConfiguration>>(
    () => ({
      lunch: {
        label: "Lunch",
        startTime: settings.lunchStartTime,
        endTime: settings.lunchEndTime,
      },
      dinner: {
        label: "Dinner",
        startTime: settings.dinnerStartTime,
        endTime: settings.dinnerEndTime,
      },
    }),
    [
      settings.lunchStartTime,
      settings.lunchEndTime,
      settings.dinnerStartTime,
      settings.dinnerEndTime,
    ],
  );

  // =======================================================
  // CUSTOMER SELECTION
  // =======================================================

  const [date, setDate] = useState(getTodayDate());
  const [mealPeriod, setMealPeriod] = useState<MealPeriod | null>(null);
  const [startTime, setStartTime] = useState<string | null>(null);
  const [partySize, setPartySize] = useState(2);
  const [selectedTableId, setSelectedTableId] = useState("");

  const [customerName, setCustomerName] = useState(
    profile?.name ?? "",
  );

  const [customerPhone, setCustomerPhone] = useState(
    profile?.phone ?? "",
  );

  // =======================================================
  // RESERVATION PAYMENT SETTINGS
  // =======================================================

  const reservationAmount = Math.max(
    0,
    Number(settings.reservationAmount) || 0,
  );

  const partialPaymentAmount = Math.min(
    reservationAmount,
    Math.max(0, Number(settings.reservationPartialPaymentAmount) || 0),
  );

  const hasPartialOption =
    partialPaymentAmount > 0 && partialPaymentAmount < reservationAmount;

  const paymentRequired = settings.reservationPaymentRequired === true;

  const isValidUpiId =
    /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
      settings.upiId?.trim() || "",
    );

  const upiAdvanceAvailable =
    settings.upiPaymentsEnabled && isValidUpiId && reservationAmount > 0;

  const [paymentChoice, setPaymentChoice] = useState<
    "full" | "partial" | "later"
  >(() =>
    reservationAmount > 0 && settings.upiPaymentsEnabled && isValidUpiId
      ? "full"
      : "later",
  );

  const [upiTransactionId, setUpiTransactionId] = useState("");

  const effectivePaymentChoice: "full" | "partial" | "later" =
    reservationAmount <= 0 || !upiAdvanceAvailable
      ? "later"
      : paymentChoice === "partial" && !hasPartialOption
        ? "full"
        : paymentRequired && paymentChoice === "later"
          ? "full"
          : paymentChoice;

  const selectedAdvanceAmount =
    effectivePaymentChoice === "full"
      ? reservationAmount
      : effectivePaymentChoice === "partial"
        ? partialPaymentAmount
        : 0;

  const reservationUpiUri = useMemo(() => {
    if (!upiAdvanceAvailable || selectedAdvanceAmount <= 0) {
      return "";
    }

    const params = new URLSearchParams({
      pa: settings.upiId.trim(),
      pn: settings.upiPayeeName?.trim() || settings.restaurantName,
      am: selectedAdvanceAmount.toFixed(2),
      cu: "INR",
      tn: `Table reservation advance (${settings.restaurantName})`,
    });

    return `upi://pay?${params.toString()}`;
  }, [
    upiAdvanceAvailable,
    selectedAdvanceAmount,
    settings.upiId,
    settings.upiPayeeName,
    settings.restaurantName,
  ]);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // =======================================================
  // MEAL TIME SLOTS
  // =======================================================

  const mealStartTimes = useMemo(
    () => ({
      lunch: generateStartTimes(
        meals.lunch,
        duration,
        slotInterval,
      ),
      dinner: generateStartTimes(
        meals.dinner,
        duration,
        slotInterval,
      ),
    }),
    [meals, duration, slotInterval],
  );

  const allSlotAvailability = useMemo(() => {
    const buildAvailability = (times: string[]) =>
      times.map((slotStart) => {
        const slotEnd = minutesToTime(
          timeToMinutes(slotStart) + duration,
        );

        const slotTables = getAvailableTablesForReservation(
          {
            date,
            startTime: slotStart,
            endTime: slotEnd,
          },
          partySize,
        );

        return {
          startTime: slotStart,
          endTime: slotEnd,
          availableCount: slotTables.length,
        };
      });

    return {
      lunch: buildAvailability(mealStartTimes.lunch),
      dinner: buildAvailability(mealStartTimes.dinner),
    };
  }, [
    mealStartTimes,
    date,
    partySize,
    duration,
    getAvailableTablesForReservation,
  ]);

  const firstLunchAvailable = allSlotAvailability.lunch.find(
    (slot) => slot.availableCount > 0,
  );
  const firstDinnerAvailable = allSlotAvailability.dinner.find(
    (slot) => slot.availableCount > 0,
  );

  const effectiveMealPeriod: MealPeriod =
    mealPeriod ??
    (firstLunchAvailable
      ? "lunch"
      : firstDinnerAvailable
        ? "dinner"
        : "lunch");

  const slotAvailability = allSlotAvailability[effectiveMealPeriod];

  const firstAvailableInMeal = slotAvailability.find(
    (slot) => slot.availableCount > 0,
  );

  const selectedSlotAvailable = startTime
    ? slotAvailability.find(
        (slot) => slot.startTime === startTime && slot.availableCount > 0,
      )
    : undefined;

  const effectiveStartTime =
    selectedSlotAvailable?.startTime ??
    firstAvailableInMeal?.startTime ??
    slotAvailability[0]?.startTime ??
    "";

  const endTime = useMemo(() => {
    if (!effectiveStartTime) {
      return "";
    }

    return minutesToTime(
      timeToMinutes(effectiveStartTime) + duration,
    );
  }, [effectiveStartTime, duration]);

  // =======================================================
  // LIVE TABLE AVAILABILITY
  // =======================================================

  const availableTables = useMemo(() => {
    if (
      !effectiveStartTime ||
      !endTime ||
      timeToMinutes(endTime) > 24 * 60
    ) {
      return [];
    }

    return getAvailableTablesForReservation(
      {
        date,
        startTime: effectiveStartTime,
        endTime,
      },
      partySize,
    );
  }, [
    date,
    effectiveStartTime,
    endTime,
    partySize,
    getAvailableTablesForReservation,
  ]);

  const noSlotsAvailableInMeal =
    slotAvailability.length > 0 &&
    slotAvailability.every((slot) => slot.availableCount === 0);

  const noSlotsAvailableAllDay =
    !firstLunchAvailable && !firstDinnerAvailable;

  // Never treat a table as selected if it is no longer available.
  const effectiveSelectedTableId = availableTables.some(
    (table) => table.id === selectedTableId,
  )
    ? selectedTableId
    : "";

  // =======================================================
  // FEEDBACK AND SELECTION HANDLERS
  // =======================================================

  function clearFeedback() {
    setError("");
    setSuccessMessage("");
  }

  function handleDateChange(nextDate: string) {
    setDate(nextDate);
    setMealPeriod(null);
    setStartTime(null);
    setSelectedTableId("");
    clearFeedback();
  }

  function selectMealPeriod(period: MealPeriod) {
    setMealPeriod(period);
    setStartTime(null);
    setSelectedTableId("");
    clearFeedback();
  }

  function selectTimeSlot(time: string) {
    setStartTime(time);
    setSelectedTableId("");
    clearFeedback();
  }

  // =======================================================
  // PAYMENT DETAILS
  // =======================================================

  function getPaymentDetails(): ReservationPayment {
    if (selectedAdvanceAmount > 0 && upiAdvanceAvailable) {
      return {
        amountDue: reservationAmount,
        amountPaid: selectedAdvanceAmount,
        status:
          selectedAdvanceAmount >= reservationAmount
            ? "fully-paid"
            : "partially-paid",
        method: "upi",
        transactionId: upiTransactionId.trim(),
        paidAt: new Date().toISOString(),
      };
    }

    return {
      amountDue: reservationAmount,
      amountPaid: 0,
      status: "not-paid",
      method: "no-payment",
    };
  }

  // =======================================================
  // FORM VALIDATION
  // =======================================================

  function validateForm(): boolean {
    setError("");

    if (!settings.restaurantOpen) {
      setError("The restaurant is currently closed.");
      return false;
    }

    if (!settings.reservationsEnabled) {
      setError("Table reservations are currently disabled.");
      return false;
    }

    if (selectedAdvanceAmount > 0 && upiAdvanceAvailable) {
      if (upiTransactionId.trim().length < 4) {
        setError(
          "Please pay the advance via UPI and enter your UPI Transaction ID / UTR (at least 4 characters).",
        );
        return false;
      }
    }

    if (!date) {
      setError("Please select a reservation date.");
      return false;
    }

    if (date < minimumDate) {
      setError("Please select today or a future date.");
      return false;
    }

    if (date > maximumDate) {
      setError(
        `Reservations can only be made up to ${bookingWindowDays} days ahead.`,
      );
      return false;
    }

    if (!effectiveStartTime) {
      setError(
        "Please select a valid time within the selected meal period.",
      );
      return false;
    }

    const startMinutes = timeToMinutes(effectiveStartTime);
    const endMinutes = startMinutes + duration;
    const mealEndMinutes = timeToMinutes(
      meals[effectiveMealPeriod].endTime,
    );

    if (endMinutes > mealEndMinutes) {
      setError(
        "The reservation must finish before the selected meal period ends.",
      );
      return false;
    }

    if (partySize < 1 || partySize > 20) {
      setError("Party size must be between 1 and 20 people.");
      return false;
    }

    if (!effectiveSelectedTableId) {
      setError("Please select an available table.");
      return false;
    }

    if (!customerName.trim()) {
      setError("Please enter your name.");
      return false;
    }

    const tableStillAvailable = availableTables.some(
      (table) => table.id === effectiveSelectedTableId,
    );

    if (!tableStillAvailable) {
      setError(
        "This table is no longer available. Please choose another table or time.",
      );
      return false;
    }

    return true;
  }

  // =======================================================
  // CREATE RESERVATION
  // =======================================================

  async function handleSubmit() {
    if (isSubmitting || authLoading || !validateForm()) return;
    

    setIsSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const ownerUid = await continueAsGuest();

      const reservation = await createReservation({
        tableId: effectiveSelectedTableId,
        ownerUid,
        customerId: profile?.id,

        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        partySize,

        slot: {
          date,
          startTime: effectiveStartTime,
          endTime,
        },

        status: "pending",
        payment: getPaymentDetails(),
      });

      if (!reservation) {
        setError(
          "Reservation could not be created. The table may no longer be available, or the reservation settings may have changed. Please check and try again.",
        );

        setIsSubmitting(false);
        return;
      }

      setSuccessMessage(
        selectedAdvanceAmount > 0
          ? `Your reservation was created with ₹${selectedAdvanceAmount} advance recorded. You can claim this credit when ordering food!`
          : "Your reservation was created successfully. Payment is due at the cafe.",
      );

      window.setTimeout(() => {
        navigate(
          `/reservation-success/${reservation.id}`,
        );
      }, 1500);
    } catch (reservationError) {
      console.error(
        "Reservation creation failed:",
        reservationError,
      );

      setError(
        "Something went wrong while creating the reservation. Please try again.",
      );

      setIsSubmitting(false);
    }
  }

  // =======================================================
  // SUMMARY
  // =======================================================

  const selectedTable = tables.find(
    (table) => table.id === effectiveSelectedTableId,
  );

  const paymentSummary =
    selectedAdvanceAmount > 0
      ? `₹${selectedAdvanceAmount} via UPI (claimable on food bill)`
      : reservationAmount > 0
        ? `₹${reservationAmount} due at cafe`
        : "No advance required";

  const canSubmit =
    !isSubmitting &&
    Boolean(effectiveStartTime) &&
    settings.restaurantOpen &&
    settings.reservationsEnabled &&
    availableTables.length > 0 &&
    Boolean(effectiveSelectedTableId);

  // =======================================================
  // UI
  // =======================================================

  return (
    <main className={`reservation-page reservation-theme-${effectiveMealPeriod}`}>
      <div className="reservation-container">
        <header className="reservation-header">
          <div className="reservation-eyebrow">
            <span className="reservation-eyebrow-dot" />
            {settings.restaurantName.toUpperCase()} RESERVATIONS
          </div>

          <h1>Reserve your table</h1>

          <p>
            Good food, great company, and a table waiting for you.
            Choose your dining time and confirm your reservation
            in a few simple steps.
          </p>

          <div className="reservation-header-meta">
            <span>{duration}-minute dining slot</span>
            <span className="reservation-meta-divider" />
            <span>Lunch &amp; dinner</span>
            <span className="reservation-meta-divider" />
            <span>Live table availability</span>
          </div>
        </header>

        {!settings.restaurantOpen && (
          <div
            className="reservation-alert reservation-alert-error"
            role="alert"
          >
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Restaurant closed</strong>
              <p>
                Reservations are unavailable while the restaurant
                is closed.
              </p>
            </div>
          </div>
        )}

        {!settings.reservationsEnabled && (
          <div
            className="reservation-alert reservation-alert-error"
            role="alert"
          >
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Reservations disabled</strong>
              <p>
                The administrator has temporarily disabled
                reservations.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div
            className="reservation-alert reservation-alert-error"
            role="alert"
          >
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Something needs your attention</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {successMessage && (
          <div
            className="reservation-alert reservation-alert-success"
            role="status"
          >
            <span className="reservation-alert-icon">✓</span>
            <div>
              <strong>Reservation created</strong>
              <p>{successMessage}</p>
            </div>
          </div>
        )}

        {/* =================================================
            01 - DATE AND MEAL
        ================================================= */}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-green">01</span>
            <div>
              <h2>When would you like to visit?</h2>
              <p>
                Select a date, meal period and available time.
              </p>
            </div>
          </div>

          <div className="reservation-date-field">
            <label htmlFor="reservation-date">
              Reservation date
            </label>

            <div className="reservation-date-controls">
              <input
                id="reservation-date"
                className="reservation-input"
                type="date"
                value={date}
                min={minimumDate}
                max={maximumDate}
                onChange={(event) => handleDateChange(event.target.value)}
              />

              <div className="reservation-quick-dates">
                <button
                  type="button"
                  className={`reservation-quick-date-btn${date === minimumDate ? " is-active" : ""}`}
                  onClick={() => handleDateChange(minimumDate)}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={`reservation-quick-date-btn${date === tomorrowDate ? " is-active" : ""}`}
                  onClick={() => handleDateChange(tomorrowDate)}
                >
                  Tomorrow
                </button>
              </div>
            </div>

            <p className="reservation-privacy-note">
              You can book up to {bookingWindowDays} days ahead.
            </p>
          </div>

          <h3 className="reservation-subheading">
            Choose your meal
          </h3>

          <div className="reservation-meal-grid">
            {(["lunch", "dinner"] as MealPeriod[]).map(
              (period) => {
                const isSelected = effectiveMealPeriod === period;
                const meal = meals[period];

                return (
                  <button
                    key={period}
                    type="button"
                    className={`reservation-meal-card ${isSelected ? "is-selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => selectMealPeriod(period)}
                  >
                    <span className="reservation-meal-icon">
                      {period === "lunch" ? "☀" : "☾"}
                    </span>

                    <span className="reservation-meal-copy">
                      <strong>{meal.label}</strong>
                      <span>
                        {formatTime(meal.startTime)} –{" "}
                        {formatTime(meal.endTime)}
                      </span>
                    </span>

                    <span className="reservation-selection-mark">
                      {isSelected ? "✓" : ""}
                    </span>
                  </button>
                );
              },
            )}
          </div>

          <div className="reservation-slot-heading">
            <h3 className="reservation-subheading">
              Available time slots
            </h3>

            <span className="reservation-duration-pill">
              {duration} minutes each · every {slotInterval} minutes
            </span>
          </div>

          {slotAvailability.length === 0 ? (
            <div className="reservation-empty-state">
              <h3>No valid time slots</h3>
              <p>
                Check the meal hours and reservation duration
                in Admin Settings.
              </p>
            </div>
          ) : (
            <div className="reservation-slot-grid">
              {slotAvailability.map((slot) => {
                const selected =
                  effectiveStartTime === slot.startTime;

                const slotAvailable =
                  slot.availableCount > 0;

                return (
                  <button
                    key={slot.startTime}
                    type="button"
                    className={`reservation-slot-card ${selected ? "is-selected" : ""} ${!slotAvailable ? "is-unavailable" : ""}`}
                    disabled={!slotAvailable}
                    aria-pressed={selected}
                    onClick={() =>
                      selectTimeSlot(slot.startTime)
                    }
                  >
                    <strong>
                      {formatTime(slot.startTime)}
                    </strong>

                    <span className="reservation-slot-end">
                      Until {formatTime(slot.endTime)}
                    </span>

                    <span className="reservation-slot-status">
                      {slotAvailable
                        ? `${slot.availableCount} table${slot.availableCount === 1 ? "" : "s"} available`
                        : "Unavailable"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="reservation-time-preview">
            <div className="reservation-preview-icon">◷</div>

            <div className="reservation-preview-copy">
              <span>Your selected dining time</span>

              <strong>
                {effectiveStartTime && endTime
                  ? `${formatTime(effectiveStartTime)} – ${formatTime(endTime)}`
                  : "No valid time selected"}
              </strong>

              <small>
                {meals[effectiveMealPeriod].label} · {duration}-minute reservation
              </small>
            </div>

            <span className="reservation-confirmed-pill">
              <span>✓</span> Selected
            </span>
          </div>

          {noSlotsAvailableInMeal && (
            <div className="reservation-alert reservation-alert-error" role="status" style={{ marginTop: "16px", marginBottom: 0 }}>
              <span className="reservation-alert-icon">!</span>
              <div>
                <strong>
                  {noSlotsAvailableAllDay
                    ? "Fully booked or closed for this date"
                    : `No ${meals[effectiveMealPeriod].label.toLowerCase()} slots available`}
                </strong>
                <p>
                  {noSlotsAvailableAllDay
                    ? "No tables are available on this date. Try selecting Tomorrow or another upcoming date."
                    : `All ${meals[effectiveMealPeriod].label.toLowerCase()} slots for this date are unavailable. Try switching to ${effectiveMealPeriod === "lunch" ? "Dinner" : "Lunch"} or choosing Tomorrow.`}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* =================================================
            02 - GUESTS
        ================================================= */}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-blue">02</span>
            <div>
              <h2>How many guests?</h2>
              <p>
                Tell us how many people will be joining you.
              </p>
            </div>
          </div>

          <div className="reservation-guests-row">
            <div>
              <label htmlFor="party-size">
                Number of guests
              </label>

              <p className="reservation-field-help">
                Choose between 1 and 20 people.
              </p>
            </div>

            <div className="reservation-guest-control">
              <button
                type="button"
                aria-label="Decrease number of guests"
                disabled={partySize <= 1}
                onClick={() => {
                  setPartySize((current) =>
                    Math.max(1, current - 1),
                  );

                  setSelectedTableId("");
                  clearFeedback();
                }}
              >
                −
              </button>

              <input
                id="party-size"
                type="number"
                min="1"
                max="20"
                step="1"
                value={partySize}
                onChange={(event) => {
                  const rawValue = event.target.value;

                  const value =
                    rawValue === "" ? 0 : Number(rawValue);

                  if (Number.isFinite(value)) {
                    setPartySize(value);
                    setSelectedTableId("");
                    clearFeedback();
                  }
                }}
                onBlur={() =>
                  setPartySize((current) =>
                    Math.min(20, Math.max(1, current || 1)),
                  )
                }
              />

              <button
                type="button"
                aria-label="Increase number of guests"
                disabled={partySize >= 20}
                onClick={() => {
                  setPartySize((current) =>
                    Math.min(20, current + 1),
                  );

                  setSelectedTableId("");
                  clearFeedback();
                }}
              >
                +
              </button>
            </div>
          </div>
        </section>

        {/* =================================================
            03 - TABLE SELECTION
        ================================================= */}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-purple">03</span>
            <div>
              <h2>Choose your table</h2>
              <p>
                Available tables update based on your time and
                party size.
              </p>
            </div>
          </div>

          {availableTables.length === 0 ? (
            <div className="reservation-empty-state">
              <span className="reservation-empty-icon">⌑</span>
              <h3>No tables available</h3>
              <p>
                Try a different time slot or adjust the number
                of guests.
              </p>
            </div>
          ) : (
            <div className="reservation-table-grid">
              {availableTables.map((table) => {
                const isSelected =
                  effectiveSelectedTableId === table.id;

                return (
                  <button
                    key={table.id}
                    type="button"
                    className={`reservation-table-card ${isSelected ? "is-selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedTableId(table.id);
                      clearFeedback();
                    }}
                  >
                    <div className="reservation-table-top">
                      <span className="reservation-table-icon">
                        ▦
                      </span>

                      <span className="reservation-table-check">
                        {isSelected ? "✓" : ""}
                      </span>
                    </div>

                    <strong>Table {table.number}</strong>

                    <span className="reservation-table-capacity">
                      Capacity: {table.capacity} guests
                    </span>

                    <span className="reservation-table-status">
                      {isSelected ? "Selected" : "Available"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* =================================================
            04 - CUSTOMER INFORMATION
        ================================================= */}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-amber">04</span>
            <div>
              <h2>Your information</h2>
              <p>
                Who should we put this reservation under?
              </p>
            </div>
          </div>

          <div className="reservation-form-grid">
            <div className="reservation-form-field">
              <label htmlFor="customer-name">
                Full name *
              </label>

              <input
                id="customer-name"
                className="reservation-input"
                type="text"
                value={customerName}
                onChange={(event) => {
                  setCustomerName(event.target.value);
                  clearFeedback();
                }}
                placeholder="Enter your full name"
                autoComplete="name"
                required
              />
            </div>

            <div className="reservation-form-field">
              <label htmlFor="customer-phone">
                Phone number <span>(optional)</span>
              </label>

              <input
                id="customer-phone"
                className="reservation-input"
                type="tel"
                value={customerPhone}
                onChange={(event) => {
                  setCustomerPhone(event.target.value);
                  clearFeedback();
                }}
                placeholder="Enter your phone number"
                autoComplete="tel"
              />
            </div>
          </div>

          <p className="reservation-privacy-note">
            {profile
              ? "Your saved profile details are filled in automatically. You can edit them for this reservation."
              : "Your phone number is optional. Save a customer profile to prefill these details on future visits."}
          </p>
        </section>

        {/* =================================================
            05 - RESERVATION PAYMENT
        ================================================= */}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-pink">05</span>
            <div>
              <h2>Reservation payment</h2>

              <p>
                {reservationAmount > 0
                  ? `Pay your reservation advance now via UPI—it can be claimed and deducted when ordering food.`
                  : "No reservation deposit is configured right now."}
              </p>
            </div>
          </div>

          {reservationAmount > 0 && upiAdvanceAvailable && (
            <div className="reservation-payment-options" role="radiogroup" aria-label="Reservation payment options">
              <label
                className={`reservation-payment-option ${
                  effectivePaymentChoice === "full" ? "is-selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="reservationPaymentChoice"
                  value="full"
                  checked={effectivePaymentChoice === "full"}
                  onChange={() => {
                    setPaymentChoice("full");
                    clearFeedback();
                  }}
                />
                <span className="reservation-payment-radio" />
                <span className="reservation-payment-copy">
                  <strong>Pay Full Advance via UPI</strong>
                  <span>
                    Claim the full ₹{reservationAmount} deduction when placing your food order.
                  </span>
                </span>
                <span className="reservation-payment-amount">
                  ₹{reservationAmount}
                </span>
              </label>

              {hasPartialOption && (
                <label
                  className={`reservation-payment-option ${
                    effectivePaymentChoice === "partial" ? "is-selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="reservationPaymentChoice"
                    value="partial"
                    checked={effectivePaymentChoice === "partial"}
                    onChange={() => {
                      setPaymentChoice("partial");
                      clearFeedback();
                    }}
                  />
                  <span className="reservation-payment-radio" />
                  <span className="reservation-payment-copy">
                    <strong>Pay Partial Advance via UPI</strong>
                    <span>
                      Pay ₹{partialPaymentAmount} now to reserve (remaining ₹
                      {reservationAmount - partialPaymentAmount} at cafe); ₹
                      {partialPaymentAmount} can be claimed on your food order.
                    </span>
                  </span>
                  <span className="reservation-payment-amount">
                    ₹{partialPaymentAmount}
                  </span>
                </label>
              )}

              {!paymentRequired && (
                <label
                  className={`reservation-payment-option ${
                    effectivePaymentChoice === "later" ? "is-selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="reservationPaymentChoice"
                    value="later"
                    checked={effectivePaymentChoice === "later"}
                    onChange={() => {
                      setPaymentChoice("later");
                      clearFeedback();
                    }}
                  />
                  <span className="reservation-payment-radio" />
                  <span className="reservation-payment-copy">
                    <strong>Pay at Cafe Counter</strong>
                    <span>
                      Reserve now and pay ₹{reservationAmount} when you arrive at the cafe.
                    </span>
                  </span>
                  <span className="reservation-payment-amount">₹0 now</span>
                </label>
              )}
            </div>
          )}

          {selectedAdvanceAmount > 0 && upiAdvanceAvailable && (
            <div className="reservation-upi-panel">
              <div className="reservation-upi-qr-wrap">
                {settings.upiQrImage ? (
                  <img
                    src={settings.upiQrImage}
                    alt="Restaurant UPI payment QR"
                  />
                ) : (
                  <QRCodeSVG
                    value={reservationUpiUri}
                    size={140}
                    level="M"
                    includeMargin
                  />
                )}
              </div>

              <div className="reservation-upi-info">
                <strong>
                  Scan &amp; Pay ₹{selectedAdvanceAmount} to{" "}
                  {settings.upiPayeeName || settings.restaurantName}
                </strong>
                <p>UPI ID: {settings.upiId}</p>
                {reservationUpiUri && (
                  <a href={reservationUpiUri} className="reservation-upi-app-link">
                    Open UPI App (₹{selectedAdvanceAmount})
                  </a>
                )}

                <div className="reservation-form-field">
                  <label htmlFor="reservation-utr">
                    UPI Transaction ID / UTR *
                  </label>
                  <input
                    id="reservation-utr"
                    className="reservation-input"
                    type="text"
                    value={upiTransactionId}
                    onChange={(event) => {
                      setUpiTransactionId(event.target.value);
                      clearFeedback();
                    }}
                    placeholder="Enter UPI reference / UTR after paying"
                    required
                  />
                </div>
              </div>
            </div>
          )}

          <div className="reservation-payment-details">
            <div>
              <span>Reservation fee</span>
              <strong>₹{reservationAmount}</strong>
            </div>

            <div>
              <span>Paying now</span>
              <strong>₹{selectedAdvanceAmount}</strong>
            </div>

            <div>
              <span>Claimable on food bill</span>
              <strong>
                {selectedAdvanceAmount > 0
                  ? `₹${selectedAdvanceAmount} deducted when ordering`
                  : "Pay at cafe to claim"}
              </strong>
            </div>

            <p>
              Paid reservation advance can be claimed directly against your dine-in food bill at checkout.
            </p>
          </div>

          {!upiAdvanceAvailable && reservationAmount > 0 && (
            <p className="reservation-payment-disclaimer">
              Online UPI payment is currently disabled by the restaurant. Your reservation will be recorded and ₹{reservationAmount} can be settled at the cafe counter.
            </p>
          )}
        </section>

        {/* =================================================
            RESERVATION SUMMARY
        ================================================= */}

        <section className="reservation-card reservation-summary-card">
          <div className="reservation-summary-heading">
            <div>
              <span className="reservation-summary-kicker">
                ALMOST THERE
              </span>

              <h2>Your reservation summary</h2>
            </div>

            <span className="reservation-summary-icon">✓</span>
          </div>

          <div className="reservation-summary-grid">
            <div className="reservation-summary-item">
              <span>DATE</span>
              <strong>{date || "Not selected"}</strong>
            </div>

            <div className="reservation-summary-item">
              <span>MEAL</span>
              <strong>{meals[effectiveMealPeriod].label}</strong>
            </div>

            <div className="reservation-summary-item">
              <span>TIME</span>
              <strong>
                {effectiveStartTime && endTime
                  ? `${formatTime(effectiveStartTime)} – ${formatTime(endTime)}`
                  : "Not selected"}
              </strong>
            </div>

            <div className="reservation-summary-item">
              <span>GUESTS</span>
              <strong>
                {partySize} {partySize === 1 ? "person" : "people"}
              </strong>
            </div>

            <div className="reservation-summary-item">
              <span>TABLE</span>
              <strong>
                {selectedTable
                  ? `Table ${selectedTable.number}`
                  : "Not selected"}
              </strong>
            </div>

            <div className="reservation-summary-item">
              <span>PAYMENT</span>
              <strong>{paymentSummary}</strong>
            </div>

            <div className="reservation-summary-item reservation-summary-wide">
              <span>BOOKING NAME</span>
              <strong>
                {customerName.trim() || "Not entered"}
              </strong>
            </div>
          </div>
        </section>

        {/* =================================================
            SUBMIT
        ================================================= */}

        <div className="reservation-submit-area">
          <button
            type="button"
            className="reservation-submit-button"
            onClick={handleSubmit}
            disabled={!canSubmit}
          >
            {isSubmitting
              ? "Creating reservation..."
              : selectedAdvanceAmount > 0
                ? `Confirm & Pay ₹${selectedAdvanceAmount} Advance`
                : "Confirm reservation"}

            {!isSubmitting && <span>→</span>}
          </button>

          <p>
            Your reservation is subject to the final availability check.
          </p>
        </div>
      </div>
    </main>
  );
}
