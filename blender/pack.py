"""렌더 → 게임용 WebP. 사용: python pack.py 렌더폴더 내보낼폴더
fruit_N.webp = 얼굴 없는 몸, face_N.webp = 표정 7개를 가로로 이은 조각 (자리는 game.js 의 FB 와 같아야 함)"""
import sys, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops
SRC, DST = sys.argv[1:3]; U = 640 / 3; X, Y, W, H = -.92, -.56, 1.84, 1.2
MOODS = ["normal", "joy", "worry", "dizzy", "held", "pal", "blink"]
box = [round(320 + X * U), round(320 + Y * U), round(320 + (X + W) * U), round(320 + (Y + H) * U)]; w, h = box[2] - box[0], box[3] - box[1]
mask = Image.new("L", (w, h), 0); ImageDraw.Draw(mask).rounded_rectangle((16, 16, w - 17, h - 17), 60, fill=255); mask = mask.filter(ImageFilter.GaussianBlur(7))
for i in range(12):   # 11 = 밤송이
    if not os.path.exists(f"{SRC}/fruit_{i}.png"): continue
    k = 400 / 640 if i < 5 or i == 11 else 1; q = (round(w * k), round(h * k))
    Image.open(f"{SRC}/fruit_{i}.png").convert("RGBA").resize((round(640 * k),) * 2, Image.LANCZOS).save(f"{DST}/fruit_{i}.webp", quality=88, method=6)
    out = Image.new("RGBA", (q[0] * 7, q[1]))
    for j, m in enumerate(MOODS):
        c = Image.open(f"{SRC}/face_{i}_{m}.png").convert("RGBA").crop(box); c.putalpha(ImageChops.multiply(c.getchannel("A"), mask)); out.paste(c.resize(q, Image.LANCZOS), (q[0] * j, 0))
    out.save(f"{DST}/face_{i}.webp", quality=88, method=6)
