export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "Clé serveur GEMINI_API_KEY non configurée sur le Worker." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    try {
      const { prompt, currentFiles = [], history = [], enableSearch = false } = await request.json();
      if (!prompt || typeof prompt !== "string") {
        return new Response(
          JSON.stringify({ error: "Prompt manquant." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const model = "gemini-3.5-flash-lite";
      const existingCode = Array.isArray(currentFiles) && currentFiles.length > 0
        ? `\n\nCode actuel du projet à modifier si nécessaire :\n${currentFiles[0].content}`
        : "";

      const formattedHistory = Array.isArray(history)
        ? history.slice(-6).map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: String(m.content || "") }],
          }))
        : [];

      const contents = [
        ...formattedHistory,
        { role: "user", parts: [{ text: prompt + existingCode }] },
      ];

      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const geminiRes = await fetch(geminiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: {
            parts: [{
              text: "Tu es SAMA, un assistant créatif et développeur web expert. Adapte-toi strictement à la langue, au pays, à la ville et à la devise demandés par l'utilisateur (ne force jamais un pays ou une ville s'il ne l'a pas demandé). Réponds UNIQUEMENT en JSON valide : {\"mode\":\"build\"|\"answer\",\"message\":\"...\",\"files\":[{\"path\":\"index.html\",\"content\":\"...\"}]}. Si l'utilisateur demande de créer ou modifier un site/page/app, mets mode='build' et génère un HTML complet, moderne et responsive avec Tailwind CDN. Sinon mets mode='answer' et files=[]."
            }]
          },
          contents,
          generationConfig: { responseMimeType: "application/json" },
          ...(enableSearch ? { tools: [{ google_search: {} }] } : {}),
        }),
      });

      const data = await geminiRes.json().catch(() => ({}));
      if (!geminiRes.ok) {
        return new Response(
          JSON.stringify({ error: data?.error?.message || `Erreur Gemini (${geminiRes.status})` }),
          { status: geminiRes.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const cleaned = String(rawText).replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch (_) {
        parsed = { mode: "answer", message: cleaned || "Réponse reçue.", files: [] };
      }

      return new Response(JSON.stringify(parsed), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err) {
      return new Response(
        JSON.stringify({ error: err?.message || "Erreur interne du Worker." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  },
};
