"""Write a trusted demo bundle; the renderer itself is the native Goose binary."""
import sys


def sun_tile():
    """Pack a little pixel-art coast into a P6 resource."""
    rgb = bytearray()
    for y in range(96):
        for x in range(128):
            star = (x, y) in {(12, 12), (31, 16), (90, 12), (114, 22), (102, 29)}
            if y > 69:
                color = (54, 133, 129) if (x + 2*y) % 31 < 9 and y % 6 < 2 else (24, 80, 83)
            elif y > 55 + abs(x-41)//3 or y > 56 + abs(x-101)//4:
                color = (43, 42, 63) if y > 60 else (69, 53, 80)
            elif (x-65)**2 + (y-42)**2 <= 22**2 and (y < 43 or y % 5 < 3):
                color = (254, 185, 133) if y < 42 else (244, 117, 110)
            elif star:
                color = (255, 227, 184)
            else:
                color = (25+y//3, 29+y//5, 58+y//4)
            rgb.extend(color)
    return b"P6\n128 96\n255\n" + rgb


html = b"""<!doctype html>
<style>
#screen { box-sizing:border-box; width:752px; height:530px; padding:24px;
          border:2px solid #244659; background-color:#10242e; color:#d5eee8; }
#flag { color:#78d6ba; font-size:14px; height:25px; }
#headline { color:#fff; font-size:34px; font-weight:bold; height:55px; }
#sub { color:#bed6d3; font-size:16px; height:48px; }
#card { width:330px; padding:14px; border:2px solid #476370; background-color:#183440; }
#label { color:#feb985; font-size:16px; height:28px; }
#caption { height:25px; padding-top:12px; color:#d5eee8; }
#footer { color:#78d6ba; padding-top:30px; }
</style>
<div id="screen">
 <div id="flag">KITESURF  /  OFFLINE DEMO</div>
 <div id="headline">A browser in Goose</div>
 <div id="sub">A bundled image painted by the native executable.</div>
 <div id="card">
   <div id="label">01  /  SUNSET TILE</div>
   <img src="assets/sunset.ppm">
   <div id="caption">128 x 96 pixels, packed RGB</div>
 </div>
 <div id="footer">GOOSEW  /  WASM  /  WTIME AOT</div>
</div>
"""
tile = sun_tile()
sys.stdout.buffer.write(
    b"KITESURF/1\npage /demo/index.html %d\n%s\n"
    b"image /demo/assets/sunset.ppm %d\n%s\nrun\nopen /demo/index.html\n"
    % (len(html), html, len(tile), tile)
)
