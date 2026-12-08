import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { listNotes } from "@/server/notes";

export default async function NotesListPage({ params }: PageProps<"/[locale]/dashboard/notes">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("notes");
  const format = await getFormatter();
  const notes = await listNotes(user.id);

  return (
    <>
      <Header />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <Link href="/dashboard" className="text-brand underline">
            {t("back")}
          </Link>
        </div>
        <p className="mt-2 text-sm text-slate-600">{t("intro")}</p>
        {notes.length === 0 ? (
          <p className="card mt-6 p-6 text-center text-slate-500">{t("empty")}</p>
        ) : (
          <ul className="mt-6 flex flex-col gap-2" data-testid="notes-list">
            {notes.map((n) => (
              <li key={n.id}>
                <Link href={`/dashboard/notes/${n.id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-slate-50" data-testid="notes-item">
                  <span>
                    <span className="font-semibold">{n.title}</span>
                    <span className="ms-2 text-sm text-slate-500">{format.dateTime(n.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
                  </span>
                  <span className="text-sm text-slate-600">
                    {t(`status.${n.status}` as "status.ready")} · {t("lines", { count: Number(n.lineCount) })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
