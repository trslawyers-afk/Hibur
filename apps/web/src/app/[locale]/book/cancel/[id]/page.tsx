import { getTranslations, setRequestLocale } from "next-intl/server";
import { getBookingForClient } from "@/server/booking";
import { db, schema } from "@/server/db";
import { eq } from "drizzle-orm";
import { CancelBooking } from "@/components/booking/CancelBooking";
import { Link } from "@/i18n/navigation";

export default async function CancelBookingPage({ params, searchParams }: PageProps<"/[locale]/book/cancel/[id]">) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("booking");
  const s = (await searchParams).s;
  const b = typeof s === "string" && /^[0-9a-f-]{36}$/.test(id) ? await getBookingForClient(id, s) : null;
  if (!b) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
        <p className="text-lg">{t("cancelNotFound")}</p>
        <Link href="/" className="btn-primary">{t("home")}</Link>
      </main>
    );
  }
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, b.ownerId) });
  const when = new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Jerusalem" }).format(b.startsAt);
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-4">
      <h1 className="text-2xl font-bold">{t("cancelTitle")}</h1>
      <p>{t("cancelText", { name: owner?.name ?? "", when })}</p>
      <CancelBooking
        id={b.id}
        secret={s as string}
        alreadyCancelled={b.status === "cancelled"}
        past={b.startsAt.getTime() < Date.now()}
        bookAgain={owner?.bookingSlug ? `/book/${owner.bookingSlug}` : null}
      />
    </main>
  );
}
