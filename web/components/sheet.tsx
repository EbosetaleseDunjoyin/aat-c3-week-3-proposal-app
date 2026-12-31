/** The proposal as a sheet of paper, the same for staff and for the client. */
export function Sheet({ hidden, children }: { hidden?: boolean; children: React.ReactNode }) {
  return (
    <article hidden={hidden} className="grid gap-9 rounded-md bg-card px-5 py-8 leading-relaxed wrap-anywhere shadow-sheet *:max-w-[68ch] *:min-w-0 sm:p-12 xl:p-16">
      {children}
    </article>
  );
}
