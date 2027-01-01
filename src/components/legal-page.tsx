export function LegalPage({
  title,
  children,
  showPlaceholderFooter = false,
}: {
  title: string;
  children: React.ReactNode;
  showPlaceholderFooter?: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <header className="scl-masthead">
        <h1 className="scl-page-title">{title}</h1>
      </header>
      <div className="text-muted-foreground mt-6 max-w-[64ch] space-y-4 text-base leading-6 [overflow-wrap:anywhere]">
        {children}
      </div>
      {showPlaceholderFooter ? (
        <p className="text-muted-foreground mt-8 text-xs">
          Placeholder content — final legal copy to be supplied before launch.
        </p>
      ) : null}
    </div>
  );
}
