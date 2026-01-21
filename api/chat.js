module.exports = async (req, res) => {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  if (!process.env.OPENAI_API_KEY) {
    sendJson(res, 500, { error: "Missing OPENAI_API_KEY" });
    return;
  }

  try {
    const body = await readJson(req);
    const transcript = body?.transcript || "";
    if (!transcript.trim()) {
      sendJson(res, 400, { error: "Transcript required" });
      return;
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.7,
        messages: [
          {
            role: "system",
            content:
              "你是梦境叙事师。根据用户的梦境转述，写出1段中文总结，生动具体，有画面感，80-120字。",
          },
          { role: "user", content: transcript },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      sendJson(res, 500, { error: "Chat failed", detail: errorText });
      return;
    }

    const data = await response.json();
    const summary = data.choices?.[0]?.message?.content?.trim() || "";
    sendJson(res, 200, { summary });
  } catch (error) {
    sendJson(res, 500, { error: "Chat error" });
  }
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}
