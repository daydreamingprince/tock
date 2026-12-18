export class EditHistory<T> {
  private readonly limit: number;
  private past: T[] = [];
  private future: T[] = [];

  constructor(limit = 50) {
    const normalized = Number.isFinite(limit) ? Math.floor(limit) : 50;
    this.limit = Math.max(1, normalized);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  record(before: T): void {
    this.past.push(before);
    if (this.past.length > this.limit) {
      this.past.splice(0, this.past.length - this.limit);
    }
    this.future.length = 0;
  }

  undo(current: T): T | null {
    if (this.past.length === 0) {
      return null;
    }
    const previous = this.past.pop() as T;
    this.future.push(current);
    return previous;
  }

  redo(current: T): T | null {
    if (this.future.length === 0) {
      return null;
    }
    const next = this.future.pop() as T;
    this.past.push(current);
    if (this.past.length > this.limit) {
      this.past.splice(0, this.past.length - this.limit);
    }
    return next;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
