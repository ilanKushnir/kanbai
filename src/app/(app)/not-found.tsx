import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 md:px-6">
      <EmptyState
        icon={SearchX}
        title="Nothing here"
        description="It was deleted or archived, or you don't have access to it."
        action={
          <Link href="/boards" className="text-sm font-medium underline underline-offset-4">
            See your boards
          </Link>
        }
      />
    </div>
  );
}
