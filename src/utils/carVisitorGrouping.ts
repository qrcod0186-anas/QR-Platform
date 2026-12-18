import type { CarVisitorAlert } from '../types/card.types';

export interface GroupedCarVisitorAlerts {
  /** Original unified visitor_device_id (used strictly for RPCs and grouping, never rendered). */
  visitorDeviceId: string;
  /** Newest alert for this visitor on the current card. */
  latestAlert: CarVisitorAlert;
  /** All alerts from this visitor on the current card, ordered newest-first. */
  alerts: CarVisitorAlert[];
  /** Number of alerts sent by this visitor to the current card (NOT visits, NOT reports). */
  alertCountOnCard: number;
  /** Timestamp of the most recent alert sent on this card (NOT an independent visit timestamp). */
  lastAlertAt: string;
  /** Timestamp of the oldest alert sent on this card. */
  firstAlertAt: string;
  /** True if any alert for this visitor on this card carries a blocked status. */
  hasBlockedStatus: boolean;
}

function parseIsoMsSafe(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Groups car visitor alerts strictly by exact `visitorDeviceId`.
 * - Never merges two different visitor_device_id values.
 * - Sorts each visitor's alert history newest-first.
 * - Sorts visitor groups by latest alert timestamp descending.
 * - Keeps alert counts strictly separate from report counts and visit counts.
 */
export function groupCarVisitorAlerts(
  alerts: readonly CarVisitorAlert[]
): GroupedCarVisitorAlerts[] {
  const map = new Map<string, CarVisitorAlert[]>();

  for (const alert of alerts) {
    const key = alert.visitorDeviceId;
    const existing = map.get(key);
    if (existing) {
      existing.push(alert);
    } else {
      map.set(key, [alert]);
    }
  }

  const groups: GroupedCarVisitorAlerts[] = [];

  for (const [visitorDeviceId, visitorAlerts] of map.entries()) {
    const sorted = [...visitorAlerts].sort(
      (a, b) => parseIsoMsSafe(b.createdAt) - parseIsoMsSafe(a.createdAt)
    );
    const latestAlert = sorted[0];
    const oldestAlert = sorted[sorted.length - 1];
    const hasBlockedStatus = sorted.some((item) =>
      item.status.toLowerCase().includes('blocked')
    );

    groups.push({
      visitorDeviceId,
      latestAlert,
      alerts: sorted,
      alertCountOnCard: sorted.length,
      lastAlertAt: latestAlert.createdAt,
      firstAlertAt: oldestAlert.createdAt,
      hasBlockedStatus,
    });
  }

  groups.sort(
    (a, b) => parseIsoMsSafe(b.lastAlertAt) - parseIsoMsSafe(a.lastAlertAt)
  );

  return groups;
}
