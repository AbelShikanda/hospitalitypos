export interface DomainEvent {
  type: string;
  venueId: string;
  stationIds?: Array<string | null>;
  orderId?: string;
  at: string;
}

export interface NotificationPayload {
  id: string;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  view: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationEvent {
  type: "notification";
  userId: string;
  venueId: string;
  notification: NotificationPayload;
  at: string;
}

type Listener = (event: DomainEvent) => void;
type NotificationListener = (event: NotificationEvent) => void;

const listeners = new Set<Listener>();
const notificationListeners = new Set<NotificationListener>();

export function publishEvent(event: DomainEvent): void {
  for (const listener of listeners) listener(event);
}

export function subscribeEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishNotification(event: NotificationEvent): void {
  for (const listener of notificationListeners) listener(event);
}

export function subscribeNotifications(
  listener: NotificationListener,
): () => void {
  notificationListeners.add(listener);
  return () => {
    notificationListeners.delete(listener);
  };
}
