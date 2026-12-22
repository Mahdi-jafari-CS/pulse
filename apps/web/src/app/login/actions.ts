"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";

export interface LoginState {
  error?: string;
}

export async function loginAction(_state: LoginState, formData: FormData): Promise<LoginState> {
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: String(formData.get("callbackUrl") || "/dashboard"),
    });
    return {};
  } catch (error) {
    // signIn redirects by throwing; only handle real authentication errors.
    if (error instanceof AuthError) {
      return {
        error: error.type === "CredentialsSignin" ? "Wrong email or password" : "Could not sign in",
      };
    }
    throw error;
  }
}

export async function githubLoginAction(formData: FormData) {
  await signIn("github", { redirectTo: String(formData.get("callbackUrl") || "/dashboard") });
}
