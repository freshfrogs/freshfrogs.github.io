"""Build morph GIFs from the pinned frog/build_files sprites. Requires Pillow and numpy."""

import base64, json, io
from pathlib import Path
from functools import lru_cache
import numpy as np
from PIL import Image, ImageSequence, GifImagePlugin
import sys

# Pass the local frog/build_files directory from commit 057a7306883290509bfa8135b85227b039e31011.
# Output goes to the site's morph-gifs directory; the two hand-made pair GIFs live in index.html.
root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")
names = ["peace", "thirdEye", "inversedEyes", "closedEyes", "croaking"]
bodies = [
    "blueDartFrog",
    "blueTreeFrog",
    "brownTreeFrog",
    "cyanTreeFrog",
    "goldenDartFrog",
    "goldenTreeFrog",
    "grayTreeFrog",
    "greenTreeFrog",
    "lightBrownTreeFrog",
    "orangeTreeFrog",
    "pinkTreeFrog",
    "purpleTreeFrog",
    "redEyedTreeFrog",
    "splendidLeafFrog",
    "stawberryDartFrog",
    "tomatoFrog",
    "treeFrog(1)",
    "treeFrog(2)",
    "treeFrog(3)",
    "treeFrog(4)",
    "treeFrog(5)",
    "treeFrog(6)",
    "treeFrog(7)",
    "treeFrog(8)",
    "unknown",
]
tones = [
    "natural",
    "blue",
    "blue(2)",
    "brown",
    "cyan",
    "darkGreen",
    "green",
    "orange",
    "orange(2)",
    "pink",
    "purple",
    "purple(2)",
    "red",
    "red(2)",
    "sand",
    "white",
    "white(2)",
    "yellow",
    "yellow(2)",
]
assert len(bodies) == 25 and len(tones) == 19


def rgba(image):
    a = np.array(image.convert("RGBA"))
    assert a.shape == (64, 64, 4) and set(np.unique(a[:, :, 3])) <= {0, 255}
    a[a[:, :, 3] == 0] = 0
    return a


@lru_cache(None)
def png(path):
    return rgba(Image.open(root / (path + ".png")))


def skin(n, b):
    if b in names:
        path = "SpecialFrog/" + n + "/SpecialFrog/" + b
        if not (root / (path + ".png")).exists():
            path = "SpecialFrog/" + b + "/SpecialFrog/" + n
        return png(path)[:, :, None, :]
    a = png("SpecialFrog/" + n + "/" + b)
    variants = [a]
    for t in tones[1:]:
        overlay = png("Trait/SpecialFrog/" + n + "/" + t)
        variants.append(np.where(overlay[:, :, 3:] != 0, overlay, a))
    return np.stack(variants, axis=2)


def source(n):
    gif = Image.open(root / ("SpecialFrog/animations/" + n + "_animation.gif"))
    frames = []
    for frame in ImageSequence.Iterator(gif):
        assert frame.info["duration"] == 80
        a = rgba(frame)
        frames.append(a)
    return frames


original = {n: source(n) for n in names}


def rgb(code):
    return np.array(list(bytes.fromhex(code + "ff")), np.uint8)


def mix(a, b, t):
    return np.rint(a.astype(float) * (1 - t) + b.astype(float) * t).astype("uint8")


def moves(n, base, regular, other):
    # Each output pixel contains all 19 palettes at once, including the untouched natural body.
    frames = original[n]
    cache = {}

    def point(x, y):
        return base[y, x]

    def constant(hex):
        return np.broadcast_to(rgb(hex), base[0, 0].shape)

    outline = point(23, 23)
    if n == "inversedEyes":
        outline = point(25, 20)
    lid = {
        "191b05": outline,
        "323509": point(28, 21),
        "4a4f0e": point(30, 24),
        "4b4f0d": point(23, 22),
        "626912": point(31, 26),
        "7a8316": point(35, 28),
    }
    if n == "thirdEye":
        lid["191b05"] = point(32, 17)
    hand = {
        "003664": point(24, 36),
        "004783": point(22, 35),
        "0058a2": point(25, 41),
        "0079e0": point(23, 44),
        "007ae0": point(25, 39),
        "0089ff": point(24, 35),
        "5db3ff": point(23, 36),
        "000000": constant("000000") * 0,
    }
    throat = {
        "323509": point(21, 30),
        "4a4f0e": point(22, 37),
        "626912": point(20, 35),
        "cfde34": point(25, 31),
        "d5e24e": point(32, 42),
    }
    eye = regular if n == "closedEyes" else base

    def iris(x):
        return eye[20, 32] if 30 <= x <= 35 else eye[23, 26 if x < 32 else 37]

    def white(x):
        return eye[19, 33] if 30 <= x <= 35 else eye[23, 28 if x < 32 else 39]

    inverse = [
        "ab1308",
        "c81609",
        "e5190a",
        "f64336",
        "f75e53",
        "f87970",
        "f9948d",
        "fbafaa",
        "fccac7",
        "fee5e4",
        "ffffff",
    ]

    def color(x, y, c):
        if n == "peace":
            return hand[c]
        if n == "croaking" and y >= 30:
            return throat[c]
        if n == "closedEyes":
            if c in lid:
                return lid[c]
            if other == "inversedEyes":
                return constant("ab1308" if c == "ffffff" else "ffffff")
            a, b = white(x), iris(x)
            return np.where(
                (a == b).all(1, keepdims=True), constant(c), a if c == "ffffff" else b
            )
        if c in lid:
            return lid[c]
        if n == "inversedEyes":
            if c == "f52819":
                return point(26, 23) if other not in names else constant(c)
            idx = inverse.index(c)
            left = x < 32
            samples = (
                [(26, 21), (27, 21), (37, 21), (24, 23), (29, 24)]
                if left
                else [(26, 21), (38, 22), (37, 21), (39, 23), (39, 22)]
            )
            if idx < 5:
                return point(*samples[idx]) if other not in names else constant(c)
            if other in names:
                return constant(c)
            return mix(point(26, 23), constant("ffffff"), (idx - 3) / 7)
        if c in ("c81609", "e5190a", "f52819"):
            return iris(x)
        return white(x)

    for frame in frames:
        key = frame.tobytes()
        if key not in cache:
            y, x = np.where((frame != frames[0]).any(2))
            # The other special eye animation owns the eyes when paired with a croak.
            if n == "croaking" and other in ["closedEyes", "inversedEyes", "thirdEye"]:
                keep = y >= 30
                y, x = y[keep], x[keep]
            colors = [
                color(int(i), int(j), bytes(frame[j, i, :3]).hex())
                for j, i in zip(y, x)
            ]
            cache[key] = (
                y,
                x,
                np.array(colors, dtype=np.uint8).reshape(len(x), base.shape[2], 4),
            )
        yield cache[key]


def animate(n, b):
    base = skin(n, b)
    pair = b in names and b != n
    regular = skin("thirdEye", b) if n == "closedEyes" and not pair else base
    if pair and "closedEyes" in [n, b]:
        regular = (
            skin("peace", "thirdEye")
            if "peace" in (n, b)
            else skin("croaking", "thirdEye")
        )
    tracks = [list(moves(n, base, regular, b))]
    if pair:
        tracks.append(list(moves(b, base, regular, n)))
    if pair and {n, b} == {"closedEyes", "inversedEyes"}:
        # Both animate the same eyes. Play one sequence then the other, resting in the original pose.
        tracks = [tracks[0] + tracks[1]]
    last = None
    frames = []
    for i in range(max(map(len, tracks))):
        pose = base.copy()
        for track in tracks:
            y, x, c = track[i] if i < len(track) else track[0]
            pose[y, x] = c
        if last is not None and np.array_equal(last, pose):
            frames[-1][1] += 80
        else:
            frames.append([pose, 80])
            last = pose
    assert np.array_equal(base, frames[0][0]) and len(frames) > 1
    return frames


def encode(frames):
    # Keep one global palette. Pixels sharing a color in one skin may differ in another.
    colors = {bytes(frames[0][0].shape[2] * 4): 0}
    images = []
    for a, duration in frames:
        assert (a[:, :, 0:1, 3] == a[:, :, :, 3]).all()
        region = np.ascontiguousarray(a[16:48, 16:48])
        pix = region.reshape(1024, -1)
        values = np.fromiter(
            (colors.setdefault(row.tobytes(), len(colors)) for row in pix), np.uint16
        )
        assert len(colors) <= 256
        images.append(
            (Image.frombytes("P", (32, 32), values.astype("uint8").tobytes()), duration)
        )
    table = np.frombuffer(b"".join(colors), np.uint8).reshape(len(colors), -1, 4)
    palettes = [
        np.ascontiguousarray(c[:, :3]).tobytes() for c in table.transpose(1, 0, 2)
    ]
    assert (table[1:, :, 3] == 255).all()
    canvas = Image.new("P", (64, 64))
    canvas.putpalette(palettes[0])
    header, _ = GifImagePlugin.getheader(
        canvas, info={"loop": 0, "transparency": 0, "optimize": False}
    )
    gif = b"".join(header)
    assert gif[13 : 13 + len(palettes[0])] == palettes[0]
    for im, delay in images:
        im.putpalette(palettes[0])
        gif += b"".join(
            GifImagePlugin.getdata(
                im,
                offset=(16, 16),
                duration=delay,
                disposal=2,
                transparency=0,
                optimize=False,
            )
        )
    gif += b";"

    def b64(data):
        return base64.b64encode(data).decode()

    # Store only the palette entries that vary with the overlay.
    changed = [i for i in range(len(colors)) if (table[i] != table[i, 0]).any()]
    result = [b64(gif)]
    if changed:
        result.extend(
            [
                changed,
                b64(
                    np.ascontiguousarray(
                        table[changed, 1:, :3].transpose(1, 0, 2)
                    ).tobytes()
                ),
            ]
        )
    return result


def verify(data, frames):
    gif = bytearray(base64.b64decode(data[0]))
    total = 0
    for k in range(frames[0][0].shape[2]):
        if k and len(data) > 1:
            rgbdata = base64.b64decode(data[2])
            for j, index in enumerate(data[1]):
                p = 3 * ((k - 1) * len(data[1]) + j)
                gif[13 + 3 * index : 16 + 3 * index] = rgbdata[p : p + 3]
        image = Image.open(io.BytesIO(gif))
        assert image.info["loop"] == 0 and image.n_frames == len(frames)
        changed = False
        for idx, (frame, duration) in enumerate(frames):
            image.seek(idx)
            actual = rgba(image)
            assert image.info["duration"] == duration and np.array_equal(
                actual, frame[:, :, k]
            ), (idx, k)
            changed |= not np.array_equal(actual, frames[0][0][:, :, k])
        assert changed
        total += 1
    return total


if __name__ == "__main__":
    count = 0
    for n in names:
        pack = {"tones": tones[1:]}
        for b in bodies + names:
            if (b == n and n != "croaking") or (
                "thirdEye" in (n, b)
                and ("inversedEyes" in (n, b) or "closedEyes" in (n, b))
            ):
                continue
            frames = animate(n, b)
            pack[b] = encode(frames)
            count += verify(pack[b], frames)
        path = Path("morph-gifs") / (n + ".json")
        path.parent.mkdir(exist_ok=True)
        path.write_text(json.dumps(pack, separators=(",", ":")))
        print(n, path.stat().st_size, count, flush=True)
