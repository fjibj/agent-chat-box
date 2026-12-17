/**
 * In-memory task-scoped vault mapping redaction placeholders back to raw values.
 * Nothing in the vault ever leaves the daemon process: no files, no network, no server storage.
 */
export class RedactionVault {
  private buckets = new Map<string, Map<string, string>>();

  /** Merge placeholder mappings into a task bucket, keeping the first value for existing keys. */
  save(taskId: string, mapping: Record<string, string>): void {
    const entries = Object.entries(mapping).filter(([placeholder]) => placeholder.length > 0);
    if (entries.length === 0) return;

    let bucket = this.buckets.get(taskId);
    if (!bucket) {
      bucket = new Map<string, string>();
      this.buckets.set(taskId, bucket);
    }
    for (const [placeholder, raw] of entries) {
      if (!bucket.has(placeholder)) bucket.set(placeholder, raw);
    }
  }

  /** Replace every known placeholder in text with its raw value (longest placeholders first). */
  restore(taskId: string, text: string): string {
    const bucket = this.buckets.get(taskId);
    if (!bucket || bucket.size === 0) return text;

    const placeholders = Array.from(bucket.keys()).sort((a, b) => b.length - a.length);
    let out = text;
    for (const placeholder of placeholders) {
      const raw = bucket.get(placeholder);
      if (raw === undefined) continue;
      out = out.split(placeholder).join(raw);
    }
    return out;
  }

  /** Remove every mapping for a task. */
  drop(taskId: string): void {
    this.buckets.delete(taskId);
  }

  /** Return true when the task has a stored mapping. */
  has(taskId: string): boolean {
    return this.buckets.has(taskId);
  }
}
