export type OrderDeliveryPreferences = {
  requestedDeliveryDate?: string;
  deliveryLocation?: { latitude: number; longitude: number };
  deliveryNotes?: string;
};

const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });

export function readOrderDelivery(input: Record<string, unknown>): OrderDeliveryPreferences {
  const result: OrderDeliveryPreferences = {};
  if (input.requestedDeliveryDate !== undefined && input.requestedDeliveryDate !== null && input.requestedDeliveryDate !== "") {
    const value = input.requestedDeliveryDate;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid("تاریخ درخواستی تحویل معتبر نیست.");
    const parsed = new Date(value + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw invalid("تاریخ درخواستی تحویل معتبر نیست.");
    result.requestedDeliveryDate = value;
  }
  if (input.deliveryLocation !== undefined && input.deliveryLocation !== null) {
    const point = input.deliveryLocation as { latitude?: unknown; longitude?: unknown };
    if (typeof point !== "object" || typeof point.latitude !== "number" || typeof point.longitude !== "number" || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) throw invalid("موقعیت محل تحویل معتبر نیست.");
    result.deliveryLocation = { latitude: point.latitude, longitude: point.longitude };
  }
  if (input.deliveryNotes !== undefined && input.deliveryNotes !== null) {
    if (typeof input.deliveryNotes !== "string" || input.deliveryNotes.length > 1000) throw invalid("توضیحات تحویل حداکثر ۱۰۰۰ نویسه باشد.");
    if (input.deliveryNotes.trim()) result.deliveryNotes = input.deliveryNotes.trim();
  }
  return result;
}

export function assertDeliveryDateNotPast(delivery: OrderDeliveryPreferences, now = new Date()) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (delivery.requestedDeliveryDate && delivery.requestedDeliveryDate < today) throw invalid("تاریخ درخواستی تحویل نمی‌تواند در گذشته باشد.");
}
