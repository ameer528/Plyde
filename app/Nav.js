"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LOGO_ICON } from "../lib/logo";

const TABS = [
  ["/", "Feed"],
  ["/ask", "Ask"],
  ["/digest", "Digest"],
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="sticky top-0 z-10 border-b border-white/10 bg-[#0c1014]/90 backdrop-blur">
      <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-2.5">
        <Link href="/" className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_ICON} alt="" width={32} height={32} className="h-8 w-8" />
          <span className="text-lg font-semibold tracking-tight text-white">tailwatch</span>
        </Link>
        <div className="flex items-center gap-1 text-sm">
          {TABS.map(([href, label]) => {
            const active = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={
                  "rounded-full px-3 py-1.5 " +
                  (active ? "bg-teal-300/15 text-teal-300" : "text-slate-300")
                }
              >
                {label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
