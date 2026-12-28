// Server-only model access, memoized per request. Every protected page goes
// through getModel(), which redirects to /login when there's no valid session.
import { cache } from "react";
import { getDb } from "./db";
import { buildModel } from "./model/build";
import { requireUser } from "./auth";

export const getUser = cache(() => requireUser());

export const getModel = cache(async () => {
  await getUser();
  return buildModel(await getDb());
});
