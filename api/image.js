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
    const prompt = body?.prompt || "";
    if (!prompt.trim()) {
      sendJson(res, 400, { error: "Prompt required" });
      return;
    }

    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-image-1",
        prompt,
        size: "512x512",
        response_format: "b64_json",
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      sendJson(res, 500, { error: "Image failed", detail: errorText });
      return;
    }

    const data = await response.json();
    const base64 = data.data?.[0]?.b64_json;
    if (!base64) {
      sendJson(res, 500, { error: "Empty image" });
      return;
    }
    sendJson(res, 200, { image: `data:image/png;base64,${base64}` });
  } catch (error) {
    sendJson(res, 500, { error: "Image error" });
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
