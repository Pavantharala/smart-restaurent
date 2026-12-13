import { useSyncExternalStore } from "react";

export interface RoomQrSession {
  roomId: string;
  roomServiceName: string;
  lodgeName?: string;
  roomNumber?: string;
  token?: string;
  disabledReason?: string;
  activatedAt: string;
}

const ROOM_QR_SESSION_KEY = "smart-cafe-room-qr-session";
const ROOM_QR_EVENT = "smart-cafe-room-qr-changed";

let cachedRaw: string | null = null;
let cachedParsed: RoomQrSession | null = null;

function splitLodgeAndRoom(roomServiceName: string): {
  lodgeName?: string;
  roomNumber?: string;
} {
  const parts = roomServiceName.split(" - ");
  if (parts.length < 2) return {};
  const lodge = parts[0].trim();
  const roomPart = parts.slice(1).join(" - ").replace(/^room\s+/i, "").trim();
  return {
    lodgeName: lodge || undefined,
    roomNumber: roomPart || undefined,
  };
}

export function getRoomQrSession(): RoomQrSession | null {
  try {
    const raw = sessionStorage.getItem(ROOM_QR_SESSION_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = null;
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<RoomQrSession>;
    if (!parsed || typeof parsed.roomId !== "string" || !parsed.roomServiceName) {
      cachedParsed = null;
      return null;
    }
    const derived = splitLodgeAndRoom(parsed.roomServiceName);
    cachedParsed = {
      roomId: parsed.roomId,
      roomServiceName: parsed.roomServiceName,
      lodgeName:
        typeof parsed.lodgeName === "string" && parsed.lodgeName.trim()
          ? parsed.lodgeName.trim()
          : derived.lodgeName,
      roomNumber:
        typeof parsed.roomNumber === "string" && parsed.roomNumber.trim()
          ? parsed.roomNumber.trim()
          : derived.roomNumber,
      token: typeof parsed.token === "string" ? parsed.token : undefined,
      disabledReason:
        typeof parsed.disabledReason === "string" && parsed.disabledReason.trim()
          ? parsed.disabledReason.trim()
          : undefined,
      activatedAt:
        typeof parsed.activatedAt === "string"
          ? parsed.activatedAt
          : new Date().toISOString(),
    };
    return cachedParsed;
  } catch {
    return null;
  }
}

export function activateRoomQrSession(session: {
  roomId: string;
  roomServiceName: string;
  lodgeName?: string;
  roomNumber?: string;
  token?: string;
  disabledReason?: string;
}): void {
  try {
    const roomServiceName = session.roomServiceName.trim();
    const derived = splitLodgeAndRoom(roomServiceName);
    const payload: RoomQrSession = {
      roomId: session.roomId.trim(),
      roomServiceName,
      lodgeName: session.lodgeName?.trim() || derived.lodgeName,
      roomNumber: session.roomNumber?.trim() || derived.roomNumber,
      token: session.token?.trim() || undefined,
      disabledReason: session.disabledReason?.trim() || undefined,
      activatedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(payload);
    sessionStorage.setItem(ROOM_QR_SESSION_KEY, serialized);
    cachedRaw = serialized;
    cachedParsed = payload;
    window.dispatchEvent(new CustomEvent(ROOM_QR_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function clearRoomQrSession(): void {
  try {
    sessionStorage.removeItem(ROOM_QR_SESSION_KEY);
    cachedRaw = null;
    cachedParsed = null;
    window.dispatchEvent(new CustomEvent(ROOM_QR_EVENT));
  } catch {
    // Ignore storage errors
  }
}

function subscribeRoomQrSession(callback: () => void): () => void {
  const onChange = () => callback();
  window.addEventListener(ROOM_QR_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(ROOM_QR_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useRoomQrSession(): RoomQrSession | null {
  return useSyncExternalStore(
    subscribeRoomQrSession,
    getRoomQrSession,
    () => null,
  );
}
