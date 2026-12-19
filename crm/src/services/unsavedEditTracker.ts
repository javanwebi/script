export class UnsavedEditTracker {
  private revision = 0;
  private dirty = false;
  private pendingMutations = new Map<string, number>();

  markEdited(): void {
    this.revision += 1;
    this.dirty = true;
  }

  beginMutation(requestId: string): void {
    this.pendingMutations.set(requestId, this.revision);
  }

  /** Clears dirty state only if no later user edit happened during the save. */
  completeMutation(requestId: string): boolean {
    const startedAt = this.pendingMutations.get(requestId);
    this.pendingMutations.delete(requestId);
    if (startedAt === undefined || startedAt !== this.revision) return false;
    this.dirty = false;
    return true;
  }

  failMutation(requestId: string): void {
    this.pendingMutations.delete(requestId);
  }

  isDirty(): boolean {
    return this.dirty;
  }

  reset(): void {
    this.revision += 1;
    this.dirty = false;
    this.pendingMutations.clear();
  }
}
