// Public Firebase web config for the browser. The web API key identifies the
// project and is not a secret; access is controlled by firestore.rules.
const PROJECT_ID = "taxshield-ai";

export default async () => {
  // Tolerate a value pasted with its surrounding quotes.
  const apiKey = (process.env.FIREBASE_WEB_API_KEY || "").replace(/["'\s,]/g, "");
  if (!apiKey) return Response.json({ error: "FIREBASE_WEB_API_KEY is not set." }, { status: 500 });
  return Response.json(
    { apiKey, authDomain: `${PROJECT_ID}.firebaseapp.com`, projectId: PROJECT_ID },
    { headers: { "Cache-Control": "no-store" } },
  );
};

export const config = { path: "/api/firebase-config", method: "GET" };
