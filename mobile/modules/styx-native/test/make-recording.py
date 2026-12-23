"""Draws a fake TikTok screen recording (cartoon stickers, no real people) for main.swift.

    pip install pillow && python3 make-recording.py     (needs ffmpeg)

What happens in it:
  0.0 to 2.6 s   the comment list: a chewing face plays, a still cat is half hidden by the comment bar
  3.2 to 5.0 s   scrolled down to the cat; nothing on screen moves, so the video has no frames here
  5.3 to 7.3 s   a spinning star is tapped open
  8.0 to 10 s    scrolled back to the chewing face (must not be saved twice)
"""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

W, H, FPS, SECONDS = 1170, 2532, 30, 10
PANEL, BAR = 812, 2372
HERE = os.path.dirname(os.path.abspath(__file__))
FONT = ImageFont.load_default(size=40)


def rounded(img, r=24):
    big = Image.new("L", (img.width * 2, img.height * 2), 0)
    ImageDraw.Draw(big).rounded_rectangle((0, 0, img.width * 2 - 1, img.height * 2 - 1), r * 2, fill=255)
    return img, big.resize(img.size)


def chewer(t):  # loops every 1.6 s
    a = t / 1.6 * 2 * math.pi
    im = Image.new("RGB", (360, 360), "#5b3fb5"); d = ImageDraw.Draw(im)
    d.rectangle((0, 250, 360, 360), fill="#33265f")
    d.ellipse((60, 40, 300, 320), fill="#ff8fe9")
    look = 14 * math.sin(a)
    for x in (130, 230):
        d.ellipse((x - 26, 110, x + 26, 170), fill="white"); d.ellipse((x - 12 + look, 128, x + 12 + look, 156), fill="#2e2b33")
    gape = 14 + 34 * (0.5 - 0.5 * math.cos(2 * a))
    d.ellipse((180 - 50 + look / 2, 230 - gape / 2, 180 + 50 + look / 2, 230 + gape), fill="#2e2b33")
    return im


def cat():
    im = Image.new("RGB", (270, 360), "#c98a00"); d = ImageDraw.Draw(im)
    d.polygon([(50, 150), (70, 50), (130, 110)], fill="#3a7d1e"); d.polygon([(220, 150), (200, 50), (140, 110)], fill="#3a7d1e")
    d.ellipse((35, 90, 235, 300), fill="#3a7d1e")
    for x in (95, 175): d.ellipse((x - 18, 165, x + 18, 205), fill="#fece00"); d.ellipse((x - 5, 168, x + 5, 202), fill="black")
    d.line((110, 245, 135, 230, 160, 245), fill="black", width=8)
    return im


def star(t):  # loops every 1.2 s
    im = Image.new("RGB", (540, 540), "#1b2a6b"); d = ImageDraw.Draw(im)
    a = t / 1.2 * 2 * math.pi / 5; pts = []
    for i in range(10):
        r = (210 if i % 2 == 0 else 95) + 20 * math.sin(t / 1.2 * 2 * math.pi); b = a + i * math.pi / 5
        pts.append((270 + r * math.sin(b), 270 - r * math.cos(b)))
    d.polygon(pts, fill="#ff7866"); d.ellipse((235, 235, 305, 305), fill="#fece00")
    return im


def ease(x): x = max(0, min(1, x)); return 1 - (1 - x) ** 3


def frame(t):
    paused = 3.2 <= t < 5.0
    im = Image.new("RGB", (W, H), "black"); d = ImageDraw.Draw(im)
    v = 3.2 if paused else t
    d.rectangle((250, 0, 920, PANEL + 60), fill="#3d4f5c"); d.ellipse((480 + 150 * math.sin(v * 2), 250, 700 + 150 * math.sin(v * 2), 470), fill="#d9a066")
    d.rounded_rectangle((0, PANEL, W, H + 60), 40, fill="white")

    scroll = 1000 * (ease((t - 2.6) / 0.6) - ease((t - 7.5) / 0.5))
    rows = Image.new("RGB", (W, BAR - PANEL - 130), "white"); r = ImageDraw.Draw(rows)
    def put(y, picture=None, who="", says=""):
        y -= scroll
        r.ellipse((34, y, 130, y + 96), fill="#7fb2c9"); r.text((168, y), who, font=FONT, fill="#8a8a8e"); r.text((168, y + 52), says, font=FONT, fill="#161823")
        if picture: rows.paste(picture[0], (168, round(y + 120)), picture[1])
        r.text((168, y + (500 if picture else 120)), "2h   Reply", font=FONT, fill="#8a8a8e")
        r.ellipse((1060, y + 40, 1096, y + 76), outline="#8a8a8e", width=4)
    put(40, rounded(chewer(t)), "snack_enjoyer", "me during the meeting")
    put(640, None, "ferryman", "no notes, perfect video")
    put(1090, rounded(cat()), "cat.in.charge", "he knows")
    for i in range(4): put(1700 + i * 260, None, f"someone{i}", "first")
    im.paste(rows, (0, PANEL + 130))
    d.text((470, PANEL + 45), "42 comments", font=FONT, fill="#161823")
    d.line((0, BAR, W, BAR), fill="#e3e3e4", width=2); d.rounded_rectangle((150, BAR + 24, 760, BAR + 110), 43, fill="#f1f1f2")
    d.text((190, BAR + 42), "Add comment...", font=FONT, fill="#8a8a8e")

    up = ease((t - 5.0) / 0.3) - ease((t - 7.3) / 0.2)
    if up > 0:  # the tapped-open sticker's sheet
        y = round(H - (H - 1290) * up)
        d.rounded_rectangle((0, y, W, H + 60), 40, fill="white")
        s = rounded(star(t)); im.paste(s[0], (315, y + 303), s[1])
        d.rounded_rectangle((60, y + 1010, W - 60, y + 1130), 20, fill="#fe2c55")
    return im


def main():
    enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "slow", "-movflags", "+faststart", "-an"]
    tags = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"
    # mpdecimate drops repeated frames: iPhone recordings have no frames while nothing changes either
    full = f"[0]scale=out_color_matrix=bt709,{tags},mpdecimate=max=0:hi=200:lo=100:frac=0.01,split[a][b];[b]scale=590:-2:in_color_matrix=bt709:out_color_matrix=bt709,{tags}[s]"
    p = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-filter_complex", full,
                          "-map", "[a]", "-fps_mode", "vfr", "-crf", "24", *enc, os.path.join(HERE, "recording.mp4"),
                          "-map", "[s]", "-fps_mode", "vfr", "-crf", "30", *enc, os.path.join(HERE, "recording-small.mp4")], stdin=subprocess.PIPE)
    for i in range(FPS * SECONDS): p.stdin.write(frame(i / FPS).tobytes())
    p.stdin.close(); sys.exit(p.wait())


main()
