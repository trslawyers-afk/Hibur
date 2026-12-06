import { setRequestLocale } from "next-intl/server";
import { Header } from "@/components/ui/Header";
import { AuthForm } from "@/components/ui/AuthForm";

export default async function Page({ params }: PageProps<"/[locale]/register">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <Header />
      <main className="px-4">
        <AuthForm mode="register" />
      </main>
    </>
  );
}
