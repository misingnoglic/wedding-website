# Adds an "m" drawn from the invitation's own Canela "n" (same stems, arches and feet) as a separate font.
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.boundsPen import BoundsPen
src=TTFont('fonts/CanelaTrial-LightItalic-subset.otf'); gs=src.getGlyphSet(); order=src.getGlyphOrder()+['m']
D=269
def s(*pts): return tuple((x+D,y) for x,y in pts)
M=[('moveTo',s((289,-9))),('lineTo',s((424,6))),('lineTo',s((424,8))),('curveTo',s((369,16),(371,46),(389,127))),
 ('lineTo',s((437,345))),('curveTo',s((457,439),(426,491),(369,491))),('curveTo',s((282,491),(199,376),(140,234))),
 ('lineTo',((437,345),)),('curveTo',((457,439),(426,491),(369,491))),('curveTo',((282,491),(199,376),(140,234))),
 ('lineTo',((197,496),)),('lineTo',((72,455),)),('lineTo',((72,453),)),('curveTo',((94,431),(106,389),(91,321))),
 ('lineTo',((60,174),)),('curveTo',((44,96),(34,48),(6,2))),('lineTo',((6,0),)),('lineTo',((116,0),)),('lineTo',((116,2),)),
 ('curveTo',((106,42),(110,79),(122,134))),('lineTo',((128,163),)),('curveTo',((209,350),(276,434),(330,434))),('curveTo',((369,434),(378,393),(367,344))),
 ('lineTo',s((60,174))),('curveTo',s((44,96),(34,48),(6,2))),('lineTo',s((6,0))),('lineTo',s((116,0))),('lineTo',s((116,2))),
 ('curveTo',s((106,42),(110,79),(122,134))),('lineTo',s((128,163))),('curveTo',s((209,350),(276,434),(330,434))),('curveTo',s((369,434),(378,393),(367,344))),('closePath',())]
chars={};m={}
for g in order:
    rp=RecordingPen()
    if g=='m': rp.value=M; w=482+D
    else: gs[g].draw(rp); w=src['hmtx'][g][0]
    p=T2CharStringPen(w,None); rp.replay(p); chars[g]=p.getCharString()
    bp=BoundsPen(None); rp.replay(bp); m[g]=(w,round(bp.bounds[0]) if bp.bounds else 0)
cm=dict(src.getBestCmap()); cm[ord('m')]='m'; fam='Invite Canela Plus'; ps='InviteCanelaPlus-Regular'
fb=FontBuilder(1000,isTTF=False); fb.setupGlyphOrder(order); fb.setupCharacterMap(cm); fb.setupCFF(ps,{'FullName':fam},chars,{})
fb.setupHorizontalMetrics(m); fb.setupHorizontalHeader(ascent=779,descent=-225)
fb.setupNameTable({'familyName':fam,'styleName':'Regular','psName':ps})
fb.setupOS2(sTypoAscender=779,sTypoDescender=-225,usWinAscent=779,usWinDescent=225,sCapHeight=732,sxHeight=476,usWeightClass=400); fb.setupPost(); fb.save('fonts/InviteCanelaPlus.otf')
