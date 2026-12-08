import { getTranslations } from "next-intl/server";
import { product } from "@hibur/config";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { LogoutButton } from "./LogoutButton";
import { AppServerSwitch } from "./AppServerSwitch";
import { InstallAppButton } from "./Pwa";
import { getLocale } from "next-intl/server";

export async function Header() {
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  const locale = await getLocale();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-xl font-bold text-brand" aria-label={locale === "he" ? product.nameHe : product.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/emblem.png" alt="" width={68} height={36} className="h-9 w-auto rounded-md" data-testid="site-logo" />
          {/* On phones the logo alone is enough: the name would crowd the menu */}
          <span className="hidden sm:inline">{locale === "he" ? product.nameHe : product.name}</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <Link href="/pricing" className="hover:text-brand">
            {t("pricing")}
          </Link>
          {user ? (
            <>
              <Link href="/dashboard" className="hover:text-brand">
                {t("dashboard")}
              </Link>
              <Link href="/settings/branding" className="hover:text-brand" data-testid="nav-branding">
                {t("branding")}
              </Link>
              <Link href="/settings/privacy" className="hover:text-brand" data-testid="nav-privacy">
                {t("privacy")}
              </Link>
              <span className="hidden text-slate-500 sm:inline">{user.name}</span>
              <LogoutButton label={t("logout")} />
            </>
          ) : (
            <>
              <Link href="/login" className="hover:text-brand">
                {t("login")}
              </Link>
              <Link href="/register" className="btn-primary py-1.5">
                {t("register")}
              </Link>
            </>
          )}
          <InstallAppButton
            label={t("installApp")}
            iosTitle={t("installIosTitle")}
            iosSteps={t.raw("installIosSteps") as string}
            close={t("close")}
          />
          <AppServerSwitch label={t("changeServer")} />
          <LanguageSwitcher />
        </nav>
      </div>
    </header>
  );
}
