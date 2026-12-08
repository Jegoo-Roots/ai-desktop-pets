"""Download the two licensed upstream expression sets and measure their alpha bounds."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
from statistics import median
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
REV = "8920e4daeca0ab7fc209c121e31b8ff779bc5fd1"
BASE = f"https://raw.githubusercontent.com/chen-006/meow-ai-arena/{REV}/"
FOLDERS = {"astra": "GPT_大_Astra", "sol": "GPT_小_Sol"}
EXPRESSIONS = "常态 开心 得意 生气 伤心 震惊 无语 思考 流口水 头顶铁盆 尴尬地笑 犯困 头像_圆".split()


def download(path):
    with urlopen(BASE + quote(path), timeout=30) as response:
        return response.read()


def convert(job):
    from PIL import Image, ImageChops, ImageDraw, ImageOps

    skin, folder, index, expression = job
    image = Image.open(BytesIO(download(f"art/expressions/{folder}/{expression}.png"))).convert("RGBA")
    target = ROOT / "assets" / skin
    if index == 13:
        image = ImageOps.fit(image, (192, 192), Image.Resampling.LANCZOS)
        mask = Image.new("L", (768, 768))
        ImageDraw.Draw(mask).ellipse((0, 0, 767, 767), fill=255)
        image.putalpha(ImageChops.multiply(image.getchannel("A"), mask.resize((192, 192), Image.Resampling.LANCZOS)))
        image.save(target / "avatar.webp", lossless=True)
        return None
    box = image.getchannel("A").getbbox()
    if box is None:
        raise ValueError(f"Empty alpha channel: {skin}/{expression}")
    image.save(target / f"{index:02}.webp", lossless=True, method=6)
    return skin, index, {"size": image.size, "box": box, "heightRatio": (box[3] - box[1]) / image.height}


def main():
    assets = ROOT / "assets"
    for skin in FOLDERS:
        (assets / skin).mkdir(parents=True, exist_ok=True)
    jobs = [(skin, folder, index, expression) for skin, folder in FOLDERS.items()
            for index, expression in enumerate(EXPRESSIONS, 1)]
    with ThreadPoolExecutor(max_workers=6) as pool:
        measurements = [entry for entry in pool.map(convert, jobs) if entry]
    (assets / "LICENSE").write_bytes(download("LICENSE"))
    metadata = {}
    for skin in FOLDERS:
        frames = {f"{index:02}": data for name, index, data in measurements if name == skin}
        metadata[skin] = {"frames": frames, "medianHeightRatio": median(f["heightRatio"] for f in frames.values())}
    (assets / "geometry.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
