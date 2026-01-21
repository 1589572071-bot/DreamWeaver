const formidable = require("formidable");
const fs = require("fs");
const FormData = require("form-data");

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
    const form = formidable({ multiples: false, maxFileSize: 20 * 1024 * 1024 });
    const { files } = await new Promise((resolve, reject) => {
      form.parse(req, (err, fields, parsedFiles) => {
        if (err) reject(err);
        else resolve({ fields, files: parsedFiles });
      });
    });

    const file = files?.file;
    const fileInfo = Array.isArray(file) ? file[0] : file;
    if (!fileInfo) {
      sendJson(res, 400, { error: "No audio file" });
      return;
    }

    const audioStream = fs.createReadStream(fileInfo.filepath);
    const payload = new FormData();
    payload.append("file", audioStream, {
      filename: fileInfo.originalFilename || "dream.webm",
      contentType: fileInfo.mimetype || "audio/webm",
    });
    payload.append("model", "whisper-1");
    payload.append("language", "zh");

    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        ...payload.getHeaders(),
      },
      body: payload,
    });

    if (!response.ok) {
      const errorText = await response.text();
      sendJson(res, 500, { error: "STT failed", detail: errorText });
      return;
    }

    const data = await response.json();
    sendJson(res, 200, { text: data.text || "" });
  } catch (error) {
    sendJson(res, 500, { error: "STT error" });
  }
};

module.exports.config = {
  api: {
    bodyParser: false,
  },
};

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}
