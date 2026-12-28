"use server";
import { redirect } from "next/navigation";
import { acceptInvite, login, logout } from "@/lib/auth";

export async function loginAction(_prev: string | null, form: FormData): Promise<string | null> {
  const err = await login(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (err) return err;
  redirect("/");
}

export async function acceptInviteAction(_prev: string | null, form: FormData): Promise<string | null> {
  const pw = String(form.get("password") ?? "");
  if (pw !== String(form.get("confirm") ?? "")) return "The two passwords don't match.";
  const err = await acceptInvite(String(form.get("token") ?? ""), String(form.get("email") ?? ""), String(form.get("name") ?? ""), pw);
  if (err) return err;
  redirect("/");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}
