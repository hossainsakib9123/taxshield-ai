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

  const fbKey = (process.env.FIREBASE_WEB_API_KEY || "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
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
      const authErr = await authRes.json().catch(() => ({}));
      const msg = authErr?.error?.message || `HTTP ${authRes.status}`;
      console.error("FIREBASE AUTH 401:", msg);
      return res.status(401).json({ error: `Firebase Auth failed: ${msg}` });
    }

    // 3. Map { model, system, parts } from index.html to Gemini REST API format
    const rawBody = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const source = rawBody.payload || rawBody;

    let contents = source.contents;
    if (!contents && source.parts) {
      contents = [{ role: "user", parts: Array.isArray(source.parts) ? source.parts : [source.parts] }];
    }

    if (!contents) {
      return res.status(400).json({ error: `No contents sent. Keys received: ${Object.keys(rawBody).join(", ")}` });
    }

    const model = "gemini-3.5-flash-lite";
    const payload = { contents };
    if (source.generationConfig) payload.generationConfig = source.generationConfig;
    if (source.systemInstruction) {
      payload.systemInstruction = source.systemInstruction;
    } else if (source.system) {
      payload.systemInstruction = typeof source.system === "string"
        ? { parts: [{ text: source.system }] }
        : source.system;
    }

    // 4. Call Gemini API
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify(payload),
      }
    );

    const data = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      const gMsg = data?.error?.message || `HTTP ${geminiRes.status}`;
      console.error("GEMINI API ERROR:", geminiRes.status, gMsg);
      return res.status(geminiRes.status).json({ error: `Gemini failed: ${gMsg}` });
    }

    return res.status(200).json(data);
  } catch (err) {
    console.error("SERVER CRASH:", err);
    return res.status(500).json({ error: err.message || "Server error" });
  }
}


