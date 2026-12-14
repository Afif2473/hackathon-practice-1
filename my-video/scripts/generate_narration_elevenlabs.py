"""Generate narration clips with ElevenLabs text-to-speech.

Reads scripts/narration.json (same beats as the Piper script) and writes one WAV
per beat to public/narration/, plus durations.json (seconds).

The API key is read from the ELEVENLABS_API_KEY environment variable only.

Usage:
    export ELEVENLABS_API_KEY=...        # in your own terminal, never in a file
    python3 scripts/generate_narration_elevenlabs.py --list     # voices your account can use
    python3 scripts/generate_narration_elevenlabs.py <voice_id> [--model MODEL]

Existing clips are copied once to my-video/narration-piper/ before being replaced.
"""
import argparse
import json
import os
import shutil
import sys
import urllib.error
import urllib.request
import wave
from pathlib import Path

SAMPLE_RATE = 24000  # matches output_format=pcm_24000 (16-bit mono PCM)

here = Path(__file__).parent
project = here.parent
out_dir = project / "public" / "narration"
backup_dir = project / "narration-piper"

parser = argparse.ArgumentParser()
parser.add_argument("voice_id", nargs="?")
parser.add_argument("--list", action="store_true", help="list voices this account can use, then exit")
parser.add_argument("--model", default="eleven_multilingual_v2")
parser.add_argument("--stability", type=float, default=0.55)
parser.add_argument("--similarity", type=float, default=0.8)
args = parser.parse_args()

key = os.environ.get("ELEVENLABS_API_KEY")
if not key:
    sys.exit("ELEVENLABS_API_KEY is not set. Export it in your terminal first.")

if args.list:
    req = urllib.request.Request("https://api.elevenlabs.io/v1/voices", headers={"xi-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            voices = json.loads(resp.read())["voices"]
    except urllib.error.HTTPError as e:
        sys.exit(f"ElevenLabs error {e.code}: {e.read().decode(errors='replace')[:400]}")
    for v in sorted(voices, key=lambda v: (v.get("category") or "", v["name"])):
        labels = v.get("labels") or {}
        traits = ", ".join(str(labels[k]) for k in ("gender", "age", "accent", "description", "use_case") if labels.get(k))
        print(f"{v['voice_id']}  {v['name']:<14} [{v.get('category')}]  {traits}")
    sys.exit(0)

if not args.voice_id:
    sys.exit("Give a voice_id, or use --list to see the voices you can use.")

beats = json.loads((here / "narration.json").read_text())

# keep the Piper clips so we can go back
if not backup_dir.exists() and out_dir.exists():
    shutil.copytree(out_dir, backup_dir)
    print(f"backed up existing clips to {backup_dir.name}/")
out_dir.mkdir(parents=True, exist_ok=True)


def synthesize(text: str, previous: str | None, following: str | None) -> bytes:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{args.voice_id}?output_format=pcm_{SAMPLE_RATE}"
    body = {
        "text": text,
        "model_id": args.model,
        "voice_settings": {"stability": args.stability, "similarity_boost": args.similarity},
    }
    # neighbouring lines help the voice keep one consistent tone across clips
    if previous:
        body["previous_text"] = previous
    if following:
        body["next_text"] = following
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "application/octet-stream"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:400]
        sys.exit(f"ElevenLabs error {e.code}: {detail}")


durations = {}
for i, beat in enumerate(beats):
    prev_text = beats[i - 1]["text"] if i > 0 else None
    next_text = beats[i + 1]["text"] if i < len(beats) - 1 else None
    pcm = synthesize(beat["text"], prev_text, next_text)
    path = out_dir / f"{beat['id']}.wav"
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SAMPLE_RATE)
        f.writeframes(pcm)
    durations[beat["id"]] = round(len(pcm) / 2 / SAMPLE_RATE, 2)
    print(beat["id"], durations[beat["id"]], "s")

(out_dir / "durations.json").write_text(json.dumps(durations, indent=2))
print("total", round(sum(durations.values()), 1), "s")
