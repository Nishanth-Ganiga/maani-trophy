import subprocess, os, sys
sys.path.insert(0, "/tmp/vid")
import make
from make import V, SNAP, LOGO, CSS, run, CONTACT_NARR

EXTRA = """
.bubble{position:relative;background:#fff;color:#111;border-radius:60px;padding:48px 54px;font-size:74px;font-weight:900;line-height:1.35;text-align:center;box-shadow:0 30px 70px rgba(0,0,0,.5)}
.bubble:after{content:"";position:absolute;left:50%;bottom:-48px;margin-left:-40px;border:40px solid transparent;border-top-color:#fff;border-bottom:0}
.lion{font-size:380px;line-height:1;filter:drop-shadow(0 30px 40px rgba(0,0,0,.55))}
.name{font-size:64px;font-weight:900;color:#FFBC0D;background:rgba(0,0,0,.4);border:3px solid #FFBC0D;border-radius:60px;padding:6px 44px}
.urgent{background:#DA291C;color:#fff;border:6px solid #FFE08A;border-radius:50px;padding:26px 48px;font-size:78px;font-weight:900;line-height:1.3;text-align:center;box-shadow:0 0 60px rgba(218,41,28,.9)}
.bigdate{font-size:120px;font-weight:900;color:#FFBC0D;line-height:1.2;text-align:center}
.step3{display:flex;align-items:center;gap:30px;background:rgba(255,255,255,.13);border:3px solid rgba(255,210,90,.7);border-radius:40px;padding:32px 40px;font-size:60px;font-weight:800;width:100%}
.step3 i{flex:none;width:100px;height:100px;border-radius:50%;background:#FFBC0D;color:#111;font-style:normal;font-weight:900;font-size:60px;display:flex;align-items:center;justify-content:center}
.cta{background:#FFBC0D;color:#111;border-radius:70px;padding:40px 70px;font-size:84px;font-weight:900;text-align:center;box-shadow:0 30px 60px rgba(0,0,0,.5)}
.pulse{animation:none}
"""

def page(body, top=True):
    t = f'<div class="top"><img src="{LOGO}"><b>ಮಾಣಿ ಟ್ರೋಫಿ 2027</b></div>' if top else ""
    return f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}{EXTRA}</style></head><body>{t}{body}</body></html>'

C = 'class="center"'
SCENES = [
 dict(html=page(f'<div {C}><div class="lion">🦁</div><div class="name">ಶೇರು ಭಾಯ್</div><div class="bubble">ಏನ್ ಗುರು, ನಮಸ್ಕಾರ!<br>ನಾನು ಶೇರು ಭಾಯ್!</div></div>', top=False),
      narr="ಏನ್ ಗುರು, ನಮಸ್ಕಾರ! ನಾನು ಶೇರು ಭಾಯ್!"),
 dict(html=page(f'<div {C}><div class="lion" style="font-size:240px">🏏🦁</div><div class="card-title" style="font-size:90px">ಮಾಣಿ ಟ್ರೋಫಿ<br>ಕ್ರಿಕೆಟ್ ಪಂದ್ಯಾವಳಿ</div><div class="bigdate">23 & 24<br>ಜನವರಿ 2027</div><div class="sub">📍 ಯೋಜನಾನಗರ ಶಾಲಾ ಮೈದಾನ, ಬೈಂದೂರು</div></div>'),
      narr="ಬೈಂದೂರಲ್ಲಿ ಮಾಣಿ ಟ್ರೋಫಿ ಕ್ರಿಕೆಟ್ ಪಂದ್ಯಾವಳಿ. ಜನವರಿ ಇಪ್ಪತ್ತಮೂರು ಮತ್ತು ಇಪ್ಪತ್ತನಾಲ್ಕು, ಯೋಜನಾನಗರ ಶಾಲಾ ಮೈದಾನದಲ್ಲಿ!"),
 dict(html=page(f'<div {C}><div class="lion" style="font-size:260px">🦁</div><div class="urgent">⏳ ಆಟಗಾರ ನೋಂದಣಿ<br>ಇನ್ನೇನು ಮುಗಿಯುತ್ತೆ!</div><div class="bigdate" style="font-size:96px">ಕೊನೆಯ ದಿನಾಂಕ<br>25 ಡಿಸೆಂಬರ್ 2026</div></div>'),
      narr="ಆಟಗಾರರೇ, ನೋಂದಣಿ ಇನ್ನೇನು ಮುಗಿಯುತ್ತೆ! ಕೊನೆಯ ದಿನಾಂಕ, ಡಿಸೆಂಬರ್ ಇಪ್ಪತ್ತೈದು!"),
 dict(html=page(f'<div {C} style="justify-content:flex-start;padding-top:230px"><div class="card-title" style="font-size:84px">ನೋಂದಣಿ ತುಂಬಾ ಸುಲಭ!</div><div class="step3"><i>1</i>ವೆಬ್‌ಸೈಟ್ ತೆರೆಯಿರಿ</div><div class="step3"><i>2</i>“ಆಟಗಾರ ನೋಂದಣಿ” ಒತ್ತಿ</div><div class="step3"><i>3</i>ವಿವರ ತುಂಬಿ, ಫೋಟೋ ಹಾಕಿ</div><div class="step3" style="background:rgba(255,188,13,.25)"><i>₹</i>ಜೆರ್ಸಿ ಶುಲ್ಕ ₹200</div></div>'),
      narr="ತುಂಬಾ ಸುಲಭ. ವೆಬ್‌ಸೈಟ್ ತೆರೆಯಿರಿ, ಆಟಗಾರ ನೋಂದಣಿ ಒತ್ತಿ, ವಿವರ ತುಂಬಿ, ಫೋಟೋ ಹಾಕಿ. ಜೆರ್ಸಿಗಾಗಿ ಇನ್ನೂರು ರೂಪಾಯಿ ಶುಲ್ಕ."),
 dict(html=page(f'<div {C}><div class="lion" style="font-size:300px">🦁</div><div class="bubble" style="font-size:70px">ತಡ ಮಾಡಬೇಡಿ ಗುರು!<br>ಇಲ್ಲಾಂದ್ರೆ ಅವಕಾಶ ಮಿಸ್! 😜</div><div class="cta" style="margin-top:50px">ಈಗಲೇ ರಿಜಿಸ್ಟರ್ ಮಾಡಿ</div><div class="link" style="font-size:54px">https://maani-trophy.vercel.app</div></div>'),
      narr="ತಡ ಮಾಡಬೇಡಿ ಗುರು, ಈಗಲೇ ರಿಜಿಸ್ಟರ್ ಮಾಡಿ. ಇಲ್ಲಾಂದ್ರೆ ಅವಕಾಶ ಮಿಸ್!"),
 dict(html=make.scene_html(dict(kind="outro"), ""), narr=CONTACT_NARR + " ಬನ್ನಿ, ಗೆಲ್ಲೋಣ!"),
]

lst = []
for i, sc in enumerate(SCENES):
    base = f"promo_{i:02d}"
    open(f"{V}/promo/{base}.html", "w").write(sc["html"])
    png = f"{V}/promo/{base}.png"
    run([SNAP, png, "1080", "1920", f"file://{V}/promo/{base}.html", "", "1.5", "540"], stdout=subprocess.DEVNULL)
    aiff = f"{V}/promo/{base}.aiff"; m4a = f"{V}/promo/{base}.m4a"
    run(["say", "-v", "Soumya", "-r", "155", "-o", aiff, sc["narr"]])
    run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", aiff, m4a], stdin=subprocess.DEVNULL)
    lst.append(f"{png}|{m4a}")
    print("ok", base, flush=True)
open(f"{V}/promo.txt", "w").write("\n".join(lst) + "\n")
