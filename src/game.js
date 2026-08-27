// 3D 沙灘排球(volleyball3d)——奧運佇列(07-15 使用者拍板:AI 重介入)
// 玩家只管三個時機:①發球=蓄力放開 ②接球=AI 自動把你移到落點,你按「接」抓時機
// ③殺球=綠區時機+A/D 選左/中/右落點;舉球=隊友自動。對方 AI 接舉殺一條龍。
// 照 3d-game-kit:判定=畫面(球真實拋物線)、量值可調(7/15/25 分)、V 五檔視角、字幕+人聲、溫柔規則。
import * as THREE from "three";
import { animateIdleHead, animateCrowdCheer, EAR_SAFE_PHI, crowdCheer } from "./idle-life.js";

export const DIFFICULTY_LABELS = { kids: "幼兒", child: "兒童", easy: "入門", normal: "標準", hard: "職業" };
// recvWin=接球時機窗(秒)、spikeWin=殺球綠區寬、aiErr=對方失誤率、aiDig=對方救球率、aiSpike=對方殺球威力
export const DIFFICULTY_PRESETS = {
  kids:   { recvWin: 0.55, spikeWin: 0.3,  aiErr: 0.4,  aiDig: 0.25, aiSpike: 0.5 },
  child:  { recvWin: 0.45, spikeWin: 0.24, aiErr: 0.3,  aiDig: 0.4,  aiSpike: 0.65 },
  easy:   { recvWin: 0.36, spikeWin: 0.19, aiErr: 0.22, aiDig: 0.52, aiSpike: 0.8 },
  normal: { recvWin: 0.28, spikeWin: 0.14, aiErr: 0.15, aiDig: 0.66, aiSpike: 0.92 },
  hard:   { recvWin: 0.2,  spikeWin: 0.1,  aiErr: 0.08, aiDig: 0.78, aiSpike: 1.05 },
};
export const GAME_MODES = { solo: { id: "solo", label: "沙灘 2v2" } };

const COURT_HALF_L = 8;   // 每邊深(z)
const COURT_HALF_W = 4;   // 半寬(x)
const NET_H = 2.24;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);

// 拋物線速度:from→to 花 dur 秒(重力 g)
function launch(from, to, dur, g = -9.8) {
  return new THREE.Vector3(
    (to.x - from.x) / dur,
    (to.y - from.y) / dur - 0.5 * g * dur,
    (to.z - from.z) / dur,
  );
}

export class VolleyballGame {
  constructor({ canvas }) {
    this.canvas = canvas;
    this.onEvent = null;
    this.onHud = null;
    this.modeId = "solo";
    this.difficulty = "easy";
    this.targetScore = 15;
    this.phase = "menu"; // menu | serve | rally | point | done
    this.step = "";      // rally 子狀態:toThem | themPlay | toUs | receive | set | spike
    this.message = "";
    this.camView = 0;
    this.cameraShake = 0;
    try {
      const saved = Number(localStorage.getItem("volleyball3d-camview"));
      if ([0, 1, 2, 3, 4].includes(saved)) this.camView = saved;
    } catch { /* ignore */ }
    // ★選單期 render 就在跑:全部狀態先給數字初值(NaN 鏡頭中毒鐵則,07-15)
    this.score = { home: 0, away: 0 };
    this.serving = "home";
    this.power = 0;
    this.charging = false;
    this.recvT = 0;
    this.spikeMeter = 0;
    this._spikeDir = 1;
    this.spikeZone = 1; // 0 左 1 中 2 右
    this.ball = { pos: new THREE.Vector3(0, 1.2, 5.5), vel: new THREE.Vector3(), live: false };
    this._setupScene();
    this._buildCourt();
    this._buildPlayers();
    this._hudTimer = 0;
  }

  get preset() { return DIFFICULTY_PRESETS[this.difficulty]; }
  emit(type, payload = {}) { if (this.onEvent) this.onEvent({ type, ...payload }); }

  _setupScene() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fd4ef); // 海邊晴空
    this.scene.fog = new THREE.Fog(0x9fd4ef, 55, 160);
    this.camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 300);
    this._camPos = new THREE.Vector3(0, 5.6, 14.5);
    this._camLook = new THREE.Vector3(0, 1.4, -2);
    this.scene.add(new THREE.AmbientLight(0xfff4e0, 1.35));
    const sun = new THREE.DirectionalLight(0xffffff, 1.7);
    sun.position.set(-18, 30, 14);
    this.scene.add(sun);
  }

  _buildCourt() {
    const g = new THREE.Group();
    // 沙灘
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(60, 70), new THREE.MeshStandardMaterial({ color: 0xe8d29a, roughness: 0.95 }));
    sand.rotation.x = -Math.PI / 2;
    g.add(sand);
    // 場界線
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const [w, h, x, z] of [
      [COURT_HALF_W * 2 + 0.1, 0.09, 0, COURT_HALF_L], [COURT_HALF_W * 2 + 0.1, 0.09, 0, -COURT_HALF_L],
    ]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.01, z);
      g.add(line);
    }
    for (const x of [-COURT_HALF_W, COURT_HALF_W]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.09, COURT_HALF_L * 2), lineMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.01, 0);
      g.add(line);
    }
    // 網
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_HALF_W * 2 + 1.2, 1.0),
      new THREE.MeshStandardMaterial({ color: 0x222831, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    );
    net.position.set(0, NET_H - 0.5, 0);
    g.add(net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(COURT_HALF_W * 2 + 1.2, 0.07, 0.04), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    tape.position.set(0, NET_H, 0);
    g.add(tape);
    for (const x of [-(COURT_HALF_W + 0.7), COURT_HALF_W + 0.7]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, NET_H + 0.2, 8), new THREE.MeshStandardMaterial({ color: 0x555b66 }));
      pole.position.set(x, (NET_H + 0.2) / 2, 0);
      g.add(pole);
    }
    // 海+遮陽傘
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(120, 40), new THREE.MeshStandardMaterial({ color: 0x2a7fb8, roughness: 0.3, metalness: 0.2 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -0.05, -50);
    g.add(sea);
    for (const [x, z, c] of [[-11, -4, 0xe86a5a], [11, -2, 0x5aa1e8], [-12, 5, 0xe8c95a]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x8a6a4a }));
      pole.position.set(x, 1.2, z);
      const top = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.7, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
      top.position.set(x, 2.6, z);
      g.add(pole, top);
    }
    // 觀眾——場邊兩側,個別人偶(idle-life:舉手人浪+左右看;決定性擺放,不用 Math.random)
    this.crowdFigures = [];
    {
      const N = 40;
      const robes = [0xe86a5a, 0x5aa1e8, 0xe8c95a, 0x6b4a2a, 0x4a6b3a, 0xd8d0c0];
      const skins = [0xf2c89a, 0xe6b183, 0xd9a06f];
      const hairs = [0x2b2119, 0x5a3a1e, 0x171310, 0x3a2a1a];
      for (let i = 0; i < N; i += 1) {
        const side = i % 2 === 0 ? -1 : 1;
        // 決定性抖動(不用 Math.random,故可重播、Playwright 截圖穩定)
        const jx = (((i * 37) % 9) - 4) * 0.045;
        const jz = (((i * 53) % 11) - 5) * 0.05;
        const rigY = (((i * 29) % 7) - 3) * 0.02;
        const x = side * (7.2 + (i % 4 > 1 ? 1.3 : 0)) + jx;
        const z = -7 + Math.floor(i / 4) * 1.35 + jz;
        const fig = this._makeCrowdFig(skins[(i * 7 + 3) % skins.length], robes[i % robes.length], hairs[(i * 5 + 1) % hairs.length]);
        fig.rig.position.set(x, rigY, z);
        fig.rig.rotation.y = -side * Math.PI / 2; // 面向球場中央(頭臉朝內)
        g.add(fig.rig);
        // phase=座號×0.9+對側偏移(決定性人浪,此起彼落)
        const phase = i * 0.9 + (side < 0 ? 0 : 1.7);
        this.crowdFigures.push({ fig, phase, rigY });
      }
    }
    // 落點目標圈(殺球選區)+接球時機圈
    this.zoneRings = [];
    for (let i = 0; i < 3; i += 1) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.75, 20),
        new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.0, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set((i - 1) * 2.6, 0.02, -4.8);
      g.add(ring);
      this.zoneRings.push(ring);
    }
    this.recvRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.68, 22),
      new THREE.MeshBasicMaterial({ color: 0x6ae86a, transparent: true, opacity: 0, side: THREE.DoubleSide }),
    );
    this.recvRing.rotation.x = -Math.PI / 2;
    g.add(this.recvRing);
    // 球
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), new THREE.MeshStandardMaterial({ color: 0xfff4d6, roughness: 0.4 }));
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 20), new THREE.MeshStandardMaterial({ color: 0xe8a03a }));
    this.ballMesh.add(stripe);
    g.add(this.ballMesh);
    this.scene.add(g);
  }

  // 沙灘球員(矩形身體鐵則,簡化人)
  _makePlayer(shirt, pants) {
    const g = new THREE.Group();
    const shirtM = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.8 });
    const pantsM = new THREE.MeshStandardMaterial({ color: pants, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2c89a, roughness: 0.7, emissive: 0x7a5f42, emissiveIntensity: 0.35 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x25201a });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.28), shirtM);
    chest.position.y = 1.3;
    const shorts = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.3, 0.26), pantsM);
    shorts.position.y = 0.88;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 8), skin);
    neck.position.y = 1.68;
    // 頭+臉群組(樞紐=頭中心 1.92;各元件局部 y = 絕對 y − 1.92,群組前後視覺零位移)
    const HC = 1.92;
    const H = (y) => y - HC;
    const head = new THREE.Group(); // = headGroup:整顆頭連臉一起轉
    head.position.y = HC;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 14), skin);
    skull.position.y = H(1.92);
    // 髮(耳前無髮鐵律,兩件):①頭頂瓜皮帽全周向、下緣落額頭上緣→從正面看有髮、又高於眉/眼/耳不碰兩鬢
    //  ②後腦髮只披耳後半球 EAR_SAFE_PHI(前緣留在耳後 z<0),披下後腦後頸,絕不繞到耳前臉頰
    const hairMat = new THREE.MeshStandardMaterial({ color: [0x2b2119, 0x5a3a1e, 0x171310][shirt % 3], roughness: 0.85 });
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.223, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.32), hairMat);
    hairCap.position.y = H(1.94);
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.217, 16, 12, EAR_SAFE_PHI.start, EAR_SAFE_PHI.end - EAR_SAFE_PHI.start, Math.PI * 0.12, Math.PI * 0.62),
      hairMat,
    );
    hairBack.position.y = H(1.93);
    const eL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), white);
    eL.position.set(-0.075, H(1.96), 0.175);
    const eR = eL.clone(); eR.position.x = 0.075;
    const pL = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), dark);
    pL.position.set(-0.075, H(1.96), 0.203);
    const pR = pL.clone(); pR.position.x = 0.075;
    const browM = new THREE.MeshBasicMaterial({ color: 0x3a2a1a });
    const bL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.014, 0.02), browM);
    bL.position.set(-0.075, H(2.02), 0.19);
    const bR = bL.clone(); bR.position.x = 0.075;
    // 耳:獨立幾何、不被髮遮(在頭側 z=0,髮只在 z<0)
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), skin);
    earL.position.set(-0.205, H(1.905), 0);
    earL.scale.set(0.6, 1, 0.72);
    const earR = earL.clone(); earR.position.x = 0.205;
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.011, 6, 10, Math.PI), dark);
    mouth.position.set(0, H(1.84), 0.165);
    mouth.rotation.z = Math.PI;
    head.add(skull, hairCap, hairBack, eL, eR, pL, pR, bL, bR, earL, earR, mouth);
    const mkArm = (sx) => {
      const pivot = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.52, 4, 8), skin);
      arm.position.y = -0.27;
      pivot.add(arm);
      pivot.position.set(sx, 1.54, 0);
      return pivot;
    };
    const mkLeg = (sx) => {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.66, 4, 8), skin);
      leg.position.set(sx, 0.42, 0);
      return leg;
    };
    const armL = mkArm(-0.31), armR = mkArm(0.31);
    g.add(chest, shorts, neck, head, mkLeg(-0.12), mkLeg(0.12), armL, armR);
    g.userData = { armL, armR, headGroup: head, smile: mouth };
    return g;
  }

  // 觀眾人偶——群組頭臉(耳前無髮)+簡單雙臂(pivot 肩/joint 肘),供 animateCrowdCheer 驅動
  _makeCrowdFig(skinCol, robeCol, hairCol) {
    const rig = new THREE.Group();
    const skinM = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.9 });
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x1a1a1a });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.16), new THREE.MeshStandardMaterial({ color: robeCol, roughness: 1 }));
    torso.position.y = 1.11;
    // 頭群組(樞紐=頭中心 1.42)
    const HC = 1.42;
    const H = (y) => y - HC;
    const headGroup = new THREE.Group();
    headGroup.position.y = HC;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), skinM);
    skull.position.y = H(1.42);
    // 髮(耳前無髮鐵律,兩件:頭頂全周向瓜皮帽+後腦 EAR_SAFE_PHI 半球,兩鬢與耳前露出)
    const hairMat = new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.9 });
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), hairMat);
    hairCap.position.y = H(1.433);
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 14, 10, EAR_SAFE_PHI.start, EAR_SAFE_PHI.end - EAR_SAFE_PHI.start, Math.PI * 0.12, Math.PI * 0.62),
      hairMat,
    );
    hairBack.position.y = H(1.427);
    const eL = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), white);
    eL.position.set(-0.062, H(1.455), 0.118);
    const eR = eL.clone(); eR.position.x = 0.062;
    const pL = new THREE.Mesh(new THREE.SphereGeometry(0.016, 5, 5), darkM);
    pL.position.set(-0.062, H(1.455), 0.146);
    const pR = pL.clone(); pR.position.x = 0.062;
    // 耳:獨立、不被髮遮(頭側 z=0,髮只在 z<0)
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), skinM);
    earL.position.set(-0.155, H(1.42), 0);
    earL.scale.set(0.55, 1, 0.7);
    const earR = earL.clone(); earR.position.x = 0.155;
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshStandardMaterial({ color: 0x8a2e2e }));
    mouth.position.set(0, H(1.36), 0.13);
    mouth.scale.set(1.5, 0.6, 0.6);
    headGroup.add(skull, hairCap, hairBack, eL, eR, pL, pR, earL, earR, mouth);
    // 簡單雙臂:pivot=肩、joint=肘(animateCrowdCheer 舉手人浪用)
    const mkArm = (sx) => {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.24, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.22, 3, 6), skinM);
      upper.position.y = -0.09;
      pivot.add(upper);
      const joint = new THREE.Group();
      joint.position.y = -0.17;
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.12, 3, 6), skinM);
      fore.position.y = -0.08;
      joint.add(fore);
      pivot.add(joint);
      return { pivot, joint };
    };
    const leftArm = mkArm(-0.135);
    const rightArm = mkArm(0.135);
    rig.add(torso, headGroup, leftArm.pivot, rightArm.pivot);
    return { rig, headGroup, leftArm, rightArm };
  }

  _buildPlayers() {
    // 我方(紅):user=前排你,mate=後排隊友;對方(藍)兩人
    this.user = this._makePlayer(0xd23b3b, 0x1e2c44);
    this.mate = this._makePlayer(0xb83232, 0x1e2c44);
    this.oppA = this._makePlayer(0x2a5ac8, 0xf0ede6);
    this.oppB = this._makePlayer(0x3a6ad8, 0xf0ede6);
    this.user.position.set(1.4, 0, 4.2);
    this.mate.position.set(-1.6, 0, 5.6);
    this.oppA.position.set(-1.4, 0, -4.2);
    this.oppB.position.set(1.6, 0, -5.6);
    this.user.rotation.y = Math.PI; // 我方臉朝 -z=面向球網(模型臉在 +z)
    this.mate.rotation.y = Math.PI;
    this.oppA.rotation.y = 0;       // 對方臉朝 +z=面向球網——雙方面對面
    this.oppB.rotation.y = 0;
    // idle 生動:四位球員頭部偶爾轉頭看+微笑,各給不同相位/週期錯開(不整齊劃一)
    this.user.userData.glancePhase = 0.0;  this.user.userData.glancePeriod = 5.6;
    this.mate.userData.glancePhase = 2.3;  this.mate.userData.glancePeriod = 6.4;
    this.oppA.userData.glancePhase = 4.1;  this.oppA.userData.glancePeriod = 5.9;
    this.oppB.userData.glancePhase = 1.2;  this.oppB.userData.glancePeriod = 6.9;
    this.scene.add(this.user, this.mate, this.oppA, this.oppB);
  }

  applyPresentation({ difficulty, frames }) {
    if (DIFFICULTY_PRESETS[difficulty]) this.difficulty = difficulty;
    this.targetScore = [7, 15, 25].includes(frames) ? frames : 15;
  }

  startMatch() {
    this.score = { home: 0, away: 0 };
    this.serving = "home";
    this._prepareServe();
    this.emit("match-start", {});
  }

  _prepareServe() {
    this.phase = "serve";
    this.step = "";
    this.power = 0;
    this.charging = false;
    this.spikeZone = 1;
    this.ball.live = false;
    if (this.serving === "home") {
      this.user.position.set(1.2, 0, COURT_HALF_L - 0.6);
      this.ball.pos.set(1.2, 1.6, COURT_HALF_L - 0.9);
      this.message = "你發球——按住蓄力,放開發球!(大力=平快,小力=吊高)";
    } else {
      this.ball.pos.set(-1.2, 1.6, -(COURT_HALF_L - 0.9));
      this.message = "對方發球——準備接球!AI 會幫你就位,球快落地時按「接」!";
      this._aiServeT = 1.4;
    }
    this.emit("serve-ready", { serving: this.serving });
    this._pushHud();
  }

  // ── 玩家操作 ──
  beginCharge() {
    if (this.phase !== "serve" || this.serving !== "home" || this.charging) return;
    this.charging = true;
    this.power = 0;
  }

  endCharge() {
    if (!this.charging) return;
    this.charging = false;
    const p = clamp(this.power, 0.15, 1);
    // 發到對面隨機點:大力=低平快、小力=高吊
    const to = new THREE.Vector3(rand(-2.5, 2.5), 0.4, -rand(2.5, COURT_HALF_L - 1));
    const dur = 1.5 - p * 0.55;
    this.ball.vel.copy(launch(this.ball.pos, to, dur));
    this.ball.live = true;
    this.phase = "rally";
    this.step = "toThem";
    this.emit("serve", { power: p });
    this._pushHud();
  }

  // 接球(玩家時機)
  pressReceive() {
    if (this.phase !== "rally" || this.step !== "receive") return;
    const err = Math.abs(this._recvETA);
    const win = this.preset.recvWin;
    if (err <= win) {
      const quality = 1 - (err / win) * 0.5; // 0.5~1
      this._doDig(quality);
    } else if (this._recvETA > win) { // 按太早:提示不懲罰
      this.emit("recv-early", {});
    }
  }

  _doDig(quality) {
    // 墊到隊友(舉球位)
    this.step = "set";
    this._setT = 0.9;
    this._digQ = quality;
    const to = new THREE.Vector3(this.mate.position.x, 0.8, this.mate.position.z - 0.6);
    this.ball.vel.copy(launch(this.ball.pos, to, 0.9));
    this.recvRing.material.opacity = 0;
    this.emit("dig", { quality });
    this.cameraShake = 0.06;
    this._pushHud();
  }

  // 殺球(玩家時機+選區)
  setSpikeZone(dz) {
    if (this.phase === "rally" && (this.step === "set" || this.step === "spike")) {
      this.spikeZone = clamp(this.spikeZone + dz, 0, 2);
      this._pushHud();
    }
  }

  pressSpike() {
    if (this.phase !== "rally" || this.step !== "spike") return;
    const inWin = this.spikeMeter >= this.windowStart && this.spikeMeter <= this.windowEnd;
    const quality = inWin ? 1 : clamp(1 - Math.abs(this.spikeMeter - (this.windowStart + this.windowEnd) / 2) * 2.2, 0.25, 0.75);
    const zoneX = (this.spikeZone - 1) * 2.6;
    const to = new THREE.Vector3(zoneX + rand(-0.4, 0.4), 0.15, -4.8 + rand(-0.8, 0.8));
    const dur = quality > 0.8 ? 0.5 : 0.75; // 好時機=平快扣殺
    this.ball.pos.set(this.user.position.x, 2.7, this.user.position.z - 0.2);
    this.ball.vel.copy(launch(this.ball.pos, to, dur));
    this.step = "toThem";
    this._spikeQ = quality * this._digQ;
    this._userJumpT = 0.5;
    this.cameraShake = 0.14;
    this.emit("spike", { quality, zone: this.spikeZone });
    for (const r of this.zoneRings) r.material.opacity = 0;
    this._pushHud();
  }

  cycleCamView() {
    this.camView = (this.camView + 1) % 5;
    try { localStorage.setItem("volleyball3d-camview", String(this.camView)); } catch { /* ignore */ }
    this.emit("status", { text: ["視角:我方後場。", "視角:低角網前。", "視角:高空俯瞰。", "視角:左看台。", "視角:右看台。"][this.camView] });
  }

  // ── 主迴圈 ──
  update(dt) {
    if (this.phase === "menu" || this.phase === "done") return;
    const p = this.preset;
    if (this.phase === "serve") {
      if (this.charging) {
        this.power = clamp(this.power + dt * 0.9, 0, 1);
      }
      if (this.serving === "away") {
        this._aiServeT -= dt;
        if (this._aiServeT <= 0) {
          const to = new THREE.Vector3(rand(-2.5, 2.5), 0.4, rand(2.5, COURT_HALF_L - 1));
          this.ball.vel.copy(launch(this.ball.pos, to, rand(1.0, 1.3)));
          this.ball.live = true;
          this.phase = "rally";
          this.step = "toUs";
          this.emit("ai-serve", {});
        }
      }
    }
    if (this.ball.live) {
      this.ball.vel.y += -9.8 * dt;
      this.ball.pos.addScaledVector(this.ball.vel, dt);
      // 網子攔截(簡化:過網高度不足=掛網落地)
      if (Math.abs(this.ball.pos.z) < 0.12 && this.ball.pos.y < NET_H && this.ball.vel.z !== 0) {
        this.ball.vel.z *= -0.25;
        this.ball.vel.x *= 0.5;
        this.ball.pos.z = Math.sign(this.ball.pos.z || 1) * 0.15;
      }
    }
    if (this.phase === "rally") this._updateRally(dt);
    if (this._userJumpT > 0) this._userJumpT -= dt;
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    this._hudTimer -= dt;
    if (this._hudTimer <= 0) { this._hudTimer = 0.12; this._pushHud(); }
  }

  _updateRally(dt) {
    const p = this.preset;
    const b = this.ball;
    if (this.step === "toThem") {
      // 球飛向對面:落地判定/AI 接
      if (b.pos.z < -0.4 && b.vel.z < 0 && b.pos.y < 1.4) {
        const inCourt = Math.abs(b.pos.x) < COURT_HALF_W + 0.3 && b.pos.z > -COURT_HALF_L - 0.3;
        const digRate = this._spikeQ ? p.aiDig * (1.25 - this._spikeQ * 0.55) : p.aiDig + 0.25;
        if (b.pos.y < 0.35) {
          this._point(inCourt ? "home" : "away", inCourt ? "殺球落地!" : "出界……");
          return;
        }
        if (!this._themTouched && Math.random() < digRate) {
          this._themTouched = true;
          // 對方接起→他們的攻擊
          this._aiRally();
        }
      }
      if (b.pos.y < 0.3) {
        const inCourt = Math.abs(b.pos.x) < COURT_HALF_W + 0.3 && b.pos.z > -COURT_HALF_L - 0.3 && b.pos.z < -0.1;
        this._point(inCourt ? "home" : "away", inCourt ? "落地得分!" : "出界……");
      }
    } else if (this.step === "themPlay") {
      this._themT -= dt;
      if (this._themT <= 0) {
        // 對方殺回來(失誤率吃難度)
        if (Math.random() < p.aiErr) {
          const to = new THREE.Vector3(rand(-6, 6), 0.3, rand(1, 10) * (Math.random() < 0.5 ? -1 : 1));
          to.z = Math.random() < 0.5 ? -(COURT_HALF_L + rand(1, 3)) : rand(0.5, 1.5); // 掛網或出界
          b.pos.set(this.oppA.position.x, 2.4, this.oppA.position.z);
          b.vel.copy(launch(b.pos, to, 0.8));
          b.live = true;
          this.step = "themErr";
          this._pushHud();
          return;
        }
        const to = new THREE.Vector3(rand(-COURT_HALF_W + 0.6, COURT_HALF_W - 0.6), 0.3, rand(2, COURT_HALF_L - 0.8));
        b.pos.set(this.oppA.position.x, 2.5, this.oppA.position.z);
        b.vel.copy(launch(b.pos, to, clamp(1.25 - p.aiSpike * 0.45, 0.55, 1.1)));
        b.live = true;
        this.step = "toUs";
        this.emit("ai-spike", {});
      }
    } else if (this.step === "themErr") {
      if (b.pos.y < 0.3) this._point("home", "對方失誤!");
    } else if (this.step === "toUs") {
      // 預測落點→AI 自動把你移過去(07-15 拍板:自動就位,你抓接球時機)
      if (b.vel.z > 0 && b.pos.z > -0.5) {
        const eta = this._etaToGround(b);
        const landing = new THREE.Vector3(b.pos.x + b.vel.x * eta, 0, b.pos.z + b.vel.z * eta);
        if (landing.z > 0.3) {
          this._recvLanding = landing;
          this.step = "receive";
          this.emit("recv-ready", {});
        } else if (b.pos.y < 0.3) {
          this._point("away", "球落在我方場上……");
        }
      }
      if (b.pos.y < 0.3) {
        const inCourt = Math.abs(b.pos.x) < COURT_HALF_W + 0.3 && b.pos.z < COURT_HALF_L + 0.3 && b.pos.z > 0.1;
        this._point(inCourt ? "away" : "home", inCourt ? "來不及接……" : "對方出界!");
      }
    } else if (this.step === "receive") {
      // 自動就位
      const L = this._recvLanding;
      const dx = L.x - this.user.position.x, dz = L.z - this.user.position.z;
      const d = Math.hypot(dx, dz);
      const spd = 6.5 * dt;
      if (d > 0.05) {
        this.user.position.x += (dx / d) * Math.min(spd, d);
        this.user.position.z += (dz / d) * Math.min(spd, d);
      }
      this._recvETA = this._etaToGround(this.ball); // 剩幾秒落地
      this.recvRing.position.set(L.x, 0.03, L.z);
      this.recvRing.material.opacity = 0.35 + clamp(1 - this._recvETA, 0, 1) * 0.55;
      this.recvRing.material.color.setHex(this._recvETA <= this.preset.recvWin ? 0x6ae86a : 0xffd24a);
      if (this.ball.pos.y < 0.25) { // 沒按到=落地
        this.recvRing.material.opacity = 0;
        this._point("away", "沒接到……看綠圈亮起再按!");
      }
    } else if (this.step === "set") {
      this._setT -= dt;
      if (this._setT <= 0) {
        // 隊友自動舉球到網前你的頭上
        const to = new THREE.Vector3(clamp(this.user.position.x, -2.5, 2.5), 2.9, 1.6);
        this.ball.vel.copy(launch(this.ball.pos, to, 1.05));
        this.step = "spike";
        this.spikeMeter = 0;
        this._spikeDir = 1;
        const w = this.preset.spikeWin;
        this.windowStart = rand(0.5, 0.9 - w);
        this.windowEnd = this.windowStart + w;
        // 你自動走到網前扣球位
        this._spikeSpot = new THREE.Vector3(to.x, 0, 2.2);
        this.emit("set-up", {});
        for (let i = 0; i < 3; i += 1) this.zoneRings[i].material.opacity = 0.25;
      }
    } else if (this.step === "spike") {
      // 指針掃+選區高亮
      this.spikeMeter += this._spikeDir * 1.5 * dt;
      if (this.spikeMeter >= 1) { this.spikeMeter = 1; this._spikeDir = -1; }
      if (this.spikeMeter <= 0) { this.spikeMeter = 0; this._spikeDir = 1; }
      for (let i = 0; i < 3; i += 1) {
        this.zoneRings[i].material.opacity = i === this.spikeZone ? 0.85 : 0.2;
      }
      const S = this._spikeSpot;
      const dx = S.x - this.user.position.x, dz = S.z - this.user.position.z;
      const d = Math.hypot(dx, dz);
      const spd = 6 * dt;
      if (d > 0.05) {
        this.user.position.x += (dx / d) * Math.min(spd, d);
        this.user.position.z += (dz / d) * Math.min(spd, d);
      }
      if (this.ball.pos.y < 0.3) { // 舉球落地沒殺=溫柔重舉一次
        this._doDig(0.7);
      }
    }
  }

  _etaToGround(b) {
    // vy t + ½gt² + y = 0.25 的正根
    const g = -9.8, y0 = b.pos.y - 0.25, vy = b.vel.y;
    const disc = vy * vy - 2 * g * y0;
    if (disc < 0) return 0.5;
    return (-vy - Math.sqrt(disc)) / g;
  }

  _aiRally() {
    this.step = "themPlay";
    this._themT = rand(1.1, 1.6);
    this.ball.live = false;
    this.ball.pos.set(this.oppB.position.x, 1.2, this.oppB.position.z);
    this._pushHud();
  }

  _point(winner, note) {
    if (this.phase !== "rally") return;
    this.phase = "point";
    this.ball.live = false;
    this._themTouched = false;
    this._spikeQ = 0;
    this.recvRing.material.opacity = 0;
    for (const r of this.zoneRings) r.material.opacity = 0;
    this.score[winner] += 1;
    this.serving = winner;
    const done = this.score[winner] >= this.targetScore;
    this.emit("point", { winner, note, score: { ...this.score }, matchPoint: !done && this.score[winner] === this.targetScore - 1 });
    this._pointT = 1.8;
    this.message = `${note}(${this.score.home}:${this.score.away})`;
    if (done) {
      this.phase = "done";
      const youWin = winner === "home";
      this.emit("match-end", {
        title: youWin ? "金牌一擊!比賽獲勝!🏐🥇" : "對方拿下……再來一局!",
        text: `${this.score.home}:${this.score.away}——${youWin ? "接球穩、殺球狠,漂亮的沙灘排球!" : "抓準綠圈接球、綠區殺球,下一局翻盤!"}`,
        youWin,
      });
    } else {
      setTimeout(() => { if (this.phase === "point") this._prepareServe(); }, 1600);
    }
    this._pushHud();
  }

  _pushHud() {
    if (!this.onHud) return;
    this.onHud({
      phase: this.phase,
      step: this.step,
      message: this.message,
      score: { ...this.score },
      target: this.targetScore,
      serving: this.serving,
      charging: this.charging,
      power: this.power,
      spikeMeter: this.spikeMeter ?? 0,
      windowStart: this.windowStart ?? 0,
      windowEnd: this.windowEnd ?? 0,
      spikeZone: this.spikeZone,
      recvHot: this.step === "receive" && (this._recvETA ?? 9) <= this.preset.recvWin,
    });
  }

  render(dt) {
    const t = performance.now() / 1000;
    // 球
    this.ballMesh.position.copy(this.ball.pos);
    this.ballMesh.rotation.x += dt * 6;
    // idle 生動:四位球員頭部偶爾轉頭看+微笑(相位錯開),觀眾舉手人浪+左右看
    for (const pl of [this.user, this.mate, this.oppA, this.oppB]) {
      const u = pl.userData;
      animateIdleHead(u.headGroup, u.smile, t, { phase: u.glancePhase, period: u.glancePeriod });
    }
    animateCrowdCheer(this.crowdFigures, t, { cheer: crowdCheer(this).stepAt(t) });
    // 玩家小動作
    const uJump = this._userJumpT > 0 ? Math.sin((1 - this._userJumpT / 0.5) * Math.PI) * 0.7 : 0;
    this.user.position.y = uJump;
    const ud = this.user.userData;
    if (this.step === "spike") {
      ud.armR.rotation.x = -2.6; // 舉手備扣
    } else if (this.step === "receive") {
      ud.armL.rotation.x = 0.6;
      ud.armR.rotation.x = 0.6; // 墊球姿勢
    } else if (this.charging) {
      ud.armR.rotation.x = -2.8;
    } else {
      ud.armL.rotation.x *= Math.max(0, 1 - dt * 8);
      ud.armR.rotation.x *= Math.max(0, 1 - dt * 8);
    }
    // 隊友:舉球動作
    const md = this.mate.userData;
    if (this.step === "set") { md.armL.rotation.x = -2.6; md.armR.rotation.x = -2.6; }
    else { md.armL.rotation.x *= Math.max(0, 1 - dt * 6); md.armR.rotation.x *= Math.max(0, 1 - dt * 6); }
    // 面對面鐵則:每幀維持(我方朝 -z、對方朝 +z)
    this.user.rotation.y = Math.PI;
    this.mate.rotation.y = Math.PI;
    this.oppA.rotation.y = 0;
    this.oppB.rotation.y = 0;
    // 對方:朝球小步移動(視覺)
    for (const opp of [this.oppA, this.oppB]) {
      if (this.ball.pos.z < 0 && this.ball.live) {
        const dx = clamp(this.ball.pos.x - opp.position.x, -1, 1);
        opp.position.x = clamp(opp.position.x + dx * dt * 1.6, -COURT_HALF_W + 0.4, COURT_HALF_W - 0.4);
      }
      opp.position.y = 0;
    }
    // 鏡頭(固定朝 -z=不觸鏡像鐵則)
    let tPos, tLook;
    if (this.camView === 1) {
      tPos = new THREE.Vector3(this.user.position.x * 0.6, 2.2, 6.5);
      tLook = new THREE.Vector3(0, NET_H - 0.3, -1);
    } else if (this.camView === 2) {
      tPos = new THREE.Vector3(0, 20, 2);
      tLook = new THREE.Vector3(0, 0, -0.5);
    } else if (this.camView === 3) {
      tPos = new THREE.Vector3(-10.5, 3.2, 1.5);
      tLook = new THREE.Vector3(0, 1.2, 0);
    } else if (this.camView === 4) {
      tPos = new THREE.Vector3(10.5, 3.2, 1.5);
      tLook = new THREE.Vector3(0, 1.2, 0);
    } else {
      tPos = new THREE.Vector3(this.user.position.x * 0.4, 5.6, 14.2);
      tLook = new THREE.Vector3(0, 1.3, -2.5);
    }
    const k = 1 - Math.exp(-dt * 3.6);
    this._camPos.lerp(tPos, k);
    this._camLook.lerp(tLook, k);
    const sh = this.cameraShake;
    this.camera.position.set(this._camPos.x + rand(-sh, sh) * 0.4, this._camPos.y + rand(-sh, sh) * 0.3, this._camPos.z);
    this.camera.lookAt(this._camLook);
    this.renderer.render(this.scene, this.camera);
  }

  startLoop() {
    if (this._running) return;
    this._running = true;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      this.update(dt);
      this.render(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
