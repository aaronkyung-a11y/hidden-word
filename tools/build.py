import sys, re, os
VER = sys.argv[1]
A = '/home/claude/app/'
src = open(A + 'src/index.src.html', encoding='utf-8').read()
qr = open('/home/claude/vendor/qrcode.min.js', encoding='utf-8').read()
eng = open(A + 'src/engine.js', encoding='utf-8').read()
net = open(A + 'src/net.js', encoding='utf-8').read()
out = src.replace('/*@QR*/', '/* qrcode-generator (MIT) Kazuhiko Arase */\n' + qr).replace('/*@ENGINE*/', eng).replace('/*@NET*/', net).replace('/*@VER*/', VER)
assert '/*@' not in out
open(A + 'index.html', 'w', encoding='utf-8').write(out)
sw = open(A + 'sw.src.js', encoding='utf-8').read().replace('/*@VER*/', VER)
open(A + 'sw.js', 'w', encoding='utf-8').write(sw)
os.makedirs(A + 'versions', exist_ok=True)
open(A + 'versions/hidden-word-v%s.html' % VER, 'w', encoding='utf-8').write(out)
print('built', VER, len(out))
