import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <Logo />
        <h1 className="mt-6 text-lg font-semibold">This page doesn&apos;t exist</h1>
        <p className="mt-1 text-sm text-fg-muted">The link is wrong, or the board is no longer shared.</p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
          Go to KanbAi
        </Link>
      </div>
    </main>
  );
}
