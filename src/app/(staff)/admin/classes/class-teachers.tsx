import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, CardHeader, Select } from "@/components/ui";
import type { Structure } from "@/lib/data";
import { addClassTeacher, removeClassTeacher } from "./class-teacher-actions";

export type StaffOption = { id: string; name: string; sections: string[] };
export type ClassTeacherRow = { id: string; classId: string; teacherId: string };

/**
 * Choose the class teacher(s) of each class in one section. A class teacher sees the results of their whole
 * class across every subject, and can print or download them.
 */
export function ClassTeachers({
  sectionId,
  s,
  staff,
  assigned,
  canChange,
}: {
  sectionId: string;
  s: Structure;
  staff: StaffOption[];
  assigned: ClassTeacherRow[];
  canChange: boolean;
}) {
  const classes = s.classes
    .filter((c) => c.active && s.sectionOfClass(c.id)?.id === sectionId)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const nameOf = new Map(staff.map((x) => [x.id, x.name]));
  const candidates = staff.filter((x) => x.sections.includes(sectionId)).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Card>
      <CardHeader
        title="Class teachers"
        description="A class teacher sees the results of their whole class across all subjects, not just the ones they teach, and can print or download them."
      />
      {classes.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">Add classes first.</p>
      ) : (
        <ul className="divide-y divide-border">
          {classes.map((c) => {
            const mine = assigned.filter((a) => a.classId === c.id);
            const taken = new Set(mine.map((a) => a.teacherId));
            const available = candidates.filter((x) => !taken.has(x.id));
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <span className="w-32 shrink-0 text-sm font-medium">{c.name}</span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {mine.length === 0 ? <span className="text-sm text-muted">No class teacher yet</span> : null}
                  {mine.map((a) => (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-0.5 pr-1 pl-3 text-sm">
                      {nameOf.get(a.teacherId) ?? "Staff member"}
                      {canChange ? (
                        <ActionForm action={removeClassTeacher} hideSuccess className="inline">
                          <input type="hidden" name="id" value={a.id} />
                          <SubmitButton size="sm" variant="ghost" pendingText="…" className="size-6 rounded-full p-0 text-muted hover:text-danger" ariaLabel={`Remove ${nameOf.get(a.teacherId) ?? "class teacher"} from ${c.name}`}>
                            ×
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </span>
                  ))}
                </div>
                {canChange ? (
                  available.length ? (
                    <ActionForm action={addClassTeacher} resetOnSuccess className="flex items-center gap-2">
                      <input type="hidden" name="class_id" value={c.id} />
                      <Select name="teacher_id" defaultValue="" required aria-label={`Add a class teacher for ${c.name}`} className="h-9 w-48">
                        <option value="" disabled>
                          Add a class teacher…
                        </option>
                        {available.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </Select>
                      <SubmitButton size="sm" variant="secondary" pendingText="Adding…">
                        Add
                      </SubmitButton>
                    </ActionForm>
                  ) : (
                    <span className="text-xs text-muted">No more staff in this section</span>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
