import React, { useMemo } from "react";
import {
  AbsoluteFill,
  Easing,
  Sequence,
  interpolate,
  interpolateColors,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Audio } from "@remotion/media";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

const C = {
  bg: "#0b1220",
  text: "#f8fafc",
  mute: "#94a3b8",
  violet: "#a78bfa",
  red: "#f87171",
};
const FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif";

// Scene boundaries (frames @ 30fps). Each scene = narration clip + lead-in + tail.
const S1 = { from: 0, len: 168 };
const S2 = { from: 168, len: 245 };
const S3 = { from: 413, len: 212 };
const S4 = { from: 625, len: 259 };
const S5 = { from: 884, len: 302 };
const S6 = { from: 1186, len: 199 };
const S7 = { from: 1385, len: 290 };
const S8 = { from: 1675, len: 234 };
const S9 = { from: 1909, len: 150 };
export const SCENES_3D_DURATION = S9.from + S9.len;
const AUDIO_LEAD = 15; // half a second of calm before the voice starts

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
type V3 = [number, number, number];
const pop = Easing.out(Easing.back(1.6));

/* ---------------- deterministic pile data ---------------- */

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const COUNT = 60;
const URGENT = 8; // dropped early, so later envelopes bury it

type Item = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  start: number;
  spin: number;
  height: number;
};

const buildPile = (): Item[] => {
  const r = mulberry32(7);
  const items: Item[] = [];
  for (let i = 0; i < COUNT; i++) {
    let x = (r() + r() + r() - 1.5) * 2.6;
    let z = (r() + r() + r() - 1.5) * 1.8;
    if (i === URGENT) {
      x = 0.15;
      z = 0.1;
    }
    let under = 0;
    for (const o of items) {
      if (Math.hypot(x - o.x, z - o.z) < 1.1) under++;
    }
    items.push({
      x,
      z,
      y: 0.05 + under * 0.055,
      yaw: (r() - 0.5) * Math.PI,
      tx: (r() - 0.5) * 0.18,
      tz: (r() - 0.5) * 0.18,
      start: Math.round(i * 1.7),
      spin: (r() - 0.5) * 6,
      height: 9 + (i % 5) * 0.8,
    });
  }
  return items;
};

/* ---------------- envelope ---------------- */

const flapShape = (() => {
  // hinge at the top edge, tip pointing down
  const sh = new THREE.Shape();
  sh.moveTo(-0.7, 0);
  sh.lineTo(0.7, 0);
  sh.lineTo(0, -0.5);
  sh.closePath();
  return sh;
})();

const pocketShape = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(-0.7, -0.45);
  sh.lineTo(0.7, -0.45);
  sh.lineTo(0, 0);
  sh.closePath();
  return sh;
})();

// flat = 1: lying on the floor. flat = 0: standing up, facing the camera.
// open = 1: flap folded back and the letter slid out.
const Envelope: React.FC<{
  position: V3;
  yaw: number;
  flat: number;
  tx?: number;
  tz?: number;
  scale?: number;
  glow?: number;
  open?: number;
}> = ({ position, yaw, flat, tx = 0, tz = 0, scale = 1, glow = 0, open = 0 }) => {
  const urgent = glow > 0;
  const flapMat = {
    color: urgent ? "#fca5a5" : "#94a3b8",
    emissive: urgent ? "#ef4444" : "#000000",
    emissiveIntensity: glow,
    roughness: 0.7,
  };
  return (
    <group position={position} rotation={[0, yaw * flat, 0]} scale={scale}>
      <group rotation={[(-Math.PI / 2 + tx) * flat, 0, tz * flat]}>
        <mesh>
          <boxGeometry args={[1.4, 0.9, 0.05]} />
          <meshStandardMaterial
            color={urgent ? "#fecaca" : "#cbd5e1"}
            emissive={urgent ? "#ef4444" : "#000000"}
            emissiveIntensity={glow}
            roughness={0.7}
          />
        </mesh>
        <mesh position={[0, 0, 0.028]}>
          <shapeGeometry args={[pocketShape]} />
          <meshStandardMaterial color={urgent ? "#fda4af" : "#e2e8f0"} emissive={urgent ? "#ef4444" : "#000000"} emissiveIntensity={glow * 0.5} roughness={0.7} />
        </mesh>
        {open > 0.01 ? (
          <mesh position={[0, open * 0.5, -0.02]}>
            <planeGeometry args={[1.15, 0.85]} />
            <meshStandardMaterial color="#f8fafc" side={THREE.DoubleSide} roughness={0.8} />
          </mesh>
        ) : null}
        <group position={[0, 0.45, 0.03]} rotation={[open * Math.PI * 0.92, 0, 0]}>
          <mesh>
            <shapeGeometry args={[flapShape]} />
            <meshStandardMaterial {...flapMat} side={THREE.DoubleSide} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

/* ---------------- the pile (scene 1 and 2) + the urgent claim (scene 3) ---------------- */

const LIFT = S3.from + 8; // urgent envelope starts to rise
const HOVER = LIFT + 55; // faces the camera above the pile
const ABSORB = HOVER + 55; // reaches the orb
const ORB_POS: V3 = [0, 3.2, -6];

const Pile: React.FC = () => {
  const frame = useCurrentFrame();
  const items = useMemo(buildPile, []);

  return (
    <>
      {items.map((it, i) => {
        if (frame < it.start) return null;
        const p = interpolate(frame, [it.start, it.start + 26], [0, 1], {
          ...clamp,
          easing: Easing.in(Easing.quad),
        });
        const fall = (1 - p) * it.height;
        const isUrgent = i === URGENT;

        if (isUrgent && frame >= LIFT) {
          return null; // drawn by <UrgentClaim />
        }

        const glow = isUrgent
          ? interpolate(frame, [S2.from + 15, S2.from + 45], [0, 1], clamp) *
            (0.8 + 0.4 * Math.sin(frame / 5))
          : 0;

        return (
          <Envelope
            key={i}
            position={[it.x, it.y + fall, it.z]}
            yaw={it.yaw + (1 - p) * it.spin}
            flat={1}
            tx={it.tx}
            tz={it.tz}
            glow={glow}
          />
        );
      })}
    </>
  );
};

const UrgentClaim: React.FC = () => {
  const frame = useCurrentFrame();
  const item = useMemo(() => buildPile()[URGENT], []);

  const urgentGlow = 1 + 0.3 * Math.sin(frame / 5);
  const pulse = 0.8 + 0.4 * Math.sin(frame / 5);
  const lightOn = interpolate(frame, [S2.from + 15, S2.from + 45], [0, 1], clamp);

  const ease = Easing.inOut(Easing.cubic);
  const x = interpolate(frame, [LIFT, HOVER, ABSORB], [item.x, 0, ORB_POS[0]], { ...clamp, easing: ease });
  const y = interpolate(frame, [LIFT, HOVER, ABSORB], [item.y, 2.4, ORB_POS[1]], { ...clamp, easing: ease });
  const z = interpolate(frame, [LIFT, HOVER, ABSORB], [item.z, 1.4, ORB_POS[2]], { ...clamp, easing: ease });
  const flat = interpolate(frame, [LIFT, HOVER], [1, 0], { ...clamp, easing: ease });
  const scale = interpolate(frame, [HOVER + 10, ABSORB, ABSORB + 8], [1, 0.35, 0], clamp);

  // Before the lift the claim sits in the pile, buried: only its glow shows through.
  const beforeLift = frame < LIFT;
  const px = beforeLift ? item.x : x;
  const py = beforeLift ? item.y : y;
  const pz = beforeLift ? item.z : z;

  return (
    <>
      {frame >= LIFT && scale > 0.001 ? (
        <Envelope position={[x, y, z]} yaw={item.yaw} flat={flat} tx={item.tx} tz={item.tz} scale={scale} glow={urgentGlow} />
      ) : null}
      <pointLight
        position={[px, py + 0.35, pz]}
        color="#ef4444"
        intensity={14 * pulse * lightOn * (scale > 0.001 ? 1 : 0)}
        distance={5}
        decay={2}
      />
    </>
  );
};

/* ---------------- the AI orb (scene 3) ---------------- */

const Orb: React.FC = () => {
  const frame = useCurrentFrame();
  const appear = interpolate(frame, [S3.from + 5, S3.from + 40], [0, 1], {
    ...clamp,
    easing: Easing.out(Easing.back(1.7)),
  });
  const absorbed = interpolate(frame, [ABSORB - 4, ABSORB, ABSORB + 25], [0, 1, 0], clamp);
  if (appear < 0.001) return null;
  const bob = Math.sin(frame / 18) * 0.12;
  const s = appear * (1 + absorbed * 0.18);

  return (
    <group position={[ORB_POS[0], ORB_POS[1] + bob, ORB_POS[2]]} scale={s}>
      <mesh>
        <sphereGeometry args={[1.1, 48, 48]} />
        <meshStandardMaterial color="#c4b5fd" emissive="#8b5cf6" emissiveIntensity={1.1 + absorbed * 1.5} roughness={0.3} />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.8, 32, 32]} />
        <meshBasicMaterial color="#8b5cf6" transparent opacity={0.16 + absorbed * 0.14} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh rotation={[Math.PI / 2.3, 0, frame * 0.03]}>
        <torusGeometry args={[2.2, 0.03, 16, 128]} />
        <meshBasicMaterial color="#c4b5fd" />
      </mesh>
      <mesh rotation={[Math.PI / 1.7, frame * 0.02, 0]}>
        <torusGeometry args={[2.6, 0.02, 16, 128]} />
        <meshBasicMaterial color="#7c3aed" />
      </mesh>
      <pointLight color="#8b5cf6" intensity={90 + absorbed * 120} distance={25} decay={2} />
    </group>
  );
};

/* ---------------- camera: one continuous path through all three scenes ---------------- */

const WAYPOINTS: { f: number; pos: V3; tgt: V3 }[] = [
  { f: 0, pos: [-4, 5, 10.5], tgt: [0, -0.4, 0] },
  { f: S2.from, pos: [3.5, 4, 8.5], tgt: [0, 0.1, 0] },
  { f: S3.from, pos: [1.2, 2.0, 3.6], tgt: [0, 0.6, 0] },
  { f: HOVER + 10, pos: [0, 3.2, 12], tgt: [0, 2.6, -2] },
  { f: S4.from, pos: [0, 3.6, 12], tgt: [0, 2.6, -2] },
  // scene 4: fly in to the Claude orb
  { f: S4.from + 60, pos: [0, 3.0, 2], tgt: [0, 2.5, -4] },
  { f: S5.from, pos: [0, 3.0, 2], tgt: [0, 2.5, -4] },
  // scene 5: swing around the orb to the rules gate
  { f: S5.from + 30, pos: [6, 4, -4.5], tgt: [0, 3, -10] },
  { f: S5.from + 60, pos: [0, 3.0, -8.5], tgt: [0, 2.7, -16] },
  { f: S6.from, pos: [0, 3.0, -8.5], tgt: [0, 2.7, -16] },
  // scene 6: fly through the gate to the queue
  { f: S6.from + 45, pos: [0, 2.6, -21.5], tgt: [0, 2.0, -30] },
  { f: S7.from, pos: [0, 2.6, -21.5], tgt: [0, 2.0, -30] },
  // scene 7: around the end of the queue to the human gate
  { f: S7.from + 22, pos: [8.5, 3.0, -30], tgt: [0, 2.6, -38] },
  { f: S7.from + 50, pos: [0, 2.9, -36.5], tgt: [0, 2.6, -44] },
  // scene 8: through the opened gate to the failure case
  { f: S8.from, pos: [0, 2.9, -36.5], tgt: [0, 2.6, -44] },
  { f: S8.from + 45, pos: [0, 2.9, -52], tgt: [0, 2.7, -58] },
  // scene 9: pull back and up to see the finished queue
  { f: S9.from, pos: [0, 2.9, -52], tgt: [0, 2.7, -58] },
  { f: S9.from + 85, pos: [0, 5.2, -17], tgt: [0, 4.2, -31] },
  { f: SCENES_3D_DURATION, pos: [0, 5.0, -15.5], tgt: [0, 4.2, -31] },
];

const CameraRig: React.FC = () => {
  const frame = useCurrentFrame();
  const camera = useThree((st) => st.camera);
  const fs = WAYPOINTS.map((w) => w.f);
  const o = { ...clamp, easing: Easing.inOut(Easing.sin) };
  const at = (pick: (w: (typeof WAYPOINTS)[number]) => number) =>
    interpolate(frame, fs, WAYPOINTS.map(pick), o);
  camera.position.set(at((w) => w.pos[0]), at((w) => w.pos[1]), at((w) => w.pos[2]));
  camera.lookAt(at((w) => w.tgt[0]), at((w) => w.tgt[1]), at((w) => w.tgt[2]));
  return null;
};

/* ---------------- labels drawn onto canvas textures ---------------- */

type Lbl = { tex: THREE.CanvasTexture; w: number; h: number };
const SS = 2; // supersampling so text stays sharp

const toTexture = (canvas: HTMLCanvasElement) => {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.premultiplyAlpha = true;
  return tex;
};

const makeLabel = (
  text: string,
  o: { bg: string; fg: string; font: number; weight?: number; padX?: number; hMul?: number; border?: string },
): Lbl => {
  const fontStr = `${o.weight ?? 700} ${o.font * SS}px ${FONT}`;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = fontStr;
  const padX = (o.padX ?? 0.6 * o.font) * SS;
  const w = Math.ceil(probe.measureText(text).width + padX * 2);
  const h = Math.ceil(o.font * (o.hMul ?? 1.75) * SS);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = o.bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, h / 2);
  ctx.fill();
  if (o.border) {
    ctx.strokeStyle = o.border;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, (h - 4) / 2);
    ctx.stroke();
  }
  ctx.font = fontStr;
  ctx.fillStyle = o.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2 + SS);
  return { tex: toTexture(canvas), w: w / SS, h: h / SS };
};

const LabelMesh: React.FC<{
  label: Lbl;
  unit: number;
  position: V3;
  scale?: number;
  opacity?: number;
  order?: number; // draw order: labels layered on a panel use a higher number
  rot?: number;
}> = ({ label, unit, position, scale = 1, opacity = 1, order = 0, rot = 0 }) =>
  scale < 0.005 || opacity < 0.005 ? null : (
    <mesh position={position} scale={scale} renderOrder={order} rotation={[0, 0, rot]}>
      <planeGeometry args={[label.w * unit, label.h * unit]} />
      <meshBasicMaterial map={label.tex} transparent premultipliedAlpha depthWrite={false} opacity={opacity} toneMapped={false} fog={false} />
    </mesh>
  );

const makePanel = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Lbl => {
  const canvas = document.createElement("canvas");
  canvas.width = w * SS;
  canvas.height = h * SS;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SS, SS);
  draw(ctx);
  return { tex: toTexture(canvas), w, h };
};

const makeDraftCard = () =>
  makePanel(640, 420, (ctx) => {
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(0, 0, 640, 420, 32);
    ctx.fill();
    ctx.strokeStyle = "#a78bfa";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(2.5, 2.5, 635, 415, 30);
    ctx.stroke();
    ctx.fillStyle = "#c4b5fd";
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText("DRAFT REPLY", 44, 90);
    ctx.fillStyle = "#475569";
    [520, 560, 430, 540, 300].forEach((bw, i) => {
      ctx.beginPath();
      ctx.roundRect(44, 140 + i * 50, bw, 20, 10);
      ctx.fill();
    });
  });

// The email shown at the rules gate. Keywords are found by the scanner.
const CARD_LINES = [
  { pre: "Husband taken to ", key: "hospital" },
  { pre: "The car is a ", key: "total loss" },
  { pre: "Broken leg, head ", key: "injuries" },
];
const CARD_PX = { w: 1024, h: 640 };
const CARD_UNIT = 5 / CARD_PX.w; // world units per px
const CARD_FONT = `600 58px ${FONT}`;

const makeEmailCard = () => {
  const keyPills: { cx: number; cy: number; label: Lbl }[] = [];
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = CARD_FONT;
  const panel = makePanel(CARD_PX.w, CARD_PX.h, (ctx) => {
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(0, 0, CARD_PX.w, CARD_PX.h, 36);
    ctx.fill();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(2.5, 2.5, CARD_PX.w - 5, CARD_PX.h - 5, 34);
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 38px ${FONT}`;
    ctx.fillText("Subject: URGENT - serious crash", 56, 92);
    ctx.font = CARD_FONT;
    CARD_LINES.forEach((ln, i) => {
      const y = 250 + i * 125;
      ctx.fillStyle = "#f8fafc";
      const preW = ctx.measureText(ln.pre).width;
      const keyW = ctx.measureText(ln.key).width;
      ctx.fillText(ln.pre + ln.key, 56, y);
      keyPills.push({
        cx: 56 + preW + keyW / 2,
        cy: y - 20,
        label: makeLabel(ln.key, { bg: "#fbbf24", fg: "#0f172a", font: 58, weight: 600, padX: 14, hMul: 1.4 }),
      });
    });
  });
  return { panel, keyPills };
};

/* ---------------- the claim travelling between stations ---------------- */

const E4: V3 = [0, 3.1, -3.8]; // where the claim opens in front of the orb
const GATE_Z = -16;
const CARD_POS: V3 = [0, 2.6, GATE_Z];
const Q_Z = -30;
const slotX = (i: number) => -5.0 + 1.7 * i;
const JUMP0 = S6.from + 58;
const JUMP1 = S6.from + 113;

const ClaimJourney: React.FC = () => {
  const frame = useCurrentFrame();
  const ioc = Easing.inOut(Easing.cubic);
  if (frame < S4.from + 10) return null;

  if (frame < S5.from) {
    const p = interpolate(frame, [S4.from + 10, S4.from + 40], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    const open = interpolate(frame, [S4.from + 22, S4.from + 50], [0, 1], clamp);
    return (
      <Envelope
        position={[
          ORB_POS[0] + (E4[0] - ORB_POS[0]) * p,
          ORB_POS[1] + (E4[1] - ORB_POS[1]) * p,
          ORB_POS[2] + (E4[2] - ORB_POS[2]) * p,
        ]}
        yaw={0}
        flat={0}
        scale={1.1 * p}
        open={open}
      />
    );
  }

  if (frame < S6.from) {
    const t = interpolate(frame, [S5.from, S5.from + 55], [0, 1], { ...clamp, easing: ioc });
    const open = interpolate(frame, [S5.from, S5.from + 10], [1, 0], clamp);
    const scale = interpolate(frame, [S5.from + 50, S5.from + 62], [1.1, 0], clamp);
    if (scale < 0.01) return null;
    return (
      <Envelope
        position={[
          3.8 * Math.sin(Math.PI * t), // swing wide around the orb
          E4[1] + (CARD_POS[1] - E4[1]) * t,
          E4[2] + (CARD_POS[2] - E4[2]) * t,
        ]}
        yaw={0}
        flat={0}
        scale={scale}
        open={open}
      />
    );
  }

  // scene 6: urgent now, flies to the tail of the queue, then jumps to the front
  const t = interpolate(frame, [S6.from, S6.from + 45], [0, 1], { ...clamp, easing: ioc });
  const tj = interpolate(frame, [JUMP0, JUMP1], [0, 1], { ...clamp, easing: ioc });
  const tail = slotX(6);
  return (
    <Envelope
      position={[
        tail * t - (tail - slotX(0)) * tj,
        CARD_POS[1] + (2.0 - CARD_POS[1]) * t + 2.2 * Math.sin(Math.PI * tj),
        CARD_POS[2] + (Q_Z - CARD_POS[2]) * t,
      ]}
      yaw={0}
      flat={0}
      scale={interpolate(frame, [S6.from, S6.from + 14], [0, 1.2], clamp)}
      glow={1 + 0.3 * Math.sin(frame / 5)}
    />
  );
};

/* ---------------- scene 4: Claude reads, extracts, drafts ---------------- */

const ClaudeStation: React.FC = () => {
  const frame = useCurrentFrame();
  const labels = useMemo(
    () => ({
      type: makeLabel("Type: motor", { bg: "#1e293b", fg: "#c4b5fd", font: 44, border: "#a78bfa" }),
      urgency: makeLabel("Urgency: medium", { bg: "#1e293b", fg: "#fcd34d", font: 44, border: "#fbbf24" }),
      policy: makeLabel("Policy: MTR-771045", { bg: "#1e293b", fg: "#7dd3fc", font: 44, border: "#38bdf8" }),
      missing: makeLabel("Missing: photos", { bg: "#1e293b", fg: "#fca5a5", font: 44, border: "#f87171" }),
    }),
    [],
  );
  const draft = useMemo(makeDraftCard, []);
  const out = interpolate(frame, [S5.from, S5.from + 14], [1, 0], clamp);
  if (frame < S4.from + 30 || out <= 0) return null;

  // chip timing follows the narration: type, details, missing, draft
  const grow = (f: number) =>
    interpolate(frame, [S4.from + f, S4.from + f + 18], [0, 1], { ...clamp, easing: pop }) * out;
  const chip = (lbl: Lbl, rel: [number, number], f: number) => {
    const g = grow(f);
    return (
      <LabelMesh
        label={lbl}
        unit={1 / 230}
        position={[E4[0] + rel[0] * g, E4[1] + rel[1] * g, E4[2] + 0.35]}
        scale={g}
      />
    );
  };
  const dg = grow(184);
  return (
    <>
      {chip(labels.type, [-2.9, 0.4], 56)}
      {chip(labels.urgency, [2.9, 0.4], 67)}
      {chip(labels.policy, [-2.9, -0.4], 102)}
      {chip(labels.missing, [2.9, -0.4], 143)}
      <LabelMesh label={draft} unit={1 / 230} position={[E4[0], E4[1] - 1.9 * dg, E4[2] + 0.2]} scale={dg} />
    </>
  );
};

/* ---------------- scene 5: the rules gate ---------------- */

const RulesStation: React.FC = () => {
  const frame = useCurrentFrame();
  const t0 = S5.from;
  const card = useMemo(makeEmailCard, []);
  const meter = useMemo(() => {
    const m = (text: string, bg: string) => makeLabel(text, { bg, fg: "#0f172a", font: 44, weight: 800 });
    return {
      high: m("HIGH", "#ef4444"),
      med: m("MEDIUM", "#fbbf24"),
      low: m("LOW", "#4ade80"),
      only: makeLabel("↑ raise only", { bg: "#1e293b", fg: "#f8fafc", font: 40, border: "#fbbf24" }),
    };
  }, []);
  if (frame < t0 + 8 || frame > S6.from + 20) return null;

  const up = interpolate(frame, [t0 + 15, t0 + 40], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const hot = interpolate(frame, [t0 + 229, t0 + 244], [0, 1], clamp);
  const gateColor = interpolateColors(hot, [0, 1], ["#f59e0b", "#ef4444"]);
  const cardScale =
    interpolate(frame, [t0 + 50, t0 + 68], [0, 1], { ...clamp, easing: pop }) *
    interpolate(frame, [S6.from, S6.from + 14], [1, 0], clamp);

  // scanner bar sweeps the email top to bottom while the narration names the keywords
  const SWEEP = [t0 + 84, t0 + 216] as const;
  const sweepTop = 4.3;
  const sweepBottom = 0.9;
  const sweepY = interpolate(frame, [...SWEEP], [sweepTop, sweepBottom], clamp);
  const sweeping = frame >= SWEEP[0] && frame <= SWEEP[1] + 6;
  const meterIn = interpolate(frame, [t0 + 60, t0 + 75], [0, 1], clamp);
  const flash = 1 + 0.25 * Math.sin(Math.PI * interpolate(frame, [t0 + 229, t0 + 247], [0, 1], clamp));

  return (
    <>
      <group position={[0, 0, GATE_Z]} scale={[1, Math.max(up, 0.001), 1]}>
        {[-3.4, 3.4].map((x) => (
          <mesh key={x} position={[x, 2.35, 0]}>
            <boxGeometry args={[0.22, 4.7, 0.22]} />
            <meshStandardMaterial color="#1e293b" emissive={gateColor} emissiveIntensity={1.3} />
          </mesh>
        ))}
        <mesh position={[0, 4.7, 0]}>
          <boxGeometry args={[7.04, 0.22, 0.22]} />
          <meshStandardMaterial color="#1e293b" emissive={gateColor} emissiveIntensity={1.3} />
        </mesh>
      </group>
      <pointLight position={[0, 4, GATE_Z + 3]} color={gateColor} intensity={30 * up} distance={14} decay={2} />

      <group position={CARD_POS} scale={Math.max(cardScale, 0.0001)}>
        <LabelMesh label={card.panel} unit={CARD_UNIT} position={[0, 0, 0]} order={1} />
        {card.keyPills.map((kp, i) => {
          const lx = (kp.cx - CARD_PX.w / 2) * CARD_UNIT;
          const ly = (CARD_PX.h / 2 - kp.cy) * CARD_UNIT;
          const found = SWEEP[0] + (SWEEP[1] - SWEEP[0]) * ((sweepTop - (CARD_POS[1] + ly)) / (sweepTop - sweepBottom));
          const g = interpolate(frame, [found, found + 8], [0, 1], { ...clamp, easing: pop });
          return <LabelMesh key={i} label={kp.label} unit={CARD_UNIT} position={[lx, ly, 0.03]} scale={g} order={2} />;
        })}
      </group>

      {sweeping ? (
        <mesh position={[0, sweepY, GATE_Z + 0.12]}>
          <boxGeometry args={[5.4, 0.07, 0.07]} />
          <meshStandardMaterial color="#1e293b" emissive="#fbbf24" emissiveIntensity={2.5} />
        </mesh>
      ) : null}

      <LabelMesh label={meter.high} unit={1 / 200} position={[4.7, 3.4, GATE_Z]} scale={flash} opacity={meterIn * (0.25 + 0.75 * hot)} />
      <LabelMesh label={meter.med} unit={1 / 200} position={[4.7, 2.7, GATE_Z]} opacity={meterIn * (1 - 0.75 * hot)} />
      <LabelMesh label={meter.low} unit={1 / 200} position={[4.7, 2.0, GATE_Z]} opacity={meterIn * 0.25} />
      <LabelMesh
        label={meter.only}
        unit={1 / 200}
        position={[4.7, 1.2, GATE_Z]}
        scale={interpolate(frame, [t0 + 250, t0 + 265], [0, 1], { ...clamp, easing: pop })}
      />
    </>
  );
};

/* ---------------- scene 6: the queue ---------------- */

const QueueStation: React.FC = () => {
  const frame = useCurrentFrame();
  const labels = useMemo(
    () => ({
      escalated: makeLabel("ESCALATED", { bg: "#ef4444", fg: "#ffffff", font: 56, weight: 800 }),
      pending: makeLabel("PENDING REVIEW", { bg: "#1e293b", fg: "#94a3b8", font: 44, border: "#475569" }),
    }),
    [],
  );
  if (frame < S6.from + 20) return null;

  const tail = slotX(6);
  const beacon = interpolate(frame, [JUMP1, JUMP1 + 12], [0, 1], clamp);
  const pulse = 1 + 0.12 * Math.sin(frame / 4);

  return (
    <>
      <mesh position={[0, 1.2, Q_Z]}>
        <boxGeometry args={[13.2, 0.08, 0.9]} />
        <meshStandardMaterial color="#334155" roughness={0.6} />
      </mesh>
      <LabelMesh
        label={labels.pending}
        unit={1 / 190}
        position={[0, 0.65, Q_Z]}
        scale={interpolate(frame, [S6.from + 30, S6.from + 45], [0, 1], { ...clamp, easing: pop })}
      />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const x0 = slotX(i);
        const passT = (tail - x0) / (tail - slotX(0));
        const start = JUMP0 + passT * (JUMP1 - JUMP0) - 6;
        const shift = interpolate(frame, [start, start + 14], [0, 1.7], { ...clamp, easing: Easing.out(Easing.cubic) });
        const appear = interpolate(frame, [S6.from + 25 + i * 4, S6.from + 40 + i * 4], [0, 1], { ...clamp, easing: pop });
        return <Envelope key={i} position={[x0 + shift, 2.0, Q_Z]} yaw={0} flat={0} scale={appear} />;
      })}

      <pointLight position={[slotX(0), 2.6, Q_Z + 2]} color="#ef4444" intensity={28 * beacon} distance={9} decay={2} />
      {beacon > 0.01 ? (
        <mesh position={[slotX(0), 2.0, Q_Z - 0.1]} scale={pulse * beacon}>
          <torusGeometry args={[1.15, 0.045, 16, 96]} />
          <meshBasicMaterial color="#f87171" />
        </mesh>
      ) : null}
      <LabelMesh
        label={labels.escalated}
        unit={1 / 190}
        position={[slotX(0), 3.35, Q_Z]}
        scale={interpolate(frame, [JUMP1 + 3, JUMP1 + 18], [0, 1], { ...clamp, easing: pop })}
      />
    </>
  );
};

/* ---------------- scene 7: the human gate and the audit log ---------------- */

const HG_Z = -44;

const HumanStation: React.FC = () => {
  const frame = useCurrentFrame();
  const t0 = S7.from;
  const L = useMemo(() => {
    const btn = (text: string, bg: string) => makeLabel(text, { bg, fg: "#0f172a", font: 48, weight: 800 });
    const ev = (text: string) => makeLabel(text, { bg: "#1e293b", fg: "#cbd5e1", font: 40, weight: 600, border: "#475569" });
    const evOk = (text: string) => makeLabel(text, { bg: "#14532d", fg: "#bbf7d0", font: 40, weight: 600, border: "#4ade80" });
    return {
      draft: makeDraftCard(),
      approve: btn("Approve", "#4ade80"),
      edit: btn("Edit", "#fbbf24"),
      reject: btn("Reject", "#f87171"),
      stamp: makeLabel("APPROVED", { bg: "#16a34a", fg: "#ffffff", font: 56, weight: 900 }),
      header: makeLabel("AUDIT LOG", { bg: "#0f172a", fg: "#38bdf8", font: 40, border: "#38bdf8" }),
      events: ["received", "ai_triaged", "rule_override", "escalated"].map(ev),
      approved: evOk("approved"),
      sent: evOk("sent (simulated)"),
    };
  }, []);
  if (frame < t0 + 8) return null;

  const ioc = Easing.inOut(Easing.cubic);
  const up = interpolate(frame, [t0 + 10, t0 + 35], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const approveAt = t0 + 208;
  const open = interpolate(frame, [approveAt + 4, approveAt + 30], [0, 1], { ...clamp, easing: ioc });
  const ok = interpolate(frame, [approveAt, approveAt + 10], [0, 1], clamp);
  const gateColor = interpolateColors(ok, [0, 1], ["#38bdf8", "#4ade80"]);

  // draft reply arrives and is held at the gate, then flies through once approved
  const cardIn = interpolate(frame, [t0 + 15, t0 + 30], [0, 1], { ...clamp, easing: pop });
  const approach = interpolate(frame, [t0 + 20, t0 + 55], [HG_Z + 3.8, HG_Z + 0.9], { ...clamp, easing: Easing.out(Easing.cubic) });
  const fly = interpolate(frame, [approveAt + 24, approveAt + 64], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
  const cardZ = approach - fly * 7;
  const cardOpacity = 1 - interpolate(frame, [approveAt + 44, approveAt + 64], [0, 1], clamp);

  const btnIn = (f: number) => interpolate(frame, [t0 + f, t0 + f + 14], [0, 1], { ...clamp, easing: pop });
  const btnFade = interpolate(frame, [approveAt + 37, approveAt + 52], [1, 0], clamp);
  const pressed = 1 + 0.2 * Math.sin(Math.PI * interpolate(frame, [approveAt - 6, approveAt + 12], [0, 1], clamp));
  const others = 1 - 0.7 * interpolate(frame, [approveAt, approveAt + 8], [0, 1], clamp);

  const ledgerX = 4.4;
  const ledgerY = [3.75, 3.2, 2.65, 2.1];
  const rowIn = (f: number) => interpolate(frame, [t0 + f, t0 + f + 12], [0, 1], { ...clamp, easing: pop });
  const drop = (f: number) => (1 - interpolate(frame, [t0 + f, t0 + f + 16], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) })) * 1.0;

  return (
    <>
      <group position={[0, 0, HG_Z]} scale={[1, Math.max(up, 0.001), 1]}>
        {[-2.75, 2.75].map((x) => (
          <mesh key={x} position={[x, 2.3, 0]}>
            <boxGeometry args={[0.16, 4.6, 0.16]} />
            <meshStandardMaterial color="#1e293b" emissive={gateColor} emissiveIntensity={1.2} />
          </mesh>
        ))}
        <mesh position={[0, 4.6, 0]}>
          <boxGeometry args={[5.66, 0.16, 0.16]} />
          <meshStandardMaterial color="#1e293b" emissive={gateColor} emissiveIntensity={1.2} />
        </mesh>
        {[-1, 1].map((sign) => (
          <mesh key={sign} position={[sign * (2.6 - 1.3 * (1 - 0.85 * open)), 2.7, 0.05]} scale={[1 - 0.85 * open, 1, 1]}>
            <boxGeometry args={[2.6, 3.6, 0.05]} />
            <meshStandardMaterial
              color={gateColor}
              emissive={gateColor}
              emissiveIntensity={0.45}
              transparent
              opacity={0.22}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
      <pointLight position={[0, 3.5, HG_Z + 3]} color={gateColor} intensity={25 * up} distance={14} decay={2} />

      {cardIn > 0.01 && fly < 1 ? (
        <group position={[0, 2.5, cardZ]} scale={Math.max(cardIn * (1 - 0.5 * fly), 0.001)}>
          <LabelMesh label={L.draft} unit={1 / 190} position={[0, 0, 0]} opacity={cardOpacity} order={1} />
          <LabelMesh
            label={L.stamp}
            unit={1 / 190}
            position={[0, -0.25, 0.05]}
            rot={-0.14}
            order={2}
            opacity={cardOpacity}
            scale={interpolate(frame, [approveAt, approveAt + 10], [0, 1], { ...clamp, easing: pop })}
          />
        </group>
      ) : null}

      <LabelMesh label={L.approve} unit={1 / 200} position={[-1.6, 0.45, HG_Z + 1.2]} scale={btnIn(147) * pressed} opacity={btnFade} />
      <LabelMesh label={L.edit} unit={1 / 200} position={[0, 0.45, HG_Z + 1.2]} scale={btnIn(174)} opacity={btnFade * others} />
      <LabelMesh label={L.reject} unit={1 / 200} position={[1.6, 0.45, HG_Z + 1.2]} scale={btnIn(192)} opacity={btnFade * others} />

      <LabelMesh label={L.header} unit={1 / 200} position={[ledgerX, 4.4, HG_Z]} scale={rowIn(210)} />
      {L.events.map((e, i) => (
        <LabelMesh key={i} label={e} unit={1 / 200} position={[ledgerX, ledgerY[i], HG_Z]} scale={rowIn(215 + i * 9)} />
      ))}
      <LabelMesh label={L.approved} unit={1 / 200} position={[ledgerX, 1.6 + drop(248), HG_Z]} scale={rowIn(248)} />
      <LabelMesh label={L.sent} unit={1 / 200} position={[ledgerX, 1.05 + drop(266), HG_Z]} scale={rowIn(266)} />
    </>
  );
};

/* ---------------- scene 8: when the AI fails ---------------- */

const FB_Z = -58;

const makeSafeCard = (accent: string, title: string) =>
  makePanel(640, 420, (ctx) => {
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(0, 0, 640, 420, 32);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(3, 3, 634, 414, 30);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText(title, 44, 90);
    ctx.fillStyle = "#475569";
    [440, 500, 300].forEach((bw, i) => {
      ctx.beginPath();
      ctx.roundRect(44, 150 + i * 56, bw, 20, 10);
      ctx.fill();
    });
  });

const FallbackStation: React.FC = () => {
  const frame = useCurrentFrame();
  const t0 = S8.from;
  const L = useMemo(
    () => ({
      grey: makeSafeCard("#94a3b8", "SAFE REPLY"),
      amber: makeSafeCard("#fbbf24", "SAFE REPLY"),
      down: makeLabel("AI UNAVAILABLE", { bg: "#ef4444", fg: "#ffffff", font: 44, weight: 800 }),
      flag: makeLabel("FLAGGED FOR HUMAN REVIEW", { bg: "#fbbf24", fg: "#0f172a", font: 44, weight: 800 }),
      lead: makeLabel("TEAM LEAD", { bg: "#1e293b", fg: "#cbd5e1", font: 40, border: "#475569" }),
    }),
    [],
  );
  if (frame < t0 + 5) return null;

  const appear = interpolate(frame, [t0 + 5, t0 + 25], [0, 1], { ...clamp, easing: pop });
  const glitchFrom = t0 + 24;
  const deadAt = t0 + 71;
  const dead = frame >= deadAt;
  const flicker = frame >= glitchFrom && !dead && Math.floor(frame / 3) % 2 === 0;
  const jitter = flicker ? 0.08 * Math.sin(frame * 3) : 0;
  const spin = Math.min(frame - t0, 71) * 0.03;

  const lit = interpolate(frame, [t0 + 152, t0 + 172], [0, 1], clamp);
  const person = interpolate(frame, [t0 + 121, t0 + 139], [0, 1], { ...clamp, easing: pop });
  const pop1 = (f: number) => interpolate(frame, [t0 + f, t0 + f + 14], [0, 1], { ...clamp, easing: pop });

  return (
    <>
      <group position={[-2.7, 3.3, FB_Z]} scale={Math.max(0.7 * appear * (1 + jitter), 0.001)}>
        <mesh>
          <sphereGeometry args={[1.1, 48, 48]} />
          <meshStandardMaterial
            color={dead ? "#334155" : flicker ? "#fca5a5" : "#c4b5fd"}
            emissive={dead ? "#000000" : flicker ? "#ef4444" : "#8b5cf6"}
            emissiveIntensity={dead ? 0 : 1.1}
            roughness={0.4}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2.3, 0, spin]}>
          <torusGeometry args={[2.2, 0.03, 16, 128]} />
          <meshBasicMaterial color={dead ? "#475569" : "#c4b5fd"} />
        </mesh>
        <pointLight color={flicker ? "#ef4444" : "#8b5cf6"} intensity={dead ? 0 : 60} distance={20} decay={2} />
      </group>
      <LabelMesh label={L.down} unit={1 / 200} position={[-2.7, 1.9, FB_Z]} scale={pop1(56)} />

      <LabelMesh label={L.grey} unit={1 / 230} position={[0.4, 2.2, FB_Z]} scale={pop1(90)} order={1} />
      <LabelMesh label={L.amber} unit={1 / 230} position={[0.4, 2.2, FB_Z + 0.01]} scale={pop1(90)} opacity={lit} order={2} />
      <LabelMesh label={L.flag} unit={1 / 200} position={[0.4, 0.8, FB_Z]} scale={pop1(152)} />

      <group position={[3.5, 0.55, FB_Z]} scale={Math.max(person * 0.9, 0.001)}>
        <mesh position={[0, 0.8, 0]}>
          <capsuleGeometry args={[0.38, 0.8, 8, 16]} />
          <meshStandardMaterial color="#475569" emissive="#fbbf24" emissiveIntensity={0.7 * lit} roughness={0.6} />
        </mesh>
        <mesh position={[0, 2.0, 0]}>
          <sphereGeometry args={[0.36, 32, 32]} />
          <meshStandardMaterial color="#475569" emissive="#fbbf24" emissiveIntensity={0.7 * lit} roughness={0.6} />
        </mesh>
      </group>
      <LabelMesh label={L.lead} unit={1 / 200} position={[3.5, 3.45, FB_Z]} scale={person} />
      <pointLight position={[1.5, 3, FB_Z + 3]} color="#fbbf24" intensity={22 * lit} distance={10} decay={2} />
    </>
  );
};

/* ---------------- closing fade ---------------- */

const EndFade: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [SCENES_3D_DURATION - 20, SCENES_3D_DURATION - 1], [0, 1], clamp);
  return <AbsoluteFill style={{ background: C.bg, opacity, pointerEvents: "none" }} />;
};

const World: React.FC = () => (
  <>
    <color attach="background" args={[C.bg]} />
    <fog attach="fog" args={[C.bg, 16, 42]} />
    <ambientLight intensity={0.55} />
    <directionalLight position={[5, 10, 6]} intensity={1.1} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
      <planeGeometry args={[240, 240]} />
      <meshStandardMaterial color="#121b30" roughness={0.9} />
    </mesh>
    <CameraRig />
    <Pile />
    <UrgentClaim />
    <Orb />
    <ClaimJourney />
    <ClaudeStation />
    <RulesStation />
    <QueueStation />
    <HumanStation />
    <FallbackStation />
  </>
);

/* ---------------- captions ---------------- */

const Caption: React.FC<{
  from: number;
  durationInFrames: number;
  align?: "left" | "center";
  top?: boolean;
  children: React.ReactNode;
  sub?: string;
  color?: string;
  size?: number;
}> = ({ from, durationInFrames, align = "left", top = false, children, sub, color = C.text, size = 84 }) => (
  <Sequence from={from} durationInFrames={durationInFrames} name="Caption">
    <CaptionBody align={align} top={top} sub={sub} color={color} size={size} total={durationInFrames}>
      {children}
    </CaptionBody>
  </Sequence>
);

const CaptionBody: React.FC<{
  align: "left" | "center";
  top: boolean;
  children: React.ReactNode;
  sub?: string;
  color: string;
  size: number;
  total: number;
}> = ({ align, top, children, sub, color, size, total }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 18, total - 14, total], [0, 1, 1, 0], clamp);
  const lift = interpolate(frame, [0, 24], [30, 0], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
  return (
    <AbsoluteFill
      style={{
        justifyContent: top ? "flex-start" : "flex-end",
        alignItems: align === "center" ? "center" : "flex-start",
        padding: top ? "110px 140px 0" : "0 140px 120px",
        opacity,
        translate: `0px ${lift}px`,
        fontFamily: FONT,
        textAlign: align,
      }}
    >
      <div style={{ fontSize: size, fontWeight: 800, color, lineHeight: 1.1, textShadow: "0 4px 30px #000c" }}>
        {children}
      </div>
      {sub ? (
        <div style={{ fontSize: 48, color: C.mute, marginTop: 18, textShadow: "0 4px 30px #000c" }}>{sub}</div>
      ) : null}
    </AbsoluteFill>
  );
};

/* ---------------- composition ---------------- */

export const ThreeExplainer: React.FC = () => {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: 50, near: 0.1, far: 100, position: [0, 6, 14] }}>
        <World />
      </ThreeCanvas>

      <AbsoluteFill
        style={{ background: "linear-gradient(to top, #0b1220cc 0%, #0b122000 38%)", pointerEvents: "none" }}
      />

      <Caption from={S1.from + 10} durationInFrames={S1.len - 10}>
        Every claim starts as an email.
      </Caption>
      <Caption from={S2.from + 10} durationInFrames={S2.len - 10} color={C.red}>
        The urgent one is buried.
      </Caption>
      <Caption
        from={S3.from + 40}
        durationInFrames={S3.len - 40}
        align="center"
        top
        size={130}
        sub="AI reads the claim. A person makes the decision."
      >
        Claims Triage Agent
      </Caption>

      <Caption from={S4.from + 10} durationInFrames={S4.len - 10} top size={72} color="#c4b5fd">
        Claude reads, extracts and drafts
      </Caption>
      <Caption from={S5.from + 10} durationInFrames={S5.len - 10} top size={72} color="#fbbf24">
        Rules raise urgency, never lower it
      </Caption>
      <Caption from={S6.from + 10} durationInFrames={S6.len - 10} top size={72} color={C.red}>
        Urgent claims jump the queue
      </Caption>

      <Caption from={S7.from + 10} durationInFrames={195} top size={72} color="#4ade80">
        Nothing is sent without approval
      </Caption>
      <Caption from={S7.from + 205} durationInFrames={S7.len - 205} top size={72} color="#38bdf8">
        Every decision is logged
      </Caption>
      <Caption from={S8.from + 10} durationInFrames={S8.len - 10} top size={72} color="#fbbf24">
        If the AI fails, it fails safe
      </Caption>
      <Caption
        from={S9.from + 15}
        durationInFrames={S9.len + 10}
        align="center"
        top
        size={100}
        sub="Next: real inbox, reviewer login, measured accuracy"
      >
        Faster triage.
        <br />
        Same accountability.
      </Caption>

      <Sequence name="Narration 1" from={S1.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/01-pile.wav")} />
      </Sequence>
      <Sequence name="Narration 2" from={S2.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/02-buried.wav")} />
      </Sequence>
      <Sequence name="Narration 3" from={S3.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/03-title.wav")} />
      </Sequence>
      <Sequence name="Narration 4" from={S4.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/04-claude.wav")} />
      </Sequence>
      <Sequence name="Narration 5" from={S5.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/05-rules.wav")} />
      </Sequence>
      <Sequence name="Narration 6" from={S6.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/06-queue.wav")} />
      </Sequence>
      <Sequence name="Narration 7" from={S7.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/07-gate.wav")} />
      </Sequence>
      <Sequence name="Narration 8" from={S8.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/08-fallback.wav")} />
      </Sequence>
      <Sequence name="Narration 9" from={S9.from + AUDIO_LEAD}>
        <Audio src={staticFile("narration/09-close.wav")} />
      </Sequence>
      <EndFade />
    </AbsoluteFill>
  );
};
