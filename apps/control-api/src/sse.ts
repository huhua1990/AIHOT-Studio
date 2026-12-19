import type { ServerResponse } from "node:http";
import type { SidecarEvent } from "@aihot-studio/protocol";

export class SidecarEventBus {
  private readonly listeners = new Map<string, Set<ServerResponse>>();

  subscribe(sceneId: string, res: ServerResponse): () => void {
    let set = this.listeners.get(sceneId);
    if (!set) {
      set = new Set();
      this.listeners.set(sceneId, set);
    }
    set.add(res);

    return () => {
      const group = this.listeners.get(sceneId);
      if (!group) return;
      group.delete(res);
      if (group.size === 0) {
        this.listeners.delete(sceneId);
      }
    };
  }

  publish(event: SidecarEvent): number {
    const group = this.listeners.get(event.sceneId);
    if (!group || group.size === 0) return 0;
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    let sent = 0;
    for (const res of [...group]) {
      if (res.writableEnded || res.destroyed) {
        group.delete(res);
        continue;
      }
      res.write(frame);
      sent += 1;
    }
    return sent;
  }

  closeAll(): void {
    for (const group of this.listeners.values()) {
      for (const res of group) {
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      }
    }
    this.listeners.clear();
  }
}
