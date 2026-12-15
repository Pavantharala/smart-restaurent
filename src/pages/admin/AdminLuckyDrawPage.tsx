
import { useState, type FormEvent } from "react";

import { useLuckyDraw } from "../../context/LuckyDrawContext";
import { useSettings } from "../../context/SettingsContext";
import { useMenu } from "../../context/MenuContext";
import { useLuckyDrawWinnerVisibility } from "../../utils/luckyDrawVisibility";

import type {
  LuckyDrawConfig,
  LuckyDrawPrize,
  LuckyDrawPrizeType,
} from "../../types/LuckyDraw";
import type { OrderType } from "../../types/Order";
import type { CafeSettings } from "../../types/Settings";

import "./AdminLuckyDrawPage.css";

const ALL_ORDER_TYPE_OPTIONS: Array<{ value: OrderType; label: string }> = [
  { value: "dine-in", label: "Dine-In (incl. Reservations)" },
  { value: "takeaway", label: "Takeaway" },
  { value: "waiting-lounge", label: "Waiting Lounge" },
  { value: "room-service", label: "Room Service (Partner Lodge)" },
];

// Numeric fields remain strings while editing.
// This prevents an empty field from immediately turning into zero.
type NumericConfigKey =
  | "ticketsPerEntry"
  | "winnerCount"
  | "minimumSubtotal"
  | "maximumSubtotal"
  | "minimumItemPrice"
  | "maximumItemPrice";

type ConfigDraft = Omit<LuckyDrawConfig, NumericConfigKey | "eligibleOrderTypes"> &
  Record<NumericConfigKey, string> & {
    eligibleOrderTypes: OrderType[];
  };

type PrizeDraft = Omit<
  LuckyDrawPrize,
  "id" | "value" | "quantity"
> & {
  value: string;
  quantity: string;
};

const EMPTY_PRIZE: PrizeDraft = {
  prizeType: "custom",
  name: "",
  description: "",
  value: "",
  quantity: "1",
  imageUrl: "",
  active: true,
  menuItemId: "",
};

// Convert saved numeric values into editable strings.
function toConfigDraft(config: LuckyDrawConfig): ConfigDraft {
  const configuredTypes =
    Array.isArray(config.eligibleOrderTypes) && config.eligibleOrderTypes.length > 0
      ? config.eligibleOrderTypes
      : ALL_ORDER_TYPE_OPTIONS.map((opt) => opt.value);
  return {
    ...config,
    ticketsPerEntry: String(config.ticketsPerEntry),
    winnerCount: String(config.winnerCount ?? 1),
    minimumSubtotal: String(config.minimumSubtotal),
    maximumSubtotal: String(config.maximumSubtotal),
    minimumItemPrice: String(config.minimumItemPrice),
    maximumItemPrice: String(config.maximumItemPrice),
    eligibleOrderTypes: configuredTypes,
  };
}

// Convert a saved prize into an editable form.
function toPrizeDraft(prize: LuckyDrawPrize): PrizeDraft {
  return {
    prizeType: prize.prizeType,
    name: prize.name,
    description: prize.description,
    value: prize.value > 0 ? String(prize.value) : "",
    quantity: String(prize.quantity),
    imageUrl: prize.imageUrl,
    active: prize.active,
    menuItemId: prize.menuItemId || "",
  };
}

function formatRupees(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}

export default function AdminLuckyDrawPage() {
  const {
    entries,
    previousRoundEntries,
    config,
    prizes,
    winner,
    announceWinner,
    clearWinner,
    updateConfig,
    addPrize,
    updatePrize,
    deletePrize,
  } = useLuckyDraw();

  const { settings, updateSettings } = useSettings();
  const { menuItems } = useMenu();
  const {
    isVisible: isWinnerVisibleToCustomer,
    expiresAtMs: winnerExpiresAtMs,
    isPeriodCompleted: isWinnerPeriodCompleted,
  } = useLuckyDrawWinnerVisibility(winner, settings);

  // Store only fields changed by the admin.
  // Unedited fields use the latest saved configuration.
  const [draftOverrides, setDraftOverrides] =
    useState<Partial<ConfigDraft>>({});

  // Build the current form values from saved settings and local edits.
  const draftConfig: ConfigDraft = {
    ...toConfigDraft(config),
    ...draftOverrides,
  };

  const [prizeForm, setPrizeForm] =
    useState<PrizeDraft>(EMPTY_PRIZE);

  const [editingPrizeId, setEditingPrizeId] =
    useState<string | null>(null);

  const [notice, setNotice] = useState("");
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [isDrawingWinner, setIsDrawingWinner] =
  useState(false);
  const [selectedWinnerOrderIds, setSelectedWinnerOrderIds] = useState<string[]>([]);
  const [winnerDrawCountOverride, setWinnerDrawCountOverride] = useState<string>("");

  const activeWinnerDrawCount = (() => {
    const parsed = Number(
      winnerDrawCountOverride.trim() || String(config.winnerCount ?? 1),
    );
    return Number.isSafeInteger(parsed) && parsed >= 1
      ? Math.min(50, parsed)
      : 1;
  })();

  const currentWinningOrderIds = winner
    ? winner.orderIds && winner.orderIds.length > 0
      ? winner.orderIds
      : [winner.orderId]
    : [];

  const [announcementOverrides, setAnnouncementOverrides] = useState<{
    bannerEnabled?: boolean;
    visibleValue?: string;
    visibleUnit?: CafeSettings["luckyDrawWinnerVisibleUnit"];
    title?: string;
    message?: string;
  }>({});
  const [isSavingAnnouncementSettings, setIsSavingAnnouncementSettings] =
    useState(false);

  const announcementDraft = {
    bannerEnabled:
      announcementOverrides.bannerEnabled ??
      settings.luckyDrawWinnerBannerEnabled,
    visibleValue:
      announcementOverrides.visibleValue ??
      String(settings.luckyDrawWinnerVisibleValue),
    visibleUnit:
      announcementOverrides.visibleUnit ??
      settings.luckyDrawWinnerVisibleUnit,
    title:
      announcementOverrides.title ?? settings.luckyDrawAnnouncementTitle,
    message:
      announcementOverrides.message ??
      settings.luckyDrawAnnouncementMessage,
  };

  // Display a success or error message.
  function showNotice(message: string, isError = false) {
    setNotice(message);
    setNoticeIsError(isError);
  }

  // Announce (random or selected) Lucky Draw winner(s).
  async function handleAnnounceWinner(explicitOrderIds?: string[]) {
    if (entries.length === 0) {
      showNotice("There are no eligible entries to announce.", true);
      return;
    }

    const totalTickets = entries.reduce(
      (total, entry) => total + entry.tickets,
      0,
    );

    const targetOrderIds = (explicitOrderIds ?? selectedWinnerOrderIds)
      .map((id) => id.trim())
      .filter(Boolean);

    const drawCount =
      targetOrderIds.length > 0 ? targetOrderIds.length : activeWinnerDrawCount;

    if (targetOrderIds.length === 0 && entries.length < drawCount) {
      showNotice(
        `You requested ${drawCount} winners, but only ${entries.length} eligible order(s) have entered.`,
        true,
      );
      return;
    }

    const promptMessage =
      targetOrderIds.length > 0
        ? winner
          ? `Replace current winner(s) (${currentWinningOrderIds.join(", ")}) and announce ${targetOrderIds.join(", ")} as the Official Lucky Draw Winner${targetOrderIds.length > 1 ? "s" : ""}?`
          : `Announce ${targetOrderIds.join(", ")} as the Official Lucky Draw Winner${targetOrderIds.length > 1 ? "s" : ""}?`
        : winner
          ? `Draw and announce ${drawCount} new unique random winner${drawCount > 1 ? "s" : ""} from ${entries.length} eligible orders and ${totalTickets} tickets?`
          : `Draw and announce ${drawCount} Official Lucky Draw Winner${drawCount > 1 ? "s" : ""} from ${entries.length} eligible orders and ${totalTickets} tickets?`;

    if (!window.confirm(promptMessage)) {
      return;
    }

    setIsDrawingWinner(true);

    try {
      const result = await announceWinner(
        targetOrderIds.length > 0 ? targetOrderIds : undefined,
        drawCount,
      );
      if (result.success && !explicitOrderIds) {
        setSelectedWinnerOrderIds([]);
      }
      showNotice(result.message, !result.success);
    } catch (error) {
      showNotice(
        error instanceof Error
          ? error.message
          : "The winner(s) could not be announced.",
        true,
      );
    } finally {
      setIsDrawingWinner(false);
    }
  }

  async function handleClearWinner() {
    if (!winner) return;
    if (
      !window.confirm(
        `Remove the winner banner for ${winner.orderId} from customer pages?`,
      )
    ) {
      return;
    }
    setIsDrawingWinner(true);
    try {
      const result = await clearWinner();
      showNotice(result.message, !result.success);
    } finally {
      setIsDrawingWinner(false);
    }
  }

  async function handleSaveAnnouncementSettings(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const parsedValue = Number(announcementDraft.visibleValue.trim());
    if (
      announcementDraft.visibleValue.trim() === "" ||
      !Number.isInteger(parsedValue) ||
      parsedValue < 0 ||
      parsedValue > 3650
    ) {
      showNotice(
        "Visible period must be a whole number between 0 and 3650 (0 = stay visible until manually hidden).",
        true,
      );
      return;
    }

    const cleanTitle = announcementDraft.title.trim();
    if (!cleanTitle) {
      showNotice("Announcement heading cannot be empty.", true);
      return;
    }

    setIsSavingAnnouncementSettings(true);
    try {
      const ok = await updateSettings({
        luckyDrawWinnerBannerEnabled: announcementDraft.bannerEnabled,
        luckyDrawWinnerVisibleValue: parsedValue,
        luckyDrawWinnerVisibleUnit: announcementDraft.visibleUnit,
        luckyDrawAnnouncementTitle: cleanTitle,
        luckyDrawAnnouncementMessage: announcementDraft.message.trim(),
      });
      if (ok) {
        setAnnouncementOverrides({});
        showNotice("Customer winner announcement settings saved.");
      } else {
        showNotice(
          "Could not save announcement settings. Please try again.",
          true,
        );
      }
    } finally {
      setIsSavingAnnouncementSettings(false);
    }
  }

  // Update only the campaign field being edited.
  function changeConfig<K extends keyof ConfigDraft>(
    key: K,
    value: ConfigDraft[K],
  ) {
    setDraftOverrides((current) => ({
      ...current,
      [key]: value,
    }));
  }

  // Validate and save campaign settings.
  async function handleSaveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const numberKeys: NumericConfigKey[] = [
      "ticketsPerEntry",
      "winnerCount",
      "minimumSubtotal",
      "maximumSubtotal",
      "minimumItemPrice",
      "maximumItemPrice",
    ];

    // Reject empty or invalid numeric fields.
    if (
      numberKeys.some(
        (key) =>
          draftConfig[key].trim() === "" ||
          !Number.isFinite(Number(draftConfig[key])),
      )
    ) {
      showNotice(
        "Please enter a valid number in every campaign field.",
        true,
      );
      return;
    }

    if (draftConfig.eligibleOrderTypes.length === 0) {
      showNotice(
        "Select at least one eligible order type for the Lucky Draw.",
        true,
      );
      return;
    }

    const nextConfig: LuckyDrawConfig = {
      ticketsPerEntry: Number(draftConfig.ticketsPerEntry),
      winnerCount: Number(draftConfig.winnerCount),
      minimumSubtotal: Number(draftConfig.minimumSubtotal),
      maximumSubtotal: Number(draftConfig.maximumSubtotal),
      minimumItemPrice: Number(draftConfig.minimumItemPrice),
      maximumItemPrice: Number(draftConfig.maximumItemPrice),
      startDate: draftConfig.startDate,
      endDate: draftConfig.endDate,
      eligibleOrderTypes: draftConfig.eligibleOrderTypes,
    };

    if (
  !Number.isSafeInteger(nextConfig.ticketsPerEntry) ||
  nextConfig.ticketsPerEntry < 1
) {
  showNotice(
    "Tickets per order must be a positive whole number.",
    true,
  );
  return;
}

    if (
      !Number.isSafeInteger(nextConfig.winnerCount) ||
      (nextConfig.winnerCount ?? 0) < 1 ||
      (nextConfig.winnerCount ?? 0) > 50
    ) {
      showNotice(
        "Number of prize winners must be a whole number between 1 and 50.",
        true,
      );
      return;
    }

    if (
      [
        nextConfig.minimumSubtotal,
        nextConfig.maximumSubtotal,
        nextConfig.minimumItemPrice,
        nextConfig.maximumItemPrice,
      ].some((number) => number < 0)
    ) {
      showNotice("Price values cannot be negative.", true);
      return;
    }

    if (
      nextConfig.maximumSubtotal < nextConfig.minimumSubtotal ||
      nextConfig.maximumItemPrice < nextConfig.minimumItemPrice
    ) {
      showNotice(
        "Each maximum value must be at least its minimum value.",
        true,
      );
      return;
    }

    if (
      nextConfig.startDate &&
      nextConfig.endDate &&
      nextConfig.endDate < nextConfig.startDate
    ) {
      showNotice(
        "The campaign end date cannot be before its start date.",
        true,
      );
      return;
    }

    const saved = await updateConfig(nextConfig);

    if (saved) {
      // Clear local edits after successfully saving.
      setDraftOverrides({});
      showNotice("Lucky Draw campaign settings saved.");
    } else {
      showNotice(
        "Could not save the campaign settings. Please try again.",
        true,
      );
    }
  }

  // Update a prize form field.
  function changePrizeField<K extends keyof PrizeDraft>(
    key: K,
    value: PrizeDraft[K],
  ) {
    setPrizeForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  // Reset prize form and editing mode.
  function resetPrizeForm() {
    setPrizeForm(EMPTY_PRIZE);
    setEditingPrizeId(null);
  }

  // Handle prize type selection.
  function handlePrizeTypeChange(type: LuckyDrawPrizeType) {
    setPrizeForm((current) => ({
      ...current,
      prizeType: type,
      name: type === "custom" ? "" : current.name,
      menuItemId: "",
      value: "",
      imageUrl: "",
    }));
  }

  // Fill prize details from an existing menu product.
  function handleMenuProductChange(menuItemId: string) {
    const selectedItem = menuItems.find(
      (item) => String(item.id) === menuItemId,
    );

    setPrizeForm((current) => ({
      ...current,
      menuItemId,
      name: selectedItem ? selectedItem.name : "",
      value: selectedItem ? String(selectedItem.price) : "",
    }));
  }

  // Validate and save a prize.
  function handlePrizeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const quantity = Number(prizeForm.quantity);

    const value =
      prizeForm.value.trim() === ""
        ? 0
        : Number(prizeForm.value);

    if (!prizeForm.name.trim()) {
      showNotice(
        "Please enter a prize name or select a menu product.",
        true,
      );
      return;
    }

    if (
      prizeForm.quantity.trim() === "" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      showNotice(
        "Prize quantity must be a whole number of at least 1.",
        true,
      );
      return;
    }

    if (!Number.isFinite(value) || value < 0) {
      showNotice(
        "Prize value must be zero or a positive number.",
        true,
      );
      return;
    }

    if (
      prizeForm.prizeType === "menu-product" &&
      !prizeForm.menuItemId
    ) {
      showNotice("Please select a menu product.", true);
      return;
    }

    const prizeData = {
      ...prizeForm,
      name: prizeForm.name.trim(),
      value,
      quantity,
      menuItemId:
        prizeForm.prizeType === "menu-product"
          ? prizeForm.menuItemId
          : undefined,
    };

    const saved = editingPrizeId
      ? updatePrize({
          ...prizeData,
          id: editingPrizeId,
        })
      : addPrize(prizeData);

    if (!saved) {
      showNotice(
        "Could not save the prize. Please try again.",
        true,
      );
      return;
    }

    showNotice(
      editingPrizeId
        ? "Prize updated successfully."
        : "Prize added successfully.",
    );

    resetPrizeForm();
  }

  // Load a prize into the editing form.
  function startEditingPrize(prize: LuckyDrawPrize) {
    setEditingPrizeId(prize.id);
    setPrizeForm(toPrizeDraft(prize));
    showNotice("Editing prize.");

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // Delete a prize after confirmation.
  function handleDeletePrize(prize: LuckyDrawPrize) {
    if (!window.confirm(`Delete the prize "${prize.name}"?`)) {
      return;
    }

    const deleted = deletePrize(prize.id);

    showNotice(
      deleted
        ? "Prize deleted."
        : "Could not delete the prize.",
      !deleted,
    );

    if (editingPrizeId === prize.id) {
      resetPrizeForm();
    }
  }

  // Calculate entry statistics.
  const totalTickets = entries.reduce(
    (total, entry) => total + entry.tickets,
    0,
  );

  const activePrizes = prizes.filter(
    (prize) => prize.active,
  );

  return (
    <div className="admin-lucky-draw">
      <header className="lucky-admin-header">
        <div>
          <p className="lucky-admin-eyebrow">
            CAMPAIGN MANAGEMENT
          </p>

          <h1>Lucky Draw</h1>

          <p>
            Configure eligibility, tickets, prizes, and review entries.
          </p>
        </div>

        <span
          className={`lucky-admin-status ${
            settings.luckyDrawEnabled
              ? "is-enabled"
              : "is-disabled"
          }`}
        >
          {settings.luckyDrawEnabled
            ? "Enabled"
            : "Disabled"}
        </span>
      </header>

      {notice && (
        <div
          className={
            noticeIsError
              ? "lucky-admin-warning"
              : "lucky-admin-notice"
          }
          role="status"
        >
          {notice}
        </div>
      )}

     {!settings.luckyDrawEnabled && (
  <div className="lucky-admin-warning">
    Lucky Draw is disabled. Open{" "}
    <strong>Admin → Settings</strong> to
    enable it for customers.
  </div>
)}

      <section className="lucky-admin-card lucky-admin-winner-panel">
        <div className="lucky-section-heading">
          <div>
            <h2>Official Winner Announcement</h2>
            <p>
              All winner and entry records remain visible here in Admin even after
              the customer-facing banner period ends.
            </p>
          </div>
          {winner && (
            <span
              className={`lucky-admin-status ${
                isWinnerVisibleToCustomer ? "is-enabled" : "is-disabled"
              }`}
            >
              {isWinnerVisibleToCustomer
                ? "Visible to Customers"
                : isWinnerPeriodCompleted
                  ? "Period Completed (Customer Banner Hidden)"
                  : "Hidden on Customer Pages"}
            </span>
          )}
        </div>

        {winner ? (
          <div className="lucky-winner-record">
            <p className="lucky-winner-label">
              Winning Order{" "}
              {currentWinningOrderIds.length > 1
                ? `IDs (${currentWinningOrderIds.length} Winners)`
                : "ID"}
              :
            </p>
            <div className="lucky-winner-chips">
              {currentWinningOrderIds.map((id, idx) => (
                <span key={id} className="lucky-winner-chip">
                  <span>#{idx + 1}</span>
                  <strong>{id}</strong>
                </span>
              ))}
            </div>
            <p className="lucky-winner-meta">
              Announced:{" "}
              {winner.drawnAt
                ? new Date(winner.drawnAt).toLocaleString("en-IN")
                : "Date unavailable"}
            </p>
            {winnerExpiresAtMs !== null && (
              <p className="lucky-winner-meta">
                Customer Banner Window{" "}
                {isWinnerPeriodCompleted ? "Ended:" : "Visible Until:"}{" "}
                <strong>
                  {new Date(winnerExpiresAtMs).toLocaleString("en-IN")}
                </strong>
              </p>
            )}
          </div>
        ) : (
          <p className="lucky-admin-empty" style={{ padding: "8px 0" }}>
            No winner has been announced yet.
          </p>
        )}

        <div className="lucky-winner-announce-controls">
          <div className="lucky-winner-controls-grid">
            <label className="lucky-winner-picker">
              Number of prize winners (for random draw)
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                value={winnerDrawCountOverride || String(config.winnerCount ?? 1)}
                onChange={(event) => setWinnerDrawCountOverride(event.target.value)}
              />
              <small style={{ color: "#64748b", fontWeight: 400 }}>
                Events can draw 1 or more unique winners without duplicates.
              </small>
            </label>

            <label className="lucky-winner-picker">
              Optional: manually add specific winner(s)
              <select
                value=""
                onChange={(event) => {
                  const chosen = event.target.value;
                  if (!chosen) return;
                  setSelectedWinnerOrderIds((prev) =>
                    prev.includes(chosen) ? prev : [...prev, chosen],
                  );
                }}
              >
                <option value="">
                  {selectedWinnerOrderIds.length > 0
                    ? `+ Add another order (${selectedWinnerOrderIds.length} selected)`
                    : "Draw randomly by ticket weight (default)"}
                </option>
                {entries
                  .filter((e) => !selectedWinnerOrderIds.includes(e.orderId))
                  .map((entry) => (
                    <option key={entry.id} value={entry.orderId}>
                      {entry.orderId} ({entry.orderType} · {entry.tickets}{" "}
                      {entry.tickets === 1 ? "ticket" : "tickets"})
                    </option>
                  ))}
              </select>
            </label>
          </div>

          {selectedWinnerOrderIds.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "8px",
                marginTop: "6px",
              }}
            >
              <small style={{ fontWeight: 700, color: "#475569" }}>
                Manual Winners ({selectedWinnerOrderIds.length}):
              </small>
              {selectedWinnerOrderIds.map((id, idx) => (
                <button
                  key={id}
                  type="button"
                  onClick={() =>
                    setSelectedWinnerOrderIds((prev) =>
                      prev.filter((item) => item !== id),
                    )
                  }
                  style={{
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    borderRadius: "999px",
                    padding: "4px 10px",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                  title="Click to remove"
                >
                  #{idx + 1} {id} ×
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedWinnerOrderIds([])}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#dc2626",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Clear Manual Picks
              </button>
            </div>
          )}

          <div className="lucky-winner-action-row">
            <button
              className="lucky-admin-primary-button"
              type="button"
              onClick={() => void handleAnnounceWinner()}
              disabled={isDrawingWinner || entries.length === 0}
            >
              {isDrawingWinner
                ? "Announcing..."
                : selectedWinnerOrderIds.length > 0
                  ? `Announce ${selectedWinnerOrderIds.length} Selected Winner${
                      selectedWinnerOrderIds.length > 1 ? "s" : ""
                    }`
                  : activeWinnerDrawCount > 1
                    ? `Draw & Announce ${activeWinnerDrawCount} Winners`
                    : winner
                      ? "Draw & Announce New Winner"
                      : "Announce Winner"}
            </button>

            {winner && (
              <>
                <button
                  className="lucky-admin-secondary-button"
                  type="button"
                  onClick={() =>
                    void handleAnnounceWinner(currentWinningOrderIds)
                  }
                  disabled={isDrawingWinner}
                >
                  Re-announce Current Winner{currentWinningOrderIds.length > 1 ? "s" : ""}
                </button>

                <button
                  className="lucky-admin-danger-button"
                  type="button"
                  onClick={() => void handleClearWinner()}
                  disabled={isDrawingWinner}
                >
                  Clear Winner Banner
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ANNOUNCEMENT VIEW SETTINGS */}

      <section className="lucky-admin-card">
        <div className="lucky-section-heading">
          <div>
            <h2>Customer Winner Announcement View &amp; Visible Period</h2>
            <p>
              Customize the winner banner shown on Home &amp; Lucky Draw pages and
              how long it stays visible to customers.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveAnnouncementSettings}>
          <div className="lucky-admin-form-grid">
            <label className="lucky-admin-checkbox lucky-admin-full-width">
              <input
                type="checkbox"
                checked={announcementDraft.bannerEnabled}
                onChange={(event) =>
                  setAnnouncementOverrides((prev) => ({
                    ...prev,
                    bannerEnabled: event.target.checked,
                  }))
                }
              />
              <span>Show winner announcement banner on customer pages</span>
            </label>

            <label>
              Visible period duration
              <input
                type="number"
                min="0"
                max="3650"
                step="1"
                required
                value={announcementDraft.visibleValue}
                onChange={(event) =>
                  setAnnouncementOverrides((prev) => ({
                    ...prev,
                    visibleValue: event.target.value,
                  }))
                }
              />
              <small>
                After this period completes, the banner hides on customer pages
                while records remain here. Set 0 to keep visible until hidden
                manually.
              </small>
            </label>

            <label>
              Duration unit
              <select
                value={announcementDraft.visibleUnit}
                onChange={(event) =>
                  setAnnouncementOverrides((prev) => ({
                    ...prev,
                    visibleUnit: event.target.value as CafeSettings["luckyDrawWinnerVisibleUnit"],
                  }))
                }
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
            </label>

            <label>
              Banner heading
              <input
                type="text"
                maxLength={120}
                required
                value={announcementDraft.title}
                onChange={(event) =>
                  setAnnouncementOverrides((prev) => ({
                    ...prev,
                    title: event.target.value,
                  }))
                }
              />
            </label>

            <label>
              Custom celebration message (optional)
              <input
                type="text"
                maxLength={300}
                placeholder="e.g. Visit the counter with your Order ID to claim your prize!"
                value={announcementDraft.message}
                onChange={(event) =>
                  setAnnouncementOverrides((prev) => ({
                    ...prev,
                    message: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <button
            className="lucky-admin-primary-button"
            type="submit"
            disabled={isSavingAnnouncementSettings}
          >
            {isSavingAnnouncementSettings
              ? "Saving..."
              : "Save Announcement Settings"}
          </button>
        </form>
      </section>

      {/* CAMPAIGN SETTINGS */}

      <section className="lucky-admin-card">
        <div className="lucky-section-heading">
          <div>
            <h2>Campaign &amp; eligibility</h2>
            <p>
              Set the ticket count and qualifying price ranges.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveConfig}>
          <div className="lucky-admin-form-grid">
            <label>
              Tickets per eligible order
              <input
                type="number"
                min="1"
                step="1"
                required
                value={draftConfig.ticketsPerEntry}
                onChange={(event) =>
                  changeConfig(
                    "ticketsPerEntry",
                    event.target.value,
                  )
                }
              />
              <small>
                Each order can still enter only once.
              </small>
            </label>

            <label>
              Default prize winners per draw
              <input
                type="number"
                min="1"
                max="50"
                step="1"
                required
                value={draftConfig.winnerCount}
                onChange={(event) =>
                  changeConfig("winnerCount", event.target.value)
                }
              />
              <small>
                Set above 1 for special events announcing multiple winners.
              </small>
            </label>

            <label>
              Minimum order subtotal (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draftConfig.minimumSubtotal}
                onChange={(event) =>
                  changeConfig(
                    "minimumSubtotal",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              Maximum order subtotal (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draftConfig.maximumSubtotal}
                onChange={(event) =>
                  changeConfig(
                    "maximumSubtotal",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              Minimum individual item price (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draftConfig.minimumItemPrice}
                onChange={(event) =>
                  changeConfig(
                    "minimumItemPrice",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              Maximum individual item price (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draftConfig.maximumItemPrice}
                onChange={(event) =>
                  changeConfig(
                    "maximumItemPrice",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              Campaign start date
              <input
                type="date"
                value={draftConfig.startDate}
                onChange={(event) =>
                  changeConfig(
                    "startDate",
                    event.target.value,
                  )
                }
              />
              <small>
                Leave blank for no start-date restriction.
              </small>
            </label>

            <label>
              Campaign end date
              <input
                type="date"
                min={draftConfig.startDate || undefined}
                value={draftConfig.endDate}
                onChange={(event) =>
                  changeConfig(
                    "endDate",
                    event.target.value,
                  )
                }
              />
              <small>
                Leave blank for no end-date restriction.
              </small>
            </label>
            <div className="lucky-admin-full-width" style={{ display: "grid", gap: "8px" }}>
              <span style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                Eligible order types (select / deselect for Lucky Draw)
              </span>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "12px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                }}
              >
                {ALL_ORDER_TYPE_OPTIONS.map((opt) => {
                  const checked = draftConfig.eligibleOrderTypes.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "7px",
                        fontWeight: 600,
                        fontSize: "0.85rem",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const current = draftConfig.eligibleOrderTypes;
                          const next = e.target.checked
                            ? Array.from(new Set([...current, opt.value]))
                            : current.filter((t) => t !== opt.value);
                          changeConfig("eligibleOrderTypes", next);
                        }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  );
                })}
              </div>
              <small style={{ color: "#64748b" }}>
                Only checked order types can enter the Lucky Draw. Save Campaign Settings after changing.
              </small>
            </div>
          </div>

          <div className="lucky-admin-rule-note">
            Active eligible order types:{" "}
            <strong>
              {ALL_ORDER_TYPE_OPTIONS.filter((o) =>
                draftConfig.eligibleOrderTypes.includes(o.value),
              )
                .map((o) => o.label)
                .join(", ") || "None selected"}
            </strong>
            . Only completed, paid orders qualify. Subtotal excludes tax. At least
            one item must match the individual item-price range.
          </div>

          <button
            className="lucky-admin-primary-button"
            type="submit"
          >
            Save Campaign Settings
          </button>
        </form>
      </section>

      {/* PRIZE FORM */}

      <section className="lucky-admin-card">
        <div className="lucky-section-heading">
          <div>
            <h2>
              {editingPrizeId ? "Edit Prize" : "Add a Prize"}
            </h2>
            <p>
              Add a menu product or create a custom reward.
            </p>
          </div>
        </div>

        <form onSubmit={handlePrizeSubmit}>
          <div className="lucky-admin-form-grid">
            <label>
              Prize type
              <select
                value={prizeForm.prizeType}
                onChange={(event) =>
                  handlePrizeTypeChange(
                    event.target.value as LuckyDrawPrizeType,
                  )
                }
              >
                <option value="menu-product">
                  Existing menu product
                </option>
                <option value="custom">
                  Custom reward
                </option>
              </select>
            </label>

            {prizeForm.prizeType === "menu-product" ? (
              <label>
                Select menu product
                <select
                  required
                  value={prizeForm.menuItemId}
                  onChange={(event) =>
                    handleMenuProductChange(event.target.value)
                  }
                >
                  <option value="">
                    Choose a product
                  </option>

                  {menuItems.map((item) => (
                    <option
                      key={item.id}
                      value={String(item.id)}
                    >
                      {item.name} —{" "}
                      {formatRupees(Number(item.price) || 0)}
                    </option>
                  ))}
                </select>

                {menuItems.length === 0 && (
                  <small>
                    No menu products found. Add menu items first.
                  </small>
                )}
              </label>
            ) : (
              <label>
                Custom reward name
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={prizeForm.name}
                  onChange={(event) =>
                    changePrizeField("name", event.target.value)
                  }
                  placeholder="Example: Free meal voucher"
                />
              </label>
            )}

            <label>
              Prize value (₹, optional)
              <input
                type="number"
                min="0"
                step="0.01"
                value={prizeForm.value}
                onChange={(event) =>
                  changePrizeField("value", event.target.value)
                }
                placeholder="Leave blank if not needed"
              />
              <small>
                Used for reference only. A prize can have no stated value.
              </small>
            </label>

            <label>
              Available prize quantity
              <input
                type="number"
                min="1"
                step="1"
                required
                value={prizeForm.quantity}
                onChange={(event) =>
                  changePrizeField("quantity", event.target.value)
                }
              />
            </label>

            <label>
              Prize image URL (optional)
              <input
                type="url"
                value={prizeForm.imageUrl}
                onChange={(event) =>
                  changePrizeField("imageUrl", event.target.value)
                }
                placeholder="https://example.com/prize.jpg"
              />
            </label>

            <label className="lucky-admin-full-width">
              Description
              <textarea
                rows={3}
                maxLength={500}
                value={prizeForm.description}
                onChange={(event) =>
                  changePrizeField(
                    "description",
                    event.target.value,
                  )
                }
                placeholder="Describe the prize and any conditions."
              />
            </label>

            <label className="lucky-admin-checkbox">
              <input
                type="checkbox"
                checked={prizeForm.active}
                onChange={(event) =>
                  changePrizeField(
                    "active",
                    event.target.checked,
                  )
                }
              />
              Show this prize as active
            </label>
          </div>

          <div className="lucky-admin-actions">
            <button
              className="lucky-admin-primary-button"
              type="submit"
            >
              {editingPrizeId
                ? "Save Prize Changes"
                : "Add Prize"}
            </button>

            {editingPrizeId && (
              <button
                className="lucky-admin-secondary-button"
                type="button"
                onClick={resetPrizeForm}
              >
                Cancel Editing
              </button>
            )}
          </div>
        </form>
      </section>

      {/* PRIZE INVENTORY */}

      <section className="lucky-admin-card">
        <div className="lucky-section-heading">
          <div>
            <h2>Prize inventory</h2>
            <p>
              {activePrizes.length} active prize type(s) out of{" "}
              {prizes.length}.
            </p>
          </div>
        </div>

        {prizes.length === 0 ? (
          <p className="lucky-admin-empty">
            No prizes added yet. Use the form above to add your first prize.
          </p>
        ) : (
          <div className="lucky-prize-list">
            {prizes.map((prize) => (
              <article
                className="lucky-prize-row"
                key={prize.id}
              >
                {prize.imageUrl ? (
                  <img
                    className="lucky-prize-image"
                    src={prize.imageUrl}
                    alt={prize.name}
                  />
                ) : (
                  <div
                    className="lucky-prize-image lucky-prize-placeholder"
                    aria-hidden="true"
                  >
                    🎁
                  </div>
                )}

                <div className="lucky-prize-details">
                  <h3>{prize.name}</h3>

                  <p>
                    {prize.description ||
                      "No description provided."}
                  </p>

                  <span>
                    {prize.value > 0
                      ? `Value: ${formatRupees(prize.value)}`
                      : "Value not specified"}
                    {" · "}Quantity: {prize.quantity}
                  </span>

                  <p>
                    {prize.prizeType === "menu-product"
                      ? "Menu product"
                      : "Custom reward"}
                  </p>
                </div>

                <span
                  className={`lucky-prize-state ${
                    prize.active
                      ? "is-enabled"
                      : "is-disabled"
                  }`}
                >
                  {prize.active ? "Active" : "Inactive"}
                </span>

                <div className="lucky-prize-actions">
                  <button
                    className="lucky-admin-secondary-button"
                    type="button"
                    onClick={() => startEditingPrize(prize)}
                  >
                    Edit
                  </button>

                  <button
                    className="lucky-admin-danger-button"
                    type="button"
                    onClick={() => handleDeletePrize(prize)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* ENTRY OVERVIEW */}

      <section className="lucky-admin-card">
        <div className="lucky-section-heading">
          <div>
            <h2>Current Round Entries</h2>
            <p>
              {config.roundStartedAt
                ? `Active pool for orders placed after the previous announcement (${new Date(config.roundStartedAt).toLocaleString("en-IN")}).`
                : "Live entries eligible for the upcoming winner draw."}
            </p>
          </div>
          {config.roundStartedAt && (
            <span className="lucky-admin-status is-enabled">
              Round Reset Active
            </span>
          )}
        </div>

        <div className="lucky-admin-stat-grid">
          <div className="lucky-admin-stat">
            <span>Current round entries</span>
            <strong>{entries.length}</strong>
          </div>

          <div className="lucky-admin-stat">
            <span>Current round tickets</span>
            <strong>{totalTickets}</strong>
          </div>

          <div className="lucky-admin-stat">
            <span>Active prize types</span>
            <strong>{activePrizes.length}</strong>
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="lucky-admin-empty">
            No new orders have enrolled since{" "}
            {config.roundStartedAt
              ? "the previous winner announcement."
              : "the draw began."}
          </p>
        ) : (
          <div className="lucky-admin-table-wrap">
            <table className="lucky-admin-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Order type</th>
                  <th>Subtotal</th>
                  <th>Tickets</th>
                  <th>Entered at</th>
                </tr>
              </thead>

              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <strong>{entry.orderId}</strong>
                    </td>
                    <td>{entry.orderType}</td>
                    <td>{formatRupees(entry.subtotal)}</td>
                    <td>{entry.tickets}</td>
                    <td>
                      {entry.enteredAt
                        ? new Date(entry.enteredAt).toLocaleString("en-IN")
                        : "Just now"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {previousRoundEntries.length > 0 && (
          <details className="lucky-previous-round-details">
            <summary>
              Previous Round Archived Entries ({previousRoundEntries.length}) — not
              eligible for the next winner draw
            </summary>
            <div className="lucky-admin-table-wrap" style={{ marginTop: "10px" }}>
              <table className="lucky-admin-table">
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Order type</th>
                    <th>Subtotal</th>
                    <th>Tickets</th>
                    <th>Entered at</th>
                  </tr>
                </thead>
                <tbody>
                  {previousRoundEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.orderId}</td>
                      <td>{entry.orderType}</td>
                      <td>{formatRupees(entry.subtotal)}</td>
                      <td>{entry.tickets}</td>
                      <td>
                        {entry.enteredAt
                          ? new Date(entry.enteredAt).toLocaleString("en-IN")
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        <p className="lucky-admin-rule-note">
          Entries are shared through Firebase. After Admin announces winner(s),
          only new completed, paid orders placed after that announcement can
          enroll in the next round.
        </p>
      </section>
    </div>
  );
}
