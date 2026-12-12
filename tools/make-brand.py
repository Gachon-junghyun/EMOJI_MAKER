# 서비스 그림 만들기: python tools/make-brand.py
#   재료: .ref/brand/mascot.png (1024px 투명, 말풍선 뒤에서 빼꼼 내다보는 하얀 말랑이 — Gemini 로 만든 AI 그림, git 제외)
#   만드는 것 (public/):
#     favicon.ico (16·32·48) · favicon-32.png  — 머리 + 말풍선 윗부분만 잘라, 크기마다 윤곽선·눈을 굵혀 줄인다
#     brand-mark.png (72px, 화면 머리에 24px 로)   — 같은 잘라 낸 모양
#     apple-touch-icon.png (180) · icon-192.png · icon-512.png (maskable) — 남색 #4553d0 바탕 + 마스코트 전체
#     img/mascot-512.png — 링크 미리보기(og.png) 를 만들 때 쓰는 원본 줄인 것
#   og.png (1200x630) 은 글자를 코드로 그려야 해서 tools/make-og.js (Chrome 9230 캡처) 가 만든다.
from PIL import Image, ImageFilter, ImageDraw
import os

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(ROOT, '.ref', 'brand', 'mascot.png')
PUB = os.path.join(ROOT, 'public')
NAVY = (0x45, 0x53, 0xd0, 255)
INK = (0x1d, 0x20, 0x45, 255)

src = Image.open(SRC).convert('RGBA')
W, H = src.size
alpha = src.getchannel('A')
lum = src.convert('L')
# 진한 선·눈: 불투명하고 어두운 픽셀
px_l, px_a = lum.load(), alpha.load()
dark = Image.new('L', (W, H), 0)
dk = dark.load()
for y in range(H):
    for x in range(W):
        if px_a[x, y] > 128 and px_l[x, y] < 110:
            dk[x, y] = 255


def redraw(box, line_px):
    """box 부분을 잘라, 어두운 선을 line_px(원본 픽셀 기준 굵기)로 굵혀 다시 그린 RGBA (흰 몸 + 남색 선)"""
    a = alpha.crop(box)
    d = dark.crop(box)
    grow = max(1, int(line_px) | 1)
    if grow > 1:
        d = d.filter(ImageFilter.MaxFilter(grow))
        # 실루엣 바깥으로도 선이 나가게 (윤곽선이 가장자리에서 얇아지지 않게)
        a = a.filter(ImageFilter.MaxFilter(grow))
    w, h = a.size
    body = Image.new('RGBA', (w, h), (255, 255, 255, 0))
    white = Image.new('RGBA', (w, h), (255, 255, 255, 255))
    ink = Image.new('RGBA', (w, h), INK)
    body = Image.composite(white, body, a)
    body.alpha_composite(src.crop(box))  # 볼터치 등 원래 색은 그대로
    body = Image.composite(ink, body, d)
    return body


# 작은 아이콘: 머리(원본에서 잘라 냄, 선을 굵힘) + 그 아래 납작한 말풍선(코드로, 굵은 선·왼쪽 아래 꼬리).
# 원본 비율 그대로 16px 로 줄이면 말풍선 양옆·꼬리가 잘리거나 1px 도 안 돼서 흰 덩어리가 되므로 말풍선만 납작하게 다시 그린다.
HEAD = (168, 30, 856, 432)  # 머리 꼭대기 ~ 말풍선 윗선 바로 위 (손 위쪽 반 포함)
R = 512                      # 그리는 크기 (마지막에 줄인다)


def small(size):
    line = R / size * 1.25                       # 결과에서 약 1.25px 선
    head = redraw(HEAD, line * (HEAD[2] - HEAD[0]) / (R * 0.80))
    hw = round(R * 0.80); hh = round(head.size[1] * hw / head.size[0])
    head = head.resize((hw, hh), Image.LANCZOS)
    im = Image.new('RGBA', (R, R), (0, 0, 0, 0))
    top = round(R * 0.03)
    by0 = top + hh - round(line * 0.6)           # 말풍선 윗선 = 머리 아랫단
    by1 = round(R * 0.86)
    lw = max(2, round(line))
    pad = lw // 2 + 2
    d = ImageDraw.Draw(im)
    # 꼬리 (왼쪽 아래)
    tail = [(R * 0.20, by1 - lw), (R * 0.16, R - pad - 2), (R * 0.40, by1 - lw)]
    d.polygon(tail, fill=INK)
    d.rounded_rectangle((pad, by0, R - pad, by1), radius=round((by1 - by0) * 0.42), fill=(255, 255, 255, 255), outline=INK, width=lw)
    inner = [(R * 0.20 + lw * 0.9, by1 - lw * 1.6), (R * 0.17 + lw * 0.5, R - pad - 2 - lw * 2.2), (R * 0.40 - lw * 1.2, by1 - lw * 1.6)]
    d.polygon(inner, fill=(255, 255, 255, 255))
    im.alpha_composite(head, ((R - hw) // 2, top))
    return im.resize((size, size), Image.LANCZOS)


# 16px: 줄이면 선이 회색으로 번져 얼굴이 뭉개진다(확대해 확인함) → 마스코트를 보고 한 칸씩 찍은 픽셀 그림.
#   # 남색 선 · o 흰 몸 · p 볼터치 · . 투명
PIX16 = [
    '................',
    '.....######.....',
    '...##oooooo##...',
    '..#oooooooooo#..',
    '..#oooooooooo#..',
    '..#oo#oooo#oo#..',
    '..#opoooooopo#..',
    '.##oooooooooo##.',
    '#oo##########oo#',
    '#oooooooooooooo#',
    '#oooooooooooooo#',
    '#oooooooooooooo#',
    '.##oo#########..',
    '..#o#...........',
    '..##............',
    '................',
]


def pixel16():
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    col = {'#': INK, 'o': (255, 255, 255, 255), 'p': (0xf4, 0xa0, 0xaa, 255)}
    for y, row in enumerate(PIX16):
        for x, ch in enumerate(row):
            if ch in col: im.putpixel((x, y), col[ch])
    return im


icons = {16: pixel16(), 32: small(32), 48: small(48)}
icons[32].save(os.path.join(PUB, 'favicon-32.png'))
icons[48].save(os.path.join(PUB, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)], append_images=[icons[16], icons[32]])
small(72).save(os.path.join(PUB, 'brand-mark.png'))

# 확대 확인용 (로컬 out/, git 제외)
os.makedirs(os.path.join(ROOT, 'out', 'brand'), exist_ok=True)
for s, im in icons.items():
    bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
    bg.resize((s * 16, s * 16), Image.NEAREST).save(os.path.join(ROOT, 'out', 'brand', f'zoom-{s}-light.png'))
    bg = Image.new('RGBA', im.size, (0x20, 0x21, 0x24, 255)); bg.alpha_composite(im)
    bg.resize((s * 16, s * 16), Image.NEAREST).save(os.path.join(ROOT, 'out', 'brand', f'zoom-{s}-dark.png'))


def app_icon(size, content, round_corners=False):
    """남색 바탕 정사각형 + 마스코트 전체를 content 비율 안에 가운데"""
    full_box = (44, 36, 980, 989)
    line = max(1, round((936 / (size * content)) * 1.6))  # 결과에서 약 1.6px 선
    m = redraw(full_box, line if size < 300 else 1)
    k = size * content / max(m.size)
    m = m.resize((round(m.size[0] * k), round(m.size[1] * k)), Image.LANCZOS)
    bg = Image.new('RGBA', (size, size), NAVY)
    bg.alpha_composite(m, ((size - m.size[0]) // 2, (size - m.size[1]) // 2 + round(size * 0.01)))
    return bg


# apple-touch-icon: iOS 가 모서리를 둥글게 자르므로 꽉 찬 정사각형 (투명 금지)
app_icon(180, 0.74).convert('RGB').save(os.path.join(PUB, 'apple-touch-icon.png'))
# manifest: maskable 안전 영역(가운데 지름 80% 원) 안에 들도록 마스코트를 58% 로
app_icon(192, 0.58).convert('RGB').save(os.path.join(PUB, 'icon-192.png'))
app_icon(512, 0.58).convert('RGB').save(os.path.join(PUB, 'icon-512.png'))
src.crop((44, 36, 980, 989)).resize((502, 512), Image.LANCZOS).save(os.path.join(PUB, 'img', 'mascot-512.png'))

print('ok')
