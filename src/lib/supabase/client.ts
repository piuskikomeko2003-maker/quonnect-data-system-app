import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const createInstance = () =>
  createBrowserClient(supabaseUrl!, supabaseKey!, {
    cookieOptions: {
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    db: {
      schema: "public",
    },
  });

let clientInstance: ReturnType<typeof createInstance> | null = null;

export const createClient = (): ReturnType<typeof createInstance> => {
  if (!clientInstance) {
    clientInstance = createInstance();
  }
  return clientInstance;
};

const createPublicInstance = () =>
  createBrowserClient(supabaseUrl!, supabaseKey!, {
    // Do not reuse the admin singleton and do not touch cookies/localStorage.
    // The public collection form never needs a signed-in session, so opting out
    // of session persistence removes any dependency on auth initialisation —
    // which is the step that can stall inside iOS Safari / in-app WebViews.
    isSingleton: false,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    cookieOptions: {
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    db: {
      schema: "public",
    },
  });

let publicClientInstance: ReturnType<typeof createPublicInstance> | null = null;

/** Session-free client for public collection links. */
export const createPublicClient = (): ReturnType<typeof createPublicInstance> => {
  if (!publicClientInstance) {
    publicClientInstance = createPublicInstance();
  }
  return publicClientInstance;
};
