/** A label above its control, with an optional hint between them. */
export function Field({ label, hint, hintId, children }: { label: React.ReactNode; hint?: string; hintId?: string; children: React.ReactNode }) {
  return (
    <label className="grid w-full content-start gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {hint && <small id={hintId} className="text-sm text-muted-foreground">{hint}</small>}
      {children}
    </label>
  );
}
