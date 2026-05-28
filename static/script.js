const form = document.querySelector("#size-form");
const widthInput = document.querySelector("#width-input");
const heightInput = document.querySelector("#height-input");
const canvas = document.querySelector("#grid-canvas");
const ctx = canvas.getContext("2d");
const currentStateText = document.querySelector("#current-state");
const lastActionText = document.querySelector("#last-action");
const episodeIdText = document.querySelector("#episode-id");
const stepIdText = document.querySelector("#step-id");
const transitionCountText = document.querySelector("#transition-count");
const frameCountText = document.querySelector("#frame-count");
const recordingStatusText = document.querySelector("#recording-status");
const randomStatusText = document.querySelector("#random-status");
const recentTransitionsList = document.querySelector("#recent-transitions");
const startRecordingButton = document.querySelector("#start-recording");
const stopRecordingButton = document.querySelector("#stop-recording");
const resetEpisodeButton = document.querySelector("#reset-episode");
const downloadDatasetButton = document.querySelector("#download-dataset");
const clearDatasetButton = document.querySelector("#clear-dataset");
const randomEpisodesInput = document.querySelector("#random-episodes");
const randomStepsInput = document.querySelector("#random-steps");
const randomStartInput = document.querySelector("#random-start");
const startRandomButton = document.querySelector("#start-random");
const stopRandomButton = document.querySelector("#stop-random");
const collectBoundaryButton = document.querySelector("#collect-boundary");

const ACTIONS = ["up", "down", "left", "right"];
const IMAGE_SIZE = 128;
const STEP_PAD = 4;
const actionByKey = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};
const deltaByAction = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const env = {
  width: 8,
  height: 8,
  agentX: 4,
  agentY: 4,
  obstacles: [],
};

const recorder = {
  isRecording: false,
  isRandomRunning: false,
  isBusy: false,
  episodeId: 0,
  step: 0,
  currentFramePath: null,
  transitions: [],
  frames: new Map(),
  lastAction: "none",
};

const view = {
  imageSize: IMAGE_SIZE,
  backgroundColor: "#f8fafc",
  gridLineColor: "#cbd5e1",
  agentColor: "#ef4444",
  obstacleColor: "#475569",
};

function clampInteger(value, min, max) {
  const parsed = Number.parseInt(value, 10);

  if (Number.isNaN(parsed)) {
    return min;
  }

  return Math.min(Math.max(parsed, min), max);
}

function padNumber(value, width = 3) {
  return String(value).padStart(width, "0");
}

function framePath(episodeId, stepId) {
  return `frames/ep${padNumber(episodeId)}_step${padNumber(stepId, STEP_PAD)}.png`;
}

function initGridWorld() {
  canvas.width = view.imageSize;
  canvas.height = view.imageSize;
  canvas.style.width = `${view.imageSize * 3}px`;
  canvas.style.height = `${view.imageSize * 3}px`;
  setAgentPosition(Math.floor(env.width / 2), Math.floor(env.height / 2));
  renderGrid();
}

function getCurrentState() {
  return [env.agentX, env.agentY];
}

function setAgentPosition(x, y) {
  env.agentX = Math.min(Math.max(x, 0), env.width - 1);
  env.agentY = Math.min(Math.max(y, 0), env.height - 1);
}

function setRandomAgentPosition() {
  setAgentPosition(
    Math.floor(Math.random() * env.width),
    Math.floor(Math.random() * env.height),
  );
}

function isObstacle(x, y) {
  return env.obstacles.some((obstacle) => obstacle.x === x && obstacle.y === y);
}

function renderGrid() {
  const cellWidth = view.imageSize / env.width;
  const cellHeight = view.imageSize / env.height;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = view.backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < env.height; y += 1) {
    for (let x = 0; x < env.width; x += 1) {
      if (isObstacle(x, y)) {
        ctx.fillStyle = view.obstacleColor;
        ctx.fillRect(x * cellWidth, y * cellHeight, cellWidth, cellHeight);
      }
    }
  }

  ctx.fillStyle = view.agentColor;
  ctx.fillRect(env.agentX * cellWidth, env.agentY * cellHeight, cellWidth, cellHeight);

  ctx.strokeStyle = view.gridLineColor;
  ctx.lineWidth = 1;
  for (let x = 0; x <= env.width; x += 1) {
    const lineX = Math.round(x * cellWidth) + 0.5;
    ctx.beginPath();
    ctx.moveTo(lineX, 0);
    ctx.lineTo(lineX, view.imageSize);
    ctx.stroke();
  }
  for (let y = 0; y <= env.height; y += 1) {
    const lineY = Math.round(y * cellHeight) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, lineY);
    ctx.lineTo(view.imageSize, lineY);
    ctx.stroke();
  }

  updateStatus();
}

function isBoundaryHit(state, action) {
  const [x, y] = state;
  const [dx, dy] = deltaByAction[action];
  const nextX = x + dx;
  const nextY = y + dy;

  return nextX < 0 || nextX >= env.width || nextY < 0 || nextY >= env.height;
}

function step(action) {
  const state = getCurrentState();
  const [dx, dy] = deltaByAction[action];
  const nextX = state[0] + dx;
  const nextY = state[1] + dy;
  const hitBoundary = isBoundaryHit(state, action);
  const hitObstacle = !hitBoundary && isObstacle(nextX, nextY);

  if (!hitBoundary && !hitObstacle) {
    setAgentPosition(nextX, nextY);
  }

  renderGrid();

  return {
    stateNext: getCurrentState(),
    hitBoundary,
    hitObstacle,
  };
}

function canvasToPngBlob() {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

async function saveCurrentFrame(stepId = recorder.step) {
  const path = framePath(recorder.episodeId, stepId);

  if (!recorder.frames.has(path)) {
    recorder.frames.set(path, await canvasToPngBlob());
  }

  recorder.currentFramePath = path;
  updateStatus();
  return path;
}

async function ensureInitialFrameForEpisode() {
  if (recorder.currentFramePath) {
    return recorder.currentFramePath;
  }

  return saveCurrentFrame(0);
}

async function recordTransition(action) {
  if (!recorder.isRecording) {
    step(action);
    recorder.lastAction = action;
    updateStatus();
    return;
  }

  const transitionStep = recorder.step;
  const obsTPath = await ensureInitialFrameForEpisode();
  const stateT = getCurrentState();

  // 记录顺序必须保持：frame_t/state_t -> action_t -> step -> frame_t+1/state_next。
  // 这样 metadata 中的 obs_t_path/action/obs_next_path 才不会错位。
  const result = step(action);
  const obsNextPath = await saveCurrentFrame(transitionStep + 1);
  const stateNext = result.stateNext;

  recorder.transitions.push({
    episode_id: recorder.episodeId,
    step: transitionStep,
    obs_t_path: obsTPath,
    action,
    obs_next_path: obsNextPath,
    state_t: stateT,
    state_next: stateNext,
    hit_boundary: result.hitBoundary,
  });

  recorder.step = transitionStep + 1;
  recorder.currentFramePath = obsNextPath;
  recorder.lastAction = action;
  updateStatus();
}

async function resetEpisode({
  randomStart = false,
  incrementEpisode = true,
  saveInitialFrame = true,
} = {}) {
  if (incrementEpisode) {
    recorder.episodeId += 1;
  }

  recorder.step = 0;
  recorder.currentFramePath = null;
  recorder.lastAction = "none";

  if (randomStart) {
    setRandomAgentPosition();
  } else {
    setAgentPosition(Math.floor(env.width / 2), Math.floor(env.height / 2));
  }

  renderGrid();

  if (recorder.isRecording && saveInitialFrame) {
    await ensureInitialFrameForEpisode();
  }

  canvas.focus();
  updateStatus();
}

async function startRecording() {
  recorder.isRecording = true;
  await ensureInitialFrameForEpisode();
  canvas.focus();
  updateStatus();
}

function stopRecording() {
  recorder.isRecording = false;
  updateStatus();
}

function clearDataset() {
  recorder.isRecording = false;
  recorder.transitions = [];
  recorder.frames.clear();
  recorder.episodeId = 0;
  recorder.step = 0;
  recorder.currentFramePath = null;
  recorder.lastAction = "none";
  renderGrid();
  canvas.focus();
}

function buildDatasetMetadata() {
  return {
    metadata: {
      task: "grid_world_visual_world_model",
      description: "Visual transition dataset for learning obs_t + action_t -> obs_next.",
      grid_size: [env.width, env.height],
      image_size: [view.imageSize, view.imageSize],
      actions: ACTIONS,
      record_type: "visual_transition",
      state_format: "[x, y]",
      observation_format: "png",
      frame_dir: "frames",
      note: "Hard-coded environment dynamics are used only for data generation.",
      has_obstacles: env.obstacles.length > 0,
    },
    transitions: recorder.transitions,
  };
}

function updateStatus() {
  currentStateText.textContent = JSON.stringify(getCurrentState());
  lastActionText.textContent = recorder.lastAction;
  episodeIdText.textContent = String(recorder.episodeId);
  stepIdText.textContent = String(recorder.step);
  transitionCountText.textContent = String(recorder.transitions.length);
  frameCountText.textContent = String(recorder.frames.size);
  recordingStatusText.textContent = recorder.isRecording ? "on" : "off";
  randomStatusText.textContent = recorder.isRandomRunning ? "on" : "off";

  startRecordingButton.disabled = recorder.isRecording;
  stopRecordingButton.disabled = !recorder.isRecording;
  startRandomButton.disabled = recorder.isRandomRunning;
  stopRandomButton.disabled = !recorder.isRandomRunning;

  recentTransitionsList.innerHTML = "";
  recorder.transitions.slice(-5).forEach((transition) => {
    const item = document.createElement("li");
    item.textContent = `ep=${transition.episode_id}, step=${transition.step}, ${transition.obs_t_path} + ${transition.action} -> ${transition.obs_next_path}, boundary=${transition.hit_boundary}`;
    recentTransitionsList.appendChild(item);
  });
}

async function handleAction(action) {
  if (recorder.isBusy) {
    return;
  }

  recorder.isBusy = true;
  await recordTransition(action);
  recorder.isBusy = false;
}

function resetWorld(width, height) {
  stopRandomPolicyRecording();
  recorder.isRecording = false;
  env.width = width;
  env.height = height;
  widthInput.value = width;
  heightInput.value = height;
  clearDataset();
}

async function startRandomPolicyRecording() {
  stopRecording();
  recorder.isRandomRunning = true;
  recorder.isRecording = true;

  const episodes = clampInteger(randomEpisodesInput.value, 1, 1000);
  const stepsPerEpisode = clampInteger(randomStepsInput.value, 1, 1000);
  const useRandomStart = randomStartInput.checked;

  for (let episode = 0; episode < episodes && recorder.isRandomRunning; episode += 1) {
    await resetEpisode({
      randomStart: useRandomStart,
      incrementEpisode: recorder.transitions.length > 0 || recorder.frames.size > 0,
    });

    for (let stepId = 0; stepId < stepsPerEpisode && recorder.isRandomRunning; stepId += 1) {
      const action = ACTIONS[Math.floor(Math.random() * ACTIONS.length)];
      await recordTransition(action);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  recorder.isRandomRunning = false;
  recorder.isRecording = false;
  updateStatus();
}

function stopRandomPolicyRecording() {
  recorder.isRandomRunning = false;
  updateStatus();
}

async function collectBoundaryData() {
  const wasRecording = recorder.isRecording;
  recorder.isRecording = true;

  const boundaryCases = [
    { x: 0, y: () => Math.floor(Math.random() * env.height), action: "left" },
    { x: env.width - 1, y: () => Math.floor(Math.random() * env.height), action: "right" },
    { x: () => Math.floor(Math.random() * env.width), y: 0, action: "up" },
    { x: () => Math.floor(Math.random() * env.width), y: env.height - 1, action: "down" },
  ];

  for (const boundaryCase of boundaryCases) {
    await resetEpisode({
      randomStart: false,
      incrementEpisode: recorder.frames.size > 0,
      saveInitialFrame: false,
    });
    setAgentPosition(
      typeof boundaryCase.x === "function" ? boundaryCase.x() : boundaryCase.x,
      typeof boundaryCase.y === "function" ? boundaryCase.y() : boundaryCase.y,
    );
    recorder.currentFramePath = null;
    renderGrid();
    await ensureInitialFrameForEpisode();
    await recordTransition(boundaryCase.action);
  }

  recorder.isRecording = wasRecording;
  updateStatus();
}

function makeCrc32Table() {
  const table = [];

  for (let i = 0; i < 256; i += 1) {
    let crc = i;

    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }

    table.push(crc >>> 0);
  }

  return table;
}

const crc32Table = makeCrc32Table();

function crc32(bytes) {
  let crc = 0xffffffff;

  for (const byte of bytes) {
    crc = crc32Table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(bytes, value) {
  bytes.push(value & 0xff, (value >>> 8) & 0xff);
}

function writeUint32(bytes, value) {
  bytes.push(
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  );
}

async function createZipBlob(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const centralDirectory = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const contentBytes = new Uint8Array(await file.blob.arrayBuffer());
    const checksum = crc32(contentBytes);
    const localHeader = [];

    writeUint32(localHeader, 0x04034b50);
    writeUint16(localHeader, 20);
    writeUint16(localHeader, 0);
    writeUint16(localHeader, 0);
    writeUint16(localHeader, 0);
    writeUint16(localHeader, 0);
    writeUint32(localHeader, checksum);
    writeUint32(localHeader, contentBytes.length);
    writeUint32(localHeader, contentBytes.length);
    writeUint16(localHeader, nameBytes.length);
    writeUint16(localHeader, 0);

    chunks.push(new Uint8Array(localHeader), nameBytes, contentBytes);

    const centralHeader = [];
    writeUint32(centralHeader, 0x02014b50);
    writeUint16(centralHeader, 20);
    writeUint16(centralHeader, 20);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint32(centralHeader, checksum);
    writeUint32(centralHeader, contentBytes.length);
    writeUint32(centralHeader, contentBytes.length);
    writeUint16(centralHeader, nameBytes.length);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint16(centralHeader, 0);
    writeUint32(centralHeader, 0);
    writeUint32(centralHeader, offset);

    centralDirectory.push(new Uint8Array(centralHeader), nameBytes);
    offset += localHeader.length + nameBytes.length + contentBytes.length;
  }

  const centralDirectorySize = centralDirectory.reduce((total, chunk) => total + chunk.length, 0);
  const centralDirectoryOffset = offset;
  const endRecord = [];

  writeUint32(endRecord, 0x06054b50);
  writeUint16(endRecord, 0);
  writeUint16(endRecord, 0);
  writeUint16(endRecord, files.length);
  writeUint16(endRecord, files.length);
  writeUint32(endRecord, centralDirectorySize);
  writeUint32(endRecord, centralDirectoryOffset);
  writeUint16(endRecord, 0);

  return new Blob([...chunks, ...centralDirectory, new Uint8Array(endRecord)], {
    type: "application/zip",
  });
}

async function downloadDatasetZip() {
  const metadataBlob = new Blob([JSON.stringify(buildDatasetMetadata(), null, 2)], {
    type: "application/json",
  });
  const files = [{ path: "dataset/metadata.json", blob: metadataBlob }];

  for (const [path, blob] of recorder.frames.entries()) {
    files.push({ path: `dataset/${path}`, blob });
  }

  const zipBlob = await createZipBlob(files);
  const url = URL.createObjectURL(zipBlob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = "grid-world-visual-dataset.zip";
  anchor.click();
  URL.revokeObjectURL(url);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  resetWorld(clampInteger(widthInput.value, 1, 30), clampInteger(heightInput.value, 1, 30));
});

startRecordingButton.addEventListener("click", () => {
  startRecording();
});
stopRecordingButton.addEventListener("click", stopRecording);
resetEpisodeButton.addEventListener("click", () => {
  resetEpisode();
});
downloadDatasetButton.addEventListener("click", () => {
  downloadDatasetZip();
});
clearDatasetButton.addEventListener("click", clearDataset);
startRandomButton.addEventListener("click", () => {
  startRandomPolicyRecording();
});
stopRandomButton.addEventListener("click", stopRandomPolicyRecording);
collectBoundaryButton.addEventListener("click", () => {
  collectBoundaryData();
});

window.addEventListener("keydown", (event) => {
  const action = actionByKey[event.key];

  if (!action) {
    return;
  }

  event.preventDefault();
  handleAction(action);
});

initGridWorld();
canvas.focus();
