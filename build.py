"""Bundle src/ into one self-contained page.

    python3 build.py           -> public/index.html   (what Cloudflare Pages serves)
    python3 build.py --test    -> dist/test.html      (adds the test hook window.__kz)
"""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
test = '--test' in sys.argv


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


html = read('src', 'index.html')
js = "(() => {\n'use strict';\n" + read('public', 'haptic.js') + "\n" + read('src', 'engine.js') + "\n" + read('src', 'brush.js') + "\n" + read('src', 'brush2.js') + "\n" + read('src', 'encode.js') + "\n" + read('src', 'timelapse.js') + "\n" + read('src', 'sample.js') + "\n" + read('src', 'app.js') + "\n})();"
js = js.replace('/*__TEST__*/', read('test', 'hook.js') if test else '')
# {{IMG:name}} -> src/img/name.webp as a data URI
import base64, re


def img(m):
    with open(os.path.join(ROOT, 'src', 'img', m.group(1) + '.webp'), 'rb') as f:
        return 'data:image/webp;base64,' + base64.b64encode(f.read()).decode()


IMG = re.compile(r'\{\{IMG:([\w-]+)\}\}')
js, html = IMG.sub(img, js), IMG.sub(img, html)
marker = '{\n/*__SCRIPT__*/\n}'
assert marker in html, 'script placeholder missing in src/index.html'
html = html.replace(marker, js)

# version stamp shown at the bottom of the ⋯ menu (to tell whether a phone has the latest build)
import datetime, subprocess
try:
    rev = subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], cwd=ROOT, capture_output=True, text=True).stdout.strip()
except Exception:
    rev = ''
jst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime('%m/%d %H:%M')
html = html.replace('__BUILD__', f'{jst}' + (f' · {rev}' if rev else ''))

out = os.path.join(ROOT, 'dist' if test else 'public', 'test.html' if test else 'index.html')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    f.write(html)
print(os.path.relpath(out, ROOT), len(html.encode('utf-8')), 'bytes')
