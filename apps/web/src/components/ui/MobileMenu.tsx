"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { usePathname } from "@/i18n/navigation";

/**
 * The top menu. On wide screens the links sit in a row; on phones they fold into a ☰ button
 * that opens them as a list (the same links, so nothing is missing on a phone).
 */
export function MobileMenu({ children, openLabel, closeLabel }: { children: React.ReactNode; openLabel: string; closeLabel: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);

  // Close after moving to another page, and when tapping outside the menu
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="md:static">
      <button
        type="button"
        className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 md:hidden"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? closeLabel : openLabel}
        data-testid="menu-toggle"
      >
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      <nav
        className={`${
          open ? "flex" : "hidden"
        } absolute inset-x-0 top-full z-40 flex-col items-stretch gap-1 border-b border-slate-200 bg-white p-3 text-base shadow-lg [&>*]:rounded-lg [&>a]:px-3 [&>a]:py-2.5 md:static md:flex md:flex-row md:items-center md:gap-3 md:border-0 md:p-0 md:text-sm md:shadow-none md:[&>a]:p-0`}
        data-testid="main-nav"
        onClick={(e) => {
          // Tapping a link closes the menu right away
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {children}
      </nav>
    </div>
  );
}
