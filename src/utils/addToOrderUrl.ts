export interface ReplacementParams {
  addToOrderId?: string | null;
  reservationId?: string | null;
  replaceName?: string | null;
  replaceIndex?: number | null;
  replaceTarget?: "original" | "batch" | null;
  replaceBatchId?: string | null;
}

export function buildOrderMoreUrl(
  basePath: string,
  params: ReplacementParams,
): string {
  const orderId = params.addToOrderId?.trim();
  const reservationId = params.reservationId?.trim();
  if (!orderId && !reservationId) {
    return basePath;
  }

  const search = new URLSearchParams();
  if (orderId) {
    search.set("addToOrder", orderId);
  }
  if (!orderId && reservationId) {
    search.set("reservationId", reservationId);
  }

  if (params.replaceName?.trim()) {
    search.set("replaceName", params.replaceName.trim());
  }
  if (
    params.replaceIndex !== undefined &&
    params.replaceIndex !== null &&
    Number.isInteger(params.replaceIndex) &&
    params.replaceIndex >= 0
  ) {
    search.set("replaceIndex", String(params.replaceIndex));
  }
  if (params.replaceTarget) {
    search.set("replaceTarget", params.replaceTarget);
  }
  if (params.replaceBatchId?.trim()) {
    search.set("replaceBatchId", params.replaceBatchId.trim());
  }

  return `${basePath}?${search.toString()}`;
}

export function readReplacementParams(
  searchParams: URLSearchParams,
): ReplacementParams {
  const rawIndex = searchParams.get("replaceIndex");
  const parsedIndex =
    rawIndex !== null && rawIndex !== "" ? Number(rawIndex) : null;
  const rawTarget = searchParams.get("replaceTarget");

  return {
    addToOrderId: searchParams.get("addToOrder"),
    reservationId: searchParams.get("reservationId"),
    replaceName: searchParams.get("replaceName"),
    replaceIndex:
      parsedIndex !== null && Number.isInteger(parsedIndex) && parsedIndex >= 0
        ? parsedIndex
        : null,
    replaceTarget:
      rawTarget === "original" || rawTarget === "batch" ? rawTarget : null,
    replaceBatchId: searchParams.get("replaceBatchId"),
  };
}
