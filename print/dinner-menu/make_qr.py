# Makes drinks-qr.svg (high error correction, centre cleared for the logo) and ac-logo-ink.png
# uv run --no-project --with segno --with pillow --with numpy python make_qr.py
import segno, numpy as np
from PIL import Image
URL = 'https://www.aryachrista.wedding/menus/drinks'
CLEAR = 11                                  # modules blanked in the middle
q = segno.make(URL, error='h', micro=False, boost_error=False)
m = [list(r) for r in q.matrix]; n = len(m); a = (n - CLEAR) // 2
d = ''.join(f'M{x} {y}h1v1h-1z' for y in range(n) for x in range(n)
            if m[y][x] and not (a <= x < a + CLEAR and a <= y < a + CLEAR))
open('drinks-qr.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{n}" height="{n}" viewBox="0 0 {n} {n}" shape-rendering="crispEdges"><path d="{d}" fill="#000"/></svg>')
g = np.array(Image.open('../../public/ac-logo.png').convert('L')).astype(float)
alpha = np.clip((235 - g) / (235 - 70), 0, 1) * 255   # solid black letterforms
A = Image.fromarray(alpha.astype('uint8')); box = A.point(lambda v: 255 if v > 40 else 0).getbbox()
A = A.crop(box); Image.merge('LA', (Image.new('L', A.size, 0), A)).save('ac-logo-ink.png')
print(q.designator, n, A.size)
