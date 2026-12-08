import { getTranslations, setRequestLocale } from "next-intl/server";
import { plans } from "@hibur/config";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { HomeActions } from "@/components/ui/HomeActions";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const user = await getCurrentUser();
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-3xl flex-col items-center px-4 py-20 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo.jpg" alt={locale === "he" ? "חיבור" : "Hibur"} width={870} height={645} className="mb-8 w-64 rounded-2xl shadow-sm sm:w-80" />
        <h1 className="text-4xl font-bold sm:text-5xl">{t("title")}</h1>
        <p className="mt-4 text-lg text-slate-600">{t("subtitle")}</p>
        <HomeActions loggedIn={!!user} defaultTitle={user ? user.name : ""} />
        <p className="mt-10 text-sm text-slate-500">
          {t("freePlan", { participants: plans.free.maxParticipants, minutes: plans.free.maxMeetingMinutes ?? "∞" })}
        </p>
      </main>
    </>
  );
}
