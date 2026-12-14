"""Generate narration clips with Piper (offline TTS).

Usage: python generate_narration.py <voice.onnx> [out_dir]
Writes one WAV per beat plus durations.json (seconds) for sizing scenes.
"""
import json
import sys
import wave
from pathlib import Path

from piper import PiperVoice

here = Path(__file__).parent
voice = PiperVoice.load(sys.argv[1])
out = Path(sys.argv[2]) if len(sys.argv) > 2 else here.parent / "public" / "narration"
out.mkdir(parents=True, exist_ok=True)

durations = {}
for beat in json.loads((here / "narration.json").read_text()):
    path = out / f"{beat['id']}.wav"
    with wave.open(str(path), "wb") as f:
        voice.synthesize_wav(beat["text"], f)
    with wave.open(str(path)) as f:
        durations[beat["id"]] = round(f.getnframes() / f.getframerate(), 2)
    print(beat["id"], durations[beat["id"]], "s")

(out / "durations.json").write_text(json.dumps(durations, indent=2))
print("total", round(sum(durations.values()), 1), "s")
