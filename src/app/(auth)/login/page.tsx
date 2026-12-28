import { redirect } from "next/navigation";
import { authEnabled, getCurrentUser } from "@/lib/auth";
import { LoginForm } from "../AuthForms";

export default async function LoginPage() {
  if (!authEnabled() || (await getCurrentUser())) redirect("/");
  return <LoginForm />;
}
