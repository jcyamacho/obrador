import { texts } from "@/i18n/texts";

export function AdminPageHeader() {
  const t = texts().admin;

  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold">{t.title}</h1>
      <p className="text-muted-foreground">{t.description}</p>
    </header>
  );
}
