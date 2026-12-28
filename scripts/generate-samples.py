import math
import os
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Deterministic so regenerated assets are stable.
random.seed(42)

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "samples")
os.makedirs(OUT, exist_ok=True)

def lerp(a,b,t): return a + (b-a)*t
def lerp_color(c1,c2,t): return tuple(int(lerp(c1[i],c2[i],t)) for i in range(3))

def vertical_gradient(size, top, bottom):
    w,h=size
    img=Image.new('RGB',size,top)
    px=img.load()
    for y in range(h):
        c=lerp_color(top,bottom,y/(h-1))
        for x in range(w): px[x,y]=c
    return img

def radial_glow(base, center, radius, color, alpha=0.6):
    w,h=base.size
    layer=Image.new('RGBA',base.size,(0,0,0,0))
    px=layer.load()
    cx,cy=center
    for y in range(max(0,int(cy-radius)), min(h,int(cy+radius))):
        for x in range(max(0,int(cx-radius)), min(w,int(cx+radius))):
            d=math.hypot(x-cx,y-cy)
            if d<=radius:
                t=(1-d/radius)
                a=int(255*alpha*(t*t))
                px[x,y]=(color[0],color[1],color[2],a)
    base.paste(Image.alpha_composite(Image.new('RGBA',base.size,(0,0,0,0)),layer), (0,0), layer)
    return base

def add_noise(img, amount=18):
    w,h=img.size
    px=img.load()
    for y in range(h):
        for x in range(w):
            n=random.randint(-amount,amount)
            r,g,b=px[x,y][:3]
            px[x,y]=(max(0,min(255,r+n)),max(0,min(255,g+n)),max(0,min(255,b+n)))
    return img

def draw_mountains(draw, w,h, peaks, color, y_base):
    pts=[(0,h),(0,y_base)]
    for i,(px,py) in enumerate(peaks):
        pts.append((int(px*w), int(py*h)))
    pts += [(w,y_base),(w,h)]
    draw.polygon(pts, fill=color)

def draw_cloud(draw, cx,cy,scale,color):
    for ox,oy,rx,ry in [(-40,0,70,28),(-5,-12,60,34),(40,2,65,26),(10,10,55,22)]:
        draw.ellipse([cx+ox*scale-rx*scale, cy+oy*scale-ry*scale, cx+ox*scale+rx*scale, cy+oy*scale+ry*scale], fill=color)

def save(img, name, quality=78, max_w=1280):
    w,h=img.size
    if w>max_w:
        nh=int(h*max_w/w)
        img=img.resize((max_w,nh), Image.LANCZOS)
    img=img.convert('RGB')
    path=os.path.join(OUT,name)
    img.save(path, 'JPEG', quality=quality, optimize=True, progressive=True)
    size=os.path.getsize(path)
    # reduce if too big
    q=quality
    while size>200*1024 and q>40:
        q-=8
        img.save(path,'JPEG',quality=q,optimize=True,progressive=True)
        size=os.path.getsize(path)
    # if still too big, shrink
    while size>200*1024 and img.size[0]>640:
        w,h=img.size
        img=img.resize((int(w*0.85), int(h*0.85)), Image.LANCZOS)
        img.save(path,'JPEG',quality=68,optimize=True,progressive=True)
        size=os.path.getsize(path)
    print(f'{name}: {img.size[0]}x{img.size[1]} {size//1024}KB')


def ghibli():
    w,h=1200,760
    img=vertical_gradient((w,h),(102,168,214),(242,222,178))
    # sun glow
    img=radial_glow(img,(int(w*0.72),int(h*0.30)),240,(255,232,160),0.7)
    d=ImageDraw.Draw(img,'RGBA')
    # clouds
    for cx,cy,s in [(200,150,1.1),(520,110,0.85),(950,165,0.95),(760,220,0.6)]:
        draw_cloud(d,cx,cy,s,(255,250,238,175))
    # distant hills
    draw_mountains(d,w,h,[(0.0,0.60),(0.18,0.50),(0.36,0.57),(0.55,0.44),(0.75,0.55),(0.92,0.47),(1.0,0.55)],(110,150,148,255),0.75)
    draw_mountains(d,w,h,[(0.0,0.68),(0.22,0.60),(0.42,0.67),(0.64,0.56),(0.84,0.65),(1.0,0.60)],(78,132,116,255),0.85)
    # meadow
    d.polygon([(0,int(h*0.76)),(w,int(h*0.72)),(w,h),(0,h)],fill=(120,168,92,255))
    d.polygon([(0,int(h*0.86)),(int(w*0.45),int(h*0.78)),(w,int(h*0.84)),(w,h),(0,h)],fill=(94,144,78,255))
    # winding path
    d.polygon([(int(w*0.48),int(h*0.78)),(int(w*0.54),int(h*0.78)),(int(w*0.72),h),(int(w*0.42),h)],fill=(214,192,146,220))
    # trees
    for tx,ty,s in [(140,0.68,1.0),(240,0.72,0.75),(1010,0.68,1.15),(1110,0.75,0.8),(360,0.74,0.55)]:
        x,y=int(tx),int(ty*h)
        d.rectangle([x-8*s,y,x+8*s,y+95*s],fill=(92,68,52,255))
        for ox,oy,r in [(-32,-95,52),(24,-108,56),(0,-140,60),(-12,-80,45)]:
            d.ellipse([x+(ox-r)*s,y+(oy-r)*s,x+(ox+r)*s,y+(oy+r)*s],fill=random.choice([(62,118,78,255),(78,138,84,255),(50,104,74,255)]))
    # tiny cottage
    cx,cy=int(w*0.58),int(h*0.73)
    d.rectangle([cx-34,cy-36,cx+34,cy+12],fill=(236,222,196,255))
    d.polygon([(cx-44,cy-36),(cx,cy-70),(cx+44,cy-36)],fill=(168,88,66,255))
    d.rectangle([cx-8,cy-16,cx+8,cy+12],fill=(100,70,54,255))
    d.rectangle([cx-26,cy-24,cx-14,cy-12],fill=(255,214,120,255))
    # flowers
    for _ in range(90):
        fx=random.randint(0,w-1); fy=random.randint(int(h*0.80),h-1)
        c=random.choice([(255,232,150,220),(255,180,190,220),(250,248,235,220)])
        d.ellipse([fx-2,fy-2,fx+2,fy+2],fill=c)
    img=img.filter(ImageFilter.GaussianBlur(0.5))
    add_noise(img,4)
    save(img,'ghibli-landscape.jpg')

def cinematic_portrait():
    w,h=720,1020
    img=vertical_gradient((w,h),(28,38,48),(78,54,42))
    img=radial_glow(img,(int(w*0.76),int(h*0.28)),380,(240,166,92),0.45)
    d=ImageDraw.Draw(img,'RGBA')
    # back rim glow oval
    d.ellipse([w*0.14,h*0.18,w*0.86,h*0.94],fill=(34,44,52,120))
    # shoulders
    d.polygon([(int(w*0.10),h),(int(w*0.22),int(h*0.76)),(int(w*0.44),int(h*0.69)),(int(w*0.62),int(h*0.69)),(int(w*0.82),int(h*0.76)),(int(w*0.94),h)],fill=(24,28,34,255))
    # neck
    d.polygon([(int(w*0.43),int(h*0.58)),(int(w*0.59),int(h*0.58)),(int(w*0.61),int(h*0.72)),(int(w*0.41),int(h*0.72))],fill=(176,124,96,255))
    # face silhouette
    d.ellipse([int(w*0.30),int(h*0.27),int(w*0.72),int(h*0.63)],fill=(198,142,110,255))
    # hair mass (shadow side)
    d.ellipse([int(w*0.25),int(h*0.22),int(w*0.75),int(h*0.50)],fill=(32,26,26,255))
    d.polygon([(int(w*0.26),int(h*0.34)),(int(w*0.28),int(h*0.62)),(int(w*0.36),int(h*0.65)),(int(w*0.33),int(h*0.35))],fill=(32,26,26,255))
    d.polygon([(int(w*0.69),int(h*0.33)),(int(w*0.73),int(h*0.60)),(int(w*0.66),int(h*0.62)),(int(w*0.65),int(h*0.35))],fill=(32,26,26,255))
    # light side highlight
    d.ellipse([int(w*0.47),int(h*0.30),int(w*0.70),int(h*0.60)],fill=(232,176,132,110))
    # subtle features
    d.ellipse([int(w*0.55),int(h*0.44),int(w*0.59),int(h*0.452)],fill=(44,34,32,220))
    d.arc([int(w*0.53),int(h*0.50),int(w*0.63),int(h*0.545)],start=200,end=340,fill=(110,64,54,190),width=3)
    # rim light
    d.arc([int(w*0.27),int(h*0.22),int(w*0.74),int(h*0.65)],start=300,end=40,fill=(255,198,128,180),width=5)
    img=img.filter(ImageFilter.GaussianBlur(1.0))
    add_noise(img,6)
    save(img,'cinematic-portrait.jpg')

def retro_90s():
    w,h=1200,760
    img=vertical_gradient((w,h),(232,186,132),(122,158,178))
    img=radial_glow(img,(int(w*0.30),int(h*0.26)),300,(255,224,150),0.65)
    d=ImageDraw.Draw(img,'RGBA')
    # boardwalk perspective
    d.polygon([(0,int(h*0.62)),(w,int(h*0.62)),(w,h),(0,h)],fill=(178,132,96,255))
    for i in range(14):
        y=int(h*0.64 + (i/14)**1.7*h*0.36)
        d.line([(0,y),(w,y)],fill=(130,94,68,120),width=2)
    # ocean
    d.rectangle([0,int(h*0.48),w,int(h*0.62)],fill=(88,138,158,255))
    for _ in range(50):
        yy=random.randint(int(h*0.49),int(h*0.61))
        xx=random.randint(0,w)
        d.line([(xx,yy),(xx+random.randint(20,100),yy)],fill=(236,218,182,90),width=2)
    # sun haze
    d.ellipse([int(w*0.22),int(h*0.18),int(w*0.38),int(h*0.36)],fill=(255,236,178,190))
    # pier silhouette
    d.rectangle([int(w*0.58),int(h*0.46),int(w*0.98),int(h*0.51)],fill=(96,74,62,255))
    for x in range(int(w*0.60),int(w*0.98),44):
        d.rectangle([x,int(h*0.50),x+6,int(h*0.66)],fill=(82,62,52,255))
    # palm silhouette left
    px,py=int(w*0.13),int(h*0.62)
    d.line([(px,py),(px+20,int(h*0.24))],fill=(70,52,44,255),width=12)
    for ang in range(-160,-10,25):
        a=math.radians(ang)
        d.line([(px+20,int(h*0.24)),(px+20+int(110*math.cos(a)),int(h*0.24)+int(70*math.sin(a)))],fill=(64,58,46,255),width=9)
    # light leak
    leak=Image.new('RGBA',(w,h),(0,0,0,0))
    ld=ImageDraw.Draw(leak)
    ld.rectangle([int(w*0.86),0,w,h],fill=(255,128,72,90))
    leak=leak.filter(ImageFilter.GaussianBlur(70))
    img=Image.alpha_composite(img.convert('RGBA'),leak).convert('RGB')
    add_noise(img,14)
    save(img,'retro-90s.jpg')

def futuristic_city():
    w,h=1200,760
    img=vertical_gradient((w,h),(36,32,66),(242,138,92))
    img=radial_glow(img,(int(w*0.62),int(h*0.58)),320,(255,188,110),0.65)
    d=ImageDraw.Draw(img,'RGBA')
    # sun disc
    d.ellipse([int(w*0.56),int(h*0.42),int(w*0.72),int(h*0.62)],fill=(255,214,140,210))
    # far towers
    for i in range(26):
        bw=random.randint(34,86); bh=random.randint(150,360)
        x=int(i*w/26)+random.randint(-10,10); y=int(h*0.72)-bh
        c=(58,52,88,230)
        d.rectangle([x,y,x+bw,int(h*0.72)],fill=c)
        d.polygon([(x,y),(x+bw//2,y-35),(x+bw,y)],fill=c)
        for wy in range(y+16,int(h*0.70),18):
            for wx in range(x+8,x+bw-8,14):
                if random.random()<0.55:
                    d.rectangle([wx,wy,wx+5,wy+8],fill=(255,204,136,random.randint(70,190)))
    # foreground towers
    for x,bw,bh,c in [(40,110,430,(26,26,48,255)),(190,90,350,(32,30,54,255)),(930,120,470,(24,24,44,255)),(1080,100,380,(30,28,50,255))]:
        y=int(h*0.82)-bh
        d.polygon([(x,y+20),(x+bw//2,y),(x+bw,y+20),(x+bw,h),(x,h)],fill=c)
        for wy in range(y+40,h-30,22):
            for wx in range(x+14,x+bw-14,18):
                if random.random()<0.4:
                    d.rectangle([wx,wy,wx+7,wy+10],fill=(120,220,240,random.randint(50,150)))
    # ground reflection
    d.rectangle([0,int(h*0.82),w,h],fill=(22,24,42,255))
    for _ in range(80):
        rx=random.randint(0,w); ry=random.randint(int(h*0.83),h-1)
        d.line([(rx,ry),(rx+random.randint(10,40),ry)],fill=random.choice([(255,170,100,80),(110,210,235,70)]),width=2)
    # sky streaks
    for _ in range(25):
        sx=random.randint(0,w); sy=random.randint(20,int(h*0.35))
        d.line([(sx,sy),(sx+random.randint(40,160),sy+random.randint(-10,10))],fill=(255,220,190,45),width=2)
    img=img.filter(ImageFilter.GaussianBlur(0.4))
    add_noise(img,5)
    save(img,'futuristic-city.jpg')

def product_photo():
    w,h=900,900
    img=vertical_gradient((w,h),(236,228,216),(198,186,172))
    d=ImageDraw.Draw(img,'RGBA')
    # pedestal
    d.ellipse([150,690,750,790],fill=(168,156,142,255))
    d.rectangle([150,690,750,760],fill=(206,196,184,255))
    d.ellipse([150,660,750,760],fill=(222,214,202,255))
    # bottle shadow
    d.ellipse([320,672,600,715],fill=(120,108,96,90))
    # bottle body
    d.rounded_rectangle([350,360,560,690],radius=42,fill=(232,216,196,255),outline=(178,160,140,255),width=3)
    # inner amber glass
    d.rounded_rectangle([372,430,538,668],radius=30,fill=(208,156,96,255))
    d.rounded_rectangle([380,438,528,660],radius=26,fill=(226,178,114,160))
    # neck and cap
    d.rectangle([418,300,492,368],fill=(216,198,176,255))
    d.rounded_rectangle([404,240,506,310],radius=10,fill=(58,52,48,255))
    d.rectangle([412,250,424,300],fill=(110,98,88,140))
    # label
    d.rounded_rectangle([390,490,520,590],radius=6,fill=(246,240,230,255))
    d.line([(420,520),(490,520)],fill=(70,60,52,255),width=3)
    d.line([(432,545),(478,545)],fill=(120,104,90,255),width=2)
    # specular highlight
    d.rounded_rectangle([366,395,382,650],radius=8,fill=(255,255,255,130))
    # soft light
    img=img.filter(ImageFilter.GaussianBlur(0.6))
    add_noise(img,3)
    save(img,'product-photo.jpg')

def logo_minimal():
    w,h=900,900
    img=Image.new('RGB',(w,h),(246,240,230))
    d=ImageDraw.Draw(img,'RGBA')
    # two overlapping arcs forming abstract flame
    d.pieslice([255,170,620,610],start=200,end=340,fill=(218,112,54,235))
    d.pieslice([310,270,650,690],start=190,end=350,fill=(38,34,32,235))
    d.ellipse([415,360,545,500],fill=(246,240,230,255))
    d.polygon([(450,120),(520,290),(430,260)],fill=(248,184,86,235))
    img=img.filter(ImageFilter.GaussianBlur(0.4))
    save(img,'logo-minimal.jpg',quality=85)

def ad_poster():
    w,h=720,1080
    img=vertical_gradient((w,h),(240,164,96),(206,104,52))
    d=ImageDraw.Draw(img,'RGBA')
    # big cream arch
    d.pieslice([80,140,640,700],start=180,end=360,fill=(248,236,214,255))
    d.rectangle([80,420,640,860],fill=(248,236,214,255))
    # coffee cup silhouette
    d.rounded_rectangle([250,470,470,700],radius=28,fill=(52,40,34,255))
    d.ellipse([250,445,470,500],fill=(112,78,56,255))
    d.arc([440,510,540,620],start=270,end=90,fill=(52,40,34,255),width=24)
    d.ellipse([180,690,540,735],fill=(230,214,190,255))
    # steam curves
    for ox in [320,365,410]:
        pts=[(ox+int(14*math.sin(i/4)),430-i*8) for i in range(28)]
        d.line(pts,fill=(255,248,235,150),width=5)
    # typographic blocks (abstract bars)
    d.rectangle([120,830,600,860],fill=(52,40,34,255))
    d.rectangle([190,890,530,908],fill=(52,40,34,190))
    d.rectangle([250,940,470,954],fill=(52,40,34,140))
    add_noise(img,5)
    save(img,'ad-poster.jpg')

def digital_fantasy():
    w,h=760,1080
    img=vertical_gradient((w,h),(18,26,54),(96,116,152))
    img=radial_glow(img,(int(w*0.5),int(h*0.40)),340,(130,210,235),0.55)
    d=ImageDraw.Draw(img,'RGBA')
    # stars
    for _ in range(120):
        sx=random.randint(0,w); sy=random.randint(0,int(h*0.55)); r=random.choice([1,1,2])
        d.ellipse([sx-r,sy-r,sx+r,sy+r],fill=(230,240,255,random.randint(80,220)))
    # misty mountains
    draw_mountains(d,w,h,[(0,0.60),(0.2,0.50),(0.45,0.62),(0.7,0.48),(1,0.60)],(44,58,86,255),0.9)
    draw_mountains(d,w,h,[(0,0.70),(0.25,0.62),(0.55,0.72),(0.8,0.60),(1,0.70)],(28,40,64,255),1.0)
    # floating island
    d.polygon([(160,430),(600,430),(520,540),(380,600),(250,520)],fill=(48,56,76,255))
    d.ellipse([160,400,600,460],fill=(76,88,112,255))
    # crystal castle
    for cx,cy,cw,ch in [(300,410,54,160),(380,390,80,190),(470,410,50,150),(340,360,40,120),(430,350,44,130)]:
        d.polygon([(cx-cw//2,cy),(cx,cy-ch),(cx+cw//2,cy)],fill=(128,216,232,210))
        d.polygon([(cx,cy-ch),(cx+cw//2,cy),(cx,cy)],fill=(86,172,206,220))
        d.line([(cx,cy-ch),(cx,cy)],fill=(210,248,255,180),width=2)
    # glow fog
    fog=Image.new('RGBA',(w,h),(0,0,0,0))
    fd=ImageDraw.Draw(fog)
    for _ in range(8):
        fx=random.randint(0,w); fy=random.randint(int(h*0.55),int(h*0.85))
        fd.ellipse([fx-160,fy-30,fx+160,fy+30],fill=(160,190,215,45))
    fog=fog.filter(ImageFilter.GaussianBlur(35))
    img=Image.alpha_composite(img.convert('RGBA'),fog).convert('RGB')
    # knight silhouette on foreground ridge
    d=ImageDraw.Draw(img,'RGBA')
    d.polygon([(0,h),(0,900),(220,860),(430,890),(w,850),(w,h)],fill=(14,20,34,255))
    kx,ky=330,845
    d.ellipse([kx-12,ky-110,kx+12,ky-86],fill=(10,14,22,255))
    d.polygon([(kx-28,ky-86),(kx+28,ky-86),(kx+20,ky-10),(kx-20,ky-10)],fill=(10,14,22,255))
    d.line([(kx+25,ky-80),(kx+42,ky+8)],fill=(10,14,22,255),width=6)
    add_noise(img,5)
    save(img,'digital-fantasy.jpg')

if __name__ == '__main__':
    ghibli(); cinematic_portrait(); retro_90s(); futuristic_city()
    product_photo(); logo_minimal(); ad_poster(); digital_fantasy()
