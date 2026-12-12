export class EventBus {
    constructor() {
        this.map = new Map();
    }
    on(event, fn) {
        if (!this.map.has(event))
            this.map.set(event, new Set());
        this.map.get(event).add(fn);
    }
    emit(event, payload) {
        this.map.get(event)?.forEach((fn) => {
            try {
                fn(payload);
            }
            catch { /* handler lỗi không làm sập game */ }
        });
    }
}
export const bus = new EventBus();
