const MODELS = new Set(["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
const fail = (status, error) => Response.json({ error }, { status });

export default async (req, context) => {
  const key = process.env.GEMINI_API_KEY;
  // Tolerate a value pasted with its surrounding quotes.
  const webKey = (process.env.FIREBASE_WEB_API_KEY || "").replace(/["'\s,]/g, "");
  if (!key || !webKey) return fail(500, "Server is missing its environment variables.");

  // Only signed-in users may spend your Gemini quota.
  const idToken = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (!idToken) return fail(401, "Please sign in to use AI drafting.");

  try {
    const who = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${webKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    if (!who.ok) return fail(401, "Your session could not be verified. Sign in again.");

    const { model, system, parts } = (await req.json().catch(() => null)) || {};
    if (!MODELS.has(model) || typeof system !== "string" || !Array.isArray(parts)) return fail(400, "Invalid request.");

    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(50000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("Gemini", r.status, j.error?.message);
      return r.status === 429
        ? fail(429, "AI rate limit reached. Wait a minute and retry.")
        : fail(502, "The AI service rejected the request. Check the Netlify function log.");
    }
    const text = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
    return Response.json(JSON.parse(text.replace(/^\s*```(json)?|```\s*$/g, "")));
  } catch (e) {
    console.error(e.name, e.message);
    return e.name === "TimeoutError"
      ? fail(504, "The AI took too long. Try a smaller file.")
      : fail(502, "The AI reply could not be read. Try again.");
  }
};

export const config = {
  path: "/api/gemini",
  method: "POST",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
