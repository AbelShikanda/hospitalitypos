import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  billTotals,
  formatReceiptText,
  newId,
  outstandingMinor,
  splitBill,
  splitBillByGroups,
  toMinor,
} from "@hpos/domain";
import "@hpos/ui/styles/tokens.css";
import "./styles.css";
import { apiFetch, isHostedMode } from "./api.js";
import {
  dismissOutboxFailure,
  enqueueOutbox,
  flushOutbox,
  getOutboxCount,
  subscribeOutbox,
  subscribeOutboxFailures,
  type OutboxFailure,
} from "./outbox.js";
import {
  navVisibleInMode,
  resolveAppMode,
  type AppMode,
} from "./mode.js";
import {
  applyUpdate,
  checkForUpdates,
  getUpdateState,
  setBillOpen,
  startUpdateRegistration,
  subscribeToUpdates,
  type UpdateState,
} from "./updates.js";

type Role =
  | "owner"
  | "manager"
  | "cashier"
  | "waiter"
  | "kitchen"
  | "housekeeping";

type Course = "starter" | "main" | "dessert" | "drink" | "other";

const COURSE_LABELS: Record<Course, string> = {
  starter: "Starter",
  main: "Main",
  dessert: "Dessert",
  drink: "Drink",
  other: "Other",
};

const COURSE_ORDER: Course[] = [
  "starter",
  "main",
  "dessert",
  "drink",
  "other",
];

type Staff = { id: string; name: string; role: Role };
type Venue = {
  id: string;
  tenant_id: string;
  name: string;
  created_at: string;
};
type Tenant = { id: string; name: string; created_at: string };
type Bootstrap = { tenant: Tenant; venues: Venue[]; staff: Staff[] };

type Session = {
  session_id: string;
  tenant_id: string;
  user_id: string;
  name: string;
  role: Role;
  must_change_pin?: boolean;
  expires_at: string;
};

type Health = {
  status: string;
  mode: string;
  version: string;
};

type Modifier = {
  id: string;
  name: string;
  price_delta_minor: number;
};

type ModifierGroup = {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  modifiers: Modifier[];
};

type MenuItem = {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  price_minor: number;
  tax_rate: number;
  course: Course;
  station_id: string | null;
  is_available: boolean;
  modifier_groups: ModifierGroup[];
};

type MenuCategory = {
  id: string;
  name: string;
  items: MenuItem[];
};

type Menu = {
  venue_id: string;
  categories: MenuCategory[];
};

type FloorTable = {
  id: string;
  area_id: string;
  name: string;
  seats: number;
  status: "free" | "occupied" | "reserved";
};

type FloorArea = {
  id: string;
  name: string;
  tables: FloorTable[];
};

type Floor = {
  venue_id: string;
  areas: FloorArea[];
};

type OrderSummary = {
  id: string;
  number: string;
  status: string;
  table_id: string | null;
  table_name: string | null;
  total_minor: number;
  created_at: string;
};

type PrintJobSummary = {
  id: string;
  order_id: string;
  status: "queued" | "sent" | "failed";
  attempts: number;
  error: string | null;
  created_at: string;
};

type Payment = {
  id: string;
  order_id: string;
  method: string;
  status: string;
  amount_minor: number;
  tip_minor: number;
  provider_ref: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

type Station = {
  id: string;
  name: string;
  type: "kitchen" | "bar";
};

type KdsTicket = {
  id: string;
  number: string;
  status: string;
  table_name: string | null;
  room_number?: string | null;
  created_at: string;
  notes: string | null;
  items: Order["items"];
};

type Report = {
  from: string;
  to: string;
  summary: {
    orders: number;
    gross_minor: number;
    net_minor: number;
    tax_minor: number;
    levy_minor: number;
    discounts_minor: number;
    tips_minor: number;
    voids_minor: number;
    captured_minor: number;
  };
  payment_mix: Array<{ method: string; minor: number; tips_minor: number }>;
  items: Array<{
    item_id: string;
    name: string;
    category: string;
    quantity: number;
    gross_minor: number;
  }>;
  categories: Array<{ category: string; quantity: number; gross_minor: number }>;
  staff: Array<{
    user_id: string;
    name: string;
    orders: number;
    gross_minor: number;
    captured_minor: number;
  }>;
  vat: Array<{
    tax_rate: number;
    gross_minor: number;
    net_minor: number;
    tax_minor: number;
  }>;
};

type StockItem = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  par_level: number;
  cost_minor: number;
  is_low?: boolean;
};

type Recipe = {
  id: string;
  menu_item_id: string;
  stock_item_id: string;
  quantity: number;
};

type Supplier = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
};

type Shift = {
  id: string;
  venue_id: string;
  user_id: string;
  user_name: string;
  user_role: string | null;
  status: string;
  starting_cash_minor: number;
  counted_cash_minor: number | null;
  notes: string | null;
  clock_in_notes?: string | null;
  clock_in_at: string;
  clock_out_at: string | null;
};

type ShiftReport = {
  shift: Shift;
  sales: {
    orders: number;
    gross_minor: number;
    discounts_minor: number;
    net_minor: number;
  };
  payment_mix: Array<{ method: string; minor: number }>;
  cash: {
    starting_minor: number;
    expected_minor: number;
    counted_minor: number;
    variance_minor: number;
  };
  tips?: {
    enabled: boolean;
    eligible: boolean;
    threshold_minor: number;
    percent: number;
    staff_tip_minor: number;
  };
};

type ReconciliationRow = {
  method: string;
  attempts: number;
  expected_minor: number;
  captured_minor: number;
  pending_minor: number;
  reversed_minor: number;
};

type Order = {
  id: string;
  number: string;
  status: string;
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  levy_minor: number;
  levy_bps: number;
  table_id: string | null;
  notes: string | null;
  discount_minor: number;
  discount_reason: string | null;
  items: Array<{
    id: string;
    item_id: string;
    name: string;
    unit_price_minor: number;
    quantity: number;
    tax_rate: number;
    course: "starter" | "main" | "dessert" | "drink" | "other";
    seat: number | null;
    line_total_minor: number;
    notes: string | null;
    status: string;
    modifiers: Array<{ name: string }>;
  }>;
};

type CartLine = {
  key: string;
  item: MenuItem;
  quantity: number;
  modifiers: Modifier[];
  note: string;
  seat: number | null;
};

type VenueSettings = {
  venue_id: string;
  stock_enabled: boolean;
  tip_enabled: boolean;
  tip_threshold_minor: number;
  tip_percent: number;
  catering_levy_bps: number;
  update_auto: boolean;
  update_window_start: string;
  update_window_end: string;
  reservation_min_deposit_minor: number;
  reservation_cancellation_percent: number;
  booking_min_deposit_minor: number;
  booking_cancellation_percent: number;
  check_in_minimum_percent: number;
};

type UpdateStatus = {
  current_version: string;
  feed_url: string;
  latest: {
    version: string;
    tag: string;
    name: string;
    notes: string;
    published_at: string | null;
  } | null;
  available: boolean;
  checked_at: string | null;
  error: string | null;
  staged: {
    version: string;
    staged_at: string;
    sha256: string;
    window_start: string;
    window_end: string;
  } | null;
  update_auto: boolean;
  window_start: string;
  window_end: string;
  in_window: boolean;
  apply_on_host: boolean;
};

type Feedback = {
  id: string;
  venue_id: string | null;
  user_id: string;
  user_name: string;
  category: "bug" | "improvement" | "question" | "other";
  subject: string;
  message: string;
  status: string;
  created_at: string;
};

type RoomType = {
  id: string;
  name: string;
  description: string | null;
  base_rate_minor: number;
  capacity: number;
  beds: string;
  has_kitchen: boolean;
  has_bathroom: boolean;
  has_wifi: boolean;
  has_tv: boolean;
};

type Room = {
  id: string;
  room_type_id: string;
  room_type_name: string;
  description: string | null;
  number: string;
  floor: string | null;
  status: string;
  notes: string | null;
  base_rate_minor: number;
  capacity: number;
  beds: string;
  has_kitchen: boolean;
  has_bathroom: boolean;
  has_wifi: boolean;
  has_tv: boolean;
};

type BookingChannel = {
  id: string;
  name: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
};

type BookingCharge = {
  id: string;
  number: string;
  total_minor: number;
  status: string;
  created_at: string;
};

type BookingPayment = {
  id: string;
  kind: string;
  method: string;
  amount_minor: number;
  reference: string | null;
  proof: string | null;
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
};

type OutstandingSummary = {
  count: number;
  total_minor: number;
  bookings: Array<{
    booking_id: string;
    guest_name: string;
    room_number: string;
    status: string;
    balance_minor: number;
    paid_minor: number;
    total_minor: number;
  }>;
};

type Booking = {
  id: string;
  room_id: string;
  room_number: string;
  room_type_name: string;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  adults: number;
  children: number;
  source: string;
  check_in_date: string;
  check_out_date: string;
  status: string;
  rate_minor: number;
  deposit_minor: number;
  deposit_method: string | null;
  deposit_reference: string | null;
  cancellation_penalty_minor: number;
  cancellation_reason: string | null;
  check_in_exception: string | null;
  check_out_exception: string | null;
  notes: string | null;
  nights: number;
  room_total_minor: number;
  charges_minor: number;
  total_minor: number;
  paid_minor: number;
  balance_minor: number;
  charges: BookingCharge[];
  payments: BookingPayment[];
  checked_in_at: string | null;
  checked_out_at: string | null;
  created_at: string;
};

type AvailabilityRoom = {
  id: string;
  room_type_id: string;
  number: string;
  floor: string | null;
  status: string;
  room_type_name: string;
  base_rate_minor: number;
  capacity: number;
  beds: string;
};

type ReservationPayment = {
  id: string;
  kind: string;
  method: string;
  amount_minor: number;
  reference: string | null;
  proof: string | null;
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
};

type Reservation = {
  id: string;
  venue_id: string;
  table_id: string | null;
  table_name: string | null;
  area_name: string | null;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  party_size: number;
  reservation_date: string;
  reservation_time: string;
  status: string;
  deposit_minor: number;
  deposit_method: string | null;
  deposit_reference: string | null;
  deposit_notes: string | null;
  deposit_status: string;
  cancellation_penalty_minor: number;
  cancellation_reason: string | null;
  notes: string | null;
  payments: ReservationPayment[];
  created_at: string;
  updated_at: string;
};

type AuditEvent = {
  id: string;
  venue_id: string | null;
  user_id: string | null;
  actor_name: string | null;
  method: string;
  path: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  status_code: number;
  success: boolean;
  details: string | null;
  created_at: string;
};

type RoomOrder = {
  id: string;
  number: string;
  status: string;
  delivery_status: string | null;
  total_minor: number;
  guest_name: string;
  room_number: string;
  created_at: string;
  items: Array<{ name: string; quantity: number; status: string }>;
};

type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  view: string | null;
  read_at: string | null;
  created_at: string;
};

type Phase = "loading" | "login" | "ready" | "offline";
type SystemState = "running" | "restarting" | "stopped";

const NAV_ITEMS = [
  "Tables",
  "Reservations",
  "Orders",
  "Bill",
  "Menu",
  "KDS",
  "Rooms",
  "Stock",
  "Reports",
  "Activity",
  "Shifts",
  "Staff",
  "Feedback",
  "Settings",
] as const;

type NavItem = (typeof NAV_ITEMS)[number];

const ROLE_NAV: Record<Role, NavItem[]> = {
  owner: [...NAV_ITEMS],
  manager: [
    "Tables",
    "Reservations",
    "Orders",
    "Bill",
    "Menu",
    "KDS",
    "Rooms",
    "Stock",
    "Reports",
    "Shifts",
    "Staff",
    "Feedback",
  ],
  cashier: [
    "Tables",
    "Reservations",
    "Orders",
    "Bill",
    "Menu",
    "KDS",
    "Rooms",
    "Shifts",
  ],
  waiter: ["Tables", "Orders", "Bill", "Menu", "Shifts"],
  kitchen: ["KDS", "Shifts"],
  housekeeping: ["Rooms", "Shifts"],
};

const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  waiter: "Waiter",
  kitchen: "Kitchen",
  housekeeping: "Housekeeping",
};

const PIN_KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "clear",
  "0",
  "del",
] as const;

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    let code = `request_failed_${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) code = body.error;
    } catch {
      code = `request_failed_${response.status}`;
    }
    throw new Error(code.replaceAll("_", " "));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function iconUrl(): string {
  return `${import.meta.env.BASE_URL}icon.svg`;
}

function money(minor: number): string {
  return `KES ${(minor / 100).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function dateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function NotificationBell({
  venueId,
  enabled,
  onNavigate,
}: {
  venueId: string;
  enabled: boolean;
  onNavigate: (view: string) => void;
}) {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled || !venueId) {
      setRows([]);
      setUnread(0);
      return;
    }
    let cancelled = false;
    const load = () => {
      request<{ notifications: NotificationRow[]; unread_count: number }>(
        `/api/notifications?venue_id=${encodeURIComponent(venueId)}&limit=20`,
      )
        .then((result) => {
          if (cancelled) return;
          setRows(result.notifications);
          setUnread(result.unread_count);
        })
        .catch(() => undefined);
    };
    load();
    const source = new EventSource(
      `/api/notifications/events?venue_id=${encodeURIComponent(venueId)}`,
    );
    source.addEventListener("notification", (event) => {
      if (cancelled) return;
      try {
        const notification = JSON.parse(
          (event as MessageEvent).data,
        ) as NotificationRow;
        setRows((current) =>
          current.some((row) => row.id === notification.id)
            ? current
            : [notification, ...current].slice(0, 20),
        );
        if (!notification.read_at) setUnread((current) => current + 1);
      } catch {
        // Ignore malformed events and keep the stream alive.
      }
    });
    return () => {
      cancelled = true;
      source.close();
    };
  }, [enabled, venueId]);

  async function openNotification(row: NotificationRow) {
    if (!row.read_at) {
      setRows((current) =>
        current.map((entry) =>
          entry.id === row.id
            ? { ...entry, read_at: new Date().toISOString() }
            : entry,
        ),
      );
      setUnread((current) => Math.max(0, current - 1));
      await request(`/api/notifications/${row.id}/read`, {
        method: "POST",
      }).catch(() => undefined);
    }
    setOpen(false);
    if (row.view) onNavigate(row.view);
  }

  async function readAll() {
    setRows((current) =>
      current.map((entry) => ({
        ...entry,
        read_at: entry.read_at ?? new Date().toISOString(),
      })),
    );
    setUnread(0);
    await request(
      `/api/notifications/read-all?venue_id=${encodeURIComponent(venueId)}`,
      { method: "POST" },
    ).catch(() => undefined);
  }

  if (!enabled) return null;

  return (
    <div className="notification-wrap">
      <button
        className="notification-button"
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">Bell</span>
        {unread ? (
          <span className="notification-count">{unread > 9 ? "9+" : unread}</span>
        ) : null}
      </button>
      {open ? (
        <div className="notification-panel">
          <header>
            <strong>Notifications</strong>
            <div>
              <button
                className="link-button"
                type="button"
                disabled={!unread}
                onClick={() => void readAll()}
              >
                Mark all read
              </button>
              <button
                className="link-button"
                type="button"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>
          </header>
          {rows.length === 0 ? (
            <p className="muted">No notifications yet.</p>
          ) : (
            <div className="notification-list">
              {rows.map((row) => (
                <button
                  className={`notification-row ${row.read_at ? "" : "notification-row--unread"}`}
                  key={row.id}
                  type="button"
                  onClick={() => void openNotification(row)}
                >
                  <span>
                    <strong>{row.title}</strong>
                    <small>{row.body}</small>
                  </span>
                  <time>{timeAgo(row.created_at)}</time>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function RoomModal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal room-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <span className="eyebrow">Guest folio</span>
            <h2>{title}</h2>
            {subtitle ? <p className="muted">{subtitle}</p> : null}
          </div>
          <button className="link-button" type="button" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

function cartTotals(cart: CartLine[]) {
  let totalMinor = 0;
  let taxMinor = 0;

  for (const line of cart) {
    const delta = line.modifiers.reduce(
      (sum, modifier) => sum + modifier.price_delta_minor,
      0,
    );
    const lineTotal = (line.item.price_minor + delta) * line.quantity;
    const net = Math.round(lineTotal / (1 + line.item.tax_rate / 100));
    totalMinor += lineTotal;
    taxMinor += lineTotal - net;
  }

  return {
    totalMinor,
    taxMinor,
    subtotalMinor: totalMinor - taxMinor,
  };
}

function Splash({ phase, version }: { phase: Phase; version?: string }) {
  return (
    <div className="splash">
      <img className="splash-logo" src={iconUrl()} alt="Hospitality POS" />
      <h1>Hospitality POS</h1>
      <span className="splash-pill">
        <span
          className={`status-dot ${phase === "offline" ? "status-dot--danger" : "status-dot--success"}`}
        />
        {phase === "offline" ? "Offline — retrying" : "Starting…"}
      </span>
      <p className="splash-version">{version ?? __APP_VERSION__}</p>
    </div>
  );
}

function Login({
  bootstrap,
  onSignedIn,
}: {
  bootstrap: Bootstrap;
  onSignedIn: (session: Session) => void;
}) {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const venue = bootstrap.venues[0];

  function press(key: (typeof PIN_KEYS)[number]) {
    setError("");
    if (key === "clear") {
      setPin("");
      return;
    }
    if (key === "del") {
      setPin((current) => current.slice(0, -1));
      return;
    }
    setPin((current) => (current.length >= 8 ? current : current + key));
  }

  async function signIn() {
    if (!staff || pin.length < 4) {
      setError("Enter at least 4 digits.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/pin", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tenant_id: bootstrap.tenant.id,
          user_id: staff.id,
          pin,
        }),
      });

      if (response.status === 401) {
        setError("Wrong PIN. Try again.");
        setPin("");
        return;
      }
      if (!response.ok) {
        setError("Could not sign in. Try again.");
        return;
      }

      onSignedIn((await response.json()) as Session);
    } catch {
      setError("Network error. Check the edge server.");
    } finally {
      setSubmitting(false);
    }
  }

  function renderStaffCard(member: Staff) {
    return (
      <button
        key={member.id}
        className="staff-card"
        type="button"
        onClick={() => {
          setStaff(member);
          setPin("");
          setError("");
        }}
      >
        <span className="avatar">{initials(member.name)}</span>
        <span className="staff-name">{member.name}</span>
        <span className="staff-role">{ROLE_LABELS[member.role]}</span>
      </button>
    );
  }

  return (
    <div className="login">
      <section className="login-panel">
        <header className="login-head">
          <img src={iconUrl()} alt="" />
          <div>
            <strong>{bootstrap.tenant.name}</strong>
            <small>{venue?.name ?? "Main Venue"} · Staff sign in</small>
          </div>
        </header>

        {!staff ? (
          <>
            <h1>Who is on shift?</h1>
            <p className="login-hint">Select your name to enter your PIN.</p>
            {bootstrap.staff.some((member) => member.role === "owner") ? (
              <>
                <span className="staff-section-label">Owner</span>
                <div className="staff-grid staff-grid--owner">
                  {bootstrap.staff
                    .filter((member) => member.role === "owner")
                    .map(renderStaffCard)}
                </div>
                <span className="staff-section-label">Team</span>
              </>
            ) : null}
            <div className="staff-grid">
              {bootstrap.staff
                .filter((member) => member.role !== "owner")
                .map(renderStaffCard)}
            </div>
          </>
        ) : (
          <>
            <button
              className="link-button"
              type="button"
              onClick={() => {
                setStaff(null);
                setPin("");
                setError("");
              }}
            >
              ← Change staff
            </button>

            <div className="pin-head">
              <span className="avatar avatar--large">
                {initials(staff.name)}
              </span>
              <div>
                <h1>{staff.name}</h1>
                <p className="login-hint">{ROLE_LABELS[staff.role]}</p>
              </div>
            </div>

            <div
              className="pin-dots"
              aria-label={`${pin.length} digits entered`}
            >
              {Array.from({ length: 8 }, (_, index) => (
                <span
                  key={index}
                  className={`pin-dot ${index < pin.length ? "pin-dot--filled" : ""}`}
                />
              ))}
            </div>

            <div className="keypad">
              {PIN_KEYS.map((key) => (
                <button
                  key={key}
                  className={`key ${key === "clear" || key === "del" ? "key--action" : ""}`}
                  type="button"
                  onClick={() => press(key)}
                >
                  {key === "clear" ? "Clear" : key === "del" ? "Del" : key}
                </button>
              ))}
            </div>

            {error ? <p className="login-error">{error}</p> : null}

            <button
              className="btn-primary signin"
              type="button"
              disabled={submitting || pin.length < 4}
              onClick={signIn}
            >
              {submitting ? "Signing in…" : "Sign in"}
            </button>
          </>
        )}
      </section>

      <aside className="login-aside">
        <img src={iconUrl()} alt="" />
        <h2>Ready for service</h2>
        <p>
          Sign in on this tablet. The venue server keeps working even if the
          internet drops.
        </p>
        <span className="pill">
          <span className="status-dot status-dot--success" /> Edge online
        </span>
      </aside>
    </div>
  );
}

function ChangePin({
  session,
  onChanged,
  onSignOut,
}: {
  session: Session;
  onChanged: () => void;
  onSignOut: () => void;
}) {
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (newPin.length < 4) {
      setError("Use at least 4 digits.");
      return;
    }
    if (newPin !== confirmPin) {
      setError("The new PINs do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch("/api/auth/change-pin", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ current_pin: currentPin, new_pin: newPin }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(
          result.error === "invalid_pin"
            ? "Current PIN is incorrect."
            : result.error === "pin_unchanged"
              ? "Choose a different PIN from the current one."
              : "Could not change the PIN.",
        );
        return;
      }
      onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-state">
      <section className="card pin-change-card">
        <span className="eyebrow">First sign-in</span>
        <h1>Change the default PIN</h1>
        <p className="muted">
          {session.name}, replace the default PIN before using this venue.
        </p>
        <div className="pin-change-fields">
          <label>
            <span>Current PIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={currentPin}
              onChange={(event) => setCurrentPin(event.target.value)}
            />
          </label>
          <label>
            <span>New PIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={newPin}
              onChange={(event) => setNewPin(event.target.value)}
            />
          </label>
          <label>
            <span>Confirm new PIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={confirmPin}
              onChange={(event) => setConfirmPin(event.target.value)}
            />
          </label>
        </div>
        {error ? (
          <p className="login-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="builder-actions">
          <button
            className="btn-primary"
            type="button"
            disabled={busy || currentPin.length < 4 || newPin.length < 4}
            onClick={() => void submit()}
          >
            {busy ? "Saving..." : "Change PIN"}
          </button>
          <button className="theme-button" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}

function ShiftGate({
  session,
  venueId,
  onStarted,
  onSignOut,
}: {
  session: Session;
  venueId: string;
  onStarted: () => void;
  onSignOut: () => void;
}) {
  const cashRole = ["owner", "manager", "cashier"].includes(session.role);
  const [startingCash, setStartingCash] = useState("0");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function clockIn() {
    setError("");
    setBusy(true);
    try {
      await request("/api/shifts/clock-in", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId,
          starting_cash_minor: cashRole
            ? toMinor(Number(startingCash) || 0)
            : 0,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      onStarted();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Clock-in failed: ${cause.message}`
          : "Clock-in failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-state">
      <section className="card pin-change-card">
        <span className="eyebrow">Before you start</span>
        <h1>Start your shift</h1>
        <p className="muted">
          {session.name}, clock in before opening tables or taking orders. The
          time is recorded automatically.
        </p>
        <div className="pin-change-fields">
          {cashRole ? (
            <label>
              <span>Starting cash (KES)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={startingCash}
                onChange={(event) => setStartingCash(event.target.value)}
              />
            </label>
          ) : null}
          <label>
            <span>Note (optional)</span>
            <input
              type="text"
              maxLength={500}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </div>
        {error ? (
          <p className="login-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="builder-actions">
          <button
            className="btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void clockIn()}
          >
            {busy ? "Clocking in..." : "Clock in and continue"}
          </button>
          <button className="theme-button" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}

function ModifierDialog({
  item,
  onCancel,
  onConfirm,
}: {
  item: MenuItem;
  onCancel: () => void;
  onConfirm: (modifiers: Modifier[]) => void;
}) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});

  function toggle(group: ModifierGroup, modifier: Modifier) {
    setSelected((current) => {
      const ids = current[group.id] ?? [];
      if (ids.includes(modifier.id)) {
        return {
          ...current,
          [group.id]: ids.filter((id) => id !== modifier.id),
        };
      }
      if (group.max_select === 1) {
        return { ...current, [group.id]: [modifier.id] };
      }
      if (ids.length >= group.max_select) return current;
      return { ...current, [group.id]: [...ids, modifier.id] };
    });
  }

  const valid = item.modifier_groups.every((group) => {
    const count = (selected[group.id] ?? []).length;
    return count >= group.min_select && count <= group.max_select;
  });

  const chosen = item.modifier_groups.flatMap((group) =>
    group.modifiers.filter((modifier) =>
      (selected[group.id] ?? []).includes(modifier.id),
    ),
  );

  const delta = chosen.reduce(
    (sum, modifier) => sum + modifier.price_delta_minor,
    0,
  );

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
      >
        <header className="modal-head">
          <div>
            <span className="eyebrow">Customise</span>
            <h2>{item.name}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onCancel}>
            Close
          </button>
        </header>

        <div className="modal-body">
          {item.modifier_groups.map((group) => (
            <section className="modifier-group" key={group.id}>
              <header>
                <strong>{group.name}</strong>
                <small>
                  {group.min_select === 0
                    ? "Optional"
                    : `Choose ${group.min_select}`}
                  {group.max_select > 1 ? ` to ${group.max_select}` : ""}
                </small>
              </header>
              <div className="modifier-options">
                {group.modifiers.map((modifier) => {
                  const active = (selected[group.id] ?? []).includes(
                    modifier.id,
                  );
                  return (
                    <button
                      key={modifier.id}
                      type="button"
                      className={`option ${active ? "option--selected" : ""}`}
                      onClick={() => toggle(group, modifier)}
                    >
                      <span>{modifier.name}</span>
                      <small>
                        {modifier.price_delta_minor
                          ? `+ ${money(modifier.price_delta_minor)}`
                          : "Included"}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <footer className="modal-foot">
          <span className="cart-total">{money(item.price_minor + delta)}</span>
          <button
            className="btn-primary"
            type="button"
            disabled={!valid}
            onClick={() => onConfirm(chosen)}
          >
            Add to order
          </button>
        </footer>
      </div>
    </div>
  );
}

function OrderBuilder({
  table,
  venueId,
  existingOrderId,
  floor,
  orders,
  onClose,
  onDone,
}: {
  table: FloorTable;
  venueId: string;
  existingOrderId?: string;
  floor: Floor | null;
  orders: OrderSummary[];
  onClose: () => void;
  onDone: (
    order: Order,
    mode: "save" | "send" | "move" | "merge",
  ) => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [courseToSend, setCourseToSend] = useState<Course | "all">("all");
  const [pending, setPending] = useState<MenuItem | null>(null);
  const [existingOrder, setExistingOrder] = useState<Order | null>(null);
  const [targetKey, setTargetKey] = useState("");
  const [liveFloor, setLiveFloor] = useState<Floor | null>(floor);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<
    "save" | "send" | "move" | "merge" | null
  >(null);
  const idempotencyKey = useRef(crypto.randomUUID());
  const newOrderId = useRef(newId());

  useEffect(() => {
    idempotencyKey.current = crypto.randomUUID();
  }, [cart]);

  useEffect(() => {
    setLiveFloor(floor);
  }, [floor]);

  useEffect(() => {
    let cancelled = false;
    async function refreshFloor() {
      try {
        const response = await apiFetch(
          `/api/floor?venue_id=${encodeURIComponent(venueId)}`,
          { credentials: "same-origin" },
        );
        if (!response.ok) throw new Error("floor failed");
        const data = (await response.json()) as Floor;
        if (!cancelled) setLiveFloor(data);
      } catch {
        if (!cancelled) setLiveFloor(floor);
      }
    }
    void refreshFloor();
    return () => {
      cancelled = true;
    };
  }, [venueId, existingOrderId]);

  useEffect(() => {
    const orderId = existingOrderId;
    if (!orderId) {
      setExistingOrder(null);
      return;
    }

    const orderUrl = `/api/orders/${encodeURIComponent(orderId)}`;
    let cancelled = false;
    async function loadOrder() {
      try {
        const response = await apiFetch(orderUrl, {
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("order failed");
        const data = (await response.json()) as Order;
        if (!cancelled) {
          setExistingOrder(data);
          setOrderNote(data.notes ?? "");
        }
      } catch {
        if (!cancelled) setError("Could not load the open tab.");
      }
    }

    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [existingOrderId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await apiFetch(
          `/api/menu?venue_id=${encodeURIComponent(venueId)}`,
          { credentials: "same-origin" },
        );
        if (!response.ok) throw new Error("menu failed");
        const data = (await response.json()) as Menu;
        if (cancelled) return;
        setMenu(data);
        setCategoryId(data.categories[0]?.id ?? "");
      } catch {
        if (!cancelled) setError("Could not load the menu.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  const category = menu?.categories.find((entry) => entry.id === categoryId);
  const totals = useMemo(() => cartTotals(cart), [cart]);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const pendingCourses = useMemo(() => {
    const courses = new Set<Course>(cart.map((line) => line.item.course));
    for (const item of existingOrder?.items ?? []) {
      if (item.status === "pending") courses.add(item.course);
    }
    return COURSE_ORDER.filter((course) => courses.has(course));
  }, [cart, existingOrder]);
  const selectedCourse: Course | "all" =
    courseToSend === "all" || pendingCourses.includes(courseToSend)
      ? courseToSend
      : "all";
  const freeTables = (
    liveFloor?.areas.flatMap((area) => area.tables) ??
    floor?.areas.flatMap((area) => area.tables) ??
    []
  ).filter((entry) => entry.status === "free" && entry.id !== table.id);
  const otherOrders = orders.filter(
    (order) =>
      order.id !== existingOrder?.id &&
      order.status !== "closed" &&
      order.status !== "voided",
  );

  function optimisticOrder(mode: "save" | "send"): Order {
    const newTotals = cartTotals(cart);
    const newItems = cart.map((line, index) => {
      const delta = line.modifiers.reduce(
        (sum, modifier) => sum + modifier.price_delta_minor,
        0,
      );
      const fired =
        mode === "send" &&
        (selectedCourse === "all" || line.item.course === selectedCourse);
      return {
        id: `local-${index}-${line.key}`,
        item_id: line.item.id,
        name: line.item.name,
        unit_price_minor: line.item.price_minor + delta,
        quantity: line.quantity,
        tax_rate: line.item.tax_rate,
        course: line.item.course,
        seat: line.seat,
        line_total_minor: (line.item.price_minor + delta) * line.quantity,
        notes: line.note.trim() || null,
        status: fired ? "sent" : "pending",
        modifiers: line.modifiers.map((modifier) => ({ name: modifier.name })),
      };
    });

    return {
      id: existingOrder?.id ?? newOrderId.current,
      number: existingOrder?.number ?? "#LOCAL",
      status:
        mode === "send"
          ? "sent"
          : (existingOrder?.status ?? "open"),
      subtotal_minor:
        (existingOrder?.subtotal_minor ?? 0) + newTotals.subtotalMinor,
      tax_minor: (existingOrder?.tax_minor ?? 0) + newTotals.taxMinor,
      total_minor: (existingOrder?.total_minor ?? 0) + newTotals.totalMinor,
      levy_minor: existingOrder?.levy_minor ?? 0,
      levy_bps: existingOrder?.levy_bps ?? 0,
      table_id: table.id,
      notes:
        (existingOrder ? orderNote : notes).trim() ||
        existingOrder?.notes ||
        null,
      discount_minor: existingOrder?.discount_minor ?? 0,
      discount_reason: existingOrder?.discount_reason ?? null,
      items: [...(existingOrder?.items ?? []), ...newItems],
    };
  }

  async function moveOrMerge() {
    if (!existingOrder || !targetKey) return;
    const [kind, id] = targetKey.split(":");
    if (!id) return;
    if (kind === "table") {
      const target = freeTables.find((entry) => entry.id === id);
      if (
        !window.confirm(
          `Move ${existingOrder.number} to ${target?.name ?? "the selected table"}? Items, payments and history stay on the same tab.`,
        )
      ) {
        return;
      }
    }
    setError("");
    setSubmitting(kind === "table" ? "move" : "merge");
    try {
      if (kind === "table") {
        const updated = await request<Order>(
          `/api/orders/${existingOrder.id}/move`,
          {
            method: "POST",
            body: JSON.stringify({
              table_id: id,
              idempotency_key: crypto.randomUUID(),
            }),
          },
        );
        onDone(updated, "move");
      } else {
        const updated = await request<Order>(
          `/api/orders/${existingOrder.id}/merge`,
          {
            method: "POST",
            body: JSON.stringify({
              target_order_id: id,
              idempotency_key: crypto.randomUUID(),
            }),
          },
        );
        onDone(updated, "merge");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Move/merge failed: ${cause.message}`
          : "Move/merge failed. Try again.",
      );
    } finally {
      setSubmitting(null);
    }
  }

  async function saveOrderNote() {
    if (!existingOrder) return;
    setError("");
    try {
      const updated = await request<Order>(
        `/api/orders/${existingOrder.id}/notes`,
        {
          method: "PATCH",
          body: JSON.stringify({ notes: orderNote.trim() || null }),
        },
      );
      setExistingOrder(updated);
      setOrderNote(updated.notes ?? "");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Note update failed: ${cause.message}`
          : "Note update failed. Try again.",
      );
    }
  }

  function lineKey(
    item: MenuItem,
    modifiers: Modifier[],
    note: string,
    seat: number | null,
  ) {
    return `${item.id}:${modifiers
      .map((modifier) => modifier.id)
      .sort()
      .join(",")}:${note}:${seat ?? ""}`;
  }

  function addLine(
    item: MenuItem,
    modifiers: Modifier[],
    note = "",
    seat: number | null = null,
  ) {
    const key = lineKey(item, modifiers, note, seat);

    setCart((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing) {
        return current.map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [...current, { key, item, quantity: 1, modifiers, note, seat }];
    });
  }

  function updateLineNote(key: string, note: string) {
    setCart((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              note,
              key: lineKey(line.item, line.modifiers, note, line.seat),
            }
          : line,
      ),
    );
  }

  function updateLineSeat(key: string, seat: number | null) {
    setCart((current) => {
      const line = current.find((entry) => entry.key === key);
      if (!line) return current;
      const nextKey = lineKey(line.item, line.modifiers, line.note, seat);
      const duplicate = current.find(
        (entry) => entry.key === nextKey && entry.key !== key,
      );
      if (duplicate) {
        return current
          .filter((entry) => entry.key !== key)
          .map((entry) =>
            entry.key === nextKey
              ? { ...entry, quantity: entry.quantity + line.quantity }
              : entry,
          );
      }
      return current.map((entry) =>
        entry.key === key ? { ...entry, seat, key: nextKey } : entry,
      );
    });
  }

  function chooseItem(item: MenuItem) {
    if (!item.is_available) return;
    if (item.modifier_groups.length) {
      setPending(item);
      return;
    }
    addLine(item, []);
  }

  function changeQuantity(key: string, delta: number) {
    setCart((current) =>
      current.flatMap((line) => {
        if (line.key !== key) return [line];
        const quantity = line.quantity + delta;
        return quantity > 0 ? [{ ...line, quantity }] : [];
      }),
    );
  }

  function submit(mode: "save" | "send") {
    if (!cart.length) {
      setError("Add at least one item.");
      return;
    }

    setError("");
    try {
      const items = cart.map((line) => ({
        item_id: line.item.id,
        quantity: line.quantity,
        modifier_ids: line.modifiers.map((modifier) => modifier.id),
        ...(line.seat ? { seat: line.seat } : {}),
        ...(line.note.trim() ? { notes: line.note.trim() } : {}),
      }));
      const common = {
        idempotency_key: idempotencyKey.current,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        send: mode === "send",
        ...(mode === "send" && selectedCourse !== "all"
          ? { course: selectedCourse }
          : {}),
        items,
      };

      if (existingOrder) {
        enqueueOutbox({
          url: `/api/orders/${existingOrder.id}/items`,
          body: common,
        });
      } else {
        enqueueOutbox({
          url: "/api/orders",
          body: {
            id: newOrderId.current,
            venue_id: venueId,
            table_id: table.id,
            ...common,
          },
        });
      }

      onDone(optimisticOrder(mode), mode);
    } catch {
      setError("The order could not be queued. Try again.");
    }
  }

  return (
    <div className="order-builder">
      <header className="builder-head">
        <button className="link-button" type="button" onClick={onClose}>
          ← Back to floor
        </button>
        <div>
          <span className="eyebrow">
            {existingOrder ? "Open tab" : "New order"}
          </span>
          <h1>
            {table.name}{" "}
            <small>
              {existingOrder ? existingOrder.number : `${table.seats} seats`}
            </small>
          </h1>
        </div>
        <span className="pill">
          <span className="status-dot status-dot--success" /> Local
        </span>
      </header>

      {existingOrder ? (
        <section className="card tab-actions">
          <div className="tab-action tab-action--wide">
            <label>
              <span>Move or merge this tab</span>
              <select
                value={targetKey}
                onChange={(event) => setTargetKey(event.target.value)}
              >
                <option value="">Choose a free table or another tab</option>
                {freeTables.length ? (
                  <optgroup label="Free tables (move)">
                    {freeTables.map((entry) => (
                      <option key={entry.id} value={`table:${entry.id}`}>
                        {entry.name} · {entry.seats} seats
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {otherOrders.length ? (
                  <optgroup label="Open tabs (merge)">
                    {otherOrders.map((order) => (
                      <option key={order.id} value={`tab:${order.id}`}>
                        {order.number} · {order.table_name ?? "Takeaway"}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            </label>
            <button
              className="theme-button"
              type="button"
              disabled={submitting !== null || !targetKey}
              onClick={() => void moveOrMerge()}
            >
              {submitting === "move"
                ? "Moving…"
                : submitting === "merge"
                  ? "Merging…"
                  : targetKey.startsWith("table:")
                    ? "Move to table"
                    : targetKey.startsWith("tab:")
                      ? "Merge tabs"
                      : "Move / merge"}
            </button>
          </div>
          {!freeTables.length && !otherOrders.length ? (
            <p className="muted">
              No free tables or other open tabs right now. Add more tables in
              Settings, or close another tab first.
            </p>
          ) : !freeTables.length ? (
            <p className="muted">
              No free tables right now — you can still merge into another open
              tab.
            </p>
          ) : !otherOrders.length ? (
            <p className="muted">
              No other open tabs to merge with — choose a free table to move
              this tab.
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="builder-body">
        <section className="menu-panel">
          {loading ? <p className="muted">Loading menu…</p> : null}
          {menu ? (
            <>
              <div className="category-tabs">
                {menu.categories.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`category-tab ${entry.id === categoryId ? "category-tab--active" : ""}`}
                    onClick={() => setCategoryId(entry.id)}
                  >
                    {entry.name}
                  </button>
                ))}
              </div>

              <div className="menu-grid">
                {(category?.items ?? []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="menu-item"
                    disabled={!item.is_available}
                    onClick={() => chooseItem(item)}
                  >
                    <span className="menu-item-name">{item.name}</span>
                    <span className="menu-item-price">
                      {money(item.price_minor)}
                    </span>
                    <span className="menu-item-course">
                      {COURSE_LABELS[item.course]}
                    </span>
                    {!item.is_available ? (
                      <span className="menu-item-off">Unavailable</span>
                    ) : item.modifier_groups.length ? (
                      <span className="menu-item-options">Options</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </section>

        <aside className="cart-panel">
          <header className="cart-head">
            <div>
              <span className="eyebrow">
                {existingOrder ? "New items" : "Order"}
              </span>
              <h2>
                {itemCount} item{itemCount === 1 ? "" : "s"}
              </h2>
            </div>
            {cart.length ? (
              <button
                className="link-button"
                type="button"
                onClick={() => setCart([])}
              >
                Clear
              </button>
            ) : null}
          </header>

          {existingOrder ? (
            <div className="existing-order">
              <div className="cart-section-label">
                <span>Already ordered</span>
                <strong>{existingOrder.number}</strong>
              </div>
              <label className="note-field">
                <span>Order note</span>
                <textarea
                  value={orderNote}
                  maxLength={500}
                  rows={2}
                  placeholder="e.g. birthday, allergies, no onions"
                  onChange={(event) => setOrderNote(event.target.value)}
                />
              </label>
              <div className="builder-actions">
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => void saveOrderNote()}
                >
                  Save order note
                </button>
              </div>
              <div className="cart-list cart-list--locked">
                {existingOrder.items.map((item) => (
                  <div className="cart-line cart-line--locked" key={item.id}>
                    <div className="cart-line-info">
                      <strong>
                        {item.quantity}× {item.name}
                      </strong>
                      <small>
                        {COURSE_LABELS[item.course]}
                        {item.seat ? ` · Seat ${item.seat}` : ""}
                      </small>
                      {item.modifiers.length ? (
                        <small>
                          {item.modifiers
                            .map((modifier) => modifier.name)
                            .join(" · ")}
                        </small>
                      ) : null}
                      {item.notes ? <small>{item.notes}</small> : null}
                    </div>
                    <span className="cart-line-total">
                      {money(item.line_total_minor)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="cart-list">
            {cart.length === 0 ? (
              <p className="muted">Tap a menu item to start the order.</p>
            ) : (
              cart.map((line) => {
                const delta = line.modifiers.reduce(
                  (sum, modifier) => sum + modifier.price_delta_minor,
                  0,
                );
                return (
                  <div className="cart-line" key={line.key}>
                    <div className="cart-line-info">
                      <strong>{line.item.name}</strong>
                      {line.modifiers.length ? (
                        <small>
                          {line.modifiers
                            .map((modifier) => modifier.name)
                            .join(" · ")}
                        </small>
                      ) : null}
                      <small>
                        {money((line.item.price_minor + delta) * line.quantity)}
                      </small>
                    </div>
                    <div className="qty">
                      <button
                        type="button"
                        aria-label={`Remove one ${line.item.name}`}
                        onClick={() => changeQuantity(line.key, -1)}
                      >
                        −
                      </button>
                      <span>{line.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Add one ${line.item.name}`}
                        onClick={() => changeQuantity(line.key, 1)}
                      >
                        +
                      </button>
                    </div>
                    <select
                      className="line-seat"
                      aria-label={`Seat for ${line.item.name}`}
                      value={line.seat ?? ""}
                      onChange={(event) =>
                        updateLineSeat(
                          line.key,
                          event.target.value
                            ? Number(event.target.value)
                            : null,
                        )
                      }
                    >
                      <option value="">No seat</option>
                      {Array.from({ length: table.seats }, (_, index) => (
                        <option key={index + 1} value={index + 1}>
                          Seat {index + 1}
                        </option>
                      ))}
                    </select>
                    <input
                      className="line-note"
                      value={line.note}
                      maxLength={200}
                      placeholder="Item note (e.g. no onions)"
                      onChange={(event) =>
                        updateLineNote(line.key, event.target.value)
                      }
                    />
                  </div>
                );
              })
            )}
          </div>

          <label className="note-field">
            <span>{existingOrder ? "Note for this round" : "Order note"}</span>
            <textarea
              value={notes}
              maxLength={500}
              rows={2}
              placeholder="e.g. no onions, extra napkins"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>

          {pendingCourses.length ? (
            <label className="course-field">
              <span>Fire course</span>
              <select
                value={selectedCourse}
                onChange={(event) =>
                  setCourseToSend(event.target.value as Course | "all")
                }
              >
                <option value="all">All pending</option>
                {pendingCourses.map((course) => (
                  <option key={course} value={course}>
                    {COURSE_LABELS[course]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <div className="cart-summary">
            {existingOrder ? (
              <>
                <div>
                  <span>Existing bill</span>
                  <span>{money(existingOrder.total_minor)}</span>
                </div>
                <div>
                  <span>New items</span>
                  <span>{money(totals.totalMinor)}</span>
                </div>
                <div className="cart-total">
                  <span>Total after save</span>
                  <strong>
                    {money(existingOrder.total_minor + totals.totalMinor)}
                  </strong>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span>Subtotal</span>
                  <span>{money(totals.subtotalMinor)}</span>
                </div>
                <div>
                  <span>VAT</span>
                  <span>{money(totals.taxMinor)}</span>
                </div>
                <div className="cart-total">
                  <span>Total</span>
                  <strong>{money(totals.totalMinor)}</strong>
                </div>
              </>
            )}
          </div>

          {error ? <p className="login-error">{error}</p> : null}

          <div className="builder-actions">
            <button
              className="theme-button"
              type="button"
              disabled={submitting !== null || !cart.length}
              onClick={() => void submit("save")}
            >
              {submitting === "save"
                ? "Saving…"
                : existingOrder
                  ? "Save items"
                  : "Save order"}
            </button>
            <button
              className="btn-primary"
              type="button"
              disabled={submitting !== null || !cart.length}
              onClick={() => void submit("send")}
            >
              {submitting === "send"
                ? "Sending…"
                : existingOrder
                  ? "Send new items"
                  : "Send to kitchen"}
            </button>
          </div>
        </aside>
      </div>

      {pending ? (
        <ModifierDialog
          item={pending}
          onCancel={() => setPending(null)}
          onConfirm={(modifiers) => {
            addLine(pending, modifiers);
            setPending(null);
          }}
        />
      ) : null}
    </div>
  );
}

function TablesView({ venueId }: { venueId: string }) {
  const [floor, setFloor] = useState<Floor | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [selected, setSelected] = useState<{
    table: FloorTable;
    orderId?: string;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setError("");
    try {
      const [floorResponse, ordersResponse] = await Promise.all([
        apiFetch(`/api/floor?venue_id=${encodeURIComponent(venueId)}`, {
          credentials: "same-origin",
        }),
        apiFetch(`/api/orders?venue_id=${encodeURIComponent(venueId)}`, {
          credentials: "same-origin",
        }),
      ]);

      if (!floorResponse.ok || !ordersResponse.ok) {
        throw new Error("load failed");
      }

      setFloor((await floorResponse.json()) as Floor);
      setOrders((await ordersResponse.json()) as OrderSummary[]);
    } catch {
      setError("Could not load the floor. Check the edge server.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  useEffect(
    () =>
      subscribeOutbox((count) => {
        if (count === 0) void refresh();
      }),
    [venueId],
  );

  useEffect(() => {
    if (isHostedMode()) return;
    const source = new EventSource(
      `/api/kds/events?venue_id=${encodeURIComponent(venueId)}`,
      { withCredentials: true },
    );
    source.addEventListener("update", () => void refresh());
    return () => source.close();
  }, [venueId]);

  if (selected) {
    return (
      <OrderBuilder
        table={selected.table}
        venueId={venueId}
        existingOrderId={selected.orderId}
        floor={floor}
        orders={orders}
        onClose={() => setSelected(null)}
        onDone={(order, mode) => {
          setSelected(null);
          const suffix =
            mode === "send"
              ? "sent to kitchen"
              : mode === "move"
                ? "moved"
                : mode === "merge"
                  ? "merged"
                  : "saved";
          setNotice(`${order.number} ${suffix} · ${money(order.total_minor)}`);
          void refresh();
        }}
      />
    );
  }

  const allTables = floor?.areas.flatMap((area) => area.tables) ?? [];
  const freeTables = allTables.filter(
    (table) => table.status === "free",
  ).length;
  const occupiedTables = allTables.filter(
    (table) => table.status === "occupied",
  ).length;
  const activeOrders = orders.filter(
    (order) => order.status !== "closed" && order.status !== "voided",
  );

  function openOrder(order: OrderSummary) {
    const table = allTables.find((entry) => entry.id === order.table_id);
    if (!table) {
      setNotice("This order has no table to reopen.");
      return;
    }
    setSelected({ table, orderId: order.id });
  }

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Floor</span>
          <h1>Tables</h1>
          <p className="muted">
            Tap a free table to start an order, or an occupied table to reopen
            its tab.
          </p>
        </div>
        <div className="workspace-stats">
          <span>
            <strong>{freeTables}</strong> free
          </span>
          <span>
            <strong>{occupiedTables}</strong> occupied
          </span>
          <button
            className="theme-button"
            type="button"
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      {loading ? <p className="muted">Loading floor…</p> : null}

      {!loading && !floor?.areas.length ? (
        <section className="card empty-state">
          <h2>No tables yet</h2>
          <p className="muted">
            Add areas and tables from Settings once this venue is configured.
          </p>
        </section>
      ) : null}

      <div className="areas">
        {floor?.areas.map((area) => (
          <section className="area" key={area.id}>
            <header className="area-head">
              <h2>{area.name}</h2>
              <span>{area.tables.length} tables</span>
            </header>
            <div className="table-grid">
              {area.tables.map((table) => {
                const order = activeOrders.find(
                  (entry) => entry.table_id === table.id,
                );
                return (
                  <button
                    key={table.id}
                    type="button"
                    className={`table-card table-card--${table.status}`}
                    onClick={() => {
                      if (table.status === "occupied") {
                        if (order) {
                          setSelected({ table, orderId: order.id });
                        } else {
                          setNotice("This table has an open order.");
                        }
                        return;
                      }
                      setSelected({ table });
                    }}
                  >
                    <span className="table-name">{table.name}</span>
                    <span className="table-seats">{table.seats} seats</span>
                    <span
                      className={`table-status table-status--${table.status}`}
                    >
                      {table.status}
                    </span>
                    {order ? (
                      <span className="table-order">
                        {order.number} · {money(order.total_minor)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <section className="card open-orders">
        <header className="area-head">
          <h2>Open orders</h2>
          <span>{activeOrders.length} live</span>
        </header>
        {activeOrders.length === 0 ? (
          <p className="muted">No open orders on this venue.</p>
        ) : (
          <div className="order-list">
            {activeOrders.map((order) => (
              <button
                className="order-row order-row--button"
                key={order.id}
                type="button"
                onClick={() => openOrder(order)}
              >
                <span>
                  <strong>{order.number}</strong>
                  <small>
                    {order.table_name ?? "Takeaway"} · {order.status}
                  </small>
                </span>
                <strong>{money(order.total_minor)}</strong>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ReservationsView({ venueId }: { venueId: string }) {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [total, setTotal] = useState(0);
  const [floor, setFloor] = useState<Floor | null>(null);
  const [date, setDate] = useState(isoDay(0));
  const [status, setStatus] = useState("active");
  const [search, setSearch] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [reservationDate, setReservationDate] = useState(isoDay(0));
  const [reservationTime, setReservationTime] = useState("19:00");
  const [tableId, setTableId] = useState("");
  const [createStatus, setCreateStatus] = useState("reserved");
  const [deposit, setDeposit] = useState("0");
  const [depositMethod, setDepositMethod] = useState("cash");
  const [depositReference, setDepositReference] = useState("");
  const [depositNotes, setDepositNotes] = useState("");
  const [minimumDeposit, setMinimumDeposit] = useState(100000);
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expandedId, setExpandedId] = useState("");
  const [editingId, setEditingId] = useState("");

  const loadReservations = useCallback(async () => {
    setError("");
    try {
      const params = new URLSearchParams({ venue_id: venueId, limit: "100" });
      if (date) params.set("date", date);
      if (status !== "all") params.set("status", status);
      if (search.trim()) params.set("search", search.trim());
      const response = await apiFetch(`/api/reservations?${params.toString()}`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("reservations failed");
      setReservations((await response.json()) as Reservation[]);
      setTotal(Number(response.headers.get("X-Total-Count") ?? 0));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load reservations: ${cause.message}`
          : "Could not load reservations.",
      );
    }
  }, [date, search, status, venueId]);

  useEffect(() => {
    void loadReservations();
  }, [loadReservations]);

  useEffect(() => {
    request<Floor>(`/api/floor?venue_id=${encodeURIComponent(venueId)}`)
      .then(setFloor)
      .catch(() => undefined);
    request<VenueSettings>(
      `/api/settings?venue_id=${encodeURIComponent(venueId)}`,
    )
      .then((settings) => {
        setMinimumDeposit(settings.reservation_min_deposit_minor);
        setDeposit((current) =>
          current === "0"
            ? (settings.reservation_min_deposit_minor / 100).toFixed(2)
            : current,
        );
      })
      .catch(() => undefined);
  }, [venueId]);

  function resetForm() {
    setEditingId("");
    setGuestName("");
    setGuestPhone("");
    setGuestEmail("");
    setPartySize("2");
    setTableId("");
    setNotes("");
    setCreateStatus("reserved");
    setDeposit((minimumDeposit / 100).toFixed(2));
    setDepositMethod("cash");
    setDepositReference("");
    setDepositNotes("");
  }

  function beginEdit(reservation: Reservation) {
    setEditingId(reservation.id);
    setGuestName(reservation.guest_name);
    setGuestPhone(reservation.guest_phone ?? "");
    setGuestEmail(reservation.guest_email ?? "");
    setPartySize(String(reservation.party_size));
    setReservationDate(reservation.reservation_date);
    setReservationTime(reservation.reservation_time);
    setTableId(reservation.table_id ?? "");
    setDeposit((reservation.deposit_minor / 100).toFixed(2));
    setDepositMethod(reservation.deposit_method ?? "cash");
    setDepositReference(reservation.deposit_reference ?? "");
    setDepositNotes(reservation.deposit_notes ?? "");
    setNotes(reservation.notes ?? "");
    setExpandedId(reservation.id);
    setNotice("");
    setError("");
  }

  async function createReservation() {
    if (!guestName.trim() || !reservationDate || !reservationTime) return;
    setBusy(true);
    setError("");
    const depositMinor = toMinor(Number(deposit) || 0);
    const base = {
      guest_name: guestName.trim(),
      party_size: Math.max(1, Number(partySize) || 1),
      reservation_date: reservationDate,
      reservation_time: reservationTime,
      deposit_minor: depositMinor,
      ...(depositMinor > 0
        ? {
            deposit_method: depositMethod,
            ...(depositReference.trim()
              ? { deposit_reference: depositReference.trim() }
              : {}),
            ...(depositNotes.trim()
              ? { deposit_notes: depositNotes.trim() }
              : {}),
          }
        : {}),
    };
    try {
      if (editingId) {
        await request(`/api/reservations/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...base,
            table_id: tableId || null,
            guest_phone: guestPhone.trim() || null,
            guest_email: guestEmail.trim() || null,
            notes: notes.trim() || null,
          }),
        });
      } else {
        await request("/api/reservations", {
          method: "POST",
          body: JSON.stringify({
            venue_id: venueId,
            ...base,
            ...(tableId ? { table_id: tableId } : {}),
            ...(guestPhone.trim() ? { guest_phone: guestPhone.trim() } : {}),
            ...(guestEmail.trim() ? { guest_email: guestEmail.trim() } : {}),
            status: createStatus,
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          }),
        });
      }
      setNotice(editingId ? "Reservation updated." : "Reservation saved.");
      resetForm();
      await loadReservations();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message === "reservation_conflict"
            ? "That table already has a reservation close to this time."
            : cause.message === "party_exceeds_table_capacity"
              ? "The party is larger than the selected table."
              : cause.message === "deposit_required"
                ? `A deposit of at least ${money(minimumDeposit)} is required to confirm this table reservation.`
                : cause.message === "deposit_below_minimum"
                  ? `The deposit must be at least ${money(minimumDeposit)}.`
                  : `Reservation failed: ${cause.message}`
          : "Reservation failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(reservation: Reservation, next: string) {
    setError("");
    try {
      await request(`/api/reservations/${reservation.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setNotice(`${reservation.guest_name} marked ${next.replace("_", " ")}.`);
      await loadReservations();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Status update failed: ${cause.message}`
          : "Status update failed.",
      );
    }
  }

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Front of house</span>
          <h1>Reservations</h1>
          <p className="muted">
            Book tables without occupying them. Reserved tables appear
            distinctly on the floor plan.
          </p>
        </div>
        <div className="workspace-stats">
          <span>
            <strong>{total}</strong> matching
          </span>
          <button className="theme-button" type="button" onClick={() => void loadReservations()}>
            Refresh
          </button>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? (
        <p className="danger-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="bill-grid">
        <section className="card bill-card">
          <header className="area-head">
            <h2>{editingId ? "Edit reservation" : "New reservation"}</h2>
            <span>
              {editingId
                ? `Editing ${guestName || "reservation"}`
                : "walk-in, phone or website"}
            </span>
          </header>
          <div className="reservation-form">
            <label>
              <span>Guest name</span>
              <input
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                placeholder="Guest name"
              />
            </label>
            <label>
              <span>Party size</span>
              <input
                type="number"
                min={1}
                max={100}
                value={partySize}
                onChange={(event) => setPartySize(event.target.value)}
              />
            </label>
            <label>
              <span>Phone</span>
              <input
                value={guestPhone}
                onChange={(event) => setGuestPhone(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <label>
              <span>Email</span>
              <input
                type="email"
                value={guestEmail}
                onChange={(event) => setGuestEmail(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <label>
              <span>Date</span>
              <input
                type="date"
                value={reservationDate}
                min={isoDay(0)}
                onChange={(event) => setReservationDate(event.target.value)}
              />
            </label>
            <label>
              <span>Time</span>
              <input
                type="time"
                value={reservationTime}
                onChange={(event) => setReservationTime(event.target.value)}
              />
            </label>
            <label>
              <span>Table</span>
              <select
                value={tableId}
                onChange={(event) => setTableId(event.target.value)}
              >
                <option value="">No table yet</option>
                {floor?.areas.map((area) => (
                  <optgroup key={area.id} label={area.name}>
                    {area.tables.map((table) => (
                      <option key={table.id} value={table.id}>
                        {table.name} · {table.seats} seats
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select
                value={createStatus}
                disabled={Boolean(editingId)}
                onChange={(event) => setCreateStatus(event.target.value)}
              >
                <option value="reserved">Reserved</option>
                <option value="confirmed">Confirmed</option>
              </select>
            </label>
            {tableId || createStatus === "confirmed" || deposit !== "0" ? (
              <>
                <label>
                  <span>Deposit (KES)</span>
                  <input
                    type="number"
                    min={minimumDeposit / 100}
                    step={0.01}
                    value={deposit}
                    onChange={(event) => setDeposit(event.target.value)}
                  />
                  <small className="muted">
                    Minimum {money(minimumDeposit)}
                  </small>
                </label>
                <label>
                  <span>Payment method</span>
                  <select
                    value={depositMethod}
                    onChange={(event) => setDepositMethod(event.target.value)}
                  >
                    <option value="cash">Cash</option>
                    <option value="mpesa_manual">M-Pesa manual</option>
                    <option value="mpesa_stk">M-Pesa STK</option>
                    <option value="pdq_card">Card</option>
                  </select>
                </label>
                <label>
                  <span>Payment proof / reference</span>
                  <input
                    value={depositReference}
                    onChange={(event) =>
                      setDepositReference(event.target.value)
                    }
                    placeholder="M-Pesa code, receipt or card reference"
                  />
                </label>
                <label>
                  <span>Deposit notes</span>
                  <input
                    value={depositNotes}
                    onChange={(event) => setDepositNotes(event.target.value)}
                    placeholder="Optional explanation for a higher deposit"
                  />
                </label>
              </>
            ) : null}
            <label className="reservation-notes">
              <span>Notes</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Occasion, accessibility, seating preference..."
              />
            </label>
          </div>
          <div className="builder-actions">
            <button
              className="btn-primary"
              type="button"
              disabled={busy || !guestName.trim()}
              onClick={() => void createReservation()}
            >
              {busy
                ? "Saving..."
                : editingId
                  ? "Save changes"
                  : "Create reservation"}
            </button>
            {editingId ? (
              <button
                className="theme-button"
                type="button"
                disabled={busy}
                onClick={resetForm}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </section>

        <section className="card bill-card">
          <header className="area-head">
            <h2>Reservation book</h2>
            <span>{reservations.length} shown</span>
          </header>
          <div className="booking-toolbar reservation-filters">
            <label>
              <span>Date</span>
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <label>
              <span>Status</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="active">Active</option>
                <option value="all">All</option>
                <option value="reserved">Reserved</option>
                <option value="confirmed">Confirmed</option>
                <option value="arrived">Arrived</option>
                <option value="seated">Seated</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_show">No-show</option>
                <option value="expired">Expired</option>
              </select>
            </label>
            <label>
              <span>Search</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Guest, phone, table..."
              />
            </label>
          </div>
          {reservations.length === 0 ? (
            <p className="muted">No reservations match this view.</p>
          ) : (
            <div className="reservation-list">
              {reservations.map((reservation) => (
                <article className="reservation-card" key={reservation.id}>
                  <div className="reservation-card-head">
                    <div>
                      <strong>{reservation.guest_name}</strong>
                      <span>
                        {reservation.reservation_date} · {reservation.reservation_time} ·{" "}
                        {reservation.party_size} guest
                        {reservation.party_size === 1 ? "" : "s"}
                      </span>
                    </div>
                    <span className={`status-badge status-badge--${reservation.status}`}>
                      {reservation.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="room-card-meta">
                    <span>
                      {reservation.table_name ?? "No table"}
                      {reservation.area_name ? ` · ${reservation.area_name}` : ""}
                    </span>
                    {reservation.guest_phone ? <span>{reservation.guest_phone}</span> : null}
                    {reservation.guest_email ? <span>{reservation.guest_email}</span> : null}
                  </div>
                  <small>
                    Deposit {money(reservation.deposit_minor)} ·{" "}
                    {reservation.deposit_status.replace("_", " ")}
                    {reservation.cancellation_penalty_minor > 0
                      ? ` · penalty ${money(reservation.cancellation_penalty_minor)}`
                      : ""}
                  </small>
                  {reservation.notes ? <small>{reservation.notes}</small> : null}
                  <div className="room-actions">
                    {reservation.status === "reserved" ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void updateStatus(reservation, "confirmed")}
                      >
                        Confirm
                      </button>
                    ) : null}
                    {["reserved", "confirmed"].includes(reservation.status) ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void updateStatus(reservation, "arrived")}
                      >
                        Arrived
                      </button>
                    ) : null}
                    {["reserved", "confirmed", "arrived"].includes(reservation.status) ? (
                      <button
                        className="btn-primary"
                        type="button"
                        onClick={() => void updateStatus(reservation, "seated")}
                      >
                        Seat
                      </button>
                    ) : null}
                    {["reserved", "confirmed", "arrived"].includes(reservation.status) ? (
                      <>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => beginEdit(reservation)}
                        >
                          Edit
                        </button>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => void updateStatus(reservation, "no_show")}
                        >
                          No-show
                        </button>
                        <button
                          className="btn-danger"
                          type="button"
                          onClick={() => void updateStatus(reservation, "cancelled")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : null}
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() =>
                        setExpandedId(expandedId === reservation.id ? "" : reservation.id)
                      }
                    >
                      {expandedId === reservation.id ? "Hide" : "Details"}
                    </button>
                  </div>
                  {expandedId === reservation.id ? (
                    <dl className="reservation-detail">
                      <div>
                        <dt>Reservation ID</dt>
                        <dd>{reservation.id}</dd>
                      </div>
                      <div>
                        <dt>Created</dt>
                        <dd>{new Date(reservation.created_at).toLocaleString("en-KE")}</dd>
                      </div>
                      <div>
                        <dt>Updated</dt>
                        <dd>{new Date(reservation.updated_at).toLocaleString("en-KE")}</dd>
                      </div>
                      <div>
                        <dt>Deposit history</dt>
                        <dd>
                          {(reservation.payments ?? []).length === 0 ? (
                            "No transactions."
                          ) : (
                            <div className="transaction-history">
                              {reservation.payments.map((payment) => (
                                <div key={payment.id}>
                                  <span>
                                    {payment.kind} · {payment.method}
                                    {payment.reference
                                      ? ` · ${payment.reference}`
                                      : ""}
                                  </span>
                                  <strong>
                                    {money(payment.amount_minor)}
                                  </strong>
                                  <small>
                                    {new Date(payment.created_at).toLocaleString(
                                      "en-KE",
                                    )}{" "}
                                    · {payment.created_by_name ?? "System"}
                                  </small>
                                </div>
                              ))}
                            </div>
                          )}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ActivityView({ venueId }: { venueId: string }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("all");
  const [entityType, setEntityType] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    async (append = false) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          venue_id: venueId,
          limit: "100",
          offset: String(append ? events.length : 0),
        });
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (status !== "all") params.set("status", status);
        if (entityType) params.set("entity_type", entityType);
        if (search.trim()) params.set("search", search.trim());
        const response = await apiFetch(`/api/audit?${params.toString()}`, {
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("audit failed");
        const rows = (await response.json()) as AuditEvent[];
        setEvents((current) => (append ? [...current, ...rows] : rows));
        setTotal(Number(response.headers.get("X-Total-Count") ?? rows.length));
      } catch (cause) {
        setError(
          cause instanceof Error
            ? `Could not load activity: ${cause.message}`
            : "Could not load activity.",
        );
      } finally {
        setLoading(false);
      }
    },
    [entityType, events.length, from, search, status, to, venueId],
  );

  useEffect(() => {
    void load(false);
  }, [from, to, status, entityType, search, venueId]);

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Controls</span>
          <h1>Activity</h1>
          <p className="muted">
            Append-only audit history for orders, rooms, bookings, stock,
            staff, settings and failed sensitive actions.
          </p>
        </div>
        <div className="workspace-stats">
          <span>
            <strong>{events.length}</strong> of {total}
          </span>
          <button className="theme-button" type="button" onClick={() => void load(false)}>
            Refresh
          </button>
        </div>
      </header>

      {error ? (
        <p className="danger-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="card bill-card">
        <div className="booking-toolbar activity-filters">
          <label>
            <span>From</span>
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <label>
            <span>Result</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All</option>
              <option value="success">Successful</option>
              <option value="failed">Failed</option>
            </select>
          </label>
          <label>
            <span>Entity</span>
            <select
              value={entityType}
              onChange={(event) => setEntityType(event.target.value)}
            >
              <option value="">All entities</option>
              <option value="order">Orders</option>
              <option value="booking">Bookings</option>
              <option value="room">Rooms</option>
              <option value="table">Tables</option>
              <option value="menu">Menu</option>
              <option value="stock">Stock</option>
              <option value="staff">Staff</option>
              <option value="shift">Shifts</option>
              <option value="payment">Payments</option>
              <option value="settings">Settings</option>
              <option value="system">System</option>
            </select>
          </label>
          <label>
            <span>Search</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Action, path or details..."
            />
          </label>
        </div>

        {events.length === 0 ? (
          <p className="muted">{loading ? "Loading activity..." : "No activity for this filter."}</p>
        ) : (
          <div className="audit-list">
            {events.map((event) => (
              <details className="audit-row" key={event.id}>
                <summary>
                  <span className={`audit-dot audit-dot--${event.success ? "ok" : "failed"}`} />
                  <span className="audit-summary">
                    <strong>{event.action}</strong>
                    <small>
                      {event.actor_name ?? "System"} ·{" "}
                      {new Date(event.created_at).toLocaleString("en-KE")} ·{" "}
                      {event.status_code}
                    </small>
                  </span>
                  <span className="audit-entity">
                    {event.entity_type ?? "action"}
                    {event.entity_id ? ` · ${event.entity_id}` : ""}
                  </span>
                </summary>
                <AuditDetails details={event.details} />
              </details>
            ))}
          </div>
        )}
        {events.length < total ? (
          <button
            className="theme-button"
            type="button"
            disabled={loading}
            onClick={() => void load(true)}
          >
            {loading ? "Loading..." : "Load more"}
          </button>
        ) : null}
      </section>
    </div>
  );
}

function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function AuditDetails({ details }: { details: string | null }) {
  if (!details) return <p className="muted">No request details.</p>;
  let parsed: Record<string, unknown> | null = null;
  try {
    const value = JSON.parse(details) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      parsed = value as Record<string, unknown>;
    }
  } catch {
    return <pre>{details}</pre>;
  }
  if (!parsed) return <pre>{details}</pre>;

  const changes =
    parsed.changes && typeof parsed.changes === "object"
      ? (parsed.changes as Record<
          string,
          { before?: unknown; after?: unknown }
        >)
      : null;
  const before =
    parsed.before && typeof parsed.before === "object"
      ? (parsed.before as Record<string, unknown>)
      : null;
  const after =
    parsed.after && typeof parsed.after === "object"
      ? (parsed.after as Record<string, unknown>)
      : null;
  const fallbackChanges: Record<string, { before?: unknown; after?: unknown }> =
    changes ??
    (before || after
      ? Object.fromEntries(
          [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
            .filter(
              (key) =>
                JSON.stringify((before ?? {})[key]) !==
                JSON.stringify((after ?? {})[key]),
            )
            .map((key) => [
              key,
              { before: (before ?? {})[key], after: (after ?? {})[key] },
            ]),
        )
      : {});
  const fields = Object.entries(fallbackChanges);
  const rest = Object.fromEntries(
    Object.entries(parsed).filter(
      ([key]) => !["changes", "before", "after"].includes(key),
    ),
  );

  return (
    <div className="audit-details">
      {fields.length ? (
        <table className="audit-changes">
          <thead>
            <tr>
              <th>Field</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([field, change]) => (
              <tr key={field}>
                <td>{field.replaceAll("_", " ")}</td>
                <td>{formatAuditValue(change.before)}</td>
                <td>{formatAuditValue(change.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">No field changes recorded.</p>
      )}
      {Object.keys(rest).length ? (
        <details className="audit-raw">
          <summary>Request metadata</summary>
          <dl>
            {Object.entries(rest).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{formatAuditValue(value)}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  );
}

function BillView({
  venueId,
  venueName,
  tenantName,
  role,
  appMode,
}: {
  venueId: string;
  venueName: string;
  tenantName: string;
  role: Role;
  appMode: AppMode;
}) {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [jobs, setJobs] = useState<PrintJobSummary[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [tipMajor, setTipMajor] = useState("0");
  const [tipEnabled, setTipEnabled] = useState(false);
  const [levyBps, setLevyBps] = useState(0);
  const [splitCount, setSplitCount] = useState(1);
  const [splitMode, setSplitMode] = useState<"even" | "seat" | "item">(
    "even",
  );
  const [voidReason, setVoidReason] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [report, setReport] = useState<ReconciliationRow[]>([]);
  const [payMethod, setPayMethod] = useState("cash");
  const [payAmount, setPayAmount] = useState("0");
  const [mpesaRef, setMpesaRef] = useState("");
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [pdqMode, setPdqMode] = useState("standalone");
  const [approvalCode, setApprovalCode] = useState("");
  const [reverseReason, setReverseReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [outboxTick, setOutboxTick] = useState(0);

  useEffect(
    () => subscribeOutbox(() => setOutboxTick((tick) => tick + 1)),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const canReadReport = ["owner", "manager", "cashier"].includes(role);
        const [
          ordersResponse,
          jobsResponse,
          paymentsResponse,
          reportResponse,
          settingsResponse,
        ] = await Promise.all([
          apiFetch(`/api/orders?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          apiFetch(`/api/print/jobs?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          apiFetch(`/api/payments?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          canReadReport
            ? apiFetch(
                `/api/payments/reconciliation?venue_id=${encodeURIComponent(venueId)}`,
                { credentials: "same-origin" },
              )
            : Promise.resolve(null),
          apiFetch(`/api/settings?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
        ]);
        if (
          !ordersResponse.ok ||
          !jobsResponse.ok ||
          !paymentsResponse.ok ||
          (reportResponse && !reportResponse.ok)
        ) {
          throw new Error("billing load failed");
        }
        const data = (await ordersResponse.json()) as OrderSummary[];
        const printJobs = (await jobsResponse.json()) as PrintJobSummary[];
        const paymentRows = (await paymentsResponse.json()) as Payment[];
        const reportRows = reportResponse
          ? ((await reportResponse.json()) as ReconciliationRow[])
          : [];
        if (settingsResponse.ok) {
          const settings = (await settingsResponse.json()) as VenueSettings;
          setTipEnabled(settings.tip_enabled);
          setLevyBps(settings.catering_levy_bps);
        }
        if (cancelled) return;
        setOrders(
          data.filter(
            (entry) => entry.status !== "closed" && entry.status !== "voided",
          ),
        );
        setJobs(printJobs);
        setPayments(paymentRows);
        setReport(reportRows);
      } catch {
        if (!cancelled) setError("Could not load open bills.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [venueId, notice, outboxTick]);

  useEffect(() => {
    const open = Boolean(order && order.status === "open");
    setBillOpen(open);
    return () => setBillOpen(false);
  }, [order?.id, order?.status]);

  useEffect(() => {
    if (!selectedId) {
      setOrder(null);
      return;
    }
    let cancelled = false;
    async function loadOrder() {
      try {
        const response = await apiFetch(
          `/api/orders/${encodeURIComponent(selectedId)}`,
          { credentials: "same-origin" },
        );
        if (!response.ok) throw new Error("order failed");
        const data = (await response.json()) as Order;
        if (!cancelled) setOrder(data);
      } catch {
        if (!cancelled) setError("Could not load the bill.");
      }
    }
    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [selectedId, notice, outboxTick]);

  const bill = useMemo(() => {
    if (!order) return null;
    return billTotals(
      order.items.map((item) => ({
        id: item.id,
        totalMinor: item.line_total_minor,
        taxRate: item.tax_rate,
      })),
      {
        discountMinor: order.discount_minor,
        discountPercent,
        tipMinor: tipEnabled ? toMinor(Number(tipMajor) || 0) : 0,
        levyBps,
      },
    );
  }, [order, discountPercent, tipMajor, tipEnabled, levyBps]);

  const orderPayments = useMemo(
    () => payments.filter((payment) => payment.order_id === order?.id),
    [payments, order?.id],
  );
  const billMix = useMemo(
    () =>
      ["cash", "mpesa_manual", "mpesa_stk", "pdq_card"].map((method) => {
        const rows = orderPayments.filter((payment) => payment.method === method);
        return {
          method,
          captured_minor: rows
            .filter((payment) => payment.status === "confirmed")
            .reduce((sum, payment) => sum + payment.amount_minor, 0),
          pending_minor: rows
            .filter((payment) => payment.status === "pending")
            .reduce((sum, payment) => sum + payment.amount_minor, 0),
        };
      }),
    [orderPayments],
  );
  const canSeeVenueMix = ["owner", "manager", "cashier"].includes(role);
  const canTakePayment = ["owner", "manager", "cashier"].includes(role);
  const canCancelPayment = ["owner", "manager", "cashier"].includes(role);
  const outstanding = order
    ? outstandingMinor(
        order.total_minor,
        orderPayments.map((payment) => ({
          status: payment.status as "confirmed" | "pending" | "reversed",
          amount_minor: payment.amount_minor,
        })),
      )
    : 0;

  useEffect(() => {
    if (order) setPayAmount((outstanding / 100).toFixed(2));
  }, [order?.id, outstanding]);

  const receiptText = useMemo(() => {
    if (!order || !bill) return "";
    return formatReceiptText({
      venueName: `${tenantName} · ${venueName}`,
      orderNumber: order.number,
      table: orders.find((entry) => entry.id === order.id)?.table_name ?? null,
      lines: order.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        totalMinor: item.line_total_minor,
        modifiers: item.modifiers.map((modifier) => modifier.name),
      })),
      bill,
    });
  }, [order, bill, orders, tenantName, venueName]);

  function printReceipt(kickDrawer: boolean) {
    if (!order) return;
    enqueueOutbox({
      url: "/api/print/receipt",
      body: {
        order_id: order.id,
        discount_percent: discountPercent,
        tip_minor: tipEnabled ? toMinor(Number(tipMajor) || 0) : 0,
        kick_drawer: kickDrawer,
        idempotency_key: crypto.randomUUID(),
      },
    });
    setNotice(kickDrawer ? "Receipt queued with drawer kick." : "Receipt queued.");
  }

  function retryPrint(jobId: string) {
    enqueueOutbox({
      url: `/api/print/jobs/${jobId}/retry`,
      body: {},
    });
    setNotice("Print retry queued.");
  }

  function voidOrder() {
    if (!order || voidReason.trim().length < 3) return;
    enqueueOutbox({
      url: `/api/orders/${order.id}/status`,
      body: {
        status: "voided",
        reason: voidReason.trim(),
        idempotency_key: crypto.randomUUID(),
      },
    });
    setNotice(`${order.number} void queued.`);
    setVoidReason("");
  }

  function applyDiscount() {
    if (!order || discountReason.trim().length < 3) return;
    const amount = Math.round((order.total_minor * discountPercent) / 100);
    if (amount <= 0) {
      setError("Enter a discount percentage.");
      return;
    }
    enqueueOutbox({
      url: `/api/orders/${order.id}/discount`,
      body: {
        discount_minor: amount,
        reason: discountReason.trim(),
        idempotency_key: crypto.randomUUID(),
      },
    });
    setNotice("Discount queued.");
    setDiscountReason("");
    setDiscountPercent(0);
    setError("");
  }

  function recordPayment() {
    if (!order) return;
    const amountMinor = toMinor(Number(payAmount) || 0);
    if (amountMinor <= 0) {
      setError("Enter a payment amount.");
      return;
    }
    if (payMethod === "mpesa_manual" && mpesaRef.trim().length < 6) {
      setError("Enter the M-Pesa receipt code.");
      return;
    }
    if (payMethod === "mpesa_stk" && mpesaPhone.trim().length < 9) {
      setError("Enter the customer's M-Pesa phone.");
      return;
    }
    if (payMethod === "pdq_card" && approvalCode.trim().length < 3) {
      setError("Enter the PDQ approval code or RRN.");
      return;
    }

    const body: Record<string, unknown> = {
      order_id: order.id,
      method: payMethod,
      amount_minor: amountMinor,
      tip_minor:
        tipEnabled && orderPayments.length === 0
          ? toMinor(Number(tipMajor) || 0)
          : 0,
      idempotency_key: crypto.randomUUID(),
    };
    if (payMethod === "mpesa_manual") {
      body.mpesa = { reference: mpesaRef.trim() };
    }
    if (payMethod === "mpesa_stk") {
      body.mpesa = { phone: mpesaPhone.trim() };
    }
    if (payMethod === "pdq_card") {
      body.pdq = {
        mode: pdqMode,
        approval_code: approvalCode.trim(),
      };
    }

    enqueueOutbox({ url: "/api/payments", body });
    setNotice("Payment sent. The list refreshes when the server confirms it.");
    void flushOutbox();
    setMpesaRef("");
    setMpesaPhone("");
    setApprovalCode("");
    setError("");
  }

  function updatePayment(
    payment: Payment,
    action: "confirmed" | "cancelled" | "reversed",
  ) {
    if (action === "reversed" && reverseReason.trim().length < 3) {
      setError("Enter a reversal reason of at least 3 characters.");
      return;
    }
    const endpoint =
      action === "confirmed"
        ? "confirm"
        : action === "cancelled"
          ? "cancel"
          : "reverse";
    const body =
      action === "reversed" ? { reason: reverseReason.trim() } : {};
    setError("");
    enqueueOutbox({ url: `/api/payments/${payment.id}/${endpoint}`, body });
    setNotice(`${action} queued.`);
    if (action === "reversed") setReverseReason("");
    void flushOutbox();
  }

  const splitRows = useMemo(() => {
    if (!order || !bill) return [];
    if (splitMode === "even") {
      return splitBill(bill.payableMinor, Math.max(1, splitCount)).map(
        (amountMinor, index) => ({
          key: `even-${index}`,
          label: `Split ${index + 1}`,
          amountMinor,
        }),
      );
    }

    const lineInput = (item: Order["items"][number]) => ({
      id: item.id,
      totalMinor: item.line_total_minor,
      taxRate: item.tax_rate,
    });
    const groups =
      splitMode === "seat"
        ? [...new Set(order.items.map((item) => item.seat))]
            .sort((a, b) => (a ?? 0) - (b ?? 0))
            .map((seat) => ({
              key: `seat-${seat ?? "none"}`,
              label: seat ? `Seat ${seat}` : "Unassigned",
              lines: order.items
                .filter((item) => item.seat === seat)
                .map(lineInput),
            }))
        : order.items.map((item) => ({
            key: item.id,
            label: `${item.quantity}× ${item.name}`,
            lines: [lineInput(item)],
          }));
    const parts = splitBillByGroups(groups, {
      discountMinor: order.discount_minor,
      discountPercent,
      tipMinor: tipEnabled ? toMinor(Number(tipMajor) || 0) : 0,
      levyBps,
    });

    return parts.map((part, index) => ({
      key: part.key,
      label: groups[index]?.label ?? part.key,
      amountMinor: part.payableMinor,
    }));
  }, [
    order,
    bill,
    splitMode,
    splitCount,
    discountPercent,
    tipMajor,
    tipEnabled,
    levyBps,
  ]);
  const canVoid = role === "owner" || role === "manager";

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Billing</span>
          <h1>Bill</h1>
          <p className="muted">
            Apply discounts, split the bill and queue a receipt.
          </p>
        </div>
        <select
          className="bill-select"
          value={selectedId}
          onChange={(event) => setSelectedId(event.target.value)}
        >
          <option value="">Choose an open bill</option>
          {orders.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.number} · {entry.table_name ?? "Takeaway"} ·{" "}
              {money(entry.total_minor)}
            </option>
          ))}
        </select>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      {!order || !bill ? (
        <section className="card empty-state">
          <h2>No bill selected</h2>
          <p className="muted">Choose an open bill to see totals and splits.</p>
        </section>
      ) : (
        <div className="bill-grid">
          <section className="card bill-card">
            <header className="area-head">
              <h2>{order.number}</h2>
              <span>{order.table_id ? "Table" : "Takeaway"}</span>
            </header>
            <div className="bill-controls">
              <label>
                <span>Discount %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={discountPercent}
                  onChange={(event) =>
                    setDiscountPercent(Math.max(0, Number(event.target.value) || 0))
                  }
                />
              </label>
              {tipEnabled ? (
                <label>
                  <span>Tip (KES, first payment)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={tipMajor}
                    onChange={(event) => setTipMajor(event.target.value)}
                  />
                </label>
              ) : null}
              <label>
                <span>Split by</span>
                <select
                  value={splitMode}
                  onChange={(event) =>
                    setSplitMode(
                      event.target.value as "even" | "seat" | "item",
                    )
                  }
                >
                  <option value="even">Evenly</option>
                  <option value="seat">Seat</option>
                  <option value="item">Item</option>
                </select>
              </label>
              {splitMode === "even" ? (
                <label>
                  <span>Splits</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={splitCount}
                    onChange={(event) =>
                      setSplitCount(
                        Math.max(1, Number(event.target.value) || 1),
                      )
                    }
                  />
                </label>
              ) : null}
            </div>
            {canVoid ? (
              <div className="void-controls">
                <input
                  value={discountReason}
                  placeholder="Discount reason"
                  onChange={(event) => setDiscountReason(event.target.value)}
                />
                <button
                  className="theme-button"
                  type="button"
                  disabled={discountReason.trim().length < 3}
                  onClick={applyDiscount}
                >
                  Apply discount
                </button>
              </div>
            ) : null}
            <div className="cart-summary bill-summary">
              <div>
                <span>Gross</span>
                <span>{money(bill.grossMinor)}</span>
              </div>
              <div>
                <span>Discount</span>
                <span>-{money(bill.discountMinor)}</span>
              </div>
              <div>
                <span>VAT</span>
                <span>{money(bill.taxMinor)}</span>
              </div>
              {levyBps > 0 ? (
                <div>
                  <span>Catering levy ({levyBps / 100}%)</span>
                  <span>{money(bill.levyMinor)}</span>
                </div>
              ) : null}
              {tipEnabled ? (
                <div>
                  <span>Tip</span>
                  <span>{money(bill.tipMinor)}</span>
                </div>
              ) : null}
              <div className="cart-total">
                <span>Payable</span>
                <strong>{money(bill.payableMinor)}</strong>
              </div>
            </div>
            <div className="split-list">
              {splitRows.map((part) => (
                <div key={part.key}>
                  <span>{part.label}</span>
                  <strong>{money(part.amountMinor)}</strong>
                </div>
              ))}
            </div>
            <div className="payment-section">
              <div className="cart-section-label">
                <span>Payment</span>
                <strong>{money(outstanding)} outstanding</strong>
              </div>
              {canTakePayment ? (
              <div className="payment-form">
                <label>
                  <span>Method</span>
                  <select
                    value={payMethod}
                    onChange={(event) => setPayMethod(event.target.value)}
                  >
                    <option value="cash">Cash</option>
                    <option value="mpesa_manual">M-Pesa manual</option>
                    <option value="mpesa_stk">M-Pesa STK</option>
                    <option value="pdq_card">PDQ card</option>
                  </select>
                </label>
                <label>
                  <span>Amount (KES)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={payAmount}
                    onChange={(event) => setPayAmount(event.target.value)}
                  />
                </label>
                {payMethod === "mpesa_manual" ? (
                  <label>
                    <span>Receipt code</span>
                    <input
                      value={mpesaRef}
                      onChange={(event) => setMpesaRef(event.target.value)}
                    />
                  </label>
                ) : null}
                {payMethod === "mpesa_stk" ? (
                  <label>
                    <span>Phone</span>
                    <input
                      value={mpesaPhone}
                      onChange={(event) => setMpesaPhone(event.target.value)}
                    />
                  </label>
                ) : null}
                {payMethod === "pdq_card" ? (
                  <>
                    <label>
                      <span>Mode</span>
                      <select
                        value={pdqMode}
                        onChange={(event) => setPdqMode(event.target.value)}
                      >
                        <option value="standalone">Standalone</option>
                        <option value="semi_integrated">Semi-integrated</option>
                        <option value="integrated">Integrated</option>
                      </select>
                    </label>
                    <label>
                      <span>Approval / RRN</span>
                      <input
                        value={approvalCode}
                        onChange={(event) => setApprovalCode(event.target.value)}
                      />
                    </label>
                  </>
                ) : null}
                <button
                  className="btn-primary"
                  type="button"
                  onClick={recordPayment}
                >
                  Record payment
                </button>
              </div>
              ) : (
                <p className="muted">
                  Ask a cashier, manager or owner to record payments.
                </p>
              )}

              <div className="payment-list">
                {orderPayments.length === 0 ? (
                  <p className="muted">No payments recorded yet.</p>
                ) : (
                  orderPayments.map((payment) => (
                    <div className="payment-row" key={payment.id}>
                      <span>
                        <strong>{payment.method}</strong>
                        <small>
                          {payment.status}
                          {payment.provider_ref ? ` · ${payment.provider_ref}` : ""}
                        </small>
                      </span>
                      <strong>{money(payment.amount_minor)}</strong>
                      {payment.status === "pending" ? (
                        <>
                          {canVoid ? (
                            <button
                              className="theme-button"
                              type="button"
                              onClick={() => updatePayment(payment, "confirmed")}
                            >
                              Confirm
                            </button>
                          ) : null}
                          {canCancelPayment ? (
                            <button
                              className="theme-button"
                              type="button"
                              onClick={() => updatePayment(payment, "cancelled")}
                            >
                              Cancel
                            </button>
                          ) : null}
                        </>
                      ) : null}
                      {payment.status === "confirmed" && canVoid ? (
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => updatePayment(payment, "reversed")}
                        >
                          Reverse
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              {canVoid ? (
                <div className="void-controls">
                  <input
                    value={reverseReason}
                    placeholder="Reason for reversal"
                    onChange={(event) => setReverseReason(event.target.value)}
                  />
                </div>
              ) : null}

              <div className="reconciliation">
                <span className="eyebrow">This bill</span>
                {billMix.map((row) => (
                  <div key={row.method}>
                    <span>{row.method.replaceAll("_", " ")}</span>
                    <span>
                      {money(row.captured_minor)} captured ·{" "}
                      {money(row.pending_minor)} pending
                    </span>
                  </div>
                ))}
              </div>

              {canSeeVenueMix ? (
                <div className="reconciliation">
                  <span className="eyebrow">Venue payment mix (all tables)</span>
                  {report.map((row) => (
                    <div key={row.method}>
                      <span>{row.method.replaceAll("_", " ")}</span>
                      <span>
                        {money(row.captured_minor)} captured ·{" "}
                        {money(row.pending_minor)} pending
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {appMode === "edge" ? (
              <div className="builder-actions">
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => printReceipt(false)}
                >
                  Print receipt
                </button>
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => printReceipt(true)}
                >
                  Print + drawer
                </button>
              </div>
            ) : (
              <p className="muted">Printing and cash drawer are disabled in the hosted demo.</p>
            )}
            {canVoid ? (
              <div className="void-controls">
                <input
                  value={voidReason}
                  placeholder="Void reason"
                  onChange={(event) => setVoidReason(event.target.value)}
                />
                <button
                  className="theme-button"
                  type="button"
                  disabled={voidReason.trim().length < 3}
                  onClick={voidOrder}
                >
                  Void order
                </button>
              </div>
            ) : null}

            {appMode === "edge" &&
            jobs.some((job) => job.status === "failed") ? (
              <div className="print-failures">
                <span className="eyebrow">Print failures</span>
                {jobs
                  .filter((job) => job.status === "failed")
                  .map((job) => (
                    <div key={job.id}>
                      <span>
                        {job.error ?? "print_failed"} · {job.attempts} attempts
                      </span>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => retryPrint(job.id)}
                      >
                        Retry
                      </button>
                    </div>
                  ))}
              </div>
            ) : null}
          </section>

          <section className="card receipt-preview">
            <header className="area-head">
              <h2>Receipt</h2>
              <span>80mm</span>
            </header>
            <pre>{receiptText}</pre>
          </section>
        </div>
      )}
    </div>
  );
}

function KdsView({ venueId }: { venueId: string }) {
  const [stations, setStations] = useState<Station[]>([]);
  const [stationId, setStationId] = useState("");
  const [tickets, setTickets] = useState<KdsTicket[]>([]);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"open" | "closed" | "all">("open");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [numberFilter, setNumberFilter] = useState("");

  async function refresh() {
    try {
      const params = new URLSearchParams({ venue_id: venueId, view });
      if (stationId) params.set("station_id", stationId);
      if (statusFilter) params.set("status", statusFilter);
      if (dateFilter) params.set("date", dateFilter);
      if (numberFilter.trim()) params.set("number", numberFilter.trim());
      const response = await apiFetch(`/api/kds/tickets?${params.toString()}`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(`tickets failed (${response.status})`);
      setTickets((await response.json()) as KdsTicket[]);
      setNotice("");
    } catch (cause) {
      setNotice(
        cause instanceof Error
          ? `Could not load tickets: ${cause.message}`
          : "Could not load tickets.",
      );
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadStations() {
      try {
        const response = await apiFetch(
          `/api/stations?venue_id=${encodeURIComponent(venueId)}`,
          { credentials: "same-origin" },
        );
        if (!response.ok) throw new Error("stations failed");
        const data = (await response.json()) as Station[];
        if (cancelled) return;
        setStations(data);
      } catch {
        if (!cancelled) setNotice("Could not load stations.");
      }
    }
    void loadStations();
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  useEffect(() => {
    void refresh();
    const source = new EventSource(
      `/api/kds/events?venue_id=${encodeURIComponent(venueId)}${stationId ? `&station_id=${encodeURIComponent(stationId)}` : ""}`,
      { withCredentials: true },
    );
    source.addEventListener("update", () => void refresh());
    return () => source.close();
  }, [venueId, stationId, view, statusFilter, dateFilter, numberFilter]);

  function nextStatus(status: string): string | null {
    if (status === "open" || status === "sent") return "preparing";
    if (status === "preparing") return "ready";
    if (status === "ready") return "served";
    return null;
  }

  function bump(ticket: KdsTicket) {
    const next = nextStatus(ticket.status);
    if (!next) return;
    enqueueOutbox({
      url: `/api/orders/${ticket.id}/status`,
      body: { status: next, idempotency_key: crypto.randomUUID() },
    });
    setNotice(`${ticket.number} moved to ${next}.`);
  }

  function reprint(ticket: KdsTicket) {
    if (!stationId) return;
    enqueueOutbox({
      url: "/api/print/kitchen",
      body: {
        order_id: ticket.id,
        station_id: stationId,
        idempotency_key: crypto.randomUUID(),
      },
    });
    setNotice(`${ticket.number} reprint queued.`);
  }

  const selected = stations.find((station) => station.id === stationId);

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Kitchen display</span>
          <h1>{selected?.name ?? "All stations"}</h1>
          <p className="muted">
            {view === "closed"
              ? "Completed kitchen tickets. Served orders no longer clutter the active board."
              : "Live active tickets. Served orders move to Closed automatically."}
          </p>
        </div>
        <select
          className="bill-select"
          value={stationId}
          onChange={(event) => setStationId(event.target.value)}
        >
          <option value="">All stations</option>
          {stations.map((station) => (
            <option key={station.id} value={station.id}>
              {station.name} · {station.type}
            </option>
          ))}
        </select>
      </header>

      <section className="card kds-filters">
        <div className="segmented">
          {(["open", "closed", "all"] as const).map((value) => (
            <button
              key={value}
              className={view === value ? "btn-primary" : "theme-button"}
              type="button"
              onClick={() => setView(value)}
            >
              {value === "open"
                ? "Open"
                : value === "closed"
                  ? "Closed"
                  : "All"}
            </button>
          ))}
        </div>
        <label>
          <span>Status</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">Default for view</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="served">Served</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label>
          <span>Date</span>
          <input
            type="date"
            value={dateFilter}
            onChange={(event) => setDateFilter(event.target.value)}
          />
        </label>
        <label>
          <span>Order number</span>
          <input
            value={numberFilter}
            onChange={(event) => setNumberFilter(event.target.value)}
            placeholder="#0001"
          />
        </label>
      </section>

      {notice ? <div className="notice">{notice}</div> : null}

      {tickets.length === 0 ? (
        <section className="card empty-state">
          <h2>No {view === "closed" ? "closed" : "active"} tickets</h2>
          <p className="muted">
            Sent kitchen or bar orders appear here. Choose “All stations” if you
            are not sure which station received the order.
          </p>
        </section>
      ) : (
        <div className="kds-grid">
          {tickets.map((ticket) => {
            const ageMinutes = Math.max(
              0,
              Math.floor(
                (Date.now() - new Date(ticket.created_at).getTime()) / 60000,
              ),
            );
            const next = nextStatus(ticket.status);
            return (
              <section
                className={`card kds-ticket ${ageMinutes > 20 ? "kds-ticket--late" : ""}`}
                key={ticket.id}
              >
                <header className="area-head">
                  <h2>
                    {ticket.room_number
                      ? `Room ${ticket.room_number}`
                      : (ticket.table_name ?? "Takeaway")}{" "}
                    · {ticket.number}
                  </h2>
                  <span>
                    {ticket.status} · {ageMinutes}m
                  </span>
                </header>
                <div className="kds-items">
                  {ticket.items.map((item) => (
                    <div key={item.id}>
                      <strong>
                        {item.quantity}x {item.name}
                      </strong>
                      <span>
                        {item.course} · {item.status}
                      </span>
                      {item.modifiers.length ? (
                        <small>
                          {item.modifiers
                            .map((modifier) => modifier.name)
                            .join(" · ")}
                        </small>
                      ) : null}
                    </div>
                  ))}
                </div>
                {ticket.notes ? (
                  <p className="order-note">{ticket.notes}</p>
                ) : null}
                <div className="builder-actions">
                  <button
                    className="theme-button"
                    type="button"
                    onClick={() => reprint(ticket)}
                  >
                    Reprint
                  </button>
                  <button
                    className="btn-primary"
                    type="button"
                    disabled={!next}
                    onClick={() => bump(ticket)}
                  >
                    {next ? `Mark ${next}` : ticket.status}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ShiftsView({
  venueId,
  role,
  onShiftEnded,
}: {
  venueId: string;
  role: Role;
  onShiftEnded?: () => void;
}) {
  const [active, setActive] = useState<Shift | null>(null);
  const [history, setHistory] = useState<Shift[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [shiftFrom, setShiftFrom] = useState("");
  const [shiftTo, setShiftTo] = useState("");
  const [shiftStatus, setShiftStatus] = useState("all");
  const [shiftStaff, setShiftStaff] = useState("");
  const [shiftSearch, setShiftSearch] = useState("");
  const [shiftSort, setShiftSort] = useState("date_desc");
  const [staffOptions, setStaffOptions] = useState<Staff[]>([]);
  const [startingCash, setStartingCash] = useState("0");
  const [countedCash, setCountedCash] = useState("0");
  const [openNotes, setOpenNotes] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const cashRole = ["owner", "manager", "cashier"].includes(role);
  const isOwner = role === "owner";
  const historyLimit = 50;
  const staffChoices = staffOptions.length
    ? staffOptions
    : Array.from(
        new Map(
          history.map((shift) => [
            shift.user_id,
            { id: shift.user_id, name: shift.user_name, role: shift.user_role as Role },
          ]),
        ).values(),
      );

  function historyUrl(offset: number) {
    const params = new URLSearchParams({
      venue_id: venueId,
      limit: String(historyLimit),
      offset: String(offset),
      sort: shiftSort,
    });
    if (shiftFrom) params.set("from", shiftFrom);
    if (shiftTo) params.set("to", shiftTo);
    if (shiftStatus !== "all") params.set("status", shiftStatus);
    if (shiftStaff) params.set("user_id", shiftStaff);
    if (shiftSearch.trim()) params.set("search", shiftSearch.trim());
    return `/api/shifts?${params.toString()}`;
  }

  async function loadHistory(append = false) {
    setHistoryLoading(true);
    try {
      const response = await apiFetch(historyUrl(append ? history.length : 0), {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("history failed");
      const rows = (await response.json()) as Shift[];
      setHistory((current) => (append ? [...current, ...rows] : rows));
      setHistoryTotal(Number(response.headers.get("X-Total-Count") ?? rows.length));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load shift history: ${cause.message}`
          : "Could not load shift history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }

  async function refresh() {
    setError("");
    try {
      const activeShift = await request<Shift | null>(
        `/api/shifts/active?venue_id=${encodeURIComponent(venueId)}`,
      );
      setActive(activeShift);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load active shift: ${cause.message}`
          : "Could not load active shift.",
      );
    }
    await loadHistory(false);
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  useEffect(() => {
    void loadHistory(false);
  }, [venueId, shiftFrom, shiftTo, shiftStatus, shiftStaff, shiftSearch, shiftSort]);

  useEffect(() => {
    if (!["owner", "manager"].includes(role)) return;
    request<Staff[]>("/api/staff")
      .then(setStaffOptions)
      .catch(() => undefined);
  }, [role]);

  useEffect(
    () =>
      subscribeOutbox((count) => {
        if (count === 0) void refresh();
      }),
    [venueId],
  );

  async function loadReport(shiftId: string) {
    setError("");
    try {
      const response = await apiFetch(`/api/shifts/${shiftId}/report`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("report failed");
      setReport((await response.json()) as ShiftReport);
    } catch {
      setError("Could not load the shift report.");
    }
  }

  async function clockIn() {
    setError("");
    try {
      await request("/api/shifts/clock-in", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId,
          starting_cash_minor: cashRole
            ? toMinor(Number(startingCash) || 0)
            : 0,
          ...(openNotes.trim() ? { notes: openNotes.trim() } : {}),
        }),
      });
      setOpenNotes("");
      setNotice("Clocked in. Your start time was recorded automatically.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Clock-in failed: ${cause.message}`
          : "Clock-in failed.",
      );
    }
  }

  async function clockOut() {
    if (!active) return;
    setError("");
    try {
      await request(`/api/shifts/${active.id}/clock-out`, {
        method: "POST",
        body: JSON.stringify({
          counted_cash_minor: cashRole
            ? toMinor(Number(countedCash) || 0)
            : 0,
          ...(closeNotes.trim() ? { notes: closeNotes.trim() } : {}),
        }),
      });
      setCloseNotes("");
      setNotice("Clocked out. Your end time was recorded automatically.");
      await refresh();
      onShiftEnded?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Clock-out failed: ${cause.message}`
          : "Clock-out failed.",
      );
    }
  }

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Staff</span>
          <h1>Shifts</h1>
          <p className="muted">
            {isOwner
              ? "Owners review shift history and Z-reports; they do not clock in or out."
              : "Clock in and out; times are recorded when you click. Cash roles also count the drawer."}
          </p>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      <section className="card shift-help">
        <header className="area-head">
          <h2>How shifts work</h2>
          <span>{cashRole ? "cash & Z-report" : "time tracking"}</span>
        </header>
        <p className="muted">
          {isOwner
            ? "Every closed shift is listed below. Open a shift to see its Z-report, sales, payment mix and any notes attached to clock-in or clock-out."
            : cashRole
              ? "A shift starts when you clock in with the cash float, and sales are attributed to you while you are signed in. Clock out by counting the physical cash; the Z-report compares counted cash with expected cash. A manager can review any variance."
              : "Clock in when you start and clock out when you finish. Your start and end times are recorded automatically. A note is optional if you need to explain the shift."}
        </p>
      </section>

      <div className="bill-grid">
        {!isOwner ? (
        <section className="card bill-card">
          <header className="area-head">
            <h2>{active ? "Active shift" : "Start a shift"}</h2>
            <span>{active ? "open" : "no open shift"}</span>
          </header>
          {active ? (
            <>
              <p className="muted">
                Clocked in {new Date(active.clock_in_at).toLocaleString("en-KE")}
                {active.clock_in_notes ? ` · ${active.clock_in_notes}` : ""}
              </p>
              <div className="bill-controls">
                {cashRole ? (
                  <label>
                    <span>Counted cash (KES)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={countedCash}
                      onChange={(event) => setCountedCash(event.target.value)}
                    />
                  </label>
                ) : null}
                <label>
                  <span>Clock-out note (optional)</span>
                  <input
                    value={closeNotes}
                    onChange={(event) => setCloseNotes(event.target.value)}
                    placeholder="Anything to explain?"
                  />
                </label>
              </div>
              <div className="builder-actions">
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => void loadReport(active.id)}
                >
                  View report
                </button>
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => void clockOut()}
                >
                  Clock out
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="bill-controls">
                {cashRole ? (
                  <label>
                    <span>Starting cash (KES)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={startingCash}
                      onChange={(event) => setStartingCash(event.target.value)}
                    />
                  </label>
                ) : null}
                <label>
                  <span>Clock-in note (optional)</span>
                  <input
                    value={openNotes}
                    onChange={(event) => setOpenNotes(event.target.value)}
                    placeholder="Anything to explain?"
                  />
                </label>
              </div>
              <div className="builder-actions">
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => void clockIn()}
                >
                  Clock in
                </button>
              </div>
            </>
          )}
        </section>
        ) : null}

        <section className="card receipt-preview">
          <header className="area-head">
            <h2>Shift history</h2>
            <span>
              {history.length} of {historyTotal} shifts
            </span>
          </header>
          <div className="booking-toolbar shift-history-filters">
            <label>
              <span>From</span>
              <input
                type="date"
                value={shiftFrom}
                max={shiftTo || undefined}
                onChange={(event) => setShiftFrom(event.target.value)}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                value={shiftTo}
                min={shiftFrom || undefined}
                onChange={(event) => setShiftTo(event.target.value)}
              />
            </label>
            <label>
              <span>Staff</span>
              <select
                value={shiftStaff}
                onChange={(event) => setShiftStaff(event.target.value)}
              >
                <option value="">All staff</option>
                {staffChoices.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select
                value={shiftStatus}
                onChange={(event) => setShiftStatus(event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </label>
            <label>
              <span>Search staff</span>
              <input
                value={shiftSearch}
                onChange={(event) => setShiftSearch(event.target.value)}
                placeholder="Name..."
              />
            </label>
            <label>
              <span>Sort</span>
              <select
                value={shiftSort}
                onChange={(event) => setShiftSort(event.target.value)}
              >
                <option value="date_desc">Newest first</option>
                <option value="date_asc">Oldest first</option>
                <option value="staff">Staff name</option>
                <option value="status">Status</option>
              </select>
            </label>
          </div>
          <div className="split-list">
            {history.length === 0 ? (
              <p className="muted">No shifts yet.</p>
            ) : (
              history.map((shift) => (
                <button
                  className="shift-row"
                  key={shift.id}
                  type="button"
                  onClick={() => void loadReport(shift.id)}
                >
                  <span>
                    {new Date(shift.clock_in_at).toLocaleString("en-KE")}
                    <small>
                      {shift.user_name}
                      {shift.user_role ? ` · ${shift.user_role}` : ""}
                      {" · "}
                      {shift.status}
                      {shift.clock_out_at
                        ? ` · ${new Date(shift.clock_out_at).toLocaleTimeString("en-KE")}`
                        : ""}
                    </small>
                    {shift.clock_in_notes ? (
                      <small>In note: {shift.clock_in_notes}</small>
                    ) : null}
                    {shift.notes ? <small>Out note: {shift.notes}</small> : null}
                  </span>
                  <strong>
                    {cashRole
                      ? money(shift.counted_cash_minor ?? shift.starting_cash_minor)
                      : shift.clock_out_at
                        ? "closed"
                        : "open"}
                  </strong>
                </button>
              ))
            )}
          </div>
          {history.length < historyTotal ? (
            <button
              className="theme-button"
              type="button"
              disabled={historyLoading}
              onClick={() => void loadHistory(true)}
            >
              {historyLoading ? "Loading..." : "Load more shifts"}
            </button>
          ) : null}
        </section>
      </div>

      {report ? (
        <section className="card bill-card shift-report">
          <header className="area-head">
            <h2>Z-report</h2>
            <span className="export-links">
              <a
                className="theme-button"
                href={`/api/shifts/${report.shift.id}/export?format=csv`}
              >
                CSV
              </a>
              <a
                className="theme-button"
                href={`/api/shifts/${report.shift.id}/export?format=xlsx`}
              >
                XLSX
              </a>
              <a
                className="theme-button"
                href={`/api/shifts/${report.shift.id}/export?format=pdf`}
              >
                PDF
              </a>
            </span>
          </header>
          {report.shift.clock_in_notes ? (
            <p className="muted">Clock-in note: {report.shift.clock_in_notes}</p>
          ) : null}
          {report.shift.notes ? (
            <p className="muted">Clock-out note: {report.shift.notes}</p>
          ) : null}
          <div className="cart-summary bill-summary">
            <div>
              <span>Orders</span>
              <span>{report.sales.orders}</span>
            </div>
            <div>
              <span>Gross</span>
              <span>{money(report.sales.gross_minor)}</span>
            </div>
            <div>
              <span>Discounts</span>
              <span>-{money(report.sales.discounts_minor)}</span>
            </div>
            <div>
              <span>Net</span>
              <span>{money(report.sales.net_minor)}</span>
            </div>
            {report.tips?.eligible ? (
              <div className="cart-total">
                <span>Waiter tip ({report.tips.percent}%)</span>
                <strong>{money(report.tips.staff_tip_minor)}</strong>
              </div>
            ) : null}
            {cashRole ? (
              <>
                <div>
                  <span>Expected cash</span>
                  <span>{money(report.cash.expected_minor)}</span>
                </div>
                <div>
                  <span>Counted cash</span>
                  <span>{money(report.cash.counted_minor)}</span>
                </div>
                <div className="cart-total">
                  <span>Variance</span>
                  <strong>{money(report.cash.variance_minor)}</strong>
                </div>
              </>
            ) : null}
          </div>
          <div className="split-list">
            {report.payment_mix.map((row) => (
              <div key={row.method}>
                <span>{row.method}</span>
                <strong>{money(row.minor)}</strong>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function StockView({
  venueId,
  role,
}: {
  venueId: string;
  role: Role;
}) {
  const [items, setItems] = useState<StockItem[]>([]);
  const [alerts, setAlerts] = useState<StockItem[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [quantity, setQuantity] = useState("0");
  const [parLevel, setParLevel] = useState("0");
  const [cost, setCost] = useState("0");
  const [recipeMenuId, setRecipeMenuId] = useState("");
  const [recipeStockId, setRecipeStockId] = useState("");
  const [recipeQuantity, setRecipeQuantity] = useState("1");
  const [activeStockId, setActiveStockId] = useState("");
  const [stockAction, setStockAction] = useState<"adjust" | "count">("adjust");
  const [stockAmount, setStockAmount] = useState("0");
  const [stockReason, setStockReason] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [notice, setNotice] = useState("");
  const canEdit = role === "owner" || role === "manager";

  async function refresh() {
    try {
      const [stockResponse, alertsResponse, recipesResponse, suppliersResponse, menuResponse] =
        await Promise.all([
          apiFetch(`/api/stock?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          apiFetch(`/api/stock/alerts?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          apiFetch("/api/recipes", { credentials: "same-origin" }),
          apiFetch(`/api/suppliers?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
          apiFetch(`/api/menu?venue_id=${encodeURIComponent(venueId)}`, {
            credentials: "same-origin",
          }),
        ]);
      if (
        !stockResponse.ok ||
        !alertsResponse.ok ||
        !recipesResponse.ok ||
        !suppliersResponse.ok ||
        !menuResponse.ok
      ) {
        throw new Error("stock load failed");
      }
      setItems((await stockResponse.json()) as StockItem[]);
      setAlerts((await alertsResponse.json()) as StockItem[]);
      setRecipes((await recipesResponse.json()) as Recipe[]);
      setSuppliers((await suppliersResponse.json()) as Supplier[]);
      setMenu((await menuResponse.json()) as Menu);
    } catch {
      setNotice("Could not load stock.");
    }
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  useEffect(
    () =>
      subscribeOutbox((count) => {
        if (count === 0) void refresh();
      }),
    [venueId],
  );

  function createItem() {
    if (!name.trim()) return;
    enqueueOutbox({
      url: "/api/stock",
      body: {
        venue_id: venueId,
        name: name.trim(),
        unit,
        quantity: Math.max(0, Math.round(Number(quantity) || 0)),
        par_level: Math.max(0, Math.round(Number(parLevel) || 0)),
        cost_minor: Math.max(0, toMinor(Number(cost) || 0)),
      },
    });
    setNotice("Stock item queued.");
    setName("");
    setQuantity("0");
    setParLevel("0");
    setCost("0");
    void flushOutbox();
  }

  function createRecipe() {
    if (!recipeMenuId || !recipeStockId) return;
    enqueueOutbox({
      url: "/api/recipes",
      body: {
        menu_item_id: recipeMenuId,
        stock_item_id: recipeStockId,
        quantity: Math.max(1, Math.round(Number(recipeQuantity) || 1)),
      },
    });
    setNotice("Recipe link queued.");
    void flushOutbox();
  }

  async function removeRecipe(recipe: Recipe) {
    if (!window.confirm("Remove this recipe link?")) return;
    try {
      await request(`/api/recipes/${recipe.id}`, { method: "DELETE" });
      setNotice("Recipe link removed.");
      await refresh();
    } catch {
      setNotice("Could not remove the recipe link.");
    }
  }

  function startStockAction(item: StockItem, action: "adjust" | "count") {
    setActiveStockId(item.id);
    setStockAction(action);
    setStockAmount(action === "count" ? String(item.quantity) : "0");
    setStockReason("");
  }

  function submitStockAction(item: StockItem) {
    if (stockReason.trim().length < 3) {
      setNotice("Add a reason of at least 3 characters.");
      return;
    }
    enqueueOutbox({
      url: `/api/stock/${item.id}/${stockAction}`,
      body:
        stockAction === "adjust"
          ? {
              quantity_delta: Math.round(Number(stockAmount) || 0),
              reason: stockReason.trim(),
            }
          : {
              counted_quantity: Math.max(0, Math.round(Number(stockAmount) || 0)),
              reason: stockReason.trim(),
            },
    });
    setNotice(`${stockAction === "adjust" ? "Adjustment" : "Count"} queued.`);
    setActiveStockId("");
    setStockReason("");
    void flushOutbox();
  }

  function createSupplier() {
    if (!supplierName.trim()) return;
    enqueueOutbox({
      url: "/api/suppliers",
      body: { venue_id: venueId, name: supplierName.trim() },
    });
    setNotice("Supplier queued.");
    setSupplierName("");
    void flushOutbox();
  }

  const menuItems = menu?.categories.flatMap((category) => category.items) ?? [];
  const stockById = new Map(items.map((item) => [item.id, item]));
  const menuById = new Map(menuItems.map((item) => [item.id, item]));

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Inventory</span>
          <h1>Stock</h1>
          <p className="muted">
            Recipes deduct stock on sales. Counts and adjustments keep the
            numbers true.
          </p>
        </div>
        <span className="pill">
          <span
            className={`status-dot ${alerts.length ? "status-dot--danger" : "status-dot--success"}`}
          />
          {alerts.length} low
        </span>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}

      <section className="card bill-card stock-help">
        <header className="area-head">
          <h2>How stock works</h2>
          <span>3 steps</span>
        </header>
        <div className="split-list">
          <div>
            <span>
              Recipe
              <small>
                Links a menu item to the stock it uses. A sale deducts the
                quantity automatically.
              </small>
            </span>
          </div>
          <div>
            <span>
              Count
              <small>
                A physical stock-take. Enter what you can see; the app records
                the difference.
              </small>
            </span>
          </div>
          <div>
            <span>
              Adjust
              <small>
                Any other correction, such as a purchase, transfer or wastage.
                Always add a reason.
              </small>
            </span>
          </div>
        </div>
      </section>

      {canEdit ? (
        <section className="card bill-card">
          <header className="area-head">
            <h2>Add stock item</h2>
            <span>owner / manager</span>
          </header>
          <div className="bill-controls">
            <label>
              <span>Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              <span>Unit</span>
              <input value={unit} onChange={(event) => setUnit(event.target.value)} />
            </label>
            <label>
              <span>Opening quantity</span>
              <input
                type="number"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label>
              <span>Par level</span>
              <input
                type="number"
                value={parLevel}
                onChange={(event) => setParLevel(event.target.value)}
              />
            </label>
            <label>
              <span>Unit cost (KES)</span>
              <input
                type="number"
                min={0}
                step={0.01}
                value={cost}
                onChange={(event) => setCost(event.target.value)}
              />
            </label>
            <button className="btn-primary" type="button" onClick={createItem}>
              Add stock item
            </button>
          </div>
        </section>
      ) : null}

      <div className="bill-grid">
        <section className="card bill-card">
          <header className="area-head">
            <h2>Stock items</h2>
            <span>{items.length} items</span>
          </header>
          <div className="split-list">
            {items.map((item) => (
              <div key={item.id} className={item.is_low ? "stock-low" : ""}>
                <span>
                  {item.name}
                  <small>
                    {item.quantity} {item.unit} · par {item.par_level} ·{" "}
                    {money(item.cost_minor)}
                  </small>
                </span>
                {canEdit ? (
                  activeStockId === item.id ? (
                    <div className="stock-inline-form">
                      <input
                        type="number"
                        value={stockAmount}
                        onChange={(event) => setStockAmount(event.target.value)}
                        placeholder={
                          stockAction === "adjust" ? "Delta" : "Counted"
                        }
                      />
                      <input
                        value={stockReason}
                        onChange={(event) => setStockReason(event.target.value)}
                        placeholder="Reason"
                      />
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => submitStockAction(item)}
                      >
                        Save
                      </button>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => setActiveStockId("")}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="stock-row-actions">
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => startStockAction(item, "adjust")}
                      >
                        Adjust
                      </button>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => startStockAction(item, "count")}
                      >
                        Count
                      </button>
                    </div>
                  )
                ) : (
                  <strong>{item.quantity}</strong>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="card receipt-preview">
          <header className="area-head">
            <h2>Low stock</h2>
            <span>{alerts.length} alerts</span>
          </header>
          <div className="split-list">
            {alerts.length === 0 ? (
              <p className="muted">Everything is above par.</p>
            ) : (
              alerts.map((item) => (
                <div key={item.id}>
                  <span>
                    {item.name}
                    <small>short by {item.par_level - item.quantity}</small>
                  </span>
                  <strong>{item.quantity}</strong>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {canEdit ? (
        <section className="card bill-card stock-tools">
          <header className="area-head">
            <h2>Recipes</h2>
            <span>{recipes.length} links</span>
          </header>
          <p className="muted">
            A recipe tells the app what one sale uses. For example, one Chips
            Chicken might use 300 g chicken and 250 g potatoes. Link each menu
            item to every stock item it consumes.
          </p>
          <div className="bill-controls">
            <label>
              <span>Menu item</span>
              <select
                value={recipeMenuId}
                onChange={(event) => setRecipeMenuId(event.target.value)}
              >
                <option value="">Choose item</option>
                {menuItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Stock item</span>
              <select
                value={recipeStockId}
                onChange={(event) => setRecipeStockId(event.target.value)}
              >
                <option value="">Choose stock</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.unit})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Qty per sale</span>
              <input
                type="number"
                min={1}
                value={recipeQuantity}
                onChange={(event) => setRecipeQuantity(event.target.value)}
              />
            </label>
            <button className="theme-button" type="button" onClick={createRecipe}>
              Link recipe
            </button>
          </div>
          <div className="split-list">
            {recipes.length === 0 ? (
              <p className="muted">No recipe links yet.</p>
            ) : (
              recipes.map((recipe) => {
                const menuItem = menuById.get(recipe.menu_item_id);
                const stock = stockById.get(recipe.stock_item_id);
                return (
                  <div key={recipe.id}>
                    <span>
                      {menuItem?.name ?? "Menu item"}
                      <small>
                        uses {recipe.quantity} {stock?.unit ?? ""}{" "}
                        {stock?.name ?? "stock item"}
                      </small>
                    </span>
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() => void removeRecipe(recipe)}
                    >
                      Remove
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : null}

      <section className="card bill-card stock-tools">
        <header className="area-head">
          <h2>Suppliers</h2>
          <span>{suppliers.length}</span>
        </header>
        <div className="bill-controls">
          <label>
            <span>Name</span>
            <input
              value={supplierName}
              onChange={(event) => setSupplierName(event.target.value)}
            />
          </label>
          {canEdit ? (
            <button className="theme-button" type="button" onClick={createSupplier}>
              Add supplier
            </button>
          ) : null}
        </div>
        <div className="split-list">
          {suppliers.map((supplier) => (
            <div key={supplier.id}>
              <span>{supplier.name}</span>
              <small>{supplier.phone ?? supplier.email ?? ""}</small>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function ReportsView({ venueId }: { venueId: string }) {
  const [from, setFrom] = useState(() =>
    dateInput(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)),
  );
  const [to, setTo] = useState(() => dateInput(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const params = new URLSearchParams({
        venue_id: venueId,
        from,
        to,
      });
      const response = await apiFetch(`/api/reports?${params.toString()}`, {
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("report failed");
      setReport((await response.json()) as Report);
    } catch {
      setNotice("Could not load reports.");
    }
  }

  useEffect(() => {
    void load();
  }, [venueId, from, to]);

  const exportUrl = (section: string, format = "csv") => {
    const params = new URLSearchParams({
      venue_id: venueId,
      from,
      to,
      section,
      format,
    });
    return `/api/reports/export?${params.toString()}`;
  };

  const exportLinks = (section: string) => (
    <span className="export-links">
      <a className="theme-button" href={exportUrl(section, "csv")}>
        CSV
      </a>
      <a className="theme-button" href={exportUrl(section, "xlsx")}>
        XLSX
      </a>
      <a className="theme-button" href={exportUrl(section, "pdf")}>
        PDF
      </a>
    </span>
  );

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Analytics</span>
          <h1>Reports</h1>
          <p className="muted">Sales, payments, items and tax for this venue.</p>
        </div>
        <div className="bill-controls">
          <label>
            <span>From</span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}

      {!report ? (
        <section className="card empty-state">
          <h2>No report data</h2>
          <p className="muted">Choose a date range to load the report.</p>
        </section>
      ) : (
        <>
          <div className="report-cards">
            <section className="card report-card">
              <span className="eyebrow">Gross sales</span>
              <strong>{money(report.summary.gross_minor)}</strong>
              <small>{report.summary.orders} orders</small>
            </section>
            <section className="card report-card">
              <span className="eyebrow">Net</span>
              <strong>{money(report.summary.net_minor)}</strong>
              <small>after VAT, levy and discounts</small>
            </section>
            <section className="card report-card">
              <span className="eyebrow">VAT</span>
              <strong>{money(report.summary.tax_minor)}</strong>
              <small>collected</small>
            </section>
            <section className="card report-card">
              <span className="eyebrow">Catering levy</span>
              <strong>{money(report.summary.levy_minor)}</strong>
              <small>added to sales</small>
            </section>
            <section className="card report-card">
              <span className="eyebrow">Captured</span>
              <strong>{money(report.summary.captured_minor)}</strong>
              <small>{money(report.summary.tips_minor)} tips</small>
            </section>
            <section className="card report-card">
              <span className="eyebrow">Discounts</span>
              <strong>{money(report.summary.discounts_minor)}</strong>
              <small>{money(report.summary.voids_minor)} voided</small>
            </section>
          </div>

          <div className="bill-grid">
            <section className="card bill-card">
              <header className="area-head">
                <h2>Top items</h2>
                {exportLinks("items")}
              </header>
              <div className="split-list">
                {report.items.length === 0 ? (
                  <p className="muted">No sales in this range.</p>
                ) : (
                  report.items.slice(0, 15).map((item) => (
                    <div key={item.item_id}>
                      <span>
                        {item.name}
                        <small>
                          {item.category} · {item.quantity} sold
                        </small>
                      </span>
                      <strong>{money(item.gross_minor)}</strong>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Payment mix</h2>
                <span>confirmed</span>
              </header>
              <div className="split-list">
                {report.payment_mix.map((row) => (
                  <div key={row.method}>
                    <span>
                      {row.method}
                      <small>{money(row.tips_minor)} tips</small>
                    </span>
                    <strong>{money(row.minor)}</strong>
                  </div>
                ))}
              </div>
              <div className="cart-summary bill-summary">
                <div>
                  <span>Categories</span>
                  <span>{report.categories.length}</span>
                </div>
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Staff performance</h2>
                {exportLinks("staff")}
              </header>
              <div className="split-list">
                {report.staff.map((row) => (
                  <div key={row.user_id || row.name}>
                    <span>
                      {row.name}
                      <small>{row.orders} orders</small>
                    </span>
                    <strong>{money(row.gross_minor)}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>VAT summary</h2>
                {exportLinks("vat")}
              </header>
              <div className="split-list">
                {report.vat.map((row) => (
                  <div key={row.tax_rate}>
                    <span>
                      {row.tax_rate}%
                      <small>net {money(row.net_minor)}</small>
                    </span>
                    <strong>{money(row.tax_minor)}</strong>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}


function OrdersView({
  venueId,
  venueName,
  tenantName,
  role,
}: {
  venueId: string;
  venueName: string;
  tenantName: string;
  role: Role;
}) {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [filter, setFilter] = useState<"active" | "all" | "closed">("active");
  const [selectedId, setSelectedId] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const data = await request<OrderSummary[]>(
        `/api/orders?venue_id=${encodeURIComponent(venueId)}`,
      );
      setOrders(data);
      if (selectedId) {
        const full = await request<Order>(
          `/api/orders/${encodeURIComponent(selectedId)}`,
        );
        setOrder(full);
        setNoteDraft(full.notes ?? "");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load orders: ${cause.message}`
          : "Could not load orders.",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  useEffect(
    () =>
      subscribeOutbox((count) => {
        if (count === 0) void refresh();
      }),
    [venueId],
  );

  async function selectOrder(id: string) {
    setSelectedId(id);
    setError("");
    try {
      const full = await request<Order>(`/api/orders/${encodeURIComponent(id)}`);
      setOrder(full);
      setNoteDraft(full.notes ?? "");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load order: ${cause.message}`
          : "Could not load order.",
      );
    }
  }

  async function action(path: string, body: unknown, label: string) {
    if (!order) return;
    setError("");
    try {
      await request(`/api/orders/${order.id}${path}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setNotice(`${order.number} ${label}.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `${label} failed: ${cause.message}`
          : `${label} failed.`,
      );
    }
  }

  async function saveNote() {
    if (!order) return;
    setError("");
    try {
      const updated = await request<Order>(`/api/orders/${order.id}/notes`, {
        method: "PATCH",
        body: JSON.stringify({ notes: noteDraft.trim() || null }),
      });
      setOrder(updated);
      setNoteDraft(updated.notes ?? "");
      setNotice(`${updated.number} note saved.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Note save failed: ${cause.message}`
          : "Note save failed.",
      );
    }
  }

  const visible = orders.filter((entry) => {
    if (filter === "all") return true;
    const closed = entry.status === "closed" || entry.status === "voided";
    return filter === "closed" ? closed : !closed;
  });
  const canClose = ["owner", "manager", "cashier"].includes(role);
  const canVoid = role === "owner" || role === "manager";
  const nextStatus =
    order?.status === "sent"
      ? "preparing"
      : order?.status === "preparing"
        ? "ready"
        : order?.status === "ready"
          ? "served"
          : null;

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Service</span>
          <h1>Orders</h1>
          <p className="muted">
            All open tabs, notes, kitchen status and closing actions in one
            place.
          </p>
        </div>
        <div className="workspace-stats">
          <select
            className="bill-select"
            value={filter}
            onChange={(event) =>
              setFilter(event.target.value as "active" | "all" | "closed")
            }
          >
            <option value="active">Active</option>
            <option value="all">All</option>
            <option value="closed">Closed / voided</option>
          </select>
          <button className="theme-button" type="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      <div className="bill-grid">
        <section className="card bill-card">
          <header className="area-head">
            <h2>Orders</h2>
            <span>{visible.length}</span>
          </header>
          {visible.length === 0 ? (
            <p className="muted">No orders match this filter.</p>
          ) : (
            <div className="order-list">
              {visible.map((entry) => (
                <button
                  className={`order-row order-row--button ${entry.id === selectedId ? "order-row--active" : ""}`}
                  key={entry.id}
                  type="button"
                  onClick={() => void selectOrder(entry.id)}
                >
                  <span>
                    <strong>{entry.number}</strong>
                    <small>
                      {entry.table_name ?? "Takeaway"} · {entry.status}
                    </small>
                  </span>
                  <strong>{money(entry.total_minor)}</strong>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="card bill-card">
          {!order ? (
            <div className="empty-state">
              <h2>Choose an order</h2>
              <p className="muted">
                Select an order to see items, notes and service actions.
              </p>
            </div>
          ) : (
            <>
              <header className="area-head">
                <h2>{order.number}</h2>
                <span>{order.status}</span>
              </header>
              <div className="cart-list cart-list--locked">
                {order.items.map((item) => (
                  <div className="cart-line cart-line--locked" key={item.id}>
                    <div className="cart-line-info">
                      <strong>
                        {item.quantity}× {item.name}
                      </strong>
                      <small>
                        {COURSE_LABELS[item.course]} · {item.status}
                      </small>
                      {item.notes ? <small>{item.notes}</small> : null}
                    </div>
                    <span className="cart-line-total">
                      {money(item.line_total_minor)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="cart-summary bill-summary">
                <div>
                  <span>Subtotal</span>
                  <span>{money(order.subtotal_minor)}</span>
                </div>
                <div>
                  <span>VAT</span>
                  <span>{money(order.tax_minor)}</span>
                </div>
                <div className="cart-total">
                  <span>Total</span>
                  <strong>{money(order.total_minor)}</strong>
                </div>
              </div>
              <label className="note-field">
                <span>Order note</span>
                <textarea
                  value={noteDraft}
                  maxLength={500}
                  rows={2}
                  onChange={(event) => setNoteDraft(event.target.value)}
                />
              </label>
              <div className="builder-actions">
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => void saveNote()}
                >
                  Save note
                </button>
                {order.items.some((item) => item.status === "pending") ? (
                  <button
                    className="theme-button"
                    type="button"
                    onClick={() => void action("/send", {}, "sent to kitchen")}
                  >
                    Send pending
                  </button>
                ) : null}
                {nextStatus ? (
                  <button
                    className="btn-primary"
                    type="button"
                    onClick={() =>
                      void action(
                        "/status",
                        { status: nextStatus, idempotency_key: crypto.randomUUID() },
                        `moved to ${nextStatus}`,
                      )
                    }
                  >
                    Mark {nextStatus}
                  </button>
                ) : null}
              </div>
              {canClose || canVoid ? (
                <div className="void-controls">
                  {canClose ? (
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() =>
                        void action(
                          "/status",
                          { status: "closed", idempotency_key: crypto.randomUUID() },
                          "closed",
                        )
                      }
                    >
                      Close order
                    </button>
                  ) : null}
                  {canVoid ? (
                    <>
                      <input
                        value={voidReason}
                        placeholder="Void reason"
                        onChange={(event) => setVoidReason(event.target.value)}
                      />
                      <button
                        className="theme-button"
                        type="button"
                        disabled={voidReason.trim().length < 3}
                        onClick={() =>
                          void action(
                            "/status",
                            {
                              status: "voided",
                              reason: voidReason.trim(),
                              idempotency_key: crypto.randomUUID(),
                            },
                            "voided",
                          )
                        }
                      >
                        Void order
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
              <p className="muted">
                {tenantName} · {venueName}
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function MenuView({ venueId, role }: { venueId: string; role: Role }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("0");
  const [course, setCourse] = useState<Course>("main");
  const [stationId, setStationId] = useState("");
  const [vatApplicable, setVatApplicable] = useState(true);
  const [editingItemId, setEditingItemId] = useState("");
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("0");
  const [editCourse, setEditCourse] = useState<Course>("main");
  const [editStation, setEditStation] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editAvailable, setEditAvailable] = useState(true);
  const [editVatApplicable, setEditVatApplicable] = useState(true);
  const [editingCategoryId, setEditingCategoryId] = useState("");
  const [editCategoryName, setEditCategoryName] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const canEdit = role === "owner" || role === "manager";

  async function refresh() {
    try {
      const [menuData, stationData] = await Promise.all([
        request<Menu>(`/api/menu?venue_id=${encodeURIComponent(venueId)}`),
        request<Station[]>(`/api/stations?venue_id=${encodeURIComponent(venueId)}`),
      ]);
      setMenu(menuData);
      setStations(stationData);
      setCategoryId((current) => current || menuData.categories[0]?.id || "");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load menu: ${cause.message}`
          : "Could not load menu.",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  async function createCategory() {
    if (!categoryName.trim()) return;
    setError("");
    try {
      await request("/api/menu/categories", {
        method: "POST",
        body: JSON.stringify({ name: categoryName.trim() }),
      });
      setCategoryName("");
      setNotice("Category added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Category failed: ${cause.message}`
          : "Category failed.",
      );
    }
  }

  async function renameCategory(category: MenuCategory) {
    if (!editCategoryName.trim()) return;
    setError("");
    try {
      await request(`/api/menu/categories/${category.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editCategoryName.trim() }),
      });
      setEditingCategoryId("");
      setNotice("Category updated.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Category failed: ${cause.message}`
          : "Category failed.",
      );
    }
  }

  async function removeCategory(category: MenuCategory) {
    if (category.items.length) return;
    if (!window.confirm(`Delete category "${category.name}"?`)) return;
    setError("");
    try {
      await request(`/api/menu/categories/${category.id}`, {
        method: "DELETE",
      });
      if (categoryId === category.id) setCategoryId("");
      setNotice("Category removed.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Category failed: ${cause.message}`
          : "Category failed.",
      );
    }
  }

  async function createItem() {
    if (!categoryId || !name.trim() || Number(price) <= 0) return;
    setError("");
    try {
      await request("/api/menu/items", {
        method: "POST",
        body: JSON.stringify({
          category_id: categoryId,
          name: name.trim(),
          price_minor: toMinor(Number(price)),
          tax_rate: vatApplicable ? 16 : 0,
          course,
          ...(stationId ? { station_id: stationId } : {}),
          is_available: true,
        }),
      });
      setName("");
      setPrice("0");
      setNotice("Menu item added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Menu item failed: ${cause.message}`
          : "Menu item failed.",
      );
    }
  }

  function startEditing(item: MenuItem) {
    setEditingItemId(item.id);
    setEditName(item.name);
    setEditPrice((item.price_minor / 100).toFixed(2));
    setEditCourse(item.course);
    setEditStation(item.station_id ?? "");
    setEditDescription(item.description ?? "");
    setEditAvailable(item.is_available);
    setEditVatApplicable(item.tax_rate > 0);
  }

  async function saveItem(item: MenuItem) {
    const minor = toMinor(Number(editPrice));
    if (!editName.trim() || minor <= 0) return;
    setError("");
    try {
      await request(`/api/menu/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editName.trim(),
          price_minor: minor,
          course: editCourse,
          station_id: editStation || null,
          description: editDescription.trim() || null,
          is_available: editAvailable,
          tax_rate: editVatApplicable ? 16 : 0,
        }),
      });
      setEditingItemId("");
      setNotice(`${editName.trim()} updated.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Update failed: ${cause.message}`
          : "Update failed.",
      );
    }
  }

  async function removeItem(item: MenuItem) {
    if (!window.confirm(`Delete "${item.name}" from the menu?`)) return;
    setError("");
    try {
      await request(`/api/menu/items/${item.id}`, { method: "DELETE" });
      if (editingItemId === item.id) setEditingItemId("");
      setNotice(`${item.name} removed.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Delete failed: ${cause.message}`
          : "Delete failed.",
      );
    }
  }

  const category = menu?.categories.find((entry) => entry.id === categoryId);

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Menu</h1>
          <p className="muted">
            Browse the menu. Owners and managers manage categories, items,
            VAT and the station each item is sent to.
          </p>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      {canEdit ? (
        <div className="bill-grid">
          <section className="card bill-card">
            <header className="area-head">
              <h2>Categories</h2>
              <span>owner</span>
            </header>
            <div className="bill-controls">
              <label>
                <span>Name</span>
                <input
                  value={categoryName}
                  onChange={(event) => setCategoryName(event.target.value)}
                />
              </label>
              <button
                className="theme-button"
                type="button"
                disabled={!categoryName.trim()}
                onClick={() => void createCategory()}
              >
                Add category
              </button>
            </div>
            <div className="category-admin-list">
              {(menu?.categories ?? []).map((entry) => (
                <div key={entry.id}>
                  {editingCategoryId === entry.id ? (
                    <>
                      <input
                        value={editCategoryName}
                        onChange={(event) =>
                          setEditCategoryName(event.target.value)
                        }
                      />
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void renameCategory(entry)}
                      >
                        Save
                      </button>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => setEditingCategoryId("")}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <span>{entry.name}</span>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => {
                          setEditingCategoryId(entry.id);
                          setEditCategoryName(entry.name);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        className="theme-button"
                        type="button"
                        disabled={entry.items.length > 0}
                        title={
                          entry.items.length
                            ? "Remove the items in this category first"
                            : undefined
                        }
                        onClick={() => void removeCategory(entry)}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
          <section className="card bill-card">
            <header className="area-head">
              <h2>Add menu item</h2>
              <span>owner</span>
            </header>
            <div className="bill-controls">
              <label>
                <span>Category</span>
                <select
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  {(menu?.categories ?? []).map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label>
                <span>Price (KES)</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                />
              </label>
              <label>
                <span>Course</span>
                <select
                  value={course}
                  onChange={(event) => setCourse(event.target.value as Course)}
                >
                  {COURSE_ORDER.map((entry) => (
                    <option key={entry} value={entry}>
                      {COURSE_LABELS[entry]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Station</span>
                <select
                  value={stationId}
                  onChange={(event) => setStationId(event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {stations.map((station) => (
                    <option key={station.id} value={station.id}>
                      {station.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={vatApplicable}
                  onChange={(event) => setVatApplicable(event.target.checked)}
                />
                <span>VAT applies</span>
              </label>
              <button
                className="btn-primary"
                type="button"
                disabled={!categoryId || !name.trim() || Number(price) <= 0}
                onClick={() => void createItem()}
              >
                Add item
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {menu ? (
        <>
          <div className="category-tabs">
            {menu.categories.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`category-tab ${entry.id === categoryId ? "category-tab--active" : ""}`}
                onClick={() => setCategoryId(entry.id)}
              >
                {entry.name}
              </button>
            ))}
          </div>
          <section className="card bill-card">
            <header className="area-head">
              <h2>{category?.name ?? "Menu"}</h2>
              <span>{category?.items.length ?? 0} items</span>
            </header>
            <div className="menu-grid">
              {(category?.items ?? []).map((item) => (
                <div className="menu-item menu-item--static" key={item.id}>
                  {editingItemId === item.id ? (
                    <div className="menu-item-edit">
                      <label>
                        <span>Name</span>
                        <input
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                        />
                      </label>
                      <label>
                        <span>Price (KES)</span>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={editPrice}
                          onChange={(event) => setEditPrice(event.target.value)}
                        />
                      </label>
                      <label>
                        <span>Course</span>
                        <select
                          value={editCourse}
                          onChange={(event) =>
                            setEditCourse(event.target.value as Course)
                          }
                        >
                          {COURSE_ORDER.map((entry) => (
                            <option key={entry} value={entry}>
                              {COURSE_LABELS[entry]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Station</span>
                        <select
                          value={editStation}
                          onChange={(event) => setEditStation(event.target.value)}
                        >
                          <option value="">Unassigned</option>
                          {stations.map((station) => (
                            <option key={station.id} value={station.id}>
                              {station.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Description</span>
                        <input
                          value={editDescription}
                          onChange={(event) =>
                            setEditDescription(event.target.value)
                          }
                        />
                      </label>
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={editVatApplicable}
                          onChange={(event) =>
                            setEditVatApplicable(event.target.checked)
                          }
                        />
                        <span>VAT applies</span>
                      </label>
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={editAvailable}
                          onChange={(event) =>
                            setEditAvailable(event.target.checked)
                          }
                        />
                        <span>Available</span>
                      </label>
                      <button
                        className="btn-primary"
                        type="button"
                        onClick={() => void saveItem(item)}
                      >
                        Save item
                      </button>
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => setEditingItemId("")}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="menu-item-name">{item.name}</span>
                      <span className="menu-item-price">
                        {money(item.price_minor)}
                      </span>
                      <span className="menu-item-course">
                        {COURSE_LABELS[item.course]} ·{" "}
                        {stations.find((entry) => entry.id === item.station_id)
                          ?.name ?? "Unassigned"}
                        {item.tax_rate > 0 ? " · VAT" : " · no VAT"}
                        {item.modifier_groups.length
                          ? ` · ${item.modifier_groups.length} option groups`
                          : ""}
                      </span>
                      {item.is_available ? null : (
                        <span className="menu-item-off">Unavailable</span>
                      )}
                      {canEdit ? (
                        <>
                          <button
                            className="theme-button"
                            type="button"
                            onClick={() => startEditing(item)}
                          >
                            Edit
                          </button>
                          <button
                            className="theme-button"
                            type="button"
                            onClick={() => void removeItem(item)}
                          >
                            Remove
                          </button>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <p className="muted">Loading menu…</p>
      )}
    </div>
  );
}

function isoDay(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

const ROOM_STATUS_LABELS: Record<string, string> = {
  available: "Available",
  occupied: "Occupied",
  cleaning: "Cleaning",
  maintenance: "Maintenance",
};

const BOOKING_STATUS_LABELS: Record<string, string> = {
  booked: "Upcoming",
  checked_in: "In house",
  checked_out: "Checked out",
  cancelled: "Cancelled",
};

const BOOKING_SOURCE_LABELS: Record<string, string> = {
  manual: "Front desk",
  walk_in: "Walk-in",
  phone: "Phone",
  website: "Website",
  booking_com: "Booking.com",
  other: "Other",
};

const DELIVERY_STATUS_LABELS: Record<string, string> = {
  pending: "Preparing",
  preparing: "Preparing",
  ready: "Ready",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
};

const ROOM_TRANSITIONS: Record<string, string[]> = {
  available: ["cleaning", "maintenance"],
  cleaning: ["available", "maintenance"],
  maintenance: ["available"],
  occupied: [],
};

function roomAmenityText(room: {
  has_kitchen: boolean;
  has_bathroom: boolean;
  has_wifi: boolean;
  has_tv: boolean;
}): string {
  return [
    room.has_kitchen ? "Kitchenette" : null,
    room.has_bathroom ? "Bathroom" : null,
    room.has_wifi ? "Wi-Fi" : null,
    room.has_tv ? "TV" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function RoomsView({ venueId, role }: { venueId: string; role: Role }) {
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [outstandingSummary, setOutstandingSummary] =
    useState<OutstandingSummary | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [channels, setChannels] = useState<BookingChannel[]>([]);
  const [roomOrders, setRoomOrders] = useState<RoomOrder[]>([]);
  const [availableRooms, setAvailableRooms] = useState<AvailabilityRoom[]>([]);
  const [channelName, setChannelName] = useState("");
  const [channelToken, setChannelToken] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [editingTypeId, setEditingTypeId] = useState("");
  const [typeName, setTypeName] = useState("");
  const [typeDescription, setTypeDescription] = useState("");
  const [typeRate, setTypeRate] = useState("0");
  const [typeCapacity, setTypeCapacity] = useState("1");
  const [typeBeds, setTypeBeds] = useState("1 bed");
  const [typeKitchen, setTypeKitchen] = useState(false);
  const [typeBathroom, setTypeBathroom] = useState(true);
  const [typeWifi, setTypeWifi] = useState(false);
  const [typeTv, setTypeTv] = useState(false);

  const [roomNumber, setRoomNumber] = useState("");
  const [roomFloor, setRoomFloor] = useState("");
  const [roomTypeId, setRoomTypeId] = useState("");

  const [bookingRoomId, setBookingRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [adults, setAdults] = useState("1");
  const [children, setChildren] = useState("0");
  const [bookingSource, setBookingSource] = useState("manual");
  const [checkIn, setCheckIn] = useState(isoDay(0));
  const [checkOut, setCheckOut] = useState(isoDay(1));
  const [bookingRate, setBookingRate] = useState("0");
  const [deposit, setDeposit] = useState("0");
  const [depositMethod, setDepositMethod] = useState("cash");
  const [depositReference, setDepositReference] = useState("");
  const [minimumBookingDeposit, setMinimumBookingDeposit] = useState(100000);
  const [bookingNotes, setBookingNotes] = useState("");

  const [serviceBookingId, setServiceBookingId] = useState("");
  const [serviceItems, setServiceItems] = useState<Record<string, number>>({});
  const [paymentBookingId, setPaymentBookingId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentRef, setPaymentRef] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [folioBookingId, setFolioBookingId] = useState("");
  const [expandedBookingId, setExpandedBookingId] = useState("");
  const [roomSearch, setRoomSearch] = useState("");
  const [roomStatusFilter, setRoomStatusFilter] = useState("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [bookingTab, setBookingTab] = useState<
    "active" | "upcoming" | "history" | "all"
  >("active");
  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingSort, setBookingSort] = useState("check_in");
  const bookingFormRef = useRef<HTMLElement | null>(null);

  const canBook = ["owner", "manager", "cashier"].includes(role);
  const canSeeBalances = ["owner", "manager"].includes(role);
  const canManageRooms = role === "owner";
  const isHousekeeping = role === "housekeeping";
  const canSeeOrders = canBook || isHousekeeping;
  const canManageRoomStatus = ["owner", "manager", "housekeeping"].includes(
    role,
  );
  const stationsById = new Map(stations.map((station) => [station.id, station]));
  const serviceMenuItems =
    menu?.categories
      .flatMap((category) => category.items)
      .filter((item) => item.is_available && item.station_id !== null) ?? [];

  async function refresh() {
    try {
      const [
        typeData,
        roomData,
        bookingData,
        menuData,
        stationData,
        channelData,
        orderData,
        outstandingData,
        settingsData,
      ] = await Promise.all([
        canBook
          ? request<RoomType[]>(
              `/api/room-types?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve([]),
        request<Room[]>(`/api/rooms?venue_id=${encodeURIComponent(venueId)}`),
        request<Booking[]>(
          `/api/bookings?venue_id=${encodeURIComponent(venueId)}`,
        ),
        canBook
          ? request<Menu>(`/api/menu?venue_id=${encodeURIComponent(venueId)}`)
          : Promise.resolve(null),
        canBook
          ? request<Station[]>(
              `/api/stations?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve([]),
        role === "owner"
          ? request<BookingChannel[]>(
              `/api/booking-channels?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve([]),
        canSeeOrders
          ? request<RoomOrder[]>(
              `/api/room-orders?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve([]),
        canSeeBalances
          ? request<OutstandingSummary>(
              `/api/bookings/outstanding-summary?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve(null),
        canBook
          ? request<VenueSettings>(
              `/api/settings?venue_id=${encodeURIComponent(venueId)}`,
            )
          : Promise.resolve(null),
      ]);
      setRoomTypes(typeData);
      setRooms(roomData);
      setBookings(bookingData);
      setMenu(menuData);
      setStations(stationData);
      setChannels(channelData);
      setRoomOrders(orderData);
      setOutstandingSummary(outstandingData);
      if (settingsData) {
        setMinimumBookingDeposit(settingsData.booking_min_deposit_minor);
        setDeposit((current) =>
          current === "0"
            ? (settingsData.booking_min_deposit_minor / 100).toFixed(2)
            : current,
        );
      }
      setRoomTypeId((current) => current || typeData[0]?.id || "");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load rooms: ${cause.message}`
          : "Could not load rooms.",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  useEffect(() => {
    if (!canBook || !venueId || checkOut <= checkIn) {
      setAvailableRooms([]);
      return;
    }
    let cancelled = false;
    request<AvailabilityRoom[]>(
      `/api/rooms/availability?venue_id=${encodeURIComponent(venueId)}&check_in_date=${encodeURIComponent(checkIn)}&check_out_date=${encodeURIComponent(checkOut)}`,
    )
      .then((data) => {
        if (cancelled) return;
        setAvailableRooms(data);
        setBookingRoomId((current) => {
          if (data.some((room) => room.id === current)) return current;
          const next = data[0];
          if (next) setBookingRate((next.base_rate_minor / 100).toFixed(2));
          return next?.id ?? "";
        });
      })
      .catch(() => {
        if (!cancelled) setAvailableRooms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canBook, venueId, checkIn, checkOut, rooms]);

  async function createRoomType() {
    if (!typeName.trim()) return;
    setError("");
    const body = {
      name: typeName.trim(),
      description: typeDescription.trim() || undefined,
      base_rate_minor: toMinor(Number(typeRate) || 0),
      capacity: Math.max(1, Number(typeCapacity) || 1),
      beds: typeBeds.trim() || "1 bed",
      has_kitchen: typeKitchen,
      has_bathroom: typeBathroom,
      has_wifi: typeWifi,
      has_tv: typeTv,
    };
    try {
      if (editingTypeId) {
        await request(`/api/room-types/${editingTypeId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        setNotice("Room type updated.");
        setEditingTypeId("");
      } else {
        await request("/api/room-types", {
          method: "POST",
          body: JSON.stringify({ venue_id: venueId, ...body }),
        });
        setNotice("Room type added.");
      }
      setTypeName("");
      setTypeDescription("");
      setTypeRate("0");
      setTypeCapacity("1");
      setTypeBeds("1 bed");
      setTypeKitchen(false);
      setTypeBathroom(true);
      setTypeWifi(false);
      setTypeTv(false);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Room type failed: ${cause.message}`
          : "Room type failed.",
      );
    }
  }

  function editRoomType(type: RoomType) {
    setEditingTypeId(type.id);
    setTypeName(type.name);
    setTypeDescription(type.description ?? "");
    setTypeRate((type.base_rate_minor / 100).toFixed(2));
    setTypeCapacity(String(type.capacity));
    setTypeBeds(type.beds);
    setTypeKitchen(type.has_kitchen);
    setTypeBathroom(type.has_bathroom);
    setTypeWifi(type.has_wifi);
    setTypeTv(type.has_tv);
  }

  function clearRoomTypeEdit() {
    setEditingTypeId("");
    setTypeName("");
    setTypeDescription("");
    setTypeRate("0");
    setTypeCapacity("1");
    setTypeBeds("1 bed");
    setTypeKitchen(false);
    setTypeBathroom(true);
    setTypeWifi(false);
    setTypeTv(false);
  }

  async function removeRoomType(type: RoomType) {
    if (!window.confirm(`Delete room type "${type.name}"?`)) return;
    setError("");
    try {
      await request(`/api/room-types/${type.id}`, { method: "DELETE" });
      if (editingTypeId === type.id) clearRoomTypeEdit();
      setNotice("Room type removed.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Remove failed: ${cause.message}`
          : "Remove failed.",
      );
    }
  }

  async function createChannel() {
    if (!channelName.trim()) return;
    setError("");
    try {
      const result = await request<{ token: string }>("/api/booking-channels", {
        method: "POST",
        body: JSON.stringify({ venue_id: venueId, name: channelName.trim() }),
      });
      setChannelName("");
      setChannelToken(result.token);
      setNotice("Booking channel created. Copy the token now; it is shown once.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Booking channel failed: ${cause.message}`
          : "Booking channel failed.",
      );
    }
  }

  async function revokeChannel(channel: BookingChannel) {
    if (!window.confirm(`Revoke "${channel.name}"?`)) return;
    setError("");
    try {
      await request(`/api/booking-channels/${channel.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: false }),
      });
      setNotice(`${channel.name} revoked.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Revoke failed: ${cause.message}`
          : "Revoke failed.",
      );
    }
  }

  async function createRoom() {
    if (!roomTypeId || !roomNumber.trim()) return;
    setError("");
    try {
      await request("/api/rooms", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId,
          room_type_id: roomTypeId,
          number: roomNumber.trim(),
          ...(roomFloor.trim() ? { floor: roomFloor.trim() } : {}),
        }),
      });
      setRoomNumber("");
      setRoomFloor("");
      setNotice("Room added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Room failed: ${cause.message}`
          : "Room failed.",
      );
    }
  }

  async function removeRoom(room: Room) {
    if (!window.confirm(`Delete room ${room.number}?`)) return;
    setError("");
    try {
      await request(`/api/rooms/${room.id}`, { method: "DELETE" });
      setNotice(`Room ${room.number} removed.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Remove failed: ${cause.message}`
          : "Remove failed.",
      );
    }
  }

  async function setRoomStatus(room: Room, status: string) {
    if (
      status === "maintenance" &&
      !window.confirm(`Mark room ${room.number} out of service?`)
    ) {
      return;
    }
    setError("");
    try {
      await request(`/api/rooms/${room.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setNotice(
        `Room ${room.number} marked ${ROOM_STATUS_LABELS[status] ?? status}.`,
      );
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Room update failed: ${cause.message}`
          : "Room update failed.",
      );
    }
  }

  function selectBookingRoom(id: string) {
    setBookingRoomId(id);
    const room = availableRooms.find((entry) => entry.id === id);
    if (room) setBookingRate((room.base_rate_minor / 100).toFixed(2));
  }

  function startBooking(room?: Room) {
    if (room) {
      setBookingRoomId(room.id);
      setBookingRate((room.base_rate_minor / 100).toFixed(2));
    }
    window.setTimeout(() => {
      bookingFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 0);
  }

  async function createBooking() {
    if (!bookingRoomId || !guestName.trim()) return;
    setError("");
    try {
      await request("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId,
          room_id: bookingRoomId,
          guest_name: guestName.trim(),
          ...(guestPhone.trim() ? { guest_phone: guestPhone.trim() } : {}),
          ...(guestEmail.trim() ? { guest_email: guestEmail.trim() } : {}),
          adults: Math.max(1, Number(adults) || 1),
          children: Math.max(0, Number(children) || 0),
          source: bookingSource,
          check_in_date: checkIn,
          check_out_date: checkOut,
          rate_minor: toMinor(Number(bookingRate) || 0),
          deposit_minor: toMinor(Number(deposit) || 0),
          deposit_method: depositMethod,
          ...(depositReference.trim()
            ? { deposit_reference: depositReference.trim() }
            : {}),
          ...(bookingNotes.trim() ? { notes: bookingNotes.trim() } : {}),
        }),
      });
      setGuestName("");
      setGuestPhone("");
      setGuestEmail("");
      setAdults("1");
      setChildren("0");
      setBookingSource("manual");
      setDeposit((minimumBookingDeposit / 100).toFixed(2));
      setDepositMethod("cash");
      setDepositReference("");
      setBookingNotes("");
      setNotice("Booking created.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message === "room_unavailable"
            ? "That room is not available for the selected dates."
            : cause.message === "deposit_required"
              ? `A deposit of at least ${money(minimumBookingDeposit)} is required to confirm this booking.`
              : `Booking failed: ${cause.message}`
          : "Booking failed.",
      );
    }
  }

  async function bookingAction(
    booking: Booking,
    action: "check-in" | "check-out" | "cancel",
  ) {
    if (action === "cancel" && !window.confirm("Cancel this booking?")) return;
    setError("");
    const send = (body?: Record<string, string>) =>
      request(`/api/bookings/${booking.id}/${action}`, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    try {
      await send(
        action === "cancel"
          ? { reason: "Cancelled from Rooms" }
          : undefined,
      );
      setNotice(
        action === "check-in"
          ? `${booking.guest_name} checked in.`
          : action === "check-out"
            ? `${booking.guest_name} checked out. Room is now cleaning.`
            : "Booking cancelled.",
      );
      await refresh();
      return;
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      const needsException =
        (action === "check-in" && code === "check in payment required") ||
        (action === "check-out" && code === "balance outstanding");
      if (needsException && ["owner", "manager"].includes(role)) {
        const reason = window.prompt(
          action === "check-in"
            ? "The guest has not paid the required 50%. Enter the authorized exception reason:"
            : "A balance is outstanding. Enter the authorized exception reason:",
        );
        if (reason && reason.trim().length >= 5) {
          try {
            await send({ exception_notes: reason.trim() });
            setNotice(
              action === "check-in"
                ? `${booking.guest_name} checked in with a recorded exception.`
                : `${booking.guest_name} checked out with a recorded exception.`,
            );
            await refresh();
            return;
          } catch (retryCause) {
            setError(
              retryCause instanceof Error
                ? `Booking action failed: ${retryCause.message}`
                : "Booking action failed.",
            );
            return;
          }
        }
      }
      setError(
        cause instanceof Error
          ? code === "balance outstanding"
            ? "Collect the outstanding balance before check-out."
            : code === "check in payment required"
              ? "Collect the required deposit before check-in, or record an owner/manager exception."
              : `Booking action failed: ${code}`
          : "Booking action failed.",
      );
    }
  }

  function openPayment(booking: Booking) {
    setPaymentBookingId(booking.id);
    setPaymentAmount(Math.max(0, booking.balance_minor / 100).toFixed(2));
    setPaymentMethod("cash");
    setPaymentRef("");
    setPaymentNotes("");
  }

  async function addPayment() {
    const booking = bookings.find((entry) => entry.id === paymentBookingId);
    if (!booking) return;
    const amount = toMinor(Number(paymentAmount) || 0);
    if (amount <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    if (amount > booking.balance_minor) {
      setError(
        `Payment cannot exceed the outstanding balance of ${money(booking.balance_minor)}.`,
      );
      return;
    }
    setError("");
    setPaymentBusy(true);
    try {
      await request(`/api/bookings/${booking.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          method: paymentMethod,
          amount_minor: amount,
          ...(paymentRef.trim() ? { reference: paymentRef.trim() } : {}),
          ...(paymentNotes.trim() ? { notes: paymentNotes.trim() } : {}),
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setPaymentBookingId("");
      setNotice("Payment recorded.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Payment failed: ${cause.message}`
          : "Payment failed.",
      );
    } finally {
      setPaymentBusy(false);
    }
  }

  async function sendRoomService(booking: Booking) {
    const items = Object.entries(serviceItems).flatMap(([itemId, quantity]) =>
      quantity > 0 ? [{ item_id: itemId, quantity }] : [],
    );
    if (!items.length) return;
    setError("");
    try {
      await request("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId,
          booking_id: booking.id,
          send: true,
          idempotency_key: crypto.randomUUID(),
          items,
        }),
      });
      setServiceBookingId("");
      setServiceItems({});
      setNotice(`Kitchen order sent to room ${booking.room_number}.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message === "bar_items_require_payment"
            ? "Bar items must be paid immediately and cannot be charged to the room."
            : `Room service failed: ${cause.message}`
          : "Room service failed.",
      );
    }
  }

  async function markDelivery(order: RoomOrder, status: string) {
    setError("");
    try {
      await request(`/api/orders/${order.id}/delivery`, {
        method: "POST",
        body: JSON.stringify({
          status,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setNotice(
        `${order.number} marked ${DELIVERY_STATUS_LABELS[status] ?? status}.`,
      );
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Delivery update failed: ${cause.message}`
          : "Delivery update failed.",
      );
    }
  }

  const today = isoDay(0);
  const activeBookings = bookings.filter((booking) =>
    ["booked", "checked_in"].includes(booking.status),
  );
  const inHouse = bookings.filter((booking) => booking.status === "checked_in");
  const arrivals = bookings.filter(
    (booking) => booking.status === "booked" && booking.check_in_date === today,
  );
  const departures = bookings.filter(
    (booking) =>
      booking.status === "checked_in" && booking.check_out_date === today,
  );
  const outstanding = activeBookings.reduce(
    (sum, booking) => sum + Math.max(0, booking.balance_minor),
    0,
  );
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      available: 0,
      occupied: 0,
      cleaning: 0,
      maintenance: 0,
    };
    for (const room of rooms) {
      counts[room.status] = (counts[room.status] ?? 0) + 1;
    }
    return counts;
  }, [rooms]);
  const floors = useMemo(
    () =>
      [...new Set(rooms.map((room) => room.floor).filter(Boolean))] as string[],
    [rooms],
  );
  const filteredRooms = rooms.filter((room) => {
    if (roomStatusFilter !== "all" && room.status !== roomStatusFilter) {
      return false;
    }
    if (floorFilter !== "all" && (room.floor ?? "") !== floorFilter) {
      return false;
    }
    const term = roomSearch.trim().toLowerCase();
    if (!term) return true;
    const booking = bookings.find(
      (entry) =>
        entry.room_id === room.id &&
        ["booked", "checked_in"].includes(entry.status),
    );
    return [
      room.number,
      room.room_type_name,
      room.floor ?? "",
      booking?.guest_name ?? "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(term);
  });
  const tabBookings = bookings.filter((booking) => {
    if (bookingTab === "active") return booking.status === "checked_in";
    if (bookingTab === "upcoming") return booking.status === "booked";
    if (bookingTab === "history") {
      return ["checked_out", "cancelled"].includes(booking.status);
    }
    return true;
  });
  const filteredBookings = [...tabBookings]
    .filter((booking) => {
      const term = bookingSearch.trim().toLowerCase();
      if (!term) return true;
      return [
        booking.guest_name,
        booking.room_number,
        booking.guest_phone ?? "",
        booking.source,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    })
    .sort((left, right) => {
      if (bookingSort === "guest") {
        return left.guest_name.localeCompare(right.guest_name);
      }
      if (bookingSort === "balance") {
        return right.balance_minor - left.balance_minor;
      }
      if (bookingSort === "created") {
        return right.created_at.localeCompare(left.created_at);
      }
      return left.check_in_date.localeCompare(right.check_in_date);
    });
  const tabCounts = {
    active: inHouse.length,
    upcoming: bookings.filter((booking) => booking.status === "booked").length,
    history: bookings.filter((booking) =>
      ["checked_out", "cancelled"].includes(booking.status),
    ).length,
    all: bookings.length,
  };
  const formNights = Math.max(
    0,
    Math.round(
      (new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86_400_000,
    ),
  );
  const folioBooking =
    bookings.find((booking) => booking.id === folioBookingId) ?? null;
  const paymentBooking =
    bookings.find((booking) => booking.id === paymentBookingId) ?? null;

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Accommodation</span>
          <h1>Rooms</h1>
          <p className="muted">
            {canBook
              ? "Manage rooms, bookings, guest folios and room-service delivery."
              : "Review every room, clear departures and deliver room-service orders."}
          </p>
        </div>
        <div className="workspace-stats">
          <span>
            <strong>{inHouse.length}</strong> in house
          </span>
          <span>
            <strong>{statusCounts.available ?? 0}</strong> ready
          </span>
          {canSeeBalances ? (
            <span>
              <strong>{money(outstandingSummary?.total_minor ?? outstanding)}</strong>{" "}
              outstanding
            </span>
          ) : null}
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      {canSeeBalances && outstandingSummary ? (
        <section className="card outstanding-panel" aria-label="Room balances">
          <header className="area-head">
            <h2>Outstanding room balances</h2>
            <span>
              {outstandingSummary.count} booking
              {outstandingSummary.count === 1 ? "" : "s"} ·{" "}
              {money(outstandingSummary.total_minor)}
            </span>
          </header>
          {outstandingSummary.bookings.length === 0 ? (
            <p className="muted">No room balances are outstanding.</p>
          ) : (
            <div className="outstanding-list">
              {outstandingSummary.bookings.map((row) => (
                <div className="outstanding-row" key={row.booking_id}>
                  <span>
                    <strong>Room {row.room_number}</strong> · {row.guest_name}
                  </span>
                  <span className={`status-badge status-badge--${row.status}`}>
                    {row.status.replace("_", " ")}
                  </span>
                  <strong>{money(row.balance_minor)}</strong>
                  <small>
                    Paid {money(row.paid_minor)} of {money(row.total_minor)}
                  </small>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section className="room-summary-grid" aria-label="Daily operations">
        <div className="summary-card summary-card--available">
          <span>Available</span>
          <strong>{statusCounts.available ?? 0}</strong>
          <small>Ready to sell</small>
        </div>
        <div className="summary-card summary-card--occupied">
          <span>Occupied</span>
          <strong>{statusCounts.occupied ?? 0}</strong>
          <small>Guests in house</small>
        </div>
        <div className="summary-card summary-card--cleaning">
          <span>Cleaning</span>
          <strong>{statusCounts.cleaning ?? 0}</strong>
          <small>Awaiting housekeeping</small>
        </div>
        <div className="summary-card summary-card--maintenance">
          <span>Maintenance</span>
          <strong>{statusCounts.maintenance ?? 0}</strong>
          <small>Out of service</small>
        </div>
        <div className="summary-card">
          <span>Arrivals</span>
          <strong>{arrivals.length}</strong>
          <small>Due today</small>
        </div>
        <div className="summary-card">
          <span>Departures</span>
          <strong>{departures.length}</strong>
          <small>Due today</small>
        </div>
      </section>

      {canManageRooms ? (
        <>
          <div className="section-separator" role="separator">
            <span>Accommodation setup</span>
          </div>
          <div className="bill-grid">
            <section className="card bill-card">
              <header className="area-head">
                <h2>Room types</h2>
                <span>owner</span>
              </header>
              <div className="bill-controls">
                <label>
                  <span>Name</span>
                  <input
                    value={typeName}
                    onChange={(event) => setTypeName(event.target.value)}
                    placeholder="Standard, Ensuite..."
                  />
                </label>
                <label>
                  <span>Description / amenities</span>
                  <input
                    value={typeDescription}
                    onChange={(event) => setTypeDescription(event.target.value)}
                    placeholder="Wi-Fi, bathroom, kitchenette..."
                  />
                </label>
                <label>
                  <span>Nightly rate (KES)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={typeRate}
                    onChange={(event) => setTypeRate(event.target.value)}
                  />
                </label>
                <label>
                  <span>Capacity</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={typeCapacity}
                    onChange={(event) => setTypeCapacity(event.target.value)}
                  />
                </label>
                <label>
                  <span>Beds</span>
                  <input
                    value={typeBeds}
                    onChange={(event) => setTypeBeds(event.target.value)}
                  />
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={typeKitchen}
                    onChange={(event) => setTypeKitchen(event.target.checked)}
                  />
                  <span>Kitchen</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={typeBathroom}
                    onChange={(event) => setTypeBathroom(event.target.checked)}
                  />
                  <span>Bathroom</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={typeWifi}
                    onChange={(event) => setTypeWifi(event.target.checked)}
                  />
                  <span>Wi-Fi</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={typeTv}
                    onChange={(event) => setTypeTv(event.target.checked)}
                  />
                  <span>TV</span>
                </label>
                <button
                  className="theme-button"
                  type="button"
                  disabled={!typeName.trim()}
                  onClick={() => void createRoomType()}
                >
                  {editingTypeId ? "Save room type" : "Add room type"}
                </button>
                {editingTypeId ? (
                  <button
                    className="theme-button"
                    type="button"
                    onClick={clearRoomTypeEdit}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
              <div className="category-admin-list">
                {roomTypes.map((type) => (
                  <div key={type.id}>
                    <span>
                      {type.name} · {money(type.base_rate_minor)} · {type.beds}
                      <small>
                        {[type.description, roomAmenityText(type)]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() => editRoomType(type)}
                    >
                      Edit
                    </button>
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() => void removeRoomType(type)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Booking API</h2>
                <span>owner</span>
              </header>
              <p className="muted">
                Issue a bearer token for a channel, then send external bookings
                with <code>Authorization: Bearer &lt;token&gt;</code>.
              </p>
              <div className="bill-controls">
                <label>
                  <span>Channel name</span>
                  <input
                    value={channelName}
                    onChange={(event) => setChannelName(event.target.value)}
                    placeholder="Website, Booking.com..."
                  />
                </label>
                <button
                  className="theme-button"
                  type="button"
                  disabled={!channelName.trim()}
                  onClick={() => void createChannel()}
                >
                  Create token
                </button>
              </div>
              {channelToken ? (
                <p className="muted">
                  New token:{" "}
                  <code className="token-value">{channelToken}</code>
                </p>
              ) : null}
              <div className="category-admin-list">
                {channels.map((channel) => (
                  <div key={channel.id}>
                    <span>
                      {channel.name} ·{" "}
                      {channel.is_active ? "active" : "revoked"}
                      {channel.last_used_at ? " · used" : ""}
                    </span>
                    <button
                      className="theme-button"
                      type="button"
                      disabled={!channel.is_active}
                      onClick={() => void revokeChannel(channel)}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Add room</h2>
                <span>owner</span>
              </header>
              <div className="bill-controls">
                <label>
                  <span>Room type</span>
                  <select
                    value={roomTypeId}
                    onChange={(event) => setRoomTypeId(event.target.value)}
                  >
                    {roomTypes.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Room number</span>
                  <input
                    value={roomNumber}
                    onChange={(event) => setRoomNumber(event.target.value)}
                    placeholder="101"
                  />
                </label>
                <label>
                  <span>Floor</span>
                  <input
                    value={roomFloor}
                    onChange={(event) => setRoomFloor(event.target.value)}
                    placeholder="Ground"
                  />
                </label>
                <button
                  className="theme-button"
                  type="button"
                  disabled={!roomTypeId || !roomNumber.trim()}
                  onClick={() => void createRoom()}
                >
                  Add room
                </button>
              </div>
            </section>
          </div>
        </>
      ) : null}

      <section className="card bill-card">
        <header className="area-head">
          <h2>Room status</h2>
          <span>
            {filteredRooms.length} of {rooms.length} rooms
          </span>
        </header>
        <div className="room-filters">
          <label>
            <span>Search</span>
            <input
              value={roomSearch}
              onChange={(event) => setRoomSearch(event.target.value)}
              placeholder="Room, guest, type..."
            />
          </label>
          <label>
            <span>Status</span>
            <select
              value={roomStatusFilter}
              onChange={(event) => setRoomStatusFilter(event.target.value)}
            >
              <option value="all">All statuses</option>
              {Object.entries(ROOM_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Floor</span>
            <select
              value={floorFilter}
              onChange={(event) => setFloorFilter(event.target.value)}
            >
              <option value="all">All floors</option>
              {floors.map((floor) => (
                <option key={floor} value={floor}>
                  {floor}
                </option>
              ))}
            </select>
          </label>
        </div>
        {filteredRooms.length === 0 ? (
          <p className="muted">No rooms match these filters.</p>
        ) : (
          <div className="room-grid">
            {filteredRooms.map((room) => {
              const booking = activeBookings.find(
                (entry) => entry.room_id === room.id,
              );
              return (
                <article
                  className={`room-card room-card--${room.status}`}
                  key={room.id}
                >
                  <div className="room-card-head">
                    <div>
                      <strong>Room {room.number}</strong>
                      <small>
                        {room.room_type_name}
                        {room.floor ? ` · ${room.floor}` : ""}
                      </small>
                    </div>
                    <span className={`status-badge status-badge--${room.status}`}>
                      {ROOM_STATUS_LABELS[room.status] ?? room.status}
                    </span>
                  </div>
                  <div className="room-card-meta">
                    <span>{room.beds}</span>
                    <span>Sleeps {room.capacity}</span>
                    <span>{money(room.base_rate_minor)}/night</span>
                  </div>
                  {room.description ? (
                    <small className="muted">{room.description}</small>
                  ) : null}
                  <small className="muted">{roomAmenityText(room)}</small>
                  {booking ? (
                    <div className="room-guest">
                      <span>
                        {room.status === "occupied" ? "In room" : "Next guest"}
                      </span>
                      <strong>{booking.guest_name}</strong>
                      <small>
                        {booking.check_in_date} to {booking.check_out_date}
                      </small>
                    </div>
                  ) : null}
                  <div className="room-actions">
                    {canBook && room.status === "available" ? (
                      <button
                        className="btn-primary"
                        type="button"
                        onClick={() => startBooking(room)}
                      >
                        Book
                      </button>
                    ) : null}
                    {canBook && booking ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => setFolioBookingId(booking.id)}
                      >
                        Folio
                      </button>
                    ) : null}
                    {canBook && booking?.status === "booked" ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void bookingAction(booking, "check-in")}
                      >
                        Check in
                      </button>
                    ) : null}
                    {canBook && booking?.status === "checked_in" ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void bookingAction(booking, "check-out")}
                      >
                        Check out
                      </button>
                    ) : null}
                    {canManageRoomStatus
                      ? (ROOM_TRANSITIONS[room.status] ?? []).map((status) => (
                          <button
                            className="theme-button"
                            type="button"
                            key={status}
                            onClick={() => void setRoomStatus(room, status)}
                          >
                            {status === "available"
                              ? room.status === "maintenance"
                                ? "Return to service"
                                : "Mark clean"
                              : status === "cleaning"
                                ? "Start cleaning"
                                : "Maintenance"}
                          </button>
                        ))
                      : null}
                    {canManageRooms ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => void removeRoom(room)}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {canBook ? (
        <section
          className="card bill-card"
          id="new-booking"
          ref={bookingFormRef}
        >
          <header className="area-head">
            <h2>New booking</h2>
            <span>{availableRooms.length} rooms available</span>
          </header>
          <div className="booking-form-layout">
            <div className="booking-form">
              <fieldset className="form-section">
                <legend>Guest details</legend>
                <label>
                  <span>Guest name</span>
                  <input
                    value={guestName}
                    onChange={(event) => setGuestName(event.target.value)}
                    placeholder="Full name"
                  />
                </label>
                <label>
                  <span>Phone</span>
                  <input
                    value={guestPhone}
                    onChange={(event) => setGuestPhone(event.target.value)}
                    placeholder="+254..."
                  />
                </label>
                <label>
                  <span>Email</span>
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(event) => setGuestEmail(event.target.value)}
                    placeholder="guest@example.com"
                  />
                </label>
                <label>
                  <span>Source</span>
                  <select
                    value={bookingSource}
                    onChange={(event) => setBookingSource(event.target.value)}
                  >
                    {Object.entries(BOOKING_SOURCE_LABELS).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </fieldset>

              <fieldset className="form-section">
                <legend>Stay</legend>
                <label>
                  <span>Check-in</span>
                  <input
                    type="date"
                    value={checkIn}
                    onChange={(event) => setCheckIn(event.target.value)}
                  />
                </label>
                <label>
                  <span>Check-out</span>
                  <input
                    type="date"
                    value={checkOut}
                    onChange={(event) => setCheckOut(event.target.value)}
                  />
                </label>
                <label>
                  <span>Adults</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={adults}
                    onChange={(event) => setAdults(event.target.value)}
                  />
                </label>
                <label>
                  <span>Children</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={children}
                    onChange={(event) => setChildren(event.target.value)}
                  />
                </label>
              </fieldset>

              <fieldset className="form-section">
                <legend>Room and payment</legend>
                <label>
                  <span>Available room</span>
                  <select
                    value={bookingRoomId}
                    onChange={(event) => selectBookingRoom(event.target.value)}
                    disabled={!availableRooms.length}
                  >
                    {availableRooms.length === 0 ? (
                      <option value="">No rooms available</option>
                    ) : null}
                    {availableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.number} · {room.room_type_name} · sleeps{" "}
                        {room.capacity}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Nightly rate (KES)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={bookingRate}
                    onChange={(event) => setBookingRate(event.target.value)}
                  />
                </label>
                <label>
                  <span>Deposit (KES)</span>
                  <input
                    type="number"
                    min={minimumBookingDeposit / 100}
                    step={0.01}
                    value={deposit}
                    onChange={(event) => setDeposit(event.target.value)}
                  />
                  <small className="muted">
                    Minimum {money(minimumBookingDeposit)}
                  </small>
                </label>
                <label>
                  <span>Deposit method</span>
                  <select
                    value={depositMethod}
                    onChange={(event) => setDepositMethod(event.target.value)}
                  >
                    <option value="cash">Cash</option>
                    <option value="mpesa_manual">M-Pesa manual</option>
                    <option value="mpesa_stk">M-Pesa STK</option>
                    <option value="pdq_card">Card</option>
                  </select>
                </label>
                <label>
                  <span>Payment proof / reference</span>
                  <input
                    value={depositReference}
                    onChange={(event) =>
                      setDepositReference(event.target.value)
                    }
                    placeholder="M-Pesa code, receipt or card reference"
                  />
                </label>
                <label className="form-wide">
                  <span>Notes</span>
                  <input
                    value={bookingNotes}
                    onChange={(event) => setBookingNotes(event.target.value)}
                    placeholder="Arrival time, preferences..."
                  />
                </label>
              </fieldset>
            </div>

            <aside className="booking-summary">
              <span className="eyebrow">Stay summary</span>
              <strong>
                {formNights} night{formNights === 1 ? "" : "s"}
              </strong>
              <small>
                {checkIn} to {checkOut}
              </small>
              <small>
                {Math.max(1, Number(adults) || 1)} adult
                {Math.max(1, Number(adults) || 1) === 1 ? "" : "s"}
                {Number(children) > 0
                  ? ` · ${Number(children)} child${Number(children) === 1 ? "" : "ren"}`
                  : ""}
              </small>
              <div className="booking-summary-row">
                <span>Room total</span>
                <strong>
                  {money(formNights * toMinor(Number(bookingRate) || 0))}
                </strong>
              </div>
              <div className="booking-summary-row">
                <span>Deposit</span>
                <span>{money(toMinor(Number(deposit) || 0))}</span>
              </div>
              <button
                className="btn-primary"
                type="button"
                disabled={!bookingRoomId || !guestName.trim() || formNights < 1}
                onClick={() => void createBooking()}
              >
                Create booking
              </button>
              <p className="muted">
                Availability is checked again by the server before the booking
                is saved.
              </p>
            </aside>
          </div>
        </section>
      ) : null}

      {canSeeOrders ? (
        <section className="card bill-card">
          <header className="area-head">
            <h2>Room service orders</h2>
            <span>{roomOrders.length} recent</span>
          </header>
          {roomOrders.length === 0 ? (
            <p className="muted">No room-service orders yet.</p>
          ) : (
            <div className="room-order-grid">
              {roomOrders.map((order) => (
                <article className="room-order-card" key={order.id}>
                  <div className="room-card-head">
                    <div>
                      <strong>Room {order.room_number}</strong>
                      <small>{order.guest_name}</small>
                    </div>
                    <span
                      className={`status-badge status-badge--${order.delivery_status ?? "pending"}`}
                    >
                      {DELIVERY_STATUS_LABELS[order.delivery_status ?? "pending"] ??
                        order.delivery_status ??
                        "Preparing"}
                    </span>
                  </div>
                  <small>
                    {order.number}
                    {canBook ? ` · ${money(order.total_minor)}` : ""} ·{" "}
                    {order.status}
                  </small>
                  <small>
                    {order.items
                      .map((item) => `${item.quantity}x ${item.name}`)
                      .join(", ")}
                  </small>
                  <div className="room-actions">
                    {["pending", "preparing", "ready"].includes(
                      order.delivery_status ?? "pending",
                    ) && order.status !== "closed" ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() =>
                          void markDelivery(order, "out_for_delivery")
                        }
                      >
                        Out for delivery
                      </button>
                    ) : null}
                    {order.delivery_status === "out_for_delivery" ? (
                      <button
                        className="btn-primary"
                        type="button"
                        onClick={() => void markDelivery(order, "delivered")}
                      >
                        Mark delivered
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section className="card bill-card">
        <header className="area-head">
          <h2>Bookings</h2>
          <span>{filteredBookings.length} shown</span>
        </header>
        <div className="booking-toolbar">
          <div className="segmented" role="tablist" aria-label="Booking filter">
            {(
              [
                ["active", "In house"],
                ["upcoming", "Upcoming"],
                ["history", "History"],
                ["all", "All"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={bookingTab === value}
                className={bookingTab === value ? "segmented--active" : ""}
                onClick={() => setBookingTab(value)}
              >
                {label} ({tabCounts[value]})
              </button>
            ))}
          </div>
          <label>
            <span>Search</span>
            <input
              value={bookingSearch}
              onChange={(event) => setBookingSearch(event.target.value)}
              placeholder="Guest, room, phone..."
            />
          </label>
          <label>
            <span>Sort</span>
            <select
              value={bookingSort}
              onChange={(event) => setBookingSort(event.target.value)}
            >
              <option value="check_in">Check-in date</option>
              <option value="guest">Guest name</option>
              <option value="balance">Outstanding balance</option>
              <option value="created">Newest booking</option>
            </select>
          </label>
        </div>

        {filteredBookings.length === 0 ? (
          <p className="muted">No bookings match this view.</p>
        ) : (
          <div className="booking-list">
            {filteredBookings.map((booking) => {
              const paidPercent =
                booking.total_minor > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (booking.paid_minor / booking.total_minor) * 100,
                      ),
                    )
                  : 100;
              return (
                <article
                  className={`booking-card booking-card--${booking.status}`}
                  key={booking.id}
                >
                  <header className="booking-card-head">
                    <div>
                      <strong>{booking.guest_name}</strong>
                      <span>
                        Room {booking.room_number} · {booking.room_type_name}
                      </span>
                    </div>
                    <div className="booking-badges">
                      <span
                        className={`status-badge status-badge--${booking.status}`}
                      >
                        {BOOKING_STATUS_LABELS[booking.status] ?? booking.status}
                      </span>
                      <span className="source-badge">
                        {BOOKING_SOURCE_LABELS[booking.source] ?? booking.source}
                      </span>
                    </div>
                  </header>
                  <div className="booking-meta">
                    <span>
                      {booking.check_in_date} to {booking.check_out_date}
                    </span>
                    <span>
                      {booking.nights} night{booking.nights === 1 ? "" : "s"}
                    </span>
                    <span>
                      {booking.adults} adult
                      {booking.adults === 1 ? "" : "s"}
                      {booking.children
                        ? ` · ${booking.children} child${booking.children === 1 ? "" : "ren"}`
                        : ""}
                    </span>
                    {booking.guest_phone ? <span>{booking.guest_phone}</span> : null}
                  </div>
                  {canBook ? (
                    <>
                      <div
                        className="payment-progress"
                        aria-label="Paid progress"
                      >
                        <span style={{ width: `${paidPercent}%` }} />
                      </div>
                      <div className="booking-money">
                        <span>
                          Room <strong>{money(booking.room_total_minor)}</strong>
                        </span>
                        <span>
                          Kitchen <strong>{money(booking.charges_minor)}</strong>
                        </span>
                        <span>
                          Paid <strong>{money(booking.paid_minor)}</strong>
                        </span>
                        <span>
                          Balance <strong>{money(booking.balance_minor)}</strong>
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="room-actions">
                    {canBook ? (
                      <button
                        className="theme-button"
                        type="button"
                        onClick={() => setFolioBookingId(booking.id)}
                      >
                        View folio
                      </button>
                    ) : null}
                    <button
                      className="theme-button"
                      type="button"
                      onClick={() =>
                        setExpandedBookingId(
                          expandedBookingId === booking.id ? "" : booking.id,
                        )
                      }
                    >
                      {expandedBookingId === booking.id ? "Hide" : "Details"}
                    </button>
                    {canBook && booking.status === "booked" ? (
                      <>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() =>
                            void bookingAction(booking, "check-in")
                          }
                        >
                          Check in
                        </button>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => void bookingAction(booking, "cancel")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : null}
                    {canBook && booking.status === "checked_in" ? (
                      <>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => {
                            setExpandedBookingId(booking.id);
                            setServiceBookingId(
                              serviceBookingId === booking.id ? "" : booking.id,
                            );
                            setServiceItems({});
                          }}
                        >
                          Room service
                        </button>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => openPayment(booking)}
                        >
                          Add payment
                        </button>
                        <button
                          className="btn-primary"
                          type="button"
                          onClick={() =>
                            void bookingAction(booking, "check-out")
                          }
                        >
                          Check out
                        </button>
                      </>
                    ) : null}
                  </div>

                  {expandedBookingId === booking.id ? (
                    <div className="booking-detail">
                      {booking.notes ? (
                        <p className="muted">Notes: {booking.notes}</p>
                      ) : null}
                      <div className="booking-detail-grid">
                        <div>
                          <strong>Charges</strong>
                          {booking.charges.length ? (
                            booking.charges.map((charge) => (
                              <div className="detail-row" key={charge.id}>
                                <span>
                                  {charge.number} · {charge.status}
                                </span>
                                <span>{money(charge.total_minor)}</span>
                              </div>
                            ))
                          ) : (
                            <p className="muted">No room charges yet.</p>
                          )}
                        </div>
                        {canBook ? (
                          <div>
                            <strong>Payments</strong>
                            {booking.payments.length ? (
                              booking.payments.map((payment) => (
                                <div className="detail-row" key={payment.id}>
                                  <span>
                                    {payment.kind} · {payment.method}
                                    {payment.reference
                                      ? ` · ${payment.reference}`
                                      : ""}
                                  </span>
                                  <span>{money(payment.amount_minor)}</span>
                                </div>
                              ))
                            ) : (
                              <p className="muted">
                                Deposit {money(booking.deposit_minor)} only.
                              </p>
                            )}
                          </div>
                        ) : null}
                      </div>
                      {serviceBookingId === booking.id ? (
                        <div className="room-service">
                          <strong>Room service menu</strong>
                          <p className="muted">
                            Kitchen and bar items are added to this guest's folio.
                          </p>
                          {serviceMenuItems.length === 0 ? (
                            <p className="muted">
                              Assign menu items to a kitchen or bar station first.
                            </p>
                          ) : (
                            serviceMenuItems.map((item) => (
                              <div className="room-service-row" key={item.id}>
                                <span>
                                  {item.name} · {money(item.price_minor)} ·{" "}
                                  {stationsById.get(item.station_id ?? "")?.type ??
                                    "station"}
                                </span>
                                <div>
                                  <button
                                    className="theme-button"
                                    type="button"
                                    onClick={() =>
                                      setServiceItems((current) => ({
                                        ...current,
                                        [item.id]: Math.max(
                                          0,
                                          (current[item.id] ?? 0) - 1,
                                        ),
                                      }))
                                    }
                                  >
                                    -
                                  </button>
                                  <span>{serviceItems[item.id] ?? 0}</span>
                                  <button
                                    className="theme-button"
                                    type="button"
                                    onClick={() =>
                                      setServiceItems((current) => ({
                                        ...current,
                                        [item.id]:
                                          (current[item.id] ?? 0) + 1,
                                      }))
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                          <button
                            className="btn-primary"
                            type="button"
                            disabled={
                              !Object.values(serviceItems).some(
                                (value) => value > 0,
                              )
                            }
                            onClick={() => void sendRoomService(booking)}
                          >
                            Send to kitchen
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {folioBooking ? (
        <RoomModal
          title={`${folioBooking.guest_name} · Room ${folioBooking.room_number}`}
          subtitle={`${folioBooking.check_in_date} to ${folioBooking.check_out_date} · ${folioBooking.nights} night${folioBooking.nights === 1 ? "" : "s"}`}
          onClose={() => setFolioBookingId("")}
        >
          <div className="folio-grid">
            <div className="folio-panel">
              <span className="eyebrow">Stay</span>
              <div className="detail-row">
                <span>Status</span>
                <strong>
                  {BOOKING_STATUS_LABELS[folioBooking.status] ??
                    folioBooking.status}
                </strong>
              </div>
              <div className="detail-row">
                <span>Room type</span>
                <strong>{folioBooking.room_type_name}</strong>
              </div>
              <div className="detail-row">
                <span>Guests</span>
                <strong>
                  {folioBooking.adults} adult
                  {folioBooking.adults === 1 ? "" : "s"}
                  {folioBooking.children
                    ? ` · ${folioBooking.children} child${folioBooking.children === 1 ? "" : "ren"}`
                    : ""}
                </strong>
              </div>
              <div className="detail-row">
                <span>Source</span>
                <strong>
                  {BOOKING_SOURCE_LABELS[folioBooking.source] ??
                    folioBooking.source}
                </strong>
              </div>
              {folioBooking.notes ? (
                <p className="muted">{folioBooking.notes}</p>
              ) : null}
            </div>
            <div className="folio-panel">
              <span className="eyebrow">Folio</span>
              <div className="detail-row">
                <span>Room charges</span>
                <strong>{money(folioBooking.room_total_minor)}</strong>
              </div>
              <div className="detail-row">
                <span>Kitchen charges</span>
                <strong>{money(folioBooking.charges_minor)}</strong>
              </div>
              <div className="detail-row">
                <span>Paid</span>
                <strong>{money(folioBooking.paid_minor)}</strong>
              </div>
              <div className="detail-row detail-row--total">
                <span>Balance</span>
                <strong>{money(folioBooking.balance_minor)}</strong>
              </div>
            </div>
          </div>
          <div className="folio-grid">
            <div className="folio-panel">
              <span className="eyebrow">Charges</span>
              {folioBooking.charges.length ? (
                folioBooking.charges.map((charge) => (
                  <div className="detail-row" key={charge.id}>
                    <span>
                      {charge.number} · {charge.status}
                    </span>
                    <span>{money(charge.total_minor)}</span>
                  </div>
                ))
              ) : (
                <p className="muted">No room charges yet.</p>
              )}
            </div>
            <div className="folio-panel">
              <span className="eyebrow">Payments</span>
              {folioBooking.payments.length ? (
                folioBooking.payments.map((payment) => (
                  <div className="detail-row" key={payment.id}>
                    <span>
                      {payment.method}
                      {payment.reference ? ` · ${payment.reference}` : ""}
                      {payment.created_by_name
                        ? ` · ${payment.created_by_name}`
                        : ""}
                      {payment.notes ? ` · ${payment.notes}` : ""}
                    </span>
                    <span>{money(payment.amount_minor)}</span>
                  </div>
                ))
              ) : (
                <p className="muted">No payments recorded yet.</p>
              )}
            </div>
          </div>
          <div className="room-actions">
            {canBook && folioBooking.status === "booked" ? (
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  void bookingAction(folioBooking, "check-in");
                  setFolioBookingId("");
                }}
              >
                Check in
              </button>
            ) : null}
            {canBook && folioBooking.status === "checked_in" ? (
              <button
                className="theme-button"
                type="button"
                onClick={() => openPayment(folioBooking)}
              >
                Add payment
              </button>
            ) : null}
            {canBook && folioBooking.status === "checked_in" ? (
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  void bookingAction(folioBooking, "check-out");
                  setFolioBookingId("");
                }}
              >
                Check out
              </button>
            ) : null}
          </div>
        </RoomModal>
      ) : null}

      {paymentBooking ? (
        <RoomModal
          title={`Record payment · ${paymentBooking.guest_name}`}
          subtitle={`Room ${paymentBooking.room_number} · balance ${money(paymentBooking.balance_minor)}`}
          onClose={() => setPaymentBookingId("")}
        >
          <div className="payment-summary">
            <div>
              <span>Total</span>
              <strong>{money(paymentBooking.total_minor)}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{money(paymentBooking.paid_minor)}</strong>
            </div>
            <div>
              <span>Balance</span>
              <strong>{money(paymentBooking.balance_minor)}</strong>
            </div>
          </div>
          <div className="bill-controls">
            <label>
              <span>Amount (KES)</span>
              <input
                type="number"
                min={0}
                max={paymentBooking.balance_minor / 100}
                step={0.01}
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
              />
            </label>
            <label>
              <span>Method</span>
              <select
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="mpesa_manual">M-Pesa manual</option>
                <option value="mpesa_stk">M-Pesa STK</option>
                <option value="pdq_card">Card</option>
              </select>
            </label>
            <label>
              <span>Reference</span>
              <input
                value={paymentRef}
                onChange={(event) => setPaymentRef(event.target.value)}
              />
            </label>
            <label className="form-wide">
              <span>Notes</span>
              <input
                value={paymentNotes}
                onChange={(event) => setPaymentNotes(event.target.value)}
                placeholder="Optional payment note"
              />
            </label>
          </div>
          <div className="room-actions">
            <button
              className="btn-primary"
              type="button"
              disabled={
                paymentBusy ||
                toMinor(Number(paymentAmount) || 0) <= 0 ||
                toMinor(Number(paymentAmount) || 0) >
                  paymentBooking.balance_minor
              }
              onClick={() => void addPayment()}
            >
              {paymentBusy ? "Recording..." : "Record payment"}
            </button>
            <button
              className="theme-button"
              type="button"
              onClick={() => setPaymentBookingId("")}
            >
              Cancel
            </button>
          </div>
          <p className="muted">
            Payments are idempotent and cannot exceed the outstanding balance.
          </p>
        </RoomModal>
      ) : null}
    </div>
  );
}

function FeedbackView({ venueId }: { venueId: string }) {
  const [rows, setRows] = useState<Feedback[]>([]);
  const [category, setCategory] = useState<Feedback["category"]>("bug");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setRows(await request<Feedback[]>("/api/feedback"));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load feedback: ${cause.message}`
          : "Could not load feedback.",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function submitFeedback() {
    if (subject.trim().length < 3 || message.trim().length < 5) return;
    setError("");
    try {
      await request("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          venue_id: venueId || undefined,
          category,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      setSubject("");
      setMessage("");
      setNotice("Feedback submitted. Thank you.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Feedback failed: ${cause.message}`
          : "Feedback failed.",
      );
    }
  }

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Owner & management</span>
          <h1>Feedback</h1>
          <p className="muted">
            Send bugs, improvement ideas and questions to the product team.
          </p>
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      <div className="bill-grid">
        <section className="card bill-card">
          <header className="area-head">
            <h2>New feedback</h2>
            <span>owner / manager</span>
          </header>
          <div className="bill-controls">
            <label>
              <span>Type</span>
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as Feedback["category"])
                }
              >
                <option value="bug">Bug</option>
                <option value="improvement">Improvement</option>
                <option value="question">Question</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label>
              <span>Subject</span>
              <input
                value={subject}
                maxLength={160}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
          </div>
          <label className="note-field">
            <span>Details</span>
            <textarea
              value={message}
              maxLength={4000}
              rows={5}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <div className="builder-actions">
            <button
              className="btn-primary"
              type="button"
              disabled={subject.trim().length < 3 || message.trim().length < 5}
              onClick={() => void submitFeedback()}
            >
              Submit feedback
            </button>
          </div>
        </section>

        <section className="card receipt-preview">
          <header className="area-head">
            <h2>Submitted</h2>
            <span>{rows.length}</span>
          </header>
          {rows.length === 0 ? (
            <p className="muted">No feedback submitted yet.</p>
          ) : (
            <div className="split-list">
              {rows.map((row) => (
                <div key={row.id}>
                  <span>
                    <strong>{row.subject}</strong>
                    <small>
                      {row.category} · {row.status} ·{" "}
                      {new Date(row.created_at).toLocaleString("en-KE")}
                    </small>
                    <small>{row.message}</small>
                  </span>
                  <small>{row.user_name}</small>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function SettingsView({
  venueId,
  role,
  onStockChange,
  staffOnly = false,
  onLifecycle,
}: {
  venueId: string;
  role: Role;
  onStockChange: (enabled: boolean) => void;
  staffOnly?: boolean;
  onLifecycle?: (action: "restart" | "shutdown") => void;
}) {
  const [floor, setFloor] = useState<Floor | null>(null);
  const [settings, setSettings] = useState<VenueSettings | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [areaId, setAreaId] = useState("");
  const [tableName, setTableName] = useState("");
  const [seats, setSeats] = useState("2");
  const [areaName, setAreaName] = useState("");
  const [editingAreaId, setEditingAreaId] = useState("");
  const [editAreaName, setEditAreaName] = useState("");
  const [editingTableId, setEditingTableId] = useState("");
  const [editName, setEditName] = useState("");
  const [editSeats, setEditSeats] = useState("2");
  const [tipEnabled, setTipEnabled] = useState(false);
  const [tipThreshold, setTipThreshold] = useState("0");
  const [tipPercent, setTipPercent] = useState("0");
  const [levyPercent, setLevyPercent] = useState("0");
  const [reservationDeposit, setReservationDeposit] = useState("1000");
  const [reservationPenalty, setReservationPenalty] = useState("50");
  const [bookingDeposit, setBookingDeposit] = useState("1000");
  const [bookingPenalty, setBookingPenalty] = useState("100");
  const [checkInMinimum, setCheckInMinimum] = useState("50");
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateAuto, setUpdateAuto] = useState(false);
  const [updateWindowStart, setUpdateWindowStart] = useState("02:00");
  const [updateWindowEnd, setUpdateWindowEnd] = useState("05:00");
  const [updateBusy, setUpdateBusy] = useState<"check" | "stage" | "save" | null>(
    null,
  );
  const [updateError, setUpdateError] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffPin, setStaffPin] = useState("");
  const [staffRole, setStaffRole] = useState<Role>("waiter");
  const [editingStaffId, setEditingStaffId] = useState("");
  const [editStaffName, setEditStaffName] = useState("");
  const [editStaffPin, setEditStaffPin] = useState("");
  const [editStaffRole, setEditStaffRole] = useState<Role>("waiter");
  const [version, setVersion] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [lifecyclePin, setLifecyclePin] = useState("");
  const [lifecycleConfirm, setLifecycleConfirm] = useState("");
  const [lifecycleBusy, setLifecycleBusy] = useState<
    "restart" | "shutdown" | null
  >(null);
  const [lifecycleError, setLifecycleError] = useState("");
  const isOwner = role === "owner";
  async function checkUpdates() {
    const result = await checkForUpdates();
    if (result === "unsupported") {
      setNotice("Update checks are available in the installed app.");
      return;
    }
    if (result === "error") {
      setError("Could not check for updates.");
      return;
    }
    setError("");
    setNotice("Checked for updates.");
  }
  async function runLifecycle(action: "restart" | "shutdown") {
    setLifecycleBusy(action);
    setLifecycleError("");
    try {
      const response = await apiFetch(`/api/system/${action}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pin: lifecyclePin,
          confirmation: lifecycleConfirm,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        open_orders?: number;
        open_shifts?: number;
      };
      if (!response.ok) {
        if (result.error === "invalid_pin") {
          setLifecycleError("Owner PIN is incorrect.");
        } else if (result.error === "confirmation_mismatch") {
          setLifecycleError(
            `Type ${action === "restart" ? "RESTART" : "SHUT DOWN"} to confirm.`,
          );
        } else if (result.error === "system_busy") {
          setLifecycleError(
            `Close ${result.open_orders ?? 0} open bill(s) and ${result.open_shifts ?? 0} open shift(s) first.`,
          );
        } else if (result.error === "invalid_input") {
          setLifecycleError("Enter a 4-8 digit owner PIN and confirmation.");
        } else if (result.error === "too_many_attempts") {
          setLifecycleError("Too many attempts. Wait a minute and try again.");
        } else {
          setLifecycleError("The server rejected the request.");
        }
        return;
      }
      setLifecyclePin("");
      setLifecycleConfirm("");
      onLifecycle?.(action);
    } catch {
      setLifecycleError("Could not reach the server.");
    } finally {
      setLifecycleBusy(null);
    }
  }
  const assignableRoles: Role[] = isOwner
    ? ["owner", "manager", "cashier", "waiter", "kitchen", "housekeeping"]
    : ["cashier", "waiter", "kitchen", "housekeeping"];

  async function refresh() {
    const [
      floorResult,
      settingsResult,
      versionResult,
      staffResult,
      shiftResult,
      updateResult,
    ] = await Promise.allSettled([
      request<Floor>(`/api/floor?venue_id=${encodeURIComponent(venueId)}`),
      request<VenueSettings>(
        `/api/settings?venue_id=${encodeURIComponent(venueId)}`,
      ),
      request<{ app: string; edge: string; schema: number; build: string }>(
        "/api/version",
      ),
      request<Staff[]>("/api/staff"),
      request<Shift[]>(`/api/shifts?venue_id=${encodeURIComponent(venueId)}`),
      request<UpdateStatus>(
        `/api/updates?venue_id=${encodeURIComponent(venueId)}`,
      ),
    ]);

    const issues: string[] = [];
    if (floorResult.status === "fulfilled") {
      setFloor(floorResult.value);
      setAreaId(
        (current) => current || floorResult.value.areas[0]?.id || "",
      );
    } else {
      issues.push(`floor: ${floorResult.reason instanceof Error ? floorResult.reason.message : "failed"}`);
    }
    if (settingsResult.status === "fulfilled") {
      setSettings(settingsResult.value);
      setTipEnabled(settingsResult.value.tip_enabled);
      setTipThreshold(String(settingsResult.value.tip_threshold_minor / 100));
      setTipPercent(String(settingsResult.value.tip_percent));
      setLevyPercent(String(settingsResult.value.catering_levy_bps / 100));
      setReservationDeposit(
        String(settingsResult.value.reservation_min_deposit_minor / 100),
      );
      setReservationPenalty(
        String(settingsResult.value.reservation_cancellation_percent),
      );
      setBookingDeposit(
        String(settingsResult.value.booking_min_deposit_minor / 100),
      );
      setBookingPenalty(
        String(settingsResult.value.booking_cancellation_percent),
      );
      setCheckInMinimum(String(settingsResult.value.check_in_minimum_percent));
      setUpdateAuto(settingsResult.value.update_auto);
      setUpdateWindowStart(settingsResult.value.update_window_start);
      setUpdateWindowEnd(settingsResult.value.update_window_end);
    } else {
      issues.push(`settings: ${settingsResult.reason instanceof Error ? settingsResult.reason.message : "failed"}`);
    }
    if (versionResult.status === "fulfilled") {
      setVersion(
        `app ${versionResult.value.app} · edge ${versionResult.value.edge} · schema ${versionResult.value.schema}`,
      );
    } else {
      issues.push(`version: ${versionResult.reason instanceof Error ? versionResult.reason.message : "failed"}`);
    }
    if (staffResult.status === "fulfilled") {
      setStaff(staffResult.value);
    } else {
      issues.push(`staff: ${staffResult.reason instanceof Error ? staffResult.reason.message : "failed"}`);
    }
    if (shiftResult.status === "fulfilled") {
      setShifts(shiftResult.value);
    } else {
      issues.push(`shifts: ${shiftResult.reason instanceof Error ? shiftResult.reason.message : "failed"}`);
    }
    if (updateResult.status === "fulfilled") {
      applyUpdateStatus(updateResult.value);
    } else {
      issues.push(`updates: ${updateResult.reason instanceof Error ? updateResult.reason.message : "failed"}`);
    }
    setError(
      issues.length
        ? `Could not load some settings data (${issues.join("; ")}).`
        : "",
    );
  }

  useEffect(() => {
    void refresh();
  }, [venueId]);

  async function addArea() {
    if (!areaName.trim()) return;
    setError("");
    try {
      await request("/api/floor/areas", {
        method: "POST",
        body: JSON.stringify({ venue_id: venueId, name: areaName.trim() }),
      });
      setAreaName("");
      setNotice("Area added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? `Area failed: ${cause.message}` : "Area failed.",
      );
    }
  }

  async function renameArea(area: FloorArea) {
    if (!editAreaName.trim()) return;
    setError("");
    try {
      await request(`/api/floor/areas/${area.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editAreaName.trim() }),
      });
      setEditingAreaId("");
      setNotice(`${area.name} updated.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Area failed: ${cause.message}`
          : "Area failed.",
      );
    }
  }

  async function removeArea(area: FloorArea) {
    if (area.tables.length) return;
    if (!window.confirm(`Delete area "${area.name}"?`)) return;
    setError("");
    try {
      await request(`/api/floor/areas/${area.id}`, { method: "DELETE" });
      if (areaId === area.id) setAreaId("");
      setNotice(`${area.name} removed.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Area failed: ${cause.message}`
          : "Area failed.",
      );
    }
  }

  async function addTable() {
    if (!areaId || !tableName.trim()) return;
    setError("");
    try {
      await request("/api/floor/tables", {
        method: "POST",
        body: JSON.stringify({
          area_id: areaId,
          name: tableName.trim(),
          seats: Math.max(1, Number(seats) || 1),
        }),
      });
      setTableName("");
      setNotice("Table added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Table failed: ${cause.message}`
          : "Table failed.",
      );
    }
  }

  async function saveTable(table: FloorTable) {
    if (!editName.trim()) return;
    setError("");
    try {
      await request(`/api/floor/tables/${table.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editName.trim(),
          seats: Math.max(1, Number(editSeats) || 1),
        }),
      });
      setEditingTableId("");
      setNotice(`${table.name} updated.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Update failed: ${cause.message}`
          : "Update failed.",
      );
    }
  }

  async function removeTable(table: FloorTable) {
    setError("");
    try {
      await request(`/api/floor/tables/${table.id}`, { method: "DELETE" });
      setNotice(`${table.name} removed.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Remove failed: ${cause.message}`
          : "Remove failed.",
      );
    }
  }

  async function toggleStock() {
    if (!settings) return;
    setError("");
    try {
      const updated = await request<VenueSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          venue_id: venueId,
          stock_enabled: !settings.stock_enabled,
        }),
      });
      setSettings(updated);
      onStockChange(updated.stock_enabled);
      setNotice(
        updated.stock_enabled
          ? "Stock management enabled."
          : "Stock management disabled. Sales will no longer deplete stock.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Stock setting failed: ${cause.message}`
          : "Stock setting failed.",
      );
    }
  }


  async function saveDepositRules() {
    setError("");
    try {
      const updated = await request<VenueSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          venue_id: venueId,
          reservation_min_deposit_minor: toMinor(
            Number(reservationDeposit) || 0,
          ),
          reservation_cancellation_percent: Math.round(
            Math.max(0, Math.min(100, Number(reservationPenalty) || 0)),
          ),
          booking_min_deposit_minor: toMinor(Number(bookingDeposit) || 0),
          booking_cancellation_percent: Math.round(
            Math.max(0, Math.min(100, Number(bookingPenalty) || 0)),
          ),
          check_in_minimum_percent: Math.round(
            Math.max(0, Math.min(100, Number(checkInMinimum) || 0)),
          ),
        }),
      });
      setSettings(updated);
      setReservationDeposit(
        String(updated.reservation_min_deposit_minor / 100),
      );
      setReservationPenalty(
        String(updated.reservation_cancellation_percent),
      );
      setBookingDeposit(String(updated.booking_min_deposit_minor / 100));
      setBookingPenalty(String(updated.booking_cancellation_percent));
      setCheckInMinimum(String(updated.check_in_minimum_percent));
      setNotice("Deposit and cancellation rules saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Deposit settings failed: ${cause.message}`
          : "Deposit settings failed.",
      );
    }
  }

  async function saveTips() {
    setError("");
    try {
      const updated = await request<VenueSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          venue_id: venueId,
          tip_enabled: tipEnabled,
          tip_threshold_minor: toMinor(Number(tipThreshold) || 0),
          tip_percent: Math.round(
            Math.max(0, Math.min(100, Number(tipPercent) || 0)),
          ),
        }),
      });
      setSettings(updated);
      setTipEnabled(updated.tip_enabled);
      setTipThreshold(String(updated.tip_threshold_minor / 100));
      setTipPercent(String(updated.tip_percent));
      setNotice("Waiter tip rule saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Tip setting failed: ${cause.message}`
          : "Tip setting failed.",
      );
    }
  }

  async function saveLevy() {
    setError("");
    try {
      const updated = await request<VenueSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          venue_id: venueId,
          catering_levy_bps: Math.round(
            Math.max(0, Math.min(100, Number(levyPercent) || 0)) * 100,
          ),
        }),
      });
      setSettings(updated);
      setLevyPercent(String(updated.catering_levy_bps / 100));
      setNotice("Catering levy saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Catering levy failed: ${cause.message}`
          : "Catering levy failed.",
      );
    }
  }

  function applyUpdateStatus(next: UpdateStatus) {
    setUpdateStatus(next);
    setUpdateAuto(next.update_auto);
    setUpdateWindowStart(next.window_start);
    setUpdateWindowEnd(next.window_end);
  }

  async function saveUpdateSettings() {
    setUpdateBusy("save");
    setUpdateError("");
    try {
      const updated = await request<VenueSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          venue_id: venueId,
          update_auto: updateAuto,
          update_window_start: updateWindowStart,
          update_window_end: updateWindowEnd,
        }),
      });
      setSettings(updated);
      setNotice("Update schedule saved.");
      const next = await request<UpdateStatus>(
        `/api/updates?venue_id=${encodeURIComponent(venueId)}`,
      );
      applyUpdateStatus(next);
    } catch (cause) {
      setUpdateError(
        cause instanceof Error
          ? `Update schedule failed: ${cause.message}`
          : "Update schedule failed.",
      );
    } finally {
      setUpdateBusy(null);
    }
  }

  async function checkEdgeUpdate() {
    setUpdateBusy("check");
    setUpdateError("");
    try {
      const next = await request<UpdateStatus>(
        `/api/updates/check?venue_id=${encodeURIComponent(venueId)}`,
        { method: "POST" },
      );
      applyUpdateStatus(next);
      setNotice(
        next.latest
          ? next.available
            ? `Update ${next.latest.version} is available.`
            : "The edge is up to date."
          : "Could not read the update feed.",
      );
    } catch (cause) {
      setUpdateError(
        cause instanceof Error
          ? `Update check failed: ${cause.message}`
          : "Update check failed.",
      );
    } finally {
      setUpdateBusy(null);
    }
  }

  async function stageEdgeUpdate() {
    setUpdateBusy("stage");
    setUpdateError("");
    try {
      const next = await request<UpdateStatus>(
        `/api/updates/stage?venue_id=${encodeURIComponent(venueId)}`,
        { method: "POST" },
      );
      applyUpdateStatus(next);
      setNotice(
        next.staged
          ? `Update ${next.staged.version} downloaded and checksum-verified.`
          : "No update was staged.",
      );
    } catch (cause) {
      setUpdateError(
        cause instanceof Error
          ? `Update download failed: ${cause.message}`
          : "Update download failed.",
      );
    } finally {
      setUpdateBusy(null);
    }
  }

  async function addStaff() {
    if (!staffName.trim() || staffPin.length < 4) return;
    setError("");
    try {
      await request("/api/staff", {
        method: "POST",
        body: JSON.stringify({
          name: staffName.trim(),
          pin: staffPin,
          role: staffRole,
        }),
      });
      setStaffName("");
      setStaffPin("");
      setNotice("Staff member added.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Staff add failed: ${cause.message}`
          : "Staff add failed.",
      );
    }
  }

  async function saveStaff(member: Staff) {
    setError("");
    try {
      await request(`/api/staff/${member.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(editStaffName.trim() ? { name: editStaffName.trim() } : {}),
          ...(editStaffPin ? { pin: editStaffPin } : {}),
          ...(editStaffRole !== member.role ? { role: editStaffRole } : {}),
        }),
      });
      setEditingStaffId("");
      setEditStaffPin("");
      setNotice(`${member.name} updated.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Staff update failed: ${cause.message}`
          : "Staff update failed.",
      );
    }
  }

  async function removeStaff(member: Staff) {
    setError("");
    try {
      await request(`/api/staff/${member.id}`, { method: "DELETE" });
      setNotice(`${member.name} removed from the team.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Staff remove failed: ${cause.message}`
          : "Staff remove failed.",
      );
    }
  }

  const onDuty = new Set(
    shifts.filter((shift) => shift.status === "open").map((shift) => shift.user_id),
  );
  const canEditStaff = (member: Staff) =>
    isOwner || (member.role !== "owner" && member.role !== "manager");

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">
            {staffOnly ? "Team" : "Configuration"}
          </span>
          <h1>{staffOnly ? "Staff" : "Settings"}</h1>
          <p className="muted">
            {staffOnly
              ? "Add employees, change roles and see who is on duty."
              : isOwner
                ? "Manage staff, tables, tips, stock and system information."
                : "Manage the team and who is on duty."}
          </p>
        </div>
        {!staffOnly ? (
          <div className="bill-controls">
            <span className="pill">{version || "Version unavailable"}</span>
            {isOwner ? (
              <button
                className="theme-button"
                type="button"
                onClick={() => void checkUpdates()}
              >
                Check for updates
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <p className="login-error">{error}</p> : null}

      <div className="section-separator" role="separator">
        <span>Team</span>
      </div>

      <section className="card bill-card">
        <header className="area-head">
          <h2>Staff</h2>
          <span>{staff.length} active</span>
        </header>
        <div className="bill-controls">
          <label>
            <span>Name</span>
            <input
              value={staffName}
              onChange={(event) => setStaffName(event.target.value)}
              placeholder="e.g. Amina"
            />
          </label>
          <label>
            <span>PIN</span>
            <input
              value={staffPin}
              inputMode="numeric"
              maxLength={8}
              onChange={(event) =>
                setStaffPin(event.target.value.replace(/\D/g, ""))
              }
              placeholder="4–8 digits"
            />
          </label>
          <label>
            <span>Role</span>
            <select
              value={staffRole}
              onChange={(event) => setStaffRole(event.target.value as Role)}
            >
              {assignableRoles.map((entry) => (
                <option key={entry} value={entry}>
                  {ROLE_LABELS[entry]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn-primary"
            type="button"
            disabled={!staffName.trim() || staffPin.length < 4}
            onClick={() => void addStaff()}
          >
            Add staff
          </button>
        </div>
        <div className="split-list staff-admin">
          {staff.map((member) =>
            editingStaffId === member.id ? (
              <div key={member.id}>
                <span className="staff-edit-fields">
                  <input
                    value={editStaffName}
                    onChange={(event) => setEditStaffName(event.target.value)}
                  />
                  <input
                    value={editStaffPin}
                    inputMode="numeric"
                    maxLength={8}
                    placeholder="New PIN (optional)"
                    onChange={(event) =>
                      setEditStaffPin(event.target.value.replace(/\D/g, ""))
                    }
                  />
                  <select
                    value={editStaffRole}
                    onChange={(event) =>
                      setEditStaffRole(event.target.value as Role)
                    }
                  >
                    {assignableRoles.map((entry) => (
                      <option key={entry} value={entry}>
                        {ROLE_LABELS[entry]}
                      </option>
                    ))}
                  </select>
                </span>
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => void saveStaff(member)}
                >
                  Save
                </button>
                <button
                  className="theme-button"
                  type="button"
                  onClick={() => setEditingStaffId("")}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div key={member.id}>
                <span>
                  <strong>{member.name}</strong>
                  <small>
                    {ROLE_LABELS[member.role]} ·{" "}
                    {onDuty.has(member.id) ? "on shift" : "off shift"}
                  </small>
                </span>
                {canEditStaff(member) ? (
                  <button
                    className="theme-button"
                    type="button"
                    onClick={() => {
                      setEditingStaffId(member.id);
                      setEditStaffName(member.name);
                      setEditStaffPin("");
                      setEditStaffRole(member.role);
                    }}
                  >
                    Edit
                  </button>
                ) : null}
                {isOwner ? (
                  <button
                    className="theme-button"
                    type="button"
                    onClick={() => void removeStaff(member)}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ),
          )}
        </div>
      </section>

      {isOwner && !staffOnly ? (
        <>
          <div className="section-separator" role="separator">
            <span>Venue operations</span>
          </div>
          <div className="settings-config-grid">
            <section className="card bill-card">
              <header className="area-head">
                <h2>Stock management</h2>
                <span>
                  {settings?.stock_enabled ? "enabled" : "disabled"}
                </span>
              </header>
              <p className="muted">
                When enabled, recipes deplete stock automatically on sale. Turn it
                off for venues that do not want inventory tracking; the Stock page
                is hidden too.
              </p>
              <div className="builder-actions">
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => void toggleStock()}
                >
                  {settings?.stock_enabled
                    ? "Turn stock management off"
                    : "Turn stock management on"}
                </button>
              </div>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Waiter tips</h2>
                <span>{tipEnabled ? "enabled" : "disabled"}</span>
              </header>
              <div className="bill-controls">
                <label>
                  <span>Enable tips</span>
                  <select
                    value={tipEnabled ? "on" : "off"}
                    onChange={(event) => setTipEnabled(event.target.value === "on")}
                  >
                    <option value="off">Off</option>
                    <option value="on">On</option>
                  </select>
                </label>
                <label>
                  <span>Sales above (KES)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={tipThreshold}
                    onChange={(event) => setTipThreshold(event.target.value)}
                  />
                </label>
                <label>
                  <span>Percent (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={tipPercent}
                    onChange={(event) => setTipPercent(event.target.value)}
                  />
                </label>
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => void saveTips()}
                >
                  Save tip rule
                </button>
              </div>
              <p className="muted">
                Each waiter earns the configured percent of their own net sales
                above the threshold during a shift. This appears on their
                Z-report.
              </p>
            </section>

            <section className="card bill-card">
              <header className="area-head">
                <h2>Catering levy</h2>
                <span>{levyPercent === "0" ? "off" : `${levyPercent}%`}</span>
              </header>
              <div className="bill-controls">
                <label>
                  <span>Levy percent (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    value={levyPercent}
                    onChange={(event) => setLevyPercent(event.target.value)}
                  />
                </label>
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => void saveLevy()}
                >
                  Save levy
                </button>
              </div>
              <p className="muted">
                The levy is added to every sale after discounts, across all
                products. Set it to 0 to switch it off.
              </p>
            </section>

          <section className="card bill-card">
            <header className="area-head">
              <h2>Deposits & cancellations</h2>
              <span>reservations and rooms</span>
            </header>
            <div className="bill-controls">
              <label>
                <span>Table reservation minimum (KES)</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={reservationDeposit}
                  onChange={(event) =>
                    setReservationDeposit(event.target.value)
                  }
                />
              </label>
              <label>
                <span>Reservation cancellation penalty (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={reservationPenalty}
                  onChange={(event) =>
                    setReservationPenalty(event.target.value)
                  }
                />
              </label>
              <label>
                <span>Room booking minimum (KES)</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={bookingDeposit}
                  onChange={(event) => setBookingDeposit(event.target.value)}
                />
              </label>
              <label>
                <span>Room cancellation penalty (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={bookingPenalty}
                  onChange={(event) => setBookingPenalty(event.target.value)}
                />
              </label>
              <label>
                <span>Check-in minimum paid (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={checkInMinimum}
                  onChange={(event) => setCheckInMinimum(event.target.value)}
                />
              </label>
              <button
                className="btn-primary"
                type="button"
                onClick={() => void saveDepositRules()}
              >
                Save deposit rules
              </button>
            </div>
            <p className="muted">
              Deposits are recorded as customer transactions against the
              reservation or room folio. Owners and managers can authorize
              documented exceptions at check-in and check-out.
            </p>
          </section>

          <section className="card bill-card">
            <header className="area-head">
              <h2>Edge updates</h2>
              <span>
                {updateStatus?.staged
                  ? `staged ${updateStatus.staged.version}`
                  : updateStatus?.available
                    ? `update ${updateStatus.latest?.version ?? ""}`
                    : "up to date"}
              </span>
            </header>
            <p className="muted">
              Checks GitHub Releases, downloads the edge archive and verifies
              its SHA-256 checksum. The host apply script installs it inside the
              update window and rolls back if the new edge fails its health
              check.
            </p>
            <div className="bill-controls">
              <label>
                <span>Download automatically</span>
                <select
                  value={updateAuto ? "on" : "off"}
                  onChange={(event) => setUpdateAuto(event.target.value === "on")}
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </label>
              <label>
                <span>Window start</span>
                <input
                  type="time"
                  value={updateWindowStart}
                  onChange={(event) => setUpdateWindowStart(event.target.value)}
                />
              </label>
              <label>
                <span>Window end</span>
                <input
                  type="time"
                  value={updateWindowEnd}
                  onChange={(event) => setUpdateWindowEnd(event.target.value)}
                />
              </label>
              <button
                className="theme-button"
                type="button"
                disabled={updateBusy !== null}
                onClick={() => void saveUpdateSettings()}
              >
                {updateBusy === "save" ? "Saving..." : "Save schedule"}
              </button>
            </div>
            <div className="builder-actions">
              <button
                className="btn-primary"
                type="button"
                disabled={updateBusy !== null}
                onClick={() => void checkEdgeUpdate()}
              >
                {updateBusy === "check" ? "Checking..." : "Check edge updates"}
              </button>
              <button
                className="theme-button"
                type="button"
                disabled={
                  updateBusy !== null ||
                  !updateStatus?.available ||
                  updateStatus.staged?.version === updateStatus.latest?.version
                }
                onClick={() => void stageEdgeUpdate()}
              >
                {updateBusy === "stage"
                  ? "Downloading..."
                  : "Download and verify"}
              </button>
            </div>
            {updateStatus?.latest ? (
              <p className="muted">
                Latest {updateStatus.latest.version}
                {updateStatus.latest.published_at
                  ? ` · ${new Date(updateStatus.latest.published_at).toLocaleString()}`
                  : ""}
                {updateStatus.latest.notes
                  ? ` · ${updateStatus.latest.notes.split("\n")[0]}`
                  : ""}
              </p>
            ) : null}
            {updateStatus?.staged ? (
              <p className="muted">
                Staged {updateStatus.staged.version} · checksum verified ·{" "}
                {updateStatus.in_window
                  ? "inside the apply window"
                  : `host applies between ${updateStatus.window_start} and ${updateStatus.window_end}`}
                . Run <code>scripts/apply-edge-update.sh</code> on the edge host.
              </p>
            ) : null}
            {updateStatus?.error ? (
              <p className="danger-error" role="alert">
                Update feed: {updateStatus.error}
              </p>
            ) : null}
            {updateError ? (
              <p className="danger-error" role="alert">
                {updateError}
              </p>
            ) : null}
          </section>
          </div>

          <div className="section-separator" role="separator">
            <span>Floor plan</span>
          </div>

          <div className="bill-grid">
            <section className="card bill-card">
              <header className="area-head">
                <h2>Add area</h2>
                <span>{floor?.areas.length ?? 0} areas</span>
              </header>
              <div className="bill-controls">
                <label>
                  <span>Area name</span>
                  <input
                    value={areaName}
                    onChange={(event) => setAreaName(event.target.value)}
                    placeholder="e.g. Terrace"
                  />
                </label>
                <button
                  className="theme-button"
                  type="button"
                  disabled={!areaName.trim()}
                  onClick={() => void addArea()}
                >
                  Add area
                </button>
              </div>
              <div className="category-admin-list">
                {(floor?.areas ?? []).map((area) => (
                  <div key={area.id}>
                    {editingAreaId === area.id ? (
                      <>
                        <input
                          value={editAreaName}
                          onChange={(event) =>
                            setEditAreaName(event.target.value)
                          }
                        />
                        <button
                          className="theme-button"
                          type="button"
                          disabled={!editAreaName.trim()}
                          onClick={() => void renameArea(area)}
                        >
                          Save
                        </button>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => setEditingAreaId("")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <span>
                          {area.name} · {area.tables.length} tables
                        </span>
                        <button
                          className="theme-button"
                          type="button"
                          onClick={() => {
                            setEditingAreaId(area.id);
                            setEditAreaName(area.name);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          className="theme-button"
                          type="button"
                          disabled={area.tables.length > 0}
                          title={
                            area.tables.length
                              ? "Remove the tables in this area first"
                              : undefined
                          }
                          onClick={() => void removeArea(area)}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="section-separator" role="separator">
            <span>Tables</span>
          </div>

          <section className="card bill-card">
            <header className="area-head">
              <h2>Tables</h2>
              <span>
                {floor?.areas.flatMap((area) => area.tables).length ?? 0} tables
              </span>
            </header>
            <div className="bill-controls">
              <label>
                <span>Area</span>
                <select
                  value={areaId}
                  onChange={(event) => setAreaId(event.target.value)}
                >
                  {(floor?.areas ?? []).map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Table name</span>
                <input
                  value={tableName}
                  onChange={(event) => setTableName(event.target.value)}
                  placeholder="e.g. T7"
                />
              </label>
              <label>
                <span>Seats</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={seats}
                  onChange={(event) => setSeats(event.target.value)}
                />
              </label>
              <button
                className="btn-primary"
                type="button"
                disabled={!areaId || !tableName.trim()}
                onClick={() => void addTable()}
              >
                Add table
              </button>
            </div>
            <div className="areas">
              {(floor?.areas ?? []).map((area) => (
                <section className="area" key={area.id}>
                  <header className="area-head">
                    <h3>{area.name}</h3>
                    <span>{area.tables.length} tables</span>
                  </header>
                  <div className="split-list">
                    {area.tables.map((table) =>
                      editingTableId === table.id ? (
                        <div key={table.id}>
                          <span>
                            <input
                              value={editName}
                              onChange={(event) => setEditName(event.target.value)}
                            />
                            <small>Name and seats</small>
                          </span>
                          <input
                            className="seat-input"
                            type="number"
                            min={1}
                            max={50}
                            value={editSeats}
                            onChange={(event) => setEditSeats(event.target.value)}
                          />
                          <button
                            className="theme-button"
                            type="button"
                            disabled={!editName.trim()}
                            onClick={() => void saveTable(table)}
                          >
                            Save
                          </button>
                          <button
                            className="theme-button"
                            type="button"
                            onClick={() => setEditingTableId("")}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div key={table.id}>
                          <span>
                            <strong>{table.name}</strong>
                            <small>
                              {table.seats} seats · {table.status}
                            </small>
                          </span>
                          <button
                            className="theme-button"
                            type="button"
                            onClick={() => {
                              setEditingTableId(table.id);
                              setEditName(table.name);
                              setEditSeats(String(table.seats));
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="theme-button"
                            type="button"
                            onClick={() => void removeTable(table)}
                          >
                            Remove
                          </button>
                        </div>
                      ),
                    )}
                  </div>
                </section>
              ))}
            </div>
          </section>
        </>
      ) : null}

      {isOwner && !staffOnly && onLifecycle ? (
        <section className="card bill-card danger-zone">
          <header className="area-head">
            <h2>Danger zone</h2>
            <span>owner only</span>
          </header>
          <p className="muted">
            Restart after updates or stop the server before moving the data
            folder. Both actions are blocked while bills or shifts are open and
            are written to the audit trail.
          </p>
          <div className="bill-controls">
            <label>
              <span>Owner PIN</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={lifecyclePin}
                onChange={(event) => setLifecyclePin(event.target.value)}
                placeholder="4-8 digits"
              />
            </label>
            <label>
              <span>Type RESTART or SHUT DOWN</span>
              <input
                value={lifecycleConfirm}
                onChange={(event) => setLifecycleConfirm(event.target.value)}
                placeholder="Confirmation"
              />
            </label>
          </div>
          <div className="builder-actions">
            <button
              className="btn-primary"
              type="button"
              disabled={
                lifecycleBusy !== null ||
                !/^\d{4,8}$/.test(lifecyclePin) ||
                lifecycleConfirm.trim().toUpperCase() !== "RESTART"
              }
              onClick={() => void runLifecycle("restart")}
            >
              {lifecycleBusy === "restart" ? "Restarting..." : "Restart server"}
            </button>
            <button
              className="theme-button"
              type="button"
              disabled={
                lifecycleBusy !== null ||
                !/^\d{4,8}$/.test(lifecyclePin) ||
                lifecycleConfirm.trim().toUpperCase() !== "SHUT DOWN"
              }
              onClick={() => void runLifecycle("shutdown")}
            >
              {lifecycleBusy === "shutdown" ? "Stopping..." : "Shut down server"}
            </button>
          </div>
          {lifecycleError ? (
            <p className="danger-error" role="alert">
              {lifecycleError}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Placeholder({ view }: { view: NavItem }) {
  return (
    <div className="workspace">
      <header className="workspace-head">
        <div>
          <span className="eyebrow">Coming next</span>
          <h1>{view}</h1>
          <p className="muted">
            Phase 1 focuses on tables, menu and sending orders. This area is
            queued for the next milestone.
          </p>
        </div>
      </header>
      <section className="card empty-state">
        <h2>{view} is not wired yet</h2>
        <p className="muted">
          The edge API and database are ready for the next slice. Use Tables to
          open and send an order.
        </p>
      </section>
    </div>
  );
}

function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [shiftActive, setShiftActive] = useState<boolean | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [view, setView] = useState<NavItem>("Tables");
  const [queued, setQueued] = useState(getOutboxCount());
  const [stockEnabled, setStockEnabled] = useState(true);
  const [syncFailure, setSyncFailure] = useState<OutboxFailure | null>(null);
  const [updateState, setUpdateState] =
    useState<UpdateState>(getUpdateState);
  const [systemState, setSystemState] = useState<SystemState>("running");
  const [systemError, setSystemError] = useState("");
  const [edgeUpdate, setEdgeUpdate] = useState<UpdateStatus | null>(null);

  useEffect(() => subscribeOutboxFailures(setSyncFailure), []);

  useEffect(() => {
    const unsubscribe = subscribeToUpdates(setUpdateState);
    const stop = startUpdateRegistration();
    return () => {
      stop();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (systemState !== "restarting") return;
    let cancelled = false;
    let attempts = 0;
    const timer = window.setInterval(() => {
      void (async () => {
        attempts += 1;
        try {
          const response = await apiFetch("/api/health", {
            credentials: "same-origin",
            cache: "no-store",
          });
          if (response.ok) {
            if (!cancelled) {
              window.clearInterval(timer);
              location.reload();
            }
            return;
          }
        } catch {
          // Server is still restarting.
        }
        if (!cancelled && attempts >= 30) {
          window.clearInterval(timer);
          setSystemState("stopped");
          setSystemError(
            "The server did not come back. Start it again from the launcher.",
          );
        }
      })();
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [systemState]);

  useEffect(() => {
    const saved = localStorage.getItem("hpos-theme");
    if (saved === "light" || saved === "dark") setTheme(saved);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("hpos-theme", theme);
  }, [theme]);

  useEffect(() => {
    const unsubscribe = subscribeOutbox(setQueued);
    const flush = () => void flushOutbox();
    const timer = window.setInterval(flush, 10000);
    window.addEventListener("online", flush);
    window.addEventListener("focus", flush);
    flush();
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("online", flush);
      window.removeEventListener("focus", flush);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      const startedAt = Date.now();
      try {
        const [bootstrapResponse, healthResponse, sessionResponse] =
          await Promise.all([
            apiFetch("/api/bootstrap", { credentials: "same-origin" }),
            apiFetch("/api/health", { credentials: "same-origin" }),
            apiFetch("/api/auth/session", { credentials: "same-origin" }),
          ]);

        if (!bootstrapResponse.ok) throw new Error("bootstrap failed");
        if (cancelled) return;

        const bootstrapData = (await bootstrapResponse.json()) as Bootstrap;
        const healthData = healthResponse.ok
          ? ((await healthResponse.json()) as Health)
          : null;

        setBootstrap(bootstrapData);
        setHealth(healthData);

        const remaining = Math.max(0, 600 - (Date.now() - startedAt));
        if (remaining) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        if (cancelled) return;

        if (sessionResponse.ok) {
          setSession((await sessionResponse.json()) as Session);
          setPhase("ready");
        } else {
          setPhase("login");
        }
      } catch {
        if (!cancelled) setPhase("offline");
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    try {
      await apiFetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      const response = await apiFetch("/api/bootstrap", {
        credentials: "same-origin",
      });
      if (response.ok) setBootstrap((await response.json()) as Bootstrap);
    } finally {
      setSession(null);
      setPhase("login");
    }
  }

  const venueName = useMemo(
    () => bootstrap?.venues[0]?.name ?? "Main Venue",
    [bootstrap],
  );
  const venueId = bootstrap?.venues[0]?.id ?? "";
  const role = session?.role ?? "waiter";

  useEffect(() => {
    if (!session) {
      setShiftActive(null);
      return;
    }
    if (session.role === "owner") {
      setShiftActive(true);
      return;
    }
    let cancelled = false;
    setShiftActive(null);
    request<Shift | null>(
      `/api/shifts/active?venue_id=${encodeURIComponent(venueId)}`,
    )
      .then((shift) => {
        if (!cancelled) setShiftActive(Boolean(shift));
      })
      .catch(() => {
        if (!cancelled) setShiftActive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.user_id, session?.role, venueId]);

  const appMode = resolveAppMode(import.meta.env.VITE_APP_MODE, health?.mode);
  const visibleNav = useMemo(() => {
    const allowed = ROLE_NAV[role];
    return allowed
      .filter(
        (item) => item !== "Feedback" || role === "owner" || role === "manager",
      )
      .filter((item) => item !== "Stock" || stockEnabled)
      .filter((item) => navVisibleInMode(item, appMode));
  }, [role, stockEnabled, appMode]);

  useEffect(() => {
    if (
      !session ||
      !venueId ||
      !["owner", "manager"].includes(session.role)
    ) {
      return;
    }
    let cancelled = false;
    request<VenueSettings>(
      `/api/settings?venue_id=${encodeURIComponent(venueId)}`,
    )
      .then((settings) => {
        if (!cancelled) setStockEnabled(settings.stock_enabled);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session?.user_id, venueId]);

  useEffect(() => {
    if (
      !session ||
      !venueId ||
      appMode !== "edge" ||
      !["owner", "manager"].includes(session.role)
    ) {
      setEdgeUpdate(null);
      return;
    }
    let cancelled = false;
    const load = () =>
      request<UpdateStatus>(
        `/api/updates?venue_id=${encodeURIComponent(venueId)}`,
      )
        .then((status) => {
          if (!cancelled) setEdgeUpdate(status);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session?.user_id, session?.role, venueId, appMode]);

  useEffect(() => {
    if (!visibleNav.includes(view)) setView(visibleNav[0] ?? "Tables");
  }, [visibleNav, view]);

  if (phase === "loading") return <Splash phase={phase} version={__APP_VERSION__} />;

  if (phase === "offline") {
    return (
      <div className="center-state">
        <Splash phase={phase} version={health?.version ?? __APP_VERSION__} />
        <button className="btn-primary" onClick={() => location.reload()}>
          Retry
        </button>
      </div>
    );
  }

  if (systemState !== "running") {
    return (
      <div className="center-state">
        <section className="card system-state-card">
          <span className="eyebrow">
            {systemState === "restarting" ? "Restarting" : "Stopped"}
          </span>
          <h1>
            {systemState === "restarting"
              ? "Restarting the server…"
              : "Server stopped"}
          </h1>
          <p className="muted">
            {systemState === "restarting"
              ? "Waiting for the POS to come back. This page will reload automatically."
              : "The POS is safely stopped. Start it again from the launcher, then reload this page."}
          </p>
          {systemError ? (
            <p className="danger-error" role="alert">
              {systemError}
            </p>
          ) : null}
          {systemState === "stopped" ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => location.reload()}
            >
              Check again
            </button>
          ) : null}
        </section>
      </div>
    );
  }

  if (phase === "login" && bootstrap) {
    return (
      <Login
        bootstrap={bootstrap}
        onSignedIn={(nextSession) => {
          setSession(nextSession);
          setPhase("ready");
        }}
      />
    );
  }

  if (session?.must_change_pin) {
    return (
      <ChangePin
        session={session}
        onChanged={() => setSession({ ...session, must_change_pin: false })}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (session && session.role !== "owner" && shiftActive === null) {
    return <Splash phase="loading" version={health?.version ?? __APP_VERSION__} />;
  }

  if (session && session.role !== "owner" && shiftActive === false) {
    return (
      <ShiftGate
        session={session}
        venueId={venueId}
        onStarted={() => setShiftActive(true)}
        onSignOut={() => void signOut()}
      />
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <img src={iconUrl()} alt="" />
          <div>
            <strong>{bootstrap?.tenant.name ?? "Hospitality POS"}</strong>
            <small>
              {venueName} · {session ? ROLE_LABELS[session.role] : "Signed out"}
            </small>
          </div>
        </div>
        <div className="top-actions">
          <span className="pill">
            <span
              className={`status-dot ${queued ? "status-dot--danger" : "status-dot--success"}`}
            />
            {queued ? `Queued ${queued}` : "Online"}
          </span>
          {session ? (
            <span className="user-pill">
              <span className="avatar avatar--small">
                {initials(session.name)}
              </span>
              {session.name}
            </span>
          ) : null}
          <NotificationBell
            venueId={venueId}
            enabled={Boolean(session) && appMode === "edge"}
            onNavigate={(next) => {
              if (
                (NAV_ITEMS as readonly string[]).includes(next) &&
                visibleNav.includes(next as NavItem)
              ) {
                setView(next as NavItem);
              }
            }}
          />
          <button
            className="theme-button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
          {appMode === "edge" ? (
            <button className="theme-button" onClick={signOut} type="button">
              Sign out
            </button>
          ) : null}
        </div>
      </header>

      {syncFailure ? (
        <div className="sync-error" role="alert">
          <span>
            One action was not saved: <strong>{syncFailure.error}</strong>
            {syncFailure.status ? ` (${syncFailure.status})` : ""}
          </span>
          <button
            className="theme-button"
            type="button"
            onClick={() => dismissOutboxFailure()}
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {appMode === "hosted" ? (
        <div className="hosted-banner" role="status">
          Demo mode · sample data only · no real money, printers or cash drawer.
        </div>
      ) : null}
      {updateState.needRefresh ? (
        <div className="sync-error update-banner" role="status">
          <div>
            {updateState.billOpen
              ? "A new version is ready. Finish the open bill, then reload."
              : "A new version is ready."}
            {updateState.releaseNotes ? (
              <details className="update-notes">
                <summary>
                  What&apos;s new in {updateState.releaseNotes.version}
                </summary>
                <ul>
                  {updateState.releaseNotes.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
          <button
            className="theme-button"
            type="button"
            disabled={updateState.billOpen || updateState.checking}
            onClick={() => void applyUpdate()}
          >
            {updateState.checking ? "Reloading..." : "Reload"}
          </button>
        </div>
      ) : null}

      {edgeUpdate?.available || edgeUpdate?.staged ? (
        <div className="edge-update-banner" role="status">
          <span>
            {edgeUpdate.staged
              ? `Edge update ${edgeUpdate.staged.version} is downloaded and verified.`
              : `Edge update ${edgeUpdate.latest?.version ?? ""} is available.`}
          </span>
          {role === "owner" ? (
            <button
              className="theme-button"
              type="button"
              onClick={() => setView("Settings")}
            >
              Review
            </button>
          ) : null}
        </div>
      ) : null}

      <nav className="nav" aria-label="Main">
        {visibleNav.map((item) => (
          <button
            key={item}
            className={`nav-item ${view === item ? "nav-item--active" : ""}`}
            type="button"
            onClick={() => setView(item)}
          >
            {item}
          </button>
        ))}
      </nav>

      <main className="content">
        {view === "Tables" ? (
          <TablesView venueId={venueId} />
        ) : view === "Reservations" ? (
          <ReservationsView venueId={venueId} />
        ) : view === "Activity" ? (
          <ActivityView venueId={venueId} />
        ) : view === "Orders" ? (
          <OrdersView
            venueId={venueId}
            venueName={venueName}
            tenantName={bootstrap?.tenant.name ?? "Hospitality POS"}
            role={role}
          />
        ) : view === "Menu" ? (
          <MenuView venueId={venueId} role={role} />
        ) : view === "Feedback" ? (
          <FeedbackView venueId={venueId} />
        ) : view === "Staff" ? (
          <SettingsView
            venueId={venueId}
            role={role}
            onStockChange={setStockEnabled}
            staffOnly
          />
        ) : view === "Settings" ? (
          <SettingsView
            venueId={venueId}
            role={role}
            onStockChange={setStockEnabled}
            onLifecycle={
              appMode === "edge"
                ? (action) => {
                    setSystemError("");
                    setSystemState(
                      action === "restart" ? "restarting" : "stopped",
                    );
                  }
                : undefined
            }
          />
        ) : view === "Bill" ? (
          <BillView
            venueId={venueId}
            venueName={venueName}
            tenantName={bootstrap?.tenant.name ?? "Hospitality POS"}
            role={role}
            appMode={appMode}
          />
        ) : view === "KDS" ? (
          <KdsView venueId={venueId} />
        ) : view === "Shifts" ? (
          <ShiftsView
            venueId={venueId}
            role={role}
            onShiftEnded={() => setShiftActive(false)}
          />
        ) : view === "Rooms" ? (
          <RoomsView venueId={venueId} role={role} />
        ) : view === "Stock" ? (
          <StockView venueId={venueId} role={role} />
        ) : view === "Reports" ? (
          <ReportsView venueId={venueId} />
        ) : (
          <Placeholder view={view} />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
