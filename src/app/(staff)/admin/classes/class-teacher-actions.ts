"use server";

import { revalidatePath } from "next/cache";
import { can, requireAdmin } from "@/lib/auth";
import { fail, ok, str, type ActionResult } from "@/lib/actions";
import { getStructure } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

/** Makes a teacher a class teacher of a class for the current session. */
export async function addClassTeacher(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!can(staff, "teachers.manage")) return fail("You need the permission to approve teaching assignments to choose class teachers.");
  const classId = str(fd, "class_id");
  const teacherId = str(fd, "teacher_id");
  if (!classId || !teacherId) return fail("Choose a teacher first.");
  const s = await getStructure();
  const cls = s.classById.get(classId);
  if (!cls) return fail("That class no longer exists.");
  if (!s.currentSessionId) return fail("The school year hasn't been set up yet.");
  if (!staff.isSuperAdmin && !staff.sectionIds.includes(s.sectionOfClass(classId)?.id ?? "")) return fail("You can only choose class teachers for your own section.");
  const supabase = await createClient();
  const { data: teacher } = await supabase.from("staff").select("id, full_name, active").eq("id", teacherId).maybeSingle();
  if (!teacher || !teacher.active) return fail("That staff member isn't available.");
  const { error } = await supabase.from("class_teachers").insert({ class_id: classId, teacher_id: teacherId, session_id: s.currentSessionId, assigned_by: staff.id });
  if (error) {
    if (error.code === "23505") return fail(`${teacher.full_name} is already a class teacher of ${cls.name}.`);
    if (/class_teachers/.test(error.message) && /does not exist|schema cache/.test(error.message)) return fail("This needs a database update first. Ask whoever looks after the system to run the latest migration.");
    return fail(error, "class_teachers.add");
  }
  await supabase.rpc("log_audit", { p_action: "class_teacher.assign", p_entity: "class", p_entity_id: classId, p_detail: { teacher_id: teacherId, teacher: teacher.full_name } });
  revalidatePath("/admin/classes");
  revalidatePath("/reports");
  return ok(`${teacher.full_name} is now a class teacher of ${cls.name}. They can see the whole class's results.`);
}

/** Takes a class teacher off a class. */
export async function removeClassTeacher(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!can(staff, "teachers.manage")) return fail("You need the permission to approve teaching assignments to change class teachers.");
  const id = str(fd, "id");
  const supabase = await createClient();
  const { data: row } = await supabase.from("class_teachers").select("class_id, teacher_id").eq("id", id).maybeSingle();
  if (!row) return fail("That class teacher was already removed.");
  const { error, count } = await supabase.from("class_teachers").delete({ count: "exact" }).eq("id", id);
  if (error) return fail(error, "class_teachers.remove");
  if (!count) return fail("You can't change the class teachers of that class.");
  await supabase.rpc("log_audit", { p_action: "class_teacher.remove", p_entity: "class", p_entity_id: row.class_id, p_detail: { teacher_id: row.teacher_id } });
  revalidatePath("/admin/classes");
  revalidatePath("/reports");
  return ok("Removed.");
}
