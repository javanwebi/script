/**
 * CRM Real-Time WebSocket Client
 *
 * Connects to ws://<host>/api/crm/realtime?ticket=<ticket>&lastEventId=<id>
 *
 * Authentication flow (no session token in query string):
 *  1. Client calls POST /api/crm/realtime/ticket with Authorization: Bearer <session-token>
 *     to obtain a short-lived, single-use WebSocket connection ticket.
 *  2. Client connects to WebSocket with ?ticket=<ticket> (ticket expires after 5 min, single-use).
 *  3. Server validates the ticket and maps it to the authenticated user's security context.
 *
 * Features:
 *  - Auto-reconnect with exponential backoff (re-fetches a new ticket on reconnect)
 *  - Heartbeat / pong handling
 *  - Client-side idempotency (dedup by event id)
 *  - Last-event-id cursor for replay after reconnect
 *  - Typed event handlers
 */

type EventHandler = (event: CrmRealtimeEvent) => void;

export interface CrmRealtimeEvent {
  id: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  version?: number;
  createdAt?: string;
  correlationId?: string;
  causationId?: string;
}

export interface CrmRealtimeClientOptions {
  /** Fetch a fresh WS ticket from the server (requires session auth). */
  fetchTicket: () => Promise<string>;
  onEvent: EventHandler;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: Event) => void;
  lastEventId?: string | null;
}

const WS_PATH = '/api/crm/realtime';

function wsUrl(ticket: string, lastEventId: string | null): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  const params = new URLSearchParams({ ticket });
  if (lastEventId) params.set('lastEventId', lastEventId);
  return `${protocol}//${host}${WS_PATH}?${params.toString()}`;
}

export class CrmRealtimeClient {
  private ws: WebSocket | null = null;
  private fetchTicket: () => Promise<string>;
  private onEvent: EventHandler;
  private onConnect?: () => void;
  private onDisconnect?: () => void;
  private onError?: (error: Event) => void;
  private lastEventId: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private readonly maxReconnectAttempts = 10;
  private readonly baseDelayMs = 1_000;
  private readonly maxDelayMs = 30_000;
  private readonly heartbeatIntervalMs = 25_000;
  private processedEventIds = new Set<string>();
  private readonly maxProcessedIds = 500;
  private closed = false;
  private connecting = false;

  constructor(opts: CrmRealtimeClientOptions) {
    this.fetchTicket = opts.fetchTicket;
    this.onEvent = opts.onEvent;
    this.onConnect = opts.onConnect;
    this.onDisconnect = opts.onDisconnect;
    this.onError = opts.onError;
    this.lastEventId = opts.lastEventId ?? null;
  }

  async connect(): Promise<void> {
    if (this.closed || this.connecting) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.connecting = true;

    let ticket: string;
    try {
      ticket = await this.fetchTicket();
    } catch (err) {
      this.connecting = false;
      this.onError?.(err as Event);
      this.scheduleReconnect();
      return;
    }
    if (this.closed) { this.connecting = false; return; }

    const url = wsUrl(ticket, this.lastEventId);
    const socket = new WebSocket(url);
    this.ws = socket;
    this.connecting = false;

    socket.onopen = () => {
      this.reconnectAttempts = 0;
      this.closed = false;
      this.scheduleHeartbeat();
      this.onConnect?.();
    };

    socket.onmessage = (event: MessageEvent) => {
      try {
        const parsed: CrmRealtimeEvent = JSON.parse(event.data);
        if (parsed.type === 'hello') {
          return;
        }
        if (parsed.type === 'heartbeat') {
          return;
        }
        if (parsed.id && this.processedEventIds.has(parsed.id)) {
          return;
        }
        if (parsed.id) {
          this.processedEventIds.add(parsed.id);
          if (this.processedEventIds.size > this.maxProcessedIds) {
            const first = this.processedEventIds.values().next().value;
            if (first !== undefined) this.processedEventIds.delete(first);
          }
        }
        this.lastEventId = parsed.id ?? this.lastEventId;
        this.onEvent(parsed);
      } catch (err) {
        console.error('[CRM realtime] failed to parse message:', err);
      }
    };

    socket.onerror = (err: Event) => {
      this.onError?.(err);
    };

    socket.onclose = () => {
      this.clearHeartbeat();
      if (this.ws === socket) this.ws = null;
      this.onDisconnect?.();
      if (!this.closed) {
        this.scheduleReconnect();
      }
    };
  }

  private scheduleHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, this.heartbeatIntervalMs);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    this.reconnectAttempts += 1;
    if (this.reconnectAttempts > this.maxReconnectAttempts) {
      console.error('[CRM realtime] max reconnect attempts reached');
      return;
    }
    const backoff = Math.min(
      this.baseDelayMs * Math.pow(2, this.reconnectAttempts - 1),
      this.maxDelayMs
    );
    const jitter = Math.floor(Math.random() * 1_000);
    const delay = backoff + jitter;

    this.reconnectTimer = window.setTimeout(() => {
      this.connect();
    }, delay);
  }

  reconnectNow(): void {
    if (this.closed || this.connecting) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    void this.connect();
  }

  disconnect(): void {
    this.closed = true;
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  send(message: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
}
