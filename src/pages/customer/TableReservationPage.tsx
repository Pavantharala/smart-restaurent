// =========================================================
// SMART CAFE - CUSTOMER TABLE RESERVATION
// Meal hours and slot intervals come from Admin Settings.
// Customer details are prefilled from CustomerContext.
// =========================================================

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useCustomer } from "../../context/CustomerContext";
import { useReservation } from "../../context/ReservationContext";
import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";

import type { ReservationPayment } from "../../types/Table";

import "./TableReservationPage.css";

type MealPeriod = "lunch" | "dinner";
type PaymentChoice = "pay-later" | "partial" | "full";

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

  return `${displayHour}:${String(minutes).padStart(2, "0")} ${period}`;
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

  // Only include reservations that finish by the meal's end time.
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
  const { settings } = useSettings();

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

  const [date, setDate] = useState(getTodayDate());
  const [mealPeriod, setMealPeriod] = useState<MealPeriod>("lunch");
  const [startTime, setStartTime] = useState("12:00");
  const [partySize, setPartySize] = useState(2);
  const [selectedTableId, setSelectedTableId] = useState("");

  // Prefill customer details from the saved local customer profile.
  // The customer can still edit these fields before booking.
  const [customerName, setCustomerName] = useState(profile?.name ?? "");
  const [customerPhone, setCustomerPhone] = useState(profile?.phone ?? "");

  const reservationAmount = Math.max(
    0,
    Number(settings.reservationAmount) || 0,
  );

  const partialPaymentAmount = Math.min(
    reservationAmount,
    Math.max(0, Number(settings.reservationPartialPaymentAmount) || 0),
  );

  const paymentRequired = settings.reservationPaymentRequired;

  const [paymentChoice, setPaymentChoice] =
    useState<PaymentChoice>(
      settings.reservationPaymentRequired &&
        Number(settings.reservationPartialPaymentAmount) <= 0
        ? "full"
        : settings.reservationPaymentRequired
          ? "partial"
          : "pay-later",
    );

  useEffect(() => {
    if (paymentRequired && paymentChoice === "pay-later") {
      if (partialPaymentAmount > 0) {
        setPaymentChoice("partial");
      } else if (reservationAmount > 0) {
        setPaymentChoice("full");
      }
    }

    if (
      paymentChoice === "partial" &&
      partialPaymentAmount <= 0 &&
      paymentRequired &&
      reservationAmount > 0
    ) {
      setPaymentChoice("full");
    }
  }, [
    paymentRequired,
    paymentChoice,
    partialPaymentAmount,
    reservationAmount,
  ]);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const currentStartTimes = mealStartTimes[mealPeriod];

  // If Admin changes meal hours while the page is open,
  // move the selected time to a valid slot.
  useEffect(() => {
    if (!currentStartTimes.includes(startTime)) {
      setStartTime(currentStartTimes[0] ?? "");
      setSelectedTableId("");
    }
  }, [currentStartTimes, startTime]);

  const endTime = useMemo(() => {
    if (!startTime) {
      return "";
    }

    return minutesToTime(timeToMinutes(startTime) + duration);
  }, [startTime, duration]);

  const availableTables = useMemo(() => {
    if (
      !startTime ||
      !endTime ||
      !currentStartTimes.includes(startTime) ||
      timeToMinutes(endTime) > 24 * 60
    ) {
      return [];
    }

    return getAvailableTablesForReservation(
      { date, startTime, endTime },
      partySize,
    );
  }, [
    date,
    startTime,
    endTime,
    currentStartTimes,
    partySize,
    getAvailableTablesForReservation,
  ]);

  const slotAvailability = useMemo(() => {
    return currentStartTimes.map((slotStart) => {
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
  }, [
    currentStartTimes,
    date,
    partySize,
    duration,
    getAvailableTablesForReservation,
  ]);

  useEffect(() => {
    if (!selectedTableId) {
      return;
    }

    const stillAvailable = availableTables.some(
      (table) => table.id === selectedTableId,
    );

    if (!stillAvailable) {
      setSelectedTableId("");
    }
  }, [availableTables, selectedTableId]);

  function clearFeedback() {
    setError("");
    setSuccessMessage("");
  }

  function selectMealPeriod(period: MealPeriod) {
    setMealPeriod(period);
    setStartTime(mealStartTimes[period][0] ?? "");
    setSelectedTableId("");
    clearFeedback();
  }

  function selectTimeSlot(time: string) {
    setStartTime(time);
    setSelectedTableId("");
    clearFeedback();
  }

  function getPaymentDetails(): ReservationPayment {
    if (paymentChoice === "pay-later") {
      return {
        amountDue: reservationAmount,
        amountPaid: 0,
        status: "not-paid",
        method: "no-payment",
      };
    }

    if (paymentChoice === "partial") {
      return {
        amountDue: reservationAmount,
        amountPaid: partialPaymentAmount,
        status:
          partialPaymentAmount >= reservationAmount
            ? "fully-paid"
            : "partially-paid",
        method: "upi",
        transactionId: `SIM-${Date.now()}`,
        paidAt: new Date().toISOString(),
      };
    }

    return {
      amountDue: reservationAmount,
      amountPaid: reservationAmount,
      status: "fully-paid",
      method: "upi",
      transactionId: `SIM-${Date.now()}`,
      paidAt: new Date().toISOString(),
    };
  }

  function getPaymentLabel(): string {
    if (paymentChoice === "pay-later") {
      return "Pay Later";
    }

    if (paymentChoice === "partial") {
      return `Pay ₹${partialPaymentAmount}`;
    }

    return `Pay ₹${reservationAmount}`;
  }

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

    if (!startTime || !currentStartTimes.includes(startTime)) {
      setError("Please select a valid time within the selected meal period.");
      return false;
    }

    const startMinutes = timeToMinutes(startTime);
    const endMinutes = startMinutes + duration;
    const mealEndMinutes = timeToMinutes(meals[mealPeriod].endTime);

    if (endMinutes > mealEndMinutes) {
      setError("The reservation must finish before the selected meal period ends.");
      return false;
    }

    if (partySize < 1 || partySize > 20) {
      setError("Party size must be between 1 and 20 people.");
      return false;
    }

    if (!selectedTableId) {
      setError("Please select an available table.");
      return false;
    }

    if (!customerName.trim()) {
      setError("Please enter your name.");
      return false;
    }

    if (paymentRequired && paymentChoice === "pay-later") {
      setError("Payment is required. Please choose partial or full payment.");
      return false;
    }

    if (paymentChoice === "partial" && partialPaymentAmount <= 0) {
      setError("Partial payment is unavailable. Please choose full payment.");
      return false;
    }

    if (paymentChoice === "full" && reservationAmount <= 0) {
      setError("The reservation payment amount must be greater than ₹0.");
      return false;
    }

    const tableStillAvailable = availableTables.some(
      (table) => table.id === selectedTableId,
    );

    if (!tableStillAvailable) {
      setError(
        "This table is no longer available. Please choose another table or time.",
      );
      return false;
    }

    return true;
  }

  function handleSubmit() {
    if (isSubmitting || !validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const reservation = createReservation({
        tableId: selectedTableId,

        // Save the profile ID so this reservation can be
        // associated with the same customer later.
        customerId: profile?.id,

        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        partySize,
        slot: {
          date,
          startTime,
          endTime,
        },
        status: "pending",
        payment: getPaymentDetails(),
      });

      if (!reservation) {
        setError(
          "This table is no longer available. Please choose another table or time.",
        );
        setIsSubmitting(false);
        return;
      }

      setSuccessMessage(
        `Reservation created successfully. ${getPaymentLabel()}.`,
      );

      window.setTimeout(() => {
        navigate(`/reservation-success/${reservation.id}`);
      }, 1500);
    } catch (reservationError) {
      console.error("Reservation creation failed:", reservationError);
      setError(
        "Something went wrong while creating the reservation. Please try again.",
      );
      setIsSubmitting(false);
    }
  }

  const selectedTable = tables.find(
    (table) => table.id === selectedTableId,
  );

  const paymentSummary =
    paymentChoice === "pay-later"
      ? "Pay Later"
      : paymentChoice === "partial"
        ? `₹${partialPaymentAmount} partial payment`
        : `₹${reservationAmount} full payment`;

  const canSubmit =
    !isSubmitting &&
    Boolean(startTime) &&
    settings.restaurantOpen &&
    settings.reservationsEnabled &&
    availableTables.length > 0 &&
    Boolean(selectedTableId);

  return (
    <main className="reservation-page">
      <div className="reservation-container">
        <header className="reservation-header">
          <div className="reservation-eyebrow">
            <span className="reservation-eyebrow-dot" />
            SMART CAFE RESERVATIONS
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
          <div className="reservation-alert reservation-alert-error" role="alert">
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Restaurant closed</strong>
              <p>Reservations are unavailable while the restaurant is closed.</p>
            </div>
          </div>
        )}

        {!settings.reservationsEnabled && (
          <div className="reservation-alert reservation-alert-error" role="alert">
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Reservations disabled</strong>
              <p>The administrator has temporarily disabled reservations.</p>
            </div>
          </div>
        )}

        {error && (
          <div className="reservation-alert reservation-alert-error" role="alert">
            <span className="reservation-alert-icon">!</span>
            <div>
              <strong>Something needs your attention</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {successMessage && (
          <div className="reservation-alert reservation-alert-success" role="status">
            <span className="reservation-alert-icon">✓</span>
            <div>
              <strong>Reservation created</strong>
              <p>{successMessage}</p>
            </div>
          </div>
        )}

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-green">01</span>
            <div>
              <h2>When would you like to visit?</h2>
              <p>Select a date, meal period and available time.</p>
            </div>
          </div>

          <div className="reservation-date-field">
            <label htmlFor="reservation-date">Reservation date</label>
            <input
              id="reservation-date"
              className="reservation-input"
              type="date"
              value={date}
              min={minimumDate}
              max={maximumDate}
              onChange={(event) => {
                setDate(event.target.value);
                setSelectedTableId("");
                clearFeedback();
              }}
            />
            <p className="reservation-privacy-note">
              You can book up to {bookingWindowDays} days ahead.
            </p>
          </div>

          <h3 className="reservation-subheading">Choose your meal</h3>

          <div className="reservation-meal-grid">
            {(["lunch", "dinner"] as MealPeriod[]).map((period) => {
              const isSelected = mealPeriod === period;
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
                      {formatTime(meal.startTime)} – {formatTime(meal.endTime)}
                    </span>
                  </span>

                  <span className="reservation-selection-mark">
                    {isSelected ? "✓" : ""}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="reservation-slot-heading">
            <h3 className="reservation-subheading">Available time slots</h3>
            <span className="reservation-duration-pill">
              {duration} minutes each · every {slotInterval} minutes
            </span>
          </div>

          {slotAvailability.length === 0 ? (
            <div className="reservation-empty-state">
              <h3>No valid time slots</h3>
              <p>
                Check the meal hours and reservation duration in Admin Settings.
              </p>
            </div>
          ) : (
            <div className="reservation-slot-grid">
              {slotAvailability.map((slot) => {
                const selected = startTime === slot.startTime;
                const slotAvailable = slot.availableCount > 0;

                return (
                  <button
                    key={slot.startTime}
                    type="button"
                    className={`reservation-slot-card ${selected ? "is-selected" : ""} ${!slotAvailable ? "is-unavailable" : ""}`}
                    disabled={!slotAvailable}
                    aria-pressed={selected}
                    onClick={() => selectTimeSlot(slot.startTime)}
                  >
                    <strong>{formatTime(slot.startTime)}</strong>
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
                {startTime && endTime
                  ? `${formatTime(startTime)} – ${formatTime(endTime)}`
                  : "No valid time selected"}
              </strong>
              <small>
                {meals[mealPeriod].label} · {duration}-minute reservation
              </small>
            </div>
            <span className="reservation-confirmed-pill">
              <span>✓</span> Selected
            </span>
          </div>
        </section>

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-blue">02</span>
            <div>
              <h2>How many guests?</h2>
              <p>Tell us how many people will be joining you.</p>
            </div>
          </div>

          <div className="reservation-guests-row">
            <div>
              <label htmlFor="party-size">Number of guests</label>
              <p className="reservation-field-help">Choose between 1 and 20 people.</p>
            </div>

            <div className="reservation-guest-control">
              <button
                type="button"
                aria-label="Decrease number of guests"
                disabled={partySize <= 1}
                onClick={() => {
                  setPartySize((current) => Math.max(1, current - 1));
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
                  const value = rawValue === "" ? 0 : Number(rawValue);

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
                  setPartySize((current) => Math.min(20, current + 1));
                  setSelectedTableId("");
                  clearFeedback();
                }}
              >
                +
              </button>
            </div>
          </div>
        </section>

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-purple">03</span>
            <div>
              <h2>Choose your table</h2>
              <p>Available tables update based on your time and party size.</p>
            </div>
          </div>

          {availableTables.length === 0 ? (
            <div className="reservation-empty-state">
              <span className="reservation-empty-icon">⌑</span>
              <h3>No tables available</h3>
              <p>Try a different time slot or adjust the number of guests.</p>
            </div>
          ) : (
            <div className="reservation-table-grid">
              {availableTables.map((table) => {
                const isSelected = selectedTableId === table.id;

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
                      <span className="reservation-table-icon">▦</span>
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

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-amber">04</span>
            <div>
              <h2>Your information</h2>
              <p>Who should we put this reservation under?</p>
            </div>
          </div>

          <div className="reservation-form-grid">
            <div className="reservation-form-field">
              <label htmlFor="customer-name">Full name *</label>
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

        <section className="reservation-card">
          <div className="reservation-section-heading">
            <span className="reservation-step step-pink">05</span>
            <div>
              <h2>Reservation payment</h2>
              <p>
                {paymentRequired
                  ? "Payment is required for this reservation."
                  : "Choose whether to pay now or later."}
              </p>
            </div>
          </div>

          <div className="reservation-payment-options">
            {!paymentRequired && (
              <label
                className={`reservation-payment-option ${paymentChoice === "pay-later" ? "is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="reservation-payment"
                  value="pay-later"
                  checked={paymentChoice === "pay-later"}
                  onChange={() => setPaymentChoice("pay-later")}
                />
                <span className="reservation-payment-radio" />
                <span className="reservation-payment-copy">
                  <strong>Pay later</strong>
                  <span>Reserve now and pay at the cafe.</span>
                </span>
                <span className="reservation-payment-amount">₹0 now</span>
              </label>
            )}

            {partialPaymentAmount > 0 && (
              <label
                className={`reservation-payment-option ${paymentChoice === "partial" ? "is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="reservation-payment"
                  value="partial"
                  checked={paymentChoice === "partial"}
                  onChange={() => setPaymentChoice("partial")}
                />
                <span className="reservation-payment-radio" />
                <span className="reservation-payment-copy">
                  <strong>Partial payment</strong>
                  <span>Pay a part of the reservation amount.</span>
                </span>
                <span className="reservation-payment-amount">
                  ₹{partialPaymentAmount}
                </span>
              </label>
            )}

            {reservationAmount > 0 && (
              <label
                className={`reservation-payment-option ${paymentChoice === "full" ? "is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="reservation-payment"
                  value="full"
                  checked={paymentChoice === "full"}
                  onChange={() => setPaymentChoice("full")}
                />
                <span className="reservation-payment-radio" />
                <span className="reservation-payment-copy">
                  <strong>Full payment</strong>
                  <span>Pay the entire reservation amount.</span>
                </span>
                <span className="reservation-payment-amount">
                  ₹{reservationAmount}
                </span>
              </label>
            )}
          </div>

          <div className="reservation-payment-details">
            <div>
              <span>Reservation amount</span>
              <strong>₹{reservationAmount}</strong>
            </div>
            <div>
              <span>Partial payment amount</span>
              <strong>₹{partialPaymentAmount}</strong>
            </div>
            <div>
              <span>Payment required</span>
              <strong>{paymentRequired ? "Yes" : "No"}</strong>
            </div>
            <p>Payment requirements and amounts come from Admin Settings.</p>
          </div>

          <p className="reservation-payment-disclaimer">
            Payment records created by this page use simulated UPI transaction
            details. They do not process a real payment. Connect a verified
            payment gateway before accepting real online payments.
          </p>
        </section>

        <section className="reservation-card reservation-summary-card">
          <div className="reservation-summary-heading">
            <div>
              <span className="reservation-summary-kicker">ALMOST THERE</span>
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
              <strong>{meals[mealPeriod].label}</strong>
            </div>
            <div className="reservation-summary-item">
              <span>TIME</span>
              <strong>
                {startTime && endTime
                  ? `${formatTime(startTime)} – ${formatTime(endTime)}`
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
                {selectedTable ? `Table ${selectedTable.number}` : "Not selected"}
              </strong>
            </div>
            <div className="reservation-summary-item">
              <span>PAYMENT</span>
              <strong>{paymentSummary}</strong>
            </div>
            <div className="reservation-summary-item reservation-summary-wide">
              <span>BOOKING NAME</span>
              <strong>{customerName.trim() || "Not entered"}</strong>
            </div>
          </div>
        </section>

        <div className="reservation-submit-area">
          <button
            type="button"
            className="reservation-submit-button"
            onClick={handleSubmit}
            disabled={!canSubmit}
          >
            {isSubmitting ? "Creating reservation..." : "Confirm reservation"}
            {!isSubmitting && <span>→</span>}
          </button>

          <p>Your reservation is subject to the final availability check.</p>
        </div>
      </div>
    </main>
  );
}