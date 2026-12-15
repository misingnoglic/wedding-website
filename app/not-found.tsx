import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page Not Found | The Wedding of Arya & Christa",
  description: "We couldn't find the page you were looking for.",
};

const helpfulLinks = [
  { href: "/travel", label: "Travel" },
  { href: "/itinerary", label: "Itinerary" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
];

export default function NotFound() {
  return (
    <section className="w-full max-w-3xl px-4 py-12 md:py-16 flex flex-col items-center text-center flex-grow justify-center">
      <p className="text-xs md:text-sm font-karla uppercase tracking-[0.25em] text-sage mb-3">
        404 &bull; Page Not Found
      </p>

      <h1 className="text-5xl md:text-7xl font-script text-black mb-4">
        Lost in Cabo?
      </h1>

      <p className="text-base md:text-lg text-zinc-600 font-karla leading-relaxed max-w-md mb-8">
        Looks like this page wandered off toward the beach. Let&apos;s get you
        back to the celebration.
      </p>

      <div className="relative w-full max-w-md aspect-[3/2] mb-10">
        <Image
          src="/sketch.png"
          alt="Sketch of The Cape Hotel staircase and palm trees in Cabo San Lucas"
          fill
          className="object-contain mix-blend-multiply opacity-90"
          sizes="(max-width: 768px) 90vw, 448px"
        />
      </div>

      <div className="flex flex-col sm:flex-row gap-4 sm:gap-6 mb-12 w-full sm:w-auto justify-center">
        <Link
          href="/feed"
          className="px-8 py-4 bg-black text-white font-sans tracking-wide uppercase text-sm hover:bg-sage transition-colors duration-300"
        >
          Back to Photo Feed
        </Link>
        <Link
          href="/rsvp"
          className="px-8 py-4 border border-black font-sans tracking-wide uppercase text-sm hover:border-sage hover:text-sage transition-colors duration-300"
        >
          RSVP
        </Link>
      </div>

      <div className="border-t border-zinc-200 pt-6 w-full max-w-sm">
        <p className="text-xs font-karla uppercase tracking-widest text-zinc-400 mb-3">
          Or jump to
        </p>
        <nav
          aria-label="Helpful links"
          className="flex flex-wrap justify-center gap-x-6 gap-y-2"
        >
          {helpfulLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-xs font-karla uppercase tracking-widest text-zinc-600 hover:text-sage transition-colors duration-200"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
