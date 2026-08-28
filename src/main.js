import "./styles.css";
// volleyball3d main.js —— UI 接線+比分/計量 HUD+播報(字幕+mp3 人聲)
// 玩法:發球=按住蓄力放開;接球=綠圈亮起按「接」;殺球=指針進綠區按「殺」,A/D 選落點。
import { VolleyballGame, DIFFICULTY_PRESETS } from "./game.js";
import { AudioManager } from "./audio.js";
import { loadSettings, saveSettings } from "./storage.js";
import { speakLine, setVoiceEnabled } from "./voice.js";
import { crowdCheer } from "./idle-life.js";   // 🙌 得分那一刻:畫面與聲音同一刻

const $ = (id) => document.getElementById(id);
const ui = {
  canvas: $("gameCanvas"),
  scoreSheet: $("scoreSheet"),
  powerPanel: $("powerPanel"), powerFill: $("powerFill"), powerLabel: $("powerLabel"),
  statusMessage: $("statusMessage"), commentaryBar: $("commentaryBar"), strikeFlash: $("strikeFlash"),
  touchRoll: $("touchRoll"), touchLeft: $("touchLeft"), touchRight: $("touchRight"),
  menuButton: $("menuButton"), audioButton: $("audioButton"), cameraButton: $("cameraButton"),
  matchOverlay: $("matchOverlay"), overlayTitle: $("overlayTitle"), overlayText: $("overlayText"),
  overlayMenuButton: $("overlayMenuButton"), overlayReplayButton: $("overlayReplayButton"),
  homeScreen: $("homeScreen"),
  framesSelect: $("framesSelect"), difficultySelect: $("difficultySelect"), audioSelect: $("audioSelect"),
  startMatchButton: $("startMatchButton"),
};

const settings = loadSettings();
let selectedDifficulty = DIFFICULTY_PRESETS[settings.difficulty] ? settings.difficulty : "easy";
let selectedScore = [7, 15, 25].includes(settings.frames) ? settings.frames : 15;
let audioEnabled = settings.audioEnabled !== false;

const audio = new AudioManager();
audio.setEnabled(audioEnabled);
setVoiceEnabled(audioEnabled);

const game = new VolleyballGame({ canvas: ui.canvas });
/* 🙌 得分歡呼:把 audio.crowdCheer **包一層**,讓每一次喝采聲都同步叫觀眾舉手。
   ★ 為什麼不逐處補一行:上一輪就是那樣做的,而帶運算式的呼叫點
   (`event.small ? 1 : 0.6`)配不到樣式被靜靜跳過 ⇒ 本站曾經
   「終場號角會歡呼、進球當下不會」。包一層之後結構上不可能再漏。
   既有的逐處 trigger 留著無妨:trigger 取 max 不相加。 */
const _crowdCheerSfx = audio.crowdCheer.bind(audio);
audio.crowdCheer = (strength = 1) => { crowdCheer(game).trigger(strength); return _crowdCheerSfx(strength); };
window.__volleyball3d = game; // dev hook

function pushCommentary(sub, tone = "info", say = "") {
  const bar = ui.commentaryBar;
  if (!bar || !sub) return;
  bar.hidden = false;
  bar.dataset.tone = tone;
  bar.textContent = sub;
  bar.style.animation = "none";
  void bar.offsetWidth;
  bar.style.animation = "";
  if (say) speakLine(say);
}
function flash(text, ms = 1200) {
  ui.strikeFlash.hidden = false;
  ui.strikeFlash.textContent = text;
  ui.strikeFlash.style.animation = "none";
  void ui.strikeFlash.offsetWidth;
  ui.strikeFlash.style.animation = "";
  setTimeout(() => { ui.strikeFlash.hidden = true; }, ms);
}

game.onEvent = (event) => {
  switch (event.type) {
    case "match-start":
      audio.whistle();
      audio.startCrowd();
      pushCommentary("陽光、沙灘、2v2——AI 幫你就位舉球,你只管接與殺!", "info", "歡迎來到沙灘排球場,比賽開始!");
      break;
    case "serve":
      audio.kick(0.5 + event.power * 0.4);
      if (event.power > 0.75) pushCommentary("強力發球!", "hot", "漂亮的發球!");
      break;
    case "ai-serve":
      audio.kick(0.55);
      pushCommentary("對方發球——看綠圈!", "cool", "");
      break;
    case "dig":
      audio.bounce();
      flash(event.quality > 0.85 ? "完美接球!" : "接起!", 700);
      pushCommentary(event.quality > 0.85 ? "完美的一墊!" : "接起來了!", "hot", "接得好,穩穩墊起!");
      break;
    case "recv-early":
      pushCommentary("太早了……等綠圈亮起(球快落地)再按!", "cool", "看準綠圈亮起再按,加油!");
      break;
    case "set-up":
      audio.uiTap();
      pushCommentary("隊友舉球!指針進綠區按「殺」,A/D 選落點!", "hot", "舉球到位,準備扣殺!");
      break;
    case "spike":
      audio.kick(0.9);
      if (event.quality > 0.8) flash("重扣!💥", 900);
      break;
    case "ai-spike":
      pushCommentary("對方殺過來——AI 幫你就位,看綠圈按「接」!", "cool", "");
      break;
    case "point": {
      const win = event.winner === "home";
      audio.crowdCheer(win ? 0.9 : 0.4);
      if (win) audio.cheer(); else audio.buzz();
      flash(win ? "得分!🏐" : "失分…", 1000);
      pushCommentary(`${event.note}(${event.score.home}:${event.score.away})`, win ? "hot" : "cool",
        win ? (event.note.includes("失誤") ? "對方失誤,這一分是我們的!" : "好一記重扣,得分!") : "被對方拿下,穩住節奏!");
      if (event.matchPoint) setTimeout(() => speakLine("賽末點,全力以赴!"), 1500);
      break;
    }
    case "status":
      pushCommentary(event.text, "info", "");
      break;
    case "match-end":
      try { if (!['localhost','127.0.0.1'].includes(location.hostname)) {   // -done:玩完一局(t=本局秒數,/stats 使用次數與平均停留吃這個)
        var __dt = Math.round((Date.now() - (window.__matchT0 || Date.now())) / 1000);
        navigator.sendBeacon?.('https://hfpc-play-stats.summer09201017.workers.dev/api/ping?g=volleyball3d-done&t=' + __dt);
      } } catch (_) {}
      audio.horn(); audio.cheer(); audio.crowdCheer(1); crowdCheer(game).trigger(1);
      setTimeout(() => audio.stopCrowd(), 3200);
      ui.matchOverlay.classList.add("visible");
      ui.overlayTitle.textContent = event.title;
      ui.overlayText.textContent = event.text;
      speakLine("比賽結束,精彩的表現!");
      break;
    default:
      break;
  }
};

// HUD
game.onHud = (s) => {
  ui.statusMessage.textContent = s.message;
  if (s.phase === "serve" && s.serving === "home") {
    ui.powerPanel.hidden = false;
    ui.powerLabel.textContent = "發球力道";
    ui.powerFill.style.transform = `scaleX(${s.power})`;
    ui.powerFill.classList.toggle("full", s.power >= 0.97);
  } else if (s.step === "spike") {
    ui.powerPanel.hidden = false;
    ui.powerLabel.textContent = `殺球:${["瞄左", "瞄中", "瞄右"][s.spikeZone]}`;
    ui.powerFill.style.transform = `scaleX(${s.spikeMeter})`;
    const inWin = s.spikeMeter >= s.windowStart && s.spikeMeter <= s.windowEnd;
    ui.powerFill.classList.toggle("full", inWin);
  } else {
    ui.powerPanel.hidden = true;
  }
  // 主鈕文案
  if (ui.touchRoll) {
    if (s.phase === "serve" && s.serving === "home") {
      ui.touchRoll.hidden = false; ui.touchRoll.disabled = false;
      ui.touchRoll.textContent = "🏐 按住蓄力發球(空白鍵)";
    } else if (s.step === "receive") {
      ui.touchRoll.hidden = false; ui.touchRoll.disabled = false;
      ui.touchRoll.textContent = s.recvHot ? "✅ 接!(空白鍵)" : "⏳ 等綠圈…(空白鍵)";
    } else if (s.step === "spike") {
      ui.touchRoll.hidden = false; ui.touchRoll.disabled = false;
      ui.touchRoll.textContent = "💥 殺!(空白鍵)";
    } else {
      ui.touchRoll.hidden = true;
    }
  }
  const spiking = s.step === "spike" || s.step === "set";
  if (ui.touchLeft) ui.touchLeft.hidden = !spiking;
  if (ui.touchRight) ui.touchRight.hidden = !spiking;
  if (s.phase === "menu") { ui.scoreSheet.hidden = true; return; }
  ui.scoreSheet.hidden = false;
  ui.scoreSheet.innerHTML = `<table><tr><td class="pname">我方</td><td class="total">${s.score.home}</td></tr><tr><td class="pname">對方</td><td class="total">${s.score.away}</td></tr></table><div class="stones-left">先到 ${s.target} 分・${s.serving === "home" ? "我方發球" : "對方發球"}</div>`;
};

// ── 鍵盤:空白=發/接/殺;A/D 選殺球落點;V 視角 ──
window.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
  if (["Space", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (game.phase === "menu" || game.phase === "done") return;
  audio.unlock();
  if (e.code === "Space" && !e.repeat) {
    if (game.phase === "serve" && game.serving === "home") game.beginCharge();
    else if (game.step === "receive") game.pressReceive();
    else if (game.step === "spike") game.pressSpike();
  }
  if ((e.code === "KeyA" || e.code === "ArrowLeft") && !e.repeat) game.setSpikeZone(-1);
  if ((e.code === "KeyD" || e.code === "ArrowRight") && !e.repeat) game.setSpikeZone(1);
  if (e.code === "KeyV" && !e.repeat) game.cycleCamView();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") game.endCharge();
});

// 點畫面=同空白鍵(手機單指流)
ui.canvas.addEventListener("pointerdown", (e) => {
  if (game.phase === "menu" || game.phase === "done") return;
  e.preventDefault();
  audio.unlock();
  if (game.phase === "serve" && game.serving === "home") game.beginCharge();
  else if (game.step === "receive") game.pressReceive();
  else if (game.step === "spike") game.pressSpike();
});
ui.canvas.addEventListener("pointerup", () => game.endCharge());
window.addEventListener("contextmenu", (e) => { if (e.target.closest(".touch-action") || e.target.id === "gameCanvas") e.preventDefault(); });

// 觸控鈕
ui.touchRoll.addEventListener("pointerdown", (e) => {
  e.preventDefault(); audio.unlock();
  if (game.phase === "serve" && game.serving === "home") game.beginCharge();
  else if (game.step === "receive") game.pressReceive();
  else if (game.step === "spike") game.pressSpike();
});
ui.touchRoll.addEventListener("pointerup", (e) => { e.preventDefault(); game.endCharge(); });
ui.touchLeft.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.setSpikeZone(-1); });
ui.touchRight.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.setSpikeZone(1); });

// HUD 鈕
ui.cameraButton.addEventListener("click", () => { audio.uiTap(); game.cycleCamView(); });
ui.menuButton.addEventListener("click", () => {
  audio.uiTap();
  audio.stopCrowd();
  game.phase = "menu";
  ui.homeScreen.classList.add("visible");
  ui.matchOverlay.classList.remove("visible");
  ui.scoreSheet.hidden = true;
  ui.powerPanel.hidden = true;
});
const setAudio = (on) => {
  audioEnabled = on;
  audio.setEnabled(on);
  setVoiceEnabled(on);
  ui.audioButton.textContent = on ? "音效開啟" : "音效靜音";
  persist();
};
ui.audioButton.addEventListener("click", () => setAudio(!audioEnabled));
ui.audioSelect.addEventListener("change", (e) => setAudio(e.target.value === "on"));

function persist() {
  saveSettings({ modeId: "solo", difficulty: selectedDifficulty, frames: selectedScore, audioEnabled });
}
function syncMenu() {
  ui.difficultySelect.value = selectedDifficulty;
  ui.framesSelect.value = String(selectedScore);
  ui.audioSelect.value = audioEnabled ? "on" : "off";
}
ui.difficultySelect.addEventListener("change", (e) => { selectedDifficulty = e.target.value; persist(); });
ui.framesSelect.addEventListener("change", (e) => { selectedScore = Number(e.target.value); persist(); });

ui.startMatchButton.addEventListener("click", () => {
  window.__matchT0 = Date.now();   // -done beacon 用:本局開始時間
  audio.unlock(); audio.uiTap();
  persist();
  game.applyPresentation({ difficulty: selectedDifficulty, frames: selectedScore });
  ui.homeScreen.classList.remove("visible");
  ui.matchOverlay.classList.remove("visible");
  game.startMatch();
});
ui.overlayReplayButton.addEventListener("click", () => {
  audio.uiTap();
  ui.matchOverlay.classList.remove("visible");
  game.startMatch();
});
ui.overlayMenuButton.addEventListener("click", () => {
  audio.uiTap();
  ui.matchOverlay.classList.remove("visible");
  game.phase = "menu";
  ui.homeScreen.classList.add("visible");
  ui.scoreSheet.hidden = true;
});

const doResize = () => game.resize();
window.addEventListener("resize", doResize);
syncMenu();
doResize();
game.startLoop();


// ── 真實停留 -dwell(07-25 廣佈:開頁到離開單發回報,手機安全;/stats 真實平均+最近一次)──
(function () {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) return;
  var _dwT0 = Date.now(), _dwSent = false;
  function _dwLeave() {
    if (_dwSent) return; _dwSent = true;
    var s = Math.round((Date.now() - _dwT0) / 1000);
    if (s >= 3 && s <= 1800 && navigator.sendBeacon)
      navigator.sendBeacon("https://hfpc-play-stats.summer09201017.workers.dev/api/ping?g=volleyball3d-dwell&t=" + s);
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") _dwLeave(); });
  window.addEventListener("pagehide", _dwLeave);
})();
