/** Título de bloco dos dashboards. */
export function SectionHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="pt-6 first:pt-0">
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      {hint ? <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
