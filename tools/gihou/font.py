# 見出しと引用の明朝を、使う字だけに絞って docs/gihou/mincho.woff2 に出す。通信なしでも縦書きの字形を保つため。
# 使い方: python3 tools/gihou/font.py ShipporiMinchoB1_600SemiBold.ttf （pip install fonttools brotli。書体は SIL OFL 1.1）
import sys, glob, subprocess
chars = set(chr(c) for c in range(0x20, 0x7f))
for row in range(0x21, 0x50):            # JIS X 0208 の記号・かな・第1水準漢字
    for cell in range(0x21, 0x7f):
        try: chars.add(bytes([row + 0x80, cell + 0x80]).decode('euc_jp'))
        except UnicodeDecodeError: pass
for f in glob.glob('docs/gihou/**/*.js', recursive=True) + ['docs/gihou/index.html']: chars |= set(open(f, encoding='utf8').read())
open('/tmp/gihou-chars.txt', 'w').write(''.join(sorted(chars)))
subprocess.run(['pyftsubset', sys.argv[1], '--text-file=/tmp/gihou-chars.txt', '--flavor=woff2', '--layout-features=*', '--output-file=docs/gihou/mincho.woff2'], check=True)
