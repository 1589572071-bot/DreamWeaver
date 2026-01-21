const state = {
  memories: [],
  conversation: [],
  promptIndex: 0,
  activeMemory: null,
  audio: {
    context: null,
    analyser: null,
    dataArray: null,
    source: null,
    stream: null,
    isReady: false,
  },
  recorder: null,
  audioChunks: [],
  isRecording: false,
  hasGeneratedImage: false,
};

const memoryKey = "dreamweaver.memories";

const elements = {
  tabButtons: document.querySelectorAll(".tab-button"),
  tabs: {
    dream: document.querySelector("#tab-dream"),
    memory: document.querySelector("#tab-memory"),
    garden: document.querySelector("#tab-garden"),
    info: document.querySelector("#tab-info"),
  },
  recordBtn: document.querySelector("#recordBtn"),
  pauseBtn: document.querySelector("#pauseBtn"),
  stashBtn: document.querySelector("#stashBtn"),
  endBtn: document.querySelector("#endBtn"),
  manualInput: document.querySelector("#manualInput"),
  conversation: document.querySelector("#conversation"),
  dreamStatus: document.querySelector("#dreamStatus"),
  completedList: document.querySelector("#completedList"),
  pendingList: document.querySelector("#pendingList"),
  waveCanvas: document.querySelector("#waveCanvas"),
  particleCanvas: document.querySelector("#particleCanvas"),
};

const promptLibrary = [
  "你能描述一下当时的空间与光线吗？",
  "有没有出现某个重要的角色或物件？",
  "梦里最强烈的情绪是什么？",
  "故事有没有某个转折点？可以再细说吗？",
  "如果梦境继续发展，你希望它走向哪里？",
];

const summaryTemplates = [
  "你在梦里穿过{scene}，空气里充满{emotion}的味道。{detail}梦醒时，一切仍在延伸。",
  "这段梦境像{scene}般展开，你与{character}擦肩而过。{detail}它留下了{emotion}的余温。",
  "梦里发生的{detail}让你想起{scene}。{character}的出现让情绪更{emotion}。",
];

const particle = {
  ctx: elements.particleCanvas.getContext("2d"),
  width: elements.particleCanvas.width,
  height: elements.particleCanvas.height,
  particles: [],
  targetPoints: [],
  jitter: 0,
};

function init() {
  bindTabs();
  bindControls();
  loadMemories();
  renderMemories();
  initWaveform();
  initParticles();
  animate();
}

function bindTabs() {
  elements.tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      elements.tabButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      Object.values(elements.tabs).forEach((tab) => tab.classList.remove("active"));
      const target = btn.dataset.tab;
      elements.tabs[target].classList.add("active");
    });
  });
}

function bindControls() {
  elements.recordBtn.addEventListener("click", () => {
    if (!window.MediaRecorder) {
      addSystemMessage("浏览器不支持录音，可直接输入文字。");
      return;
    }
    toggleRecording();
  });

  elements.pauseBtn.addEventListener("click", () => {
    if (state.isRecording) {
      stopRecording();
    }
  });

  elements.stashBtn.addEventListener("click", () => {
    stashDream();
  });

  elements.endBtn.addEventListener("click", () => {
    finishDream();
  });

  elements.manualInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      const text = elements.manualInput.value.trim();
      if (text) {
        elements.manualInput.value = "";
        addUserMessage(text);
        respondWithPrompt();
      }
    }
  });
}

function setStatus(text) {
  elements.dreamStatus.textContent = text;
}

function toggleRecording() {
  if (state.isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
}

async function startRecording() {
  try {
    await initAudio();
    const mimeType = pickSupportedMimeType();
    state.audioChunks = [];
    state.recorder = new MediaRecorder(
      state.audio.stream,
      mimeType ? { mimeType } : undefined
    );
    state.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        state.audioChunks.push(event.data);
      }
    };
    state.recorder.onstop = () => {
      handleRecordingStop();
    };
    state.recorder.start();
    state.isRecording = true;
    elements.recordBtn.textContent = "正在倾听";
    setStatus("正在倾听你的梦境…");
  } catch (error) {
    setStatus("麦克风权限被拒绝");
  }
}

function stopRecording() {
  if (!state.recorder) return;
  if (state.recorder.state !== "inactive") {
    state.recorder.stop();
  }
  state.isRecording = false;
  elements.recordBtn.textContent = "继续倾听";
  setStatus("正在识别语音…");
}

function addUserMessage(text) {
  state.conversation.push({ role: "user", text });
  appendBubble("user", text);
  if (!state.hasGeneratedImage) {
    generateDreamImage(text);
    state.hasGeneratedImage = true;
  }
}

function addSystemMessage(text) {
  state.conversation.push({ role: "ai", text });
  appendBubble("ai", text);
  speak(text);
}

function appendBubble(role, text) {
  const bubble = document.createElement("div");
  bubble.className = `bubble ${role}`;
  bubble.textContent = text;
  elements.conversation.appendChild(bubble);
  elements.conversation.scrollTop = elements.conversation.scrollHeight;
}

function respondWithPrompt() {
  const prompt = promptLibrary[state.promptIndex % promptLibrary.length];
  state.promptIndex += 1;
  addSystemMessage(prompt);
}

function collectTranscript() {
  const fromConversation = state.conversation
    .filter((item) => item.role === "user")
    .map((item) => item.text)
    .join(" ");
  const manual = elements.manualInput.value.trim();
  return [fromConversation, manual].filter(Boolean).join(" ");
}

function stashDream() {
  const transcript = collectTranscript();
  if (!transcript) {
    addSystemMessage("还没有内容可以暂存。");
    return;
  }
  const entry = buildMemoryEntry(transcript, false);
  if (state.activeMemory && state.activeMemory.status === "pending") {
    updateMemory(state.activeMemory.id, entry);
  } else {
    state.memories.unshift(entry);
  }
  saveMemories();
  renderMemories();
  setStatus("已暂存为待完成");
}

async function finishDream() {
  const transcript = collectTranscript();
  if (!transcript) {
    addSystemMessage("还没有梦境内容可结束。");
    return;
  }
  const summary = await generateSummaryFromAPI(transcript);
  const entry = buildMemoryEntry(transcript, true, summary);

  if (state.activeMemory && state.activeMemory.status === "pending") {
    updateMemory(state.activeMemory.id, entry);
  } else if (state.activeMemory && state.activeMemory.status === "completed") {
    entry.title = `续写：${state.activeMemory.title}`;
    state.memories.unshift(entry);
  } else {
    state.memories.unshift(entry);
  }

  saveMemories();
  renderMemories();
  resetDreamSession();
  addSystemMessage("梦境已完成，并放入 Memory。");
}

function resetDreamSession() {
  state.conversation = [];
  state.promptIndex = 0;
  state.activeMemory = null;
  state.hasGeneratedImage = false;
  state.audioChunks = [];
  if (state.recorder && state.recorder.state !== "inactive") {
    state.recorder.stop();
  }
  elements.conversation.innerHTML = "";
  elements.manualInput.value = "";
  setStatus("等待开始");
  particle.particles = [];
  particle.targetPoints = [];
}

function buildMemoryEntry(transcript, completed, summaryOverride) {
  return {
    id: crypto.randomUUID(),
    title: buildTitle(transcript),
    transcript,
    summary: summaryOverride || "",
    status: completed ? "completed" : "pending",
    updatedAt: new Date().toISOString(),
  };
}

function updateMemory(id, updatedEntry) {
  state.memories = state.memories.map((item) =>
    item.id === id ? { ...updatedEntry, id } : item
  );
}

function buildTitle(transcript) {
  const seed = transcript.slice(0, 12).trim() || "未命名梦境";
  return seed.length > 10 ? `${seed.slice(0, 10)}…` : seed;
}

function generateSummary(transcript) {
  const scene = pickSeed(["微光走廊", "静谧森林", "漂浮城市", "深蓝湖面", "石阶屋顶"]);
  const emotion = pickSeed(["温柔", "迷离", "紧张", "释然", "澄澈"]);
  const character = pickSeed(["陌生人影", "旧友", "发光生物", "未来的自己", "守门人"]);
  const detail = transcript.slice(0, 60).trim();
  const template = summaryTemplates[Math.floor(Math.random() * summaryTemplates.length)];
  return template
    .replace("{scene}", scene)
    .replace("{emotion}", emotion)
    .replace("{character}", character)
    .replace("{detail}", detail ? `${detail}。` : "你在梦里走了很久。");
}

async function generateSummaryFromAPI(transcript) {
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript }),
    });
    if (!response.ok) {
      throw new Error("summary_error");
    }
    const data = await response.json();
    return data.summary || generateSummary(transcript);
  } catch (error) {
    return generateSummary(transcript);
  }
}

function pickSeed(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function buildImagePrompt(text) {
  const seed = text || "梦境";
  return `梦境插画，微光与粒子氛围，朦胧超现实，柔和蓝紫色光晕，${seed}，高对比度，暗色背景`;
}

function pickSupportedMimeType() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

async function handleRecordingStop() {
  if (!state.audioChunks.length) {
    setStatus("未捕获到语音");
    return;
  }
  const blob = new Blob(state.audioChunks, {
    type: state.recorder?.mimeType || "audio/webm",
  });
  try {
    const text = await transcribeAudio(blob);
    if (text) {
      addUserMessage(text);
      respondWithPrompt();
      setStatus("已识别并加入对话");
    } else {
      setStatus("未识别到内容");
    }
  } catch (error) {
    setStatus("语音识别失败");
    addSystemMessage("语音识别失败，可改用文字输入。");
  }
}

async function transcribeAudio(blob) {
  const formData = new FormData();
  formData.append("file", blob, "dream.webm");
  const response = await fetch("/api/stt", {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error("stt_error");
  }
  const data = await response.json();
  return data.text || "";
}

function loadMemories() {
  const stored = localStorage.getItem(memoryKey);
  state.memories = stored ? JSON.parse(stored) : [];
}

function saveMemories() {
  localStorage.setItem(memoryKey, JSON.stringify(state.memories));
}

function renderMemories() {
  elements.completedList.innerHTML = "";
  elements.pendingList.innerHTML = "";
  state.memories.forEach((entry) => {
    const card = document.createElement("div");
    card.className = "memory-card";
    const title = document.createElement("h4");
    title.textContent = entry.title;
    const content = document.createElement("p");
    content.textContent = entry.status === "completed" ? entry.summary : entry.transcript;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = new Date(entry.updatedAt).toLocaleString();
    card.appendChild(title);
    card.appendChild(content);
    card.appendChild(meta);

    const actionBtn = document.createElement("button");
    actionBtn.textContent = "继续梦境";
    actionBtn.addEventListener("click", () => {
      continueMemory(entry);
    });
    card.appendChild(actionBtn);

    if (entry.status === "completed") {
      elements.completedList.appendChild(card);
    } else {
      elements.pendingList.appendChild(card);
    }
  });
}

function continueMemory(entry) {
  state.activeMemory = entry;
  state.conversation = [];
  elements.conversation.innerHTML = "";
  const intro =
    entry.status === "completed"
      ? `继续上一个梦境：${entry.title}`
      : `继续未完成的梦境：${entry.title}`;
  addSystemMessage(intro);
  if (entry.transcript) {
    addUserMessage(entry.transcript);
  }
  setStatus("正在续写");
  switchToTab("dream");
}

function switchToTab(tab) {
  elements.tabButtons.forEach((b) => b.classList.remove("active"));
  Object.values(elements.tabs).forEach((panel) => panel.classList.remove("active"));
  const button = Array.from(elements.tabButtons).find(
    (btn) => btn.dataset.tab === tab
  );
  if (button) button.classList.add("active");
  elements.tabs[tab].classList.add("active");
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-CN";
  utterance.rate = 1;
  speechSynthesis.speak(utterance);
}

async function initAudio() {
  if (state.audio.isReady) return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const context = new (window.AudioContext || window.webkitAudioContext)();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  const source = context.createMediaStreamSource(stream);
  source.connect(analyser);
  const dataArray = new Uint8Array(analyser.fftSize);
  state.audio = {
    context,
    analyser,
    dataArray,
    source,
    stream,
    isReady: true,
  };
}

function initWaveform() {
  const canvas = elements.waveCanvas;
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.offsetWidth * 2;
  canvas.height = canvas.offsetHeight * 2;
  ctx.scale(2, 2);
}

function drawWaveform(time) {
  const canvas = elements.waveCanvas;
  const ctx = canvas.getContext("2d");
  const width = canvas.offsetWidth;
  const height = canvas.offsetHeight;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(142, 180, 255, 0.9)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();

  let data = [];
  if (state.audio.isReady) {
    state.audio.analyser.getByteTimeDomainData(state.audio.dataArray);
    data = Array.from(state.audio.dataArray).map((v) => v / 128 - 1);
  } else {
    for (let i = 0; i < 256; i += 1) {
      data.push(Math.sin(time / 500 + i / 8) * 0.3);
    }
  }

  data.forEach((value, index) => {
    const x = (index / data.length) * width;
    const y = height / 2 + value * height * 0.35;
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.stroke();
}

function initParticles() {
  particle.ctx.fillStyle = "rgba(0, 0, 0, 1)";
  particle.ctx.fillRect(0, 0, particle.width, particle.height);
  createDreamSource();
}

function createDreamSource() {
  const offscreen = document.createElement("canvas");
  offscreen.width = particle.width;
  offscreen.height = particle.height;
  const ctx = offscreen.getContext("2d");
  ctx.clearRect(0, 0, offscreen.width, offscreen.height);

  const gradient = ctx.createRadialGradient(
    offscreen.width / 2,
    offscreen.height / 2,
    40,
    offscreen.width / 2,
    offscreen.height / 2,
    offscreen.width / 2
  );
  gradient.addColorStop(0, "rgba(126, 220, 255, 0.95)");
  gradient.addColorStop(0.5, "rgba(92, 160, 255, 0.5)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(
    offscreen.width / 2,
    offscreen.height / 2,
    offscreen.width / 3.2,
    offscreen.height / 3.8,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  particle.sourceImage = offscreen;
}

function createDreamSourceFromImage(image) {
  const offscreen = document.createElement("canvas");
  offscreen.width = particle.width;
  offscreen.height = particle.height;
  const ctx = offscreen.getContext("2d");
  ctx.clearRect(0, 0, offscreen.width, offscreen.height);
  const scale = Math.max(
    offscreen.width / image.width,
    offscreen.height / image.height
  );
  const width = image.width * scale;
  const height = image.height * scale;
  const x = (offscreen.width - width) / 2;
  const y = (offscreen.height - height) / 2;
  ctx.drawImage(image, x, y, width, height);
  particle.sourceImage = offscreen;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function buildParticlesFromSource() {
  const ctx = particle.sourceImage.getContext("2d");
  const imageData = ctx.getImageData(0, 0, particle.width, particle.height);
  particle.targetPoints = [];
  for (let y = 0; y < particle.height; y += 6) {
    for (let x = 0; x < particle.width; x += 6) {
      const idx = (y * particle.width + x) * 4;
      const alpha = imageData.data[idx + 3];
      if (alpha > 60) {
        particle.targetPoints.push({ x, y });
      }
    }
  }

  particle.particles = particle.targetPoints.map((point) => ({
    x: particle.width / 2 + Math.random() * 40 - 20,
    y: particle.height / 2 + Math.random() * 40 - 20,
    tx: point.x,
    ty: point.y,
    vx: 0,
    vy: 0,
    size: 1 + Math.random() * 1.4,
  }));
}

async function generateDreamImage(text) {
  try {
    const response = await fetch("/api/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: buildImagePrompt(text) }),
    });
    if (!response.ok) {
      throw new Error("image_error");
    }
    const data = await response.json();
    if (data?.image) {
      const image = await loadImage(data.image);
      createDreamSourceFromImage(image);
      buildParticlesFromSource();
      return;
    }
    throw new Error("image_empty");
  } catch (error) {
    createDreamSource();
    buildParticlesFromSource();
  }
}

function drawParticles() {
  const ctx = particle.ctx;
  ctx.clearRect(0, 0, particle.width, particle.height);
  ctx.fillStyle = "rgba(6, 8, 20, 0.45)";
  ctx.fillRect(0, 0, particle.width, particle.height);
  ctx.fillStyle = "rgba(160, 200, 255, 0.85)";

  particle.jitter += 0.006;
  particle.particles.forEach((p) => {
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    p.vx += dx * 0.01;
    p.vy += dy * 0.01;
    p.vx *= 0.88;
    p.vy *= 0.88;
    p.x += p.vx + Math.sin(particle.jitter + p.tx * 0.01) * 0.2;
    p.y += p.vy + Math.cos(particle.jitter + p.ty * 0.01) * 0.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  });
}

function animate(time = 0) {
  drawWaveform(time);
  if (particle.particles.length) {
    drawParticles();
  }
  requestAnimationFrame(animate);
}

window.addEventListener("load", init);
