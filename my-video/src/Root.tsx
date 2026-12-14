import { Composition } from "remotion";
import { Explainer } from "./Explainer";
import { ThreeExplainer, SCENES_3D_DURATION } from "./ThreeExplainer";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ClaimsTriageExplainer"
        component={Explainer}
        durationInFrames={1470}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="ClaimsTriage3D"
        component={ThreeExplainer}
        durationInFrames={SCENES_3D_DURATION}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};
