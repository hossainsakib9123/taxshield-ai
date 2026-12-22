const rateMap = new Map();

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // 1. Simple IP rate limit (10 requests/minute)
  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (rateMap.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= 10) {
    return res.status(429).json({ error: "Too many requests. Wait 1 minute." });
  }
  recent.push(now);
  rateMap.set(ip, recent);

  // 2. Verify Firebase Auth token
  const authHeader = req.headers.authorization || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    return res.status(401).json({ error: "Missing login token. Please sign in again." });
  }

  const fbKey = process.env.FIREBASE_WEB_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!fbKey || !geminiKey) {
    return res.status(500).json({ error: "Server API keys are not configured." });
  }

  try {
    const authRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
   if (!authRes.ok) {
      const errData = await authRes.json().catch(() => ({}));
      return res.status(401).json({ error: `Auth failed: ${errData?.error?.message || authRes.status}` });
    }

    // 3. Forward request to Gemini API
    const { model = "gemini-2.5-flash", contents, generationConfig, systemInstruction } = req.body || {};
    const payload = { contents };
    if (generationConfig) payload.generationConfig = generationConfig;
    if (systemInstruction) payload.systemInstruction = systemInstruction;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );

    const data = await geminiRes.json();
    return res.status(geminiRes.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
}
