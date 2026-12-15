"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useInstallState } from "@/lib/installPromptStore";

const links = [
    { href: "/feed", label: "Feed" },
    { href: "/home", label: "Home" },
    { href: "/rsvp", label: "RSVP" },
    { href: "/travel", label: "Travel" },
    { href: "/itinerary", label: "Itinerary" },
    { href: "/recommendations", label: "Recommendations" },
    { href: "/faq", label: "FAQ" },
    { href: "/registry", label: "Registry" },
    { href: "/contact", label: "Contact" },
    { href: "/account", label: "Account" },
    { href: "/currency", label: "Currency" },
];

// Cached admin flag, deliberately vague. Not a security boundary: /admin 404s for non-admins anyway.
const NAV_PREF_KEY = "_hv";
const NAV_PREF_ON = "c2";
const NAV_PREF_OFF = "b7";

const readCachedAdmin = () => {
    try {
        return localStorage.getItem(NAV_PREF_KEY) === NAV_PREF_ON;
    } catch {
        return false;
    }
};
const subscribeStorage = (onChange: () => void) => {
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
};

export default function Header() {
    const [isOpen, setIsOpen] = useState(false);
    const pathname = usePathname();

    // Show the cached value right away (false during SSR), then confirm with the server
    const cachedAdmin = useSyncExternalStore(subscribeStorage, readCachedAdmin, () => false);
    const [fetchedAdmin, setFetchedAdmin] = useState<boolean | null>(null);
    const isAdmin = fetchedAdmin ?? cachedAdmin;

    // Re-check on navigation so logging in or out updates the nav without a reload
    useEffect(() => {
        let cancelled = false;
        fetch("/api/account-status")
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { isAdmin?: boolean } | null) => {
                if (cancelled || !data) return;
                setFetchedAdmin(data.isAdmin === true);
                try {
                    localStorage.setItem(NAV_PREF_KEY, data.isAdmin === true ? NAV_PREF_ON : NAV_PREF_OFF);
                } catch {}
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [pathname]);

    const { isStandalone } = useInstallState();

    const installLink = !isStandalone ? [{ href: "/install", label: "Install App" }] : [];
    const adminLink = isAdmin ? [{ href: "/admin", label: "Admin" }] : [];

    const navLinks = [...links, ...installLink, ...adminLink];

    return (
        <header className="w-full bg-white/90 backdrop-blur-sm border-b border-zinc-200 relative z-50">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col items-center py-8">
                    <Link href="/feed" className="mb-2 hover:opacity-80 transition-opacity">
                        <Image
                            src="/ac-logo.png"
                            alt="Arya & Christa Monogram"
                            width={48}
                            height={45}
                            className="w-12 h-auto object-contain"
                        />
                    </Link>
                    <Link href="/feed" className="text-4xl md:text-5xl font-sans tracking-wide mb-2 hover:text-sage transition-colors duration-300">
                        Arya & Christa
                    </Link>
                    <p className="text-sm md:text-base font-karla tracking-wider uppercase text-zinc-500 text-center">
                        December 12, 2026 • Cabo San Lucas, Mexico
                    </p>
                </div>

                {/* Desktop Navigation */}
                <nav className="hidden md:flex flex-wrap justify-center gap-x-5 lg:gap-x-6 gap-y-2 pb-6">
                    {navLinks.map((link) => (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={`text-sm tracking-widest uppercase whitespace-nowrap transition-colors duration-200 ${pathname === link.href
                                ? "text-sage border-b-2 border-sage pb-1"
                                : "text-zinc-600 hover:text-black"
                                }`}
                        >
                            {link.label}
                        </Link>
                    ))}
                </nav>

                {/* Floating Mobile Navigation Toggle */}
                <div className="md:hidden fixed top-4 right-4 z-[110]">
                    <button
                        onClick={() => setIsOpen(!isOpen)}
                        className="bg-white/90 backdrop-blur-md shadow-md p-3 rounded-full border border-zinc-200 text-zinc-600 hover:text-black focus:outline-none flex items-center justify-center transition-transform hover:scale-105"
                        aria-label="Toggle Menu"
                    >
                        <svg
                            className="w-6 h-6"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            xmlns="http://www.w3.org/2000/svg"
                        >
                            {isOpen ? (
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M6 18L18 6M6 6l12 12"
                                />
                            ) : (
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M4 6h16M4 12h16M4 18h16"
                                />
                            )}
                        </svg>
                    </button>
                </div>
            </div>

            {/* Mobile Navigation Menu */}
            {isOpen && (
                <div className="md:hidden fixed top-0 left-0 w-full h-screen bg-white/95 backdrop-blur-lg z-[100] flex flex-col items-center justify-center overflow-y-auto py-16">
                    <nav className="flex flex-col space-y-6 text-center">
                        {navLinks.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                onClick={() => setIsOpen(false)}
                                className={`text-2xl tracking-widest uppercase block ${pathname === link.href
                                    ? "text-sage font-medium"
                                    : "text-zinc-600 hover:text-black"
                                    }`}
                            >
                                {link.label}
                            </Link>
                        ))}
                    </nav>
                </div>
            )}
        </header>
    );
}
