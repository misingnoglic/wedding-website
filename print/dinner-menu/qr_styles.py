# QR style variants as SVG.  python qr_styles.py <outdir> [url]   (url must fit version 5)
import segno, sys, math
URL=sys.argv[2] if len(sys.argv)>2 else 'https://www.aryachrista.wedding/menus/drinks'
q=segno.make(URL,error='h',micro=False,boost_error=False); M=[[bool(v) for v in r] for r in q.matrix]; N=len(M); C=N/2
FIND=[(0,0),(N-7,0),(0,N-7)]; AL=(N-9,N-9)            # version 5: one alignment square, 5x5
def in_find(x,y): return any(fx<=x<fx+7 and fy<=y<fy+7 for fx,fy in FIND)
def in_align(x,y): return AL[0]<=x<AL[0]+5 and AL[1]<=y<AL[1]+5
def rr(x,y,w,h,r): # rounded rect path
    if r<=0: return f'M{x} {y}h{w}v{h}h{-w}z'
    return (f'M{x+r} {y}h{w-2*r}a{r} {r} 0 0 1 {r} {r}v{h-2*r}a{r} {r} 0 0 1 {-r} {r}h{-(w-2*r)}a{r} {r} 0 0 1 {-r} {-r}v{-(h-2*r)}a{r} {r} 0 0 1 {r} {-r}z')
def circ(cx,cy,r): return f'M{cx-r} {cy}a{r} {r} 0 1 0 {2*r} 0a{r} {r} 0 1 0 {-2*r} 0z'
def make(name,mod='square',finder='square',center='square',ink='#000',ring=False):
    def cleared(x,y):
        if center=='circle': return math.hypot(x+.5-C,y+.5-C)<6.4
        return abs(x+.5-C)<5.5 and abs(y+.5-C)<5.5
    def dark(x,y): return 0<=x<N and 0<=y<N and M[y][x] and not cleared(x,y)
    styled=finder=='round'
    def body(x,y): return dark(x,y) and not in_find(x,y) and not (styled and in_align(x,y))
    d=[]
    for y in range(N):
        for x in range(N):
            if body(x,y):
                if mod=='square': d.append(rr(x,y,1,1,0))
                elif mod=='dot': d.append(circ(x+.5,y+.5,.46))
                elif mod=='flow':
                    u,dn,l,r=body(x,y-1),body(x,y+1),body(x-1,y),body(x+1,y); R=.5
                    tl,tr,br,bl=[0 if (a or b) else R for a,b in ((u,l),(u,r),(dn,r),(dn,l))]
                    d.append(f'M{x+tl} {y}H{x+1-tr}'+(f'A{tr} {tr} 0 0 1 {x+1} {y+tr}' if tr else '')+f'V{y+1-br}'+(f'A{br} {br} 0 0 1 {x+1-br} {y+1}' if br else '')+f'H{x+bl}'+(f'A{bl} {bl} 0 0 1 {x} {y+1-bl}' if bl else '')+f'V{y+tl}'+(f'A{tl} {tl} 0 0 1 {x+tl} {y}' if tl else '')+'z')
            elif mod=='flow' and not in_find(x,y) and not cleared(x,y):
                f=.32  # soften inner corners
                for dx,dy in ((-1,-1),(1,-1),(1,1),(-1,1)):
                    if body(x+dx,y) and body(x,y+dy) and body(x+dx,y+dy):
                        cx=x+(dx>0); cy=y+(dy>0); s=1 if dx*dy>0 else 0
                        d.append(f'M{cx} {cy}L{cx-dx*f} {cy}A{f} {f} 0 0 {0 if dx*dy>0 else 1} {cx} {cy-dy*f}z')
    nb=len(d)
    for fx,fy in FIND:
        if styled: d+= [rr(fx,fy,7,7,2.2)+rr(fx+1,fy+1,5,5,1.4), circ(fx+3.5,fy+3.5,1.55)]
        else: d+= [rr(fx,fy,7,7,0)+rr(fx+1,fy+1,5,5,0), rr(fx+2,fy+2,3,3,0)]
    if styled: ax,ay=AL; d+=[rr(ax,ay,5,5,1.5)+rr(ax+1,ay+1,3,3,.8), circ(ax+2.5,ay+2.5,.55)]
    # even-odd per element so finder holes stay open and overlapping shapes don't cancel
    paths=f'<path d="{"".join(d[:nb])}" fill="{ink}"/>'   # one path: no seams between modules
    paths+=''.join(f'<path d="{p}" fill="{ink}" fill-rule="evenodd"/>' for p in d[nb:])
    if ring: paths+=f'<circle cx="{C}" cy="{C}" r="5.15" fill="none" stroke="{ink}" stroke-width="0.22"/>'
    open(f'{sys.argv[1]}/{name}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{N}" height="{N}" viewBox="0 0 {N} {N}">{paths}</svg>')
make('s0'); make('s1',mod='dot'); make('s2',finder='round'); make('s3',mod='flow')
make('s4',center='circle',ring=True); make('s6',ink='#353535')
make('s124',mod='dot',finder='round',center='circle',ring=True)
