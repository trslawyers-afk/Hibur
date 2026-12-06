"use client";

export function LogoutButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="text-slate-600 hover:text-brand"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = "/";
      }}
    >
      {label}
    </button>
  );
}
