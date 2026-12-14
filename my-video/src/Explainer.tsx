import React from "react";
import {
  AbsoluteFill,
  Easing,
  Sequence,
  interpolate,
  useCurrentFrame,
} from "remotion";

const C = {
  bg: "#0f172a",
  card: "#1e293b",
  line: "#334155",
  text: "#f8fafc",
  mute: "#94a3b8",
  blue: "#38bdf8",
  green: "#4ade80",
  amber: "#fbbf24",
  red: "#f87171",
  violet: "#a78bfa",
};
const FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif";

// Fade + rise in, starting `delay` frames into the scene.
const Reveal: React.FC<{
  delay?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ delay = 0, children, style }) => {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        ...style,
        opacity: interpolate(frame, [delay, delay + 18], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        }),
        translate: interpolate(frame, [delay, delay + 18], ["0px 30px", "0px 0px"], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        }),
      }}
    >
      {children}
    </div>
  );
};

const Scene: React.FC<{ children: React.ReactNode; durationInFrames: number }> = ({
  children,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10, durationInFrames - 10, durationInFrames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill
      style={{
        background: C.bg,
        fontFamily: FONT,
        color: C.text,
        padding: "100px 140px",
        opacity,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

const Title: React.FC<{ children: React.ReactNode; sub?: string }> = ({ children, sub }) => (
  <Reveal>
    <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.1 }}>{children}</div>
    {sub ? <div style={{ fontSize: 44, color: C.mute, marginTop: 20 }}>{sub}</div> : null}
  </Reveal>
);

const Badge: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span
    style={{
      background: color,
      color: C.bg,
      fontWeight: 800,
      fontSize: 36,
      padding: "8px 24px",
      borderRadius: 999,
    }}
  >
    {children}
  </span>
);

/* ---------- Scene 1: title ---------- */
const Intro: React.FC = () => (
  <Scene durationInFrames={120}>
    <AbsoluteFill style={{ justifyContent: "center", padding: "0 140px" }}>
      <Reveal>
        <div style={{ fontSize: 44, color: C.blue, fontWeight: 700, letterSpacing: 4 }}>
          INSURANCE CLAIMS
        </div>
      </Reveal>
      <Reveal delay={10}>
        <div style={{ fontSize: 150, fontWeight: 800, lineHeight: 1.05, marginTop: 16 }}>
          Claims Triage Agent
        </div>
      </Reveal>
      <Reveal delay={30}>
        <div style={{ fontSize: 54, color: C.mute, marginTop: 28 }}>
          AI does the reading. A human makes the call.
        </div>
      </Reveal>
    </AbsoluteFill>
  </Scene>
);

/* ---------- Scene 2: problem ---------- */
const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const subjects = [
    { t: "Car scratched in car park", c: C.green },
    { t: "Phone claim, no policy number", c: C.amber },
    { t: "Luggage lost on holiday", c: C.green },
    { t: "URGENT - husband in hospital", c: C.red },
    { t: "Leaking kitchen roof", c: C.amber },
  ];
  return (
    <Scene durationInFrames={180}>
      <Title>Claim emails arrive in one pile</Title>
      <div style={{ display: "flex", flexDirection: "column", gap: 20, marginTop: 70 }}>
        {subjects.map((s, i) => {
          const urgent = i === 3;
          const pulse = urgent
            ? interpolate(Math.sin(frame / 6), [-1, 1], [0, 1])
            : 0;
          return (
            <Reveal key={s.t} delay={20 + i * 10}>
              <div
                style={{
                  background: C.card,
                  borderLeft: `10px solid ${urgent ? C.red : C.line}`,
                  padding: "22px 36px",
                  fontSize: 44,
                  borderRadius: 12,
                  boxShadow: urgent ? `0 0 ${20 + pulse * 30}px ${C.red}66` : "none",
                }}
              >
                {s.t}
              </div>
            </Reveal>
          );
        })}
      </div>
      <Reveal delay={100} style={{ position: "absolute", right: 140, bottom: 100 }}>
        <div style={{ fontSize: 50, color: C.red, fontWeight: 700, textAlign: "right" }}>
          The urgent one is buried.
        </div>
      </Reveal>
    </Scene>
  );
};

/* ---------- Scene 3: pipeline ---------- */
const Pipeline: React.FC = () => {
  const steps = [
    { n: "Email", s: "pasted claim text", c: C.text },
    { n: "Claude", s: "classify, extract, draft", c: C.violet },
    { n: "Rules", s: "urgency safety net", c: C.amber },
    { n: "SQLite", s: "pending review", c: C.blue },
    { n: "Team lead", s: "approve / edit / reject", c: C.green },
    { n: "Sent + log", s: "audit trail", c: C.green },
  ];
  return (
    <Scene durationInFrames={270}>
      <Title sub="One call per email, then a human decision">How it works</Title>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginTop: 130,
        }}
      >
        {steps.map((st, i) => (
          <React.Fragment key={st.n}>
            <Reveal delay={30 + i * 25}>
              <div
                style={{
                  background: C.card,
                  border: `4px solid ${st.c}`,
                  borderRadius: 20,
                  width: 230,
                  height: 230,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  padding: 16,
                }}
              >
                <div style={{ fontSize: 44, fontWeight: 800, color: st.c }}>{st.n}</div>
                <div style={{ fontSize: 28, color: C.mute, marginTop: 10 }}>{st.s}</div>
              </div>
            </Reveal>
            {i < steps.length - 1 ? (
              <Reveal delay={42 + i * 25}>
                <div style={{ fontSize: 56, color: C.mute }}>→</div>
              </Reveal>
            ) : null}
          </React.Fragment>
        ))}
      </div>
      <Reveal delay={190} style={{ marginTop: 90 }}>
        <div style={{ fontSize: 48, color: C.text }}>
          Nothing is sent until a person says so.
        </div>
      </Reveal>
    </Scene>
  );
};

/* ---------- Scene 4: AI vs code ---------- */
const Split: React.FC = () => {
  const col = (
    title: string,
    color: string,
    items: string[],
    delay: number,
  ) => (
    <Reveal delay={delay} style={{ flex: 1 }}>
      <div
        style={{
          background: C.card,
          borderTop: `10px solid ${color}`,
          borderRadius: 20,
          padding: "40px 48px",
          height: 560,
        }}
      >
        <div style={{ fontSize: 56, fontWeight: 800, color }}>{title}</div>
        <div style={{ marginTop: 30, display: "flex", flexDirection: "column", gap: 20 }}>
          {items.map((t) => (
            <div key={t} style={{ fontSize: 40 }}>
              • {t}
            </div>
          ))}
        </div>
      </div>
    </Reveal>
  );
  return (
    <Scene durationInFrames={270}>
      <Title>Right tool for each job</Title>
      <div style={{ display: "flex", gap: 50, marginTop: 60 }}>
        {col("AI (Claude)", C.violet, [
          "Claim type and urgency",
          "Extract the fields",
          "List what is missing",
          "Confidence score",
          "Draft the reply",
        ], 25)}
        {col("Plain code", C.amber, [
          "Urgency keywords: raise only, never lower",
          "Review flag: low confidence, no policy no.",
          "Duplicate detection",
          "Escalation to top of queue",
        ], 70)}
      </div>
    </Scene>
  );
};

/* ---------- Scene 5: demo ---------- */
const Demo: React.FC = () => (
  <Scene durationInFrames={270}>
    <Title>Demo: the urgent injury claim</Title>
    <div style={{ display: "flex", gap: 60, marginTop: 60, alignItems: "flex-start" }}>
      <Reveal delay={20} style={{ flex: 1 }}>
        <div style={{ background: C.card, borderRadius: 20, padding: 40, fontSize: 34, lineHeight: 1.5 }}>
          <div style={{ color: C.mute, fontSize: 30 }}>Subject</div>
          <div style={{ fontWeight: 700 }}>URGENT - serious crash, husband in hospital</div>
          <div style={{ color: C.mute, fontSize: 30, marginTop: 20 }}>Body</div>
          <div>
            Car hit head-on by a van. Husband taken to hospital by ambulance. The car is a
            total loss. Can you help with a hire car?
          </div>
        </div>
      </Reveal>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 28 }}>
        <Reveal delay={80}>
          <div style={{ fontSize: 40 }}>
            Type: <b style={{ color: C.blue }}>motor</b>
          </div>
        </Reveal>
        <Reveal delay={100}>
          <Badge color={C.red}>HIGH URGENCY</Badge>
        </Reveal>
        <Reveal delay={125}>
          <div style={{ fontSize: 40 }}>
            Matched: <b style={{ color: C.amber }}>injury, hospital, total loss</b>
          </div>
        </Reveal>
        <Reveal delay={150}>
          <div style={{ fontSize: 40, color: C.red, fontWeight: 700 }}>
            Escalated: top of the queue
          </div>
        </Reveal>
        <Reveal delay={175}>
          <div style={{ fontSize: 40, color: C.green }}>
            Draft reply ready, no payout promised
          </div>
        </Reveal>
      </div>
    </div>
  </Scene>
);

/* ---------- Scene 6: safety ---------- */
const Safety: React.FC = () => {
  const items = [
    { t: "AI fails or refuses", s: "Safe generic reply, always flagged for review", c: C.amber },
    { t: "Human in control", s: "One decision per claim, logged with a UTC time", c: C.green },
    { t: "Never promises", s: "No coverage, liability or payout confirmed", c: C.blue },
    { t: "Fake data only", s: "Key from environment, sending is simulated", c: C.violet },
  ];
  return (
    <Scene durationInFrames={240}>
      <Title>Built to fail safely</Title>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 36,
          marginTop: 60,
        }}
      >
        {items.map((it, i) => (
          <Reveal key={it.t} delay={25 + i * 25}>
            <div
              style={{
                background: C.card,
                borderLeft: `10px solid ${it.c}`,
                borderRadius: 16,
                padding: "30px 40px",
                height: 210,
              }}
            >
              <div style={{ fontSize: 46, fontWeight: 800, color: it.c }}>{it.t}</div>
              <div style={{ fontSize: 34, color: C.text, marginTop: 12 }}>{it.s}</div>
            </div>
          </Reveal>
        ))}
      </div>
    </Scene>
  );
};

/* ---------- Scene 7: close ---------- */
const Outro: React.FC = () => (
  <Scene durationInFrames={120}>
    <AbsoluteFill style={{ justifyContent: "center", padding: "0 140px" }}>
      <Reveal>
        <div style={{ fontSize: 96, fontWeight: 800 }}>Faster triage. Same accountability.</div>
      </Reveal>
      <Reveal delay={25}>
        <div style={{ fontSize: 44, color: C.mute, marginTop: 30 }}>
          Next: real inbox, reviewer login, accuracy on labelled claims
        </div>
      </Reveal>
    </AbsoluteFill>
  </Scene>
);

export const Explainer: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Sequence name="Intro" durationInFrames={120}>
        <Intro />
      </Sequence>
      <Sequence name="Problem" from={120} durationInFrames={180}>
        <Problem />
      </Sequence>
      <Sequence name="Pipeline" from={300} durationInFrames={270}>
        <Pipeline />
      </Sequence>
      <Sequence name="AI vs code" from={570} durationInFrames={270}>
        <Split />
      </Sequence>
      <Sequence name="Demo" from={840} durationInFrames={270}>
        <Demo />
      </Sequence>
      <Sequence name="Safety" from={1110} durationInFrames={240}>
        <Safety />
      </Sequence>
      <Sequence name="Outro" from={1350} durationInFrames={120}>
        <Outro />
      </Sequence>
    </AbsoluteFill>
  );
};
