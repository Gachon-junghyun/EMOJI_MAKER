# 제목 글꼴 줄이기: Jua-Regular.ttf → public/fonts/jua-400.woff2 (자주 쓰는 한글 2,350자 + 자모 + 영문·숫자·문장부호만)
#   python -I tools/make-fonts.py <원본 폴더>     (원본 받는 곳: docs/SOURCES.md 4-2)
#   Jua 는 OFL 에 «예약 글꼴 이름»이 없어 줄인 파일도 같은 이름을 써도 된다.
#   Pretendard 는 «예약 글꼴 이름 Pretendard» 가 있어 직접 줄이지 않고 공식 배포 subset woff2 를 그대로 복사한다.
#   목록에 없는 글자(드문 한글 등)는 브라우저가 다음 글꼴로 대신 그린다.
import sys, os
from fontTools import subset

src = os.path.abspath(sys.argv[1])
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'fonts')
os.makedirs(dst, exist_ok=True)

chars = set(chr(c) for c in range(0x20, 0x7f))
chars |= set('«»·…–—×←→‘’“”。、!?~%°№ㅋㅎㄱㅅㅇㅠㅜ')
chars |= set(chr(c) for c in range(0x3131, 0x3164))  # 한글 자모 (ㅋㅋㅋ, ㄱㅅ 같은 말투 문구)
for hi in range(0xB0, 0xC9):                            # KS X 1001 완성형 한글 2,350자
    for lo in range(0xA1, 0xFF):
        try:
            chars.add(bytes([hi, lo]).decode('euc-kr'))
        except UnicodeDecodeError:
            pass
text = ''.join(sorted(chars))

for name, out in [('Jua-Regular.ttf', 'jua-400.woff2')]:
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    font = subset.load_font(os.path.join(src, name), opts)
    s = subset.Subsetter(opts)
    s.populate(text=text)
    s.subset(font)
    path = os.path.join(dst, out)
    subset.save_font(font, path, opts)
    print(f'{out}: {os.path.getsize(path) // 1024}KB')
