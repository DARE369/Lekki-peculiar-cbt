import { FileDown, FileSpreadsheet, Users } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui";

/** For a class teacher: their class(es), with the whole class's results one click away to read, print or download. */
export function ClassTeacherCard({ classes, termId }: { classes: { id: string; name: string }[]; termId: string }) {
  if (classes.length === 0) return null;
  const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-surface-2";
  return (
    <Card className="animate-enter border-brand/30">
      <div className="flex items-center gap-2 border-b border-border bg-brand-soft/50 px-4 py-2.5 text-sm font-semibold sm:px-5">
        <Users className="size-4 text-brand" aria-hidden /> Your class{classes.length > 1 ? "es" : ""}
      </div>
      <ul className="divide-y divide-border">
        {classes.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <p className="font-semibold">You are the class teacher of {c.name}</p>
              <p className="text-sm text-muted">See every student&apos;s results across all subjects, then print or download them.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/reports/class/${c.id}?term=${termId}`} className="inline-flex h-9 items-center rounded-lg bg-brand px-3 text-sm font-medium text-brand-ink hover:bg-brand-hover">
                View results
              </Link>
              <a href={`/api/reports/class/${c.id}?term=${termId}&format=pdf`} className={btn}>
                <FileDown className="size-4" aria-hidden /> PDF
              </a>
              <a href={`/api/reports/class/${c.id}?term=${termId}&format=xlsx`} className={btn}>
                <FileSpreadsheet className="size-4" aria-hidden /> Excel
              </a>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
