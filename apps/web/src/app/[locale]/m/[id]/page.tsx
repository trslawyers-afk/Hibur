import { getTranslations, setRequestLocale } from "next-intl/server";
import { getCurrentUser } from "@/server/session";
import { getMeetingWithOwner } from "@/server/meetings";
import { getPlan } from "@hibur/config";
import { isValidMeetingId } from "@/lib/ids";
import { MeetingClient } from "@/components/meeting/MeetingClient";
import { Link } from "@/i18n/navigation";

export default async function MeetingPage({ params }: PageProps<"/[locale]/m/[id]">) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const found = isValidMeetingId(id) ? await getMeetingWithOwner(id) : null;
  const meeting = found?.meeting;
  if (!found || !meeting) {
    const t = await getTranslations("prejoin.errors");
    const tr = await getTranslations("room");
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4">
        <p className="text-lg" data-testid="meeting-not-found">{t("not_found")}</p>
        <Link href="/" className="btn-primary">{tr("home")}</Link>
      </main>
    );
  }
  const user = await getCurrentUser();
  const isOwner = user?.id === meeting.ownerId;
  return (
    <MeetingClient
      meetingId={meeting.id}
      title={meeting.title}
      needsPassword={!!meeting.passwordHash && !isOwner}
      defaultName={user?.name ?? ""}
      branding={
        getPlan(found.owner.plan).branding
          ? { color: found.owner.brandColor, logo: found.owner.brandLogo }
          : { color: null, logo: null }
      }
    />
  );
}
