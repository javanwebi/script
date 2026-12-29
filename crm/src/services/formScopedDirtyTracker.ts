import { UnsavedEditTracker } from './unsavedEditTracker';

/**
 * ISS-021: Scoped dirty state per-form.
 *
 * Instead of a single app-level dirty flag, each form (identified by a formId)
 * gets its own UnsavedEditTracker. This lets concurrent forms (e.g. editing two
 * proformas simultaneously) maintain independent dirty state without one form's
 * unsaved changes blocking another form's refresh or save.
 */
export class FormScopedDirtyTracker {
  private trackers = new Map<string, UnsavedEditTracker>();

  /** Get or create a tracker for the given formId. */
  getTracker(formId: string): UnsavedEditTracker {
    let tracker = this.trackers.get(formId);
    if (!tracker) {
      tracker = new UnsavedEditTracker();
      this.trackers.set(formId, tracker);
    }
    return tracker;
  }

  /** Is the given form dirty? */
  isDirty(formId: string): boolean {
    return this.trackers.get(formId)?.isDirty() ?? false;
  }

  /** Is any tracked form dirty? */
  isAnyDirty(): boolean {
    for (const tracker of this.trackers.values()) {
      if (tracker.isDirty()) return true;
    }
    return false;
  }

  /** Mark the given form as edited (dirty). */
  markEdited(formId: string): void {
    this.getTracker(formId).markEdited();
  }

  /** Begin a mutation on the given form. */
  beginMutation(formId: string, requestId: string): void {
    this.getTracker(formId).beginMutation(requestId);
  }

  /** Complete a mutation on the given form. Returns true if dirty was cleared. */
  completeMutation(formId: string, requestId: string): boolean {
    return this.getTracker(formId).completeMutation(requestId);
  }

  /** Fail a mutation on the given form. */
  failMutation(formId: string, requestId: string): void {
    this.getTracker(formId)?.failMutation(requestId);
  }

  /** Reset the given form's dirty state. */
  reset(formId: string): void {
    this.getTracker(formId).reset();
  }

  /** Reset all forms' dirty state. */
  resetAll(): void {
    for (const tracker of this.trackers.values()) tracker.reset();
  }

  /** Remove a form's tracker (e.g. when a form is unmounted). */
  remove(formId: string): void {
    this.trackers.delete(formId);
  }

  /** Count of tracked forms. */
  size(): number {
    return this.trackers.size;
  }

  /** All form IDs currently tracked. */
  formIds(): string[] {
    return Array.from(this.trackers.keys());
  }
}
