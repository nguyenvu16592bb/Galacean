/** core/events.ts — EventBus nhỏ, tách module giao tiếp qua sự kiện. */
export type Handler = (payload?: unknown) => void;

export class EventBus {
  private map = new Map<string, Set<Handler>>();
  on(event: string, fn: Handler): void {
    if (!this.map.has(event)) this.map.set(event, new Set());
    this.map.get(event)!.add(fn);
  }
  emit(event: string, payload?: unknown): void {
    this.map.get(event)?.forEach((fn) => {
      try { fn(payload); } catch { /* handler lỗi không làm sập game */ }
    });
  }
}

export const bus = new EventBus();
